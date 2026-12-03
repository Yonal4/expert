import crypto from 'node:crypto';
import {z} from 'zod';
import {CALENDAR_INCREMENTAL_SCOPES,integrationProvider,type IntegrationProvider} from '../../shared/integrations';
import type {ConnectorAdapter,NormalizedExternalRecord,OAuthTokens} from './connectorFramework';
import {NormalizedExternalRecordSchema,OAuthTokensSchema} from './connectorFramework';
import {isAiStudioPreviewUrl,isLocalhostUrl,normalizeGoogleGrantedScopes,resolveOAuthUrls} from './oauthConfig';

const baseScopes=['openid','email'] as const;
const tokenSchema=z.object({access_token:z.string().min(1),expires_in:z.number().int().positive(),refresh_token:z.string().min(1).optional(),scope:z.string().optional()}).passthrough();
const accountSchema=z.object({sub:z.string().min(1),email:z.string().email(),email_verified:z.boolean()}).passthrough();
const driveFileSchema=z.object({id:z.string().min(1),name:z.string(),mimeType:z.string().optional(),modifiedTime:z.string().optional(),webViewLink:z.string().optional()}).passthrough();
const driveListSchema=z.object({files:z.array(driveFileSchema).default([]),nextPageToken:z.string().optional()}).passthrough();
const calendarEventSchema=z.object({id:z.string().min(1),summary:z.string().optional(),description:z.string().optional(),start:z.object({dateTime:z.string().optional(),date:z.string().optional(),timeZone:z.string().optional()}).passthrough().optional(),end:z.object({dateTime:z.string().optional(),date:z.string().optional(),timeZone:z.string().optional()}).passthrough().optional(),location:z.string().optional(),status:z.string().optional(),htmlLink:z.string().optional(),attendees:z.array(z.object({email:z.string().optional()}).passthrough()).optional()}).passthrough();
const calendarListSchema=z.object({items:z.array(calendarEventSchema).default([]),timeZone:z.string().optional(),nextPageToken:z.string().optional()}).passthrough();
type GoogleWorkspaceProviderId='google-drive'|'google-calendar';
const config={
 'google-drive':{
  requiredScopes:[...baseScopes,'https://www.googleapis.com/auth/drive.metadata.readonly'],
  allowedScopes:[...baseScopes,'https://www.googleapis.com/auth/drive.metadata.readonly'],
  async list(accessToken:string,fetcher:typeof fetch){
   const url=new URL('https://www.googleapis.com/drive/v3/files');url.searchParams.set('pageSize','10');url.searchParams.set('orderBy','modifiedTime desc');url.searchParams.set('q','trashed = false');url.searchParams.set('fields','files(id,name,mimeType,modifiedTime,webViewLink),nextPageToken');
   const response=await fetcher(url,{headers:{Authorization:'Bearer '+accessToken},signal:AbortSignal.timeout(15000)});if(!response.ok)throw Object.assign(new Error('Google Drive file listing failed.'),{status:response.status,retryAfter:response.headers.get('retry-after')??undefined});
   return driveListSchema.parse(await response.json()).files.map(file=>({...file,resourceType:'drive_file'}));
  }
 },
 'google-calendar':{
  requiredScopes:[...baseScopes,CALENDAR_INCREMENTAL_SCOPES.readonly],
  allowedScopes:[...baseScopes,CALENDAR_INCREMENTAL_SCOPES.readonly,CALENDAR_INCREMENTAL_SCOPES.events],
  async list(accessToken:string,fetcher:typeof fetch){
   const url=new URL('https://www.googleapis.com/calendar/v3/calendars/primary/events');url.searchParams.set('maxResults','10');url.searchParams.set('singleEvents','true');url.searchParams.set('orderBy','startTime');url.searchParams.set('timeMin',new Date().toISOString());
   const response=await fetcher(url,{headers:{Authorization:'Bearer '+accessToken},signal:AbortSignal.timeout(15000)});if(!response.ok)throw Object.assign(new Error('Google Calendar event listing failed.'),{status:response.status,retryAfter:response.headers.get('retry-after')??undefined});
   return calendarListSchema.parse(await response.json()).items.map(event=>({...event,resourceType:'calendar_event'}));
  }
 }
} as const;
type ProviderConfig=typeof config[GoogleWorkspaceProviderId];
export class GoogleWorkspaceAdapter implements ConnectorAdapter {
 readonly provider:IntegrationProvider;
 readonly allowedScopes:readonly string[];
 readonly requiredScopes:readonly string[];
 readonly supportsPkce=true;
 readonly requiresRefreshToken=true;
 private readonly providerConfig:ProviderConfig;
 constructor(readonly providerId:GoogleWorkspaceProviderId,private readonly fetcher:typeof fetch=fetch,private readonly environment:Record<string,string|undefined>=process.env){
  const provider=integrationProvider(providerId);if(!provider)throw new Error('Google Workspace provider is not in the integration catalog.');
  this.provider=provider;this.providerConfig=config[providerId];this.allowedScopes=this.providerConfig.allowedScopes;this.requiredScopes=this.providerConfig.requiredScopes;
 }
 isConfigured(){
  try{
   const env=this.environment,{appUrl:resolvedAppUrl,redirectBaseUri,isAiStudioPreview}=resolveOAuthUrls(env),redirect=new URL(redirectBaseUri),appUrl=new URL(resolvedAppUrl),key=Buffer.from(env.INTEGRATION_CREDENTIALS_KEY??'','base64');
   const isLocalDevTesting=(env.NODE_ENV??'development')!=='production'&&isLocalhostUrl(redirect.origin)&&isLocalhostUrl(appUrl.origin);
   const isPreviewTesting=isAiStudioPreview&&redirect.protocol==='https:'&&appUrl.protocol==='https:'&&redirect.origin===appUrl.origin&&isAiStudioPreviewUrl(appUrl.origin);
   const approvedForEnvironment=env.GOOGLE_OAUTH_PRODUCTION_APPROVED==='true'||isLocalDevTesting||isPreviewTesting;
   const validUrls=isLocalDevTesting||(redirect.protocol==='https:'&&appUrl.protocol==='https:');
   return Boolean(env.GOOGLE_OAUTH_CLIENT_ID?.trim()&&env.GOOGLE_OAUTH_CLIENT_SECRET?.trim()&&approvedForEnvironment&&(env.INTEGRATION_OAUTH_STATE_SECRET?.length??0)>=32&&key.length===32&&validUrls&&redirect.pathname.includes('/api/v1/integrations/oauth/callback'));
  }catch{return false;}
 }
 private credentials(){const clientId=this.environment.GOOGLE_OAUTH_CLIENT_ID?.trim(),clientSecret=this.environment.GOOGLE_OAUTH_CLIENT_SECRET?.trim();if(!clientId||!clientSecret)throw new Error('Google Workspace OAuth is not configured on the EXPERTOS server.');return {clientId,clientSecret};}
 buildAuthorizationUrl(input:{state:string;redirectUri:string;scopes:string[];codeVerifier?:string;forceConsent?:boolean}):string{
  const {clientId}=this.credentials(),redirect=new URL(input.redirectUri);
  const isProd=(this.environment.NODE_ENV??'development')==='production';
  const isLocalHttp=redirect.protocol==='http:'&&(redirect.hostname==='localhost'||redirect.hostname==='127.0.0.1');
  if(redirect.protocol!=='https:'&&(isProd||!isLocalHttp))throw new Error('Google OAuth redirect URI must use HTTPS (or http://localhost in local development).');
  if(input.scopes.length===0||input.scopes.some(scope=>!this.allowedScopes.some(allowed=>allowed===scope)))throw new Error('Google Workspace OAuth scopes exceed the adapter policy.');
  const url=new URL('https://accounts.google.com/o/oauth2/v2/auth');url.searchParams.set('client_id',clientId);url.searchParams.set('redirect_uri',input.redirectUri);url.searchParams.set('response_type','code');url.searchParams.set('scope',input.scopes.join(' '));url.searchParams.set('state',input.state);url.searchParams.set('access_type','offline');url.searchParams.set('include_granted_scopes','true');
  if(input.codeVerifier){url.searchParams.set('code_challenge',crypto.createHash('sha256').update(input.codeVerifier).digest('base64url'));url.searchParams.set('code_challenge_method','S256');}
  url.searchParams.set('prompt',input.forceConsent?'select_account consent':'select_account');return url.toString();
 }
 private async tokenRequest(params:Record<string,string>,signal?:AbortSignal){
  const {clientId,clientSecret}=this.credentials(),body=new URLSearchParams({...params,client_id:clientId,client_secret:clientSecret});
  const response=await this.fetcher('https://oauth2.googleapis.com/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body,signal:signal??AbortSignal.timeout(15000)});
  const raw=await response.json().catch(()=>null) as unknown;
  if(!response.ok){
   const oauthError=raw&&typeof raw==='object'&&typeof (raw as {error?:unknown}).error==='string'?(raw as {error:string}).error:undefined;
   throw Object.assign(new Error(oauthError?`Google Workspace OAuth token request failed (${oauthError}).`:'Google Workspace OAuth token request failed.'),{status:response.status,oauthError,retryAfter:response.headers.get('retry-after')??undefined});
  }
  return tokenSchema.parse(raw);
 }
 private makeTokens(raw:z.infer<typeof tokenSchema>,scopes:string[],previousRefreshToken?:string):OAuthTokens{
  const granted=normalizeGoogleGrantedScopes(raw.scope?.split(' ').filter(Boolean)??scopes,scopes);if(scopes.some(scope=>!granted.includes(scope)))throw new Error('Google did not grant the required Workspace permissions.');
  return OAuthTokensSchema.parse({accessToken:raw.access_token,refreshToken:raw.refresh_token??previousRefreshToken,expiresAt:new Date(Date.now()+raw.expires_in*1000).toISOString(),scopes:granted});
 }
 async exchangeCode(input:{code:string;redirectUri:string;codeVerifier?:string;requestedScopes?:string[]}):Promise<OAuthTokens>{
  const params:Record<string,string>={code:input.code,redirect_uri:input.redirectUri,grant_type:'authorization_code'};if(input.codeVerifier)params.code_verifier=input.codeVerifier;
  return this.makeTokens(await this.tokenRequest(params),input.requestedScopes?.length?input.requestedScopes:[...this.requiredScopes]);
 }
 async refreshTokens(input:{refreshToken:string;scopes?:string[];signal?:AbortSignal}):Promise<OAuthTokens>{
  return this.makeTokens(await this.tokenRequest({refresh_token:input.refreshToken,grant_type:'refresh_token'},input.signal),input.scopes?.length?input.scopes:[...this.requiredScopes],input.refreshToken);
 }
 async getAccount(tokens:OAuthTokens):Promise<{accountId:string;email:string}>{
  const response=await this.fetcher('https://openidconnect.googleapis.com/v1/userinfo',{headers:{Authorization:'Bearer '+tokens.accessToken},signal:AbortSignal.timeout(15000)});if(!response.ok)throw Object.assign(new Error('Google account verification failed.'),{status:response.status});
  const account=accountSchema.parse(await response.json());if(!account.email_verified)throw new Error('Google did not verify the account email.');return {accountId:account.sub,email:account.email};
 }
 async listResources(tokens:OAuthTokens):Promise<Array<Record<string,unknown>>>{return this.providerConfig.list(tokens.accessToken,this.fetcher);}
 async listCalendarEvents(tokens:OAuthTokens,options:{timeMin?:string;timeMax?:string;timeZone?:string;maxResults?:number}={}){
  if(this.providerId!=='google-calendar')throw new Error('Calendar listing is only supported on google-calendar.');
  const url=new URL('https://www.googleapis.com/calendar/v3/calendars/primary/events');
  url.searchParams.set('maxResults',String(Math.min(50,Math.max(1,options.maxResults??25))));
  url.searchParams.set('singleEvents','true');
  url.searchParams.set('orderBy','startTime');
  url.searchParams.set('timeMin',options.timeMin??new Date(Date.now()-7*24*3600*1000).toISOString());
  if(options.timeMax)url.searchParams.set('timeMax',options.timeMax);
  if(options.timeZone)url.searchParams.set('timeZone',options.timeZone);
  const response=await this.fetcher(url,{headers:{Authorization:'Bearer '+tokens.accessToken},signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Object.assign(new Error('Google Calendar event listing failed.'),{status:response.status,retryAfter:response.headers.get('retry-after')??undefined});
  const parsed=calendarListSchema.parse(await response.json());
  return {calendarTimeZone:parsed.timeZone??options.timeZone??'UTC',items:parsed.items};
 }
 async createCalendarEvent(tokens:OAuthTokens,input:{summary:string;description?:string;location?:string;startIso:string;endIso:string;timeZone:string;attendeeEmails?:string[]}){
  if(this.providerId!=='google-calendar')throw new Error('Calendar event creation is only supported on google-calendar.');
  if(!tokens.scopes.includes(CALENDAR_INCREMENTAL_SCOPES.events)){
   throw Object.assign(new Error('Google Calendar write permission (calendar.events) has not been authorized yet. Grant incremental permission first.'),{status:403,code:'incremental_scope_required',requiredScope:CALENDAR_INCREMENTAL_SCOPES.events});
  }
  const body:Record<string,unknown>={
   summary:input.summary,
   description:input.description,
   location:input.location,
   start:{dateTime:new Date(input.startIso).toISOString(),timeZone:input.timeZone},
   end:{dateTime:new Date(input.endIso).toISOString(),timeZone:input.timeZone},
  };
  if(input.attendeeEmails?.length){
   body.attendees=input.attendeeEmails.map(email=>({email}));
  }
  const response=await this.fetcher('https://www.googleapis.com/calendar/v3/calendars/primary/events',{
   method:'POST',
   headers:{Authorization:'Bearer '+tokens.accessToken,'Content-Type':'application/json'},
   body:JSON.stringify(body),
   signal:AbortSignal.timeout(15000),
  });
  if(!response.ok){
   const errJson=await response.json().catch(()=>null) as {error?:{message?:string}} | null;
   throw Object.assign(new Error(errJson?.error?.message??'Google Calendar event creation failed.'),{status:response.status});
  }
  return calendarEventSchema.parse(await response.json());
 }
 async updateCalendarEvent(tokens:OAuthTokens,eventId:string,input:{summary?:string;description?:string;location?:string;startIso?:string;endIso?:string;timeZone?:string}){
  if(this.providerId!=='google-calendar')throw new Error('Calendar event updates are only supported on google-calendar.');
  if(!tokens.scopes.includes(CALENDAR_INCREMENTAL_SCOPES.events)){
   throw Object.assign(new Error('Google Calendar write permission (calendar.events) has not been authorized yet. Grant incremental permission first.'),{status:403,code:'incremental_scope_required',requiredScope:CALENDAR_INCREMENTAL_SCOPES.events});
  }
  const body:Record<string,unknown>={};
  if(input.summary!==undefined)body.summary=input.summary;
  if(input.description!==undefined)body.description=input.description;
  if(input.location!==undefined)body.location=input.location;
  if(input.startIso!==undefined)body.start={dateTime:new Date(input.startIso).toISOString(),...(input.timeZone?{timeZone:input.timeZone}:{})};
  if(input.endIso!==undefined)body.end={dateTime:new Date(input.endIso).toISOString(),...(input.timeZone?{timeZone:input.timeZone}:{})};
  const response=await this.fetcher(`https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}`,{
   method:'PATCH',
   headers:{Authorization:'Bearer '+tokens.accessToken,'Content-Type':'application/json'},
   body:JSON.stringify(body),
   signal:AbortSignal.timeout(15000),
  });
  if(!response.ok){
   const errJson=await response.json().catch(()=>null) as {error?:{message?:string}} | null;
   throw Object.assign(new Error(errJson?.error?.message??'Google Calendar event update failed.'),{status:response.status});
  }
  return calendarEventSchema.parse(await response.json());
 }
 async revoke(tokens:OAuthTokens):Promise<void>{
  const response=await this.fetcher('https://oauth2.googleapis.com/revoke',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({token:tokens.refreshToken??tokens.accessToken}),signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Object.assign(new Error('Google did not confirm OAuth revocation.'),{status:response.status});
 }
 async verifyWebhook():Promise<{deliveryId:string}>{throw new Error('Google Workspace push notifications are not enabled for this adapter.');}
 normalizeRecord(input:{organizationId:string;record:unknown}):NormalizedExternalRecord{
  const external=this.providerId==='google-drive'?driveFileSchema.parse(input.record):calendarEventSchema.parse(input.record);
  return NormalizedExternalRecordSchema.parse({organizationId:input.organizationId,providerId:this.provider.id,externalId:external.id,recordType:this.providerId==='google-drive'?'drive_file_metadata':'calendar_event',sourceMetadata:{provider:'Google Workspace API'},payload:external});
 }
 async sync(input:{organizationId:string;connectionId:string;cursor?:string;tokens?:OAuthTokens;signal?:AbortSignal}):Promise<{records:NormalizedExternalRecord[];nextCursor?:string}>{
  if(!input.tokens)throw new Error('Google Workspace synchronization requires server-loaded OAuth credentials.');
  const resources=await this.listResources(input.tokens);return {records:resources.map(record=>this.normalizeRecord({organizationId:input.organizationId,record}))};
 }
}
