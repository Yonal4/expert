import crypto from 'node:crypto';
import {z} from 'zod';
import {GMAIL_INCREMENTAL_SCOPES,integrationProvider} from '../../shared/integrations';
import type {OAuthTokens,ConnectorAdapter,NormalizedExternalRecord} from './connectorFramework';
import {OAuthTokensSchema,NormalizedExternalRecordSchema} from './connectorFramework';
import {isAiStudioPreviewUrl,isLocalhostUrl,normalizeGoogleGrantedScopes,resolveOAuthUrls} from './oauthConfig';

const GOOGLE_OPENID='openid';
const GOOGLE_EMAIL='email';
const GMAIL_METADATA=GMAIL_INCREMENTAL_SCOPES.metadata;
const GMAIL_READONLY=GMAIL_INCREMENTAL_SCOPES.readonly;
const GMAIL_SEND=GMAIL_INCREMENTAL_SCOPES.send;
const GOOGLE_REQUIRED_SCOPES=[GOOGLE_OPENID,GOOGLE_EMAIL,GMAIL_METADATA] as const;
const GOOGLE_ALLOWED_SCOPES=[GOOGLE_OPENID,GOOGLE_EMAIL,GMAIL_METADATA,GMAIL_READONLY,GMAIL_SEND] as const;
const GoogleTokenResponseSchema=z.object({access_token:z.string().min(1),expires_in:z.number().int().positive(),refresh_token:z.string().min(1).optional(),scope:z.string().optional(),token_type:z.string().optional()}).passthrough();
const GoogleAccountSchema=z.object({sub:z.string().min(1),email:z.string().email(),email_verified:z.boolean()}).passthrough();
const GmailProfileSchema=z.object({emailAddress:z.string().email(),messagesTotal:z.number().int().nonnegative(),threadsTotal:z.number().int().nonnegative(),historyId:z.string().min(1)}).passthrough();
const GmailListSchema=z.object({messages:z.array(z.object({id:z.string().min(1),threadId:z.string().optional()}).passthrough()).default([])}).passthrough();
const GmailPayloadPartSchema:z.ZodType<{mimeType?:string;body?:{data?:string};parts?:Array<{mimeType?:string;body?:{data?:string};parts?:unknown[]}>}>=z.lazy(()=>z.object({mimeType:z.string().optional(),body:z.object({data:z.string().optional()}).passthrough().optional(),parts:z.array(GmailPayloadPartSchema).optional()}).passthrough());
const GmailMessageSchema=z.object({id:z.string().min(1),threadId:z.string().optional(),internalDate:z.string().optional(),snippet:z.string().optional(),payload:z.object({headers:z.array(z.object({name:z.string(),value:z.string()}).passthrough()).default([]),mimeType:z.string().optional(),body:z.object({data:z.string().optional()}).passthrough().optional(),parts:z.array(GmailPayloadPartSchema).optional()}).passthrough().optional()}).passthrough();
const GmailSendResponseSchema=z.object({id:z.string().min(1),threadId:z.string().optional(),labelIds:z.array(z.string()).optional()}).passthrough();

function extractPlainTextFromPayload(payload?:z.infer<typeof GmailMessageSchema>['payload']):string|null{
 if(!payload)return null;
 const decode=(data?:string)=>data?Buffer.from(data.replace(/-/g,'+').replace(/_/g,'/'),'base64').toString('utf8').trim():'';
 if(payload.mimeType==='text/plain'&&payload.body?.data){
  const text=decode(payload.body.data);if(text)return text.slice(0,4000);
 }
 const stack=[...(payload.parts??[])];
 while(stack.length){
  const part=stack.shift()!;
  if(part.mimeType==='text/plain'&&part.body?.data){
   const text=decode(part.body.data);if(text)return text.slice(0,4000);
  }
  if(Array.isArray(part.parts))stack.push(...(part.parts as typeof stack));
 }
 return null;
}

function sanitizeHeaderValue(value:string):string{
 return value.replace(/[\r\n]+/g,' ').trim();
}

export class GoogleGmailAdapter implements ConnectorAdapter{
 readonly provider=integrationProvider('gmail')!;
 readonly allowedScopes=GOOGLE_ALLOWED_SCOPES;
 readonly requiredScopes=GOOGLE_REQUIRED_SCOPES;
 readonly supportsPkce=true;
 readonly requiresRefreshToken=true;
 constructor(private readonly fetcher:typeof fetch=fetch,private readonly environment:Record<string,string|undefined>=process.env){}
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
 private credentials(){const clientId=this.environment.GOOGLE_OAUTH_CLIENT_ID?.trim(),clientSecret=this.environment.GOOGLE_OAUTH_CLIENT_SECRET?.trim();if(!clientId||!clientSecret)throw new Error('Google OAuth is not configured. Set GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET on the server.');return {clientId,clientSecret};}
 buildAuthorizationUrl(input:{state:string;redirectUri:string;scopes:string[];codeVerifier?:string;forceConsent?:boolean}):string{
  const {clientId}=this.credentials(),redirect=new URL(input.redirectUri);
  const isProd=(this.environment.NODE_ENV??'development')==='production';
  const isLocalHttp=redirect.protocol==='http:'&&(redirect.hostname==='localhost'||redirect.hostname==='127.0.0.1');
  if(redirect.protocol!=='https:'&&(isProd||!isLocalHttp))throw new Error('Google OAuth redirect URI must use HTTPS (or http://localhost in local development).');
  if(input.scopes.length===0||input.scopes.some(scope=>!this.allowedScopes.some(allowedScope=>allowedScope===scope)))throw new Error('Gmail OAuth scopes do not match the adapter allowlist.');
  const url=new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id',clientId);url.searchParams.set('redirect_uri',input.redirectUri);url.searchParams.set('response_type','code');
  url.searchParams.set('scope',input.scopes.join(' '));url.searchParams.set('state',input.state);url.searchParams.set('access_type','offline');url.searchParams.set('include_granted_scopes','true');
  if(input.codeVerifier){url.searchParams.set('code_challenge',crypto.createHash('sha256').update(input.codeVerifier).digest('base64url'));url.searchParams.set('code_challenge_method','S256');}
  url.searchParams.set('prompt',input.forceConsent?'select_account consent':'select_account');
  return url.toString();
 }
 private async tokenRequest(params:Record<string,string>,signal?:AbortSignal){
  const {clientId,clientSecret}=this.credentials(),body=new URLSearchParams({...params,client_id:clientId,client_secret:clientSecret});
  const response=await this.fetcher('https://oauth2.googleapis.com/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body,signal:signal??AbortSignal.timeout(15000)});
  const raw=await response.json().catch(()=>null) as unknown;
  if(!response.ok){
   const oauthError=raw&&typeof raw==='object'&&typeof (raw as {error?:unknown}).error==='string'?(raw as {error:string}).error:undefined;
   throw Object.assign(new Error(oauthError?`Google OAuth token request failed (${oauthError}).`:'Google OAuth token request failed.'),{status:response.status,oauthError,retryAfter:response.headers.get('retry-after')??undefined});
  }
  return GoogleTokenResponseSchema.parse(raw);
 }
 private tokens(raw:z.infer<typeof GoogleTokenResponseSchema>,scopes:string[],previousRefreshToken?:string):OAuthTokens{
  const granted=normalizeGoogleGrantedScopes(raw.scope?.split(' ').filter(Boolean)??scopes,scopes);
  if(scopes.some(scope=>!granted.includes(scope)))throw new Error('Google did not grant the required Gmail permissions.');
  return OAuthTokensSchema.parse({accessToken:raw.access_token,refreshToken:raw.refresh_token??previousRefreshToken,expiresAt:new Date(Date.now()+raw.expires_in*1000).toISOString(),scopes:granted});
 }
 async exchangeCode(input:{code:string;redirectUri:string;codeVerifier?:string;requestedScopes?:string[]}):Promise<OAuthTokens>{
  const params:Record<string,string>={code:input.code,redirect_uri:input.redirectUri,grant_type:'authorization_code'};
  if(input.codeVerifier)params.code_verifier=input.codeVerifier;
  const raw=await this.tokenRequest(params),scopes=input.requestedScopes?.length?input.requestedScopes:[...this.requiredScopes];
  return this.tokens(raw,scopes);
 }
 async refreshTokens(input:{refreshToken:string;scopes?:string[];signal?:AbortSignal}):Promise<OAuthTokens>{
  const raw=await this.tokenRequest({refresh_token:input.refreshToken,grant_type:'refresh_token'},input.signal);
  return this.tokens(raw,input.scopes?.length?input.scopes:[...this.requiredScopes],input.refreshToken);
 }
 async revoke(tokens:OAuthTokens):Promise<void>{
  const token=tokens.refreshToken??tokens.accessToken;
  const response=await this.fetcher('https://oauth2.googleapis.com/revoke',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({token}),signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Object.assign(new Error('Google did not confirm OAuth revocation.'),{status:response.status});
 }
 async getAccount(tokens:OAuthTokens):Promise<{accountId:string;email:string}>{
  const response=await this.fetcher('https://openidconnect.googleapis.com/v1/userinfo',{headers:{Authorization:'Bearer '+tokens.accessToken},signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Object.assign(new Error('Google account verification failed.'),{status:response.status});
  const account=GoogleAccountSchema.parse(await response.json());if(!account.email_verified)throw new Error('Google did not verify the authorized account email.');
  return {accountId:account.sub,email:account.email};
 }
 async getMailboxProfile(tokens:OAuthTokens):Promise<z.infer<typeof GmailProfileSchema>>{
  const response=await this.fetcher('https://gmail.googleapis.com/gmail/v1/users/me/profile',{headers:{Authorization:'Bearer '+tokens.accessToken},signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Object.assign(new Error('Gmail account connection check failed.'),{status:response.status});
  return GmailProfileSchema.parse(await response.json());
 }
 async getRecentMessageMetadata(tokens:OAuthTokens):Promise<Array<{id:string;from:string;subject:string;date:string}>>{
  const headers={Authorization:'Bearer '+tokens.accessToken},base='https://gmail.googleapis.com/gmail/v1/users/me/messages';
  const listResponse=await this.fetcher(base+'?maxResults=5&includeSpamTrash=false',{headers,signal:AbortSignal.timeout(15000)});
  if(!listResponse.ok)throw Object.assign(new Error('Gmail message metadata request failed.'),{status:listResponse.status,retryAfter:listResponse.headers.get('retry-after')??undefined});
  const listed=GmailListSchema.parse(await listResponse.json());
  return Promise.all(listed.messages.map(async message=>{
   const url=new URL(base+'/'+encodeURIComponent(message.id));url.searchParams.set('format','metadata');for(const name of ['From','Subject','Date'])url.searchParams.append('metadataHeaders',name);
   const response=await this.fetcher(url,{headers,signal:AbortSignal.timeout(15000)});
   if(!response.ok)throw Object.assign(new Error('Gmail message metadata request failed.'),{status:response.status,retryAfter:response.headers.get('retry-after')??undefined});
   const parsed=GmailMessageSchema.parse(await response.json()),values=(name:string)=>parsed.payload?.headers.find(header=>header.name.toLowerCase()===name.toLowerCase())?.value??'';
   return {id:parsed.id,from:values('From'),subject:values('Subject'),date:values('Date')};
  }));
 }
 async getRecentMessages(tokens:OAuthTokens,options:{maxResults?:number}={}){
  const hasBodyScope=tokens.scopes.includes(GMAIL_READONLY);
  const maxResults=Math.min(20,Math.max(1,options.maxResults??10));
  const headers={Authorization:'Bearer '+tokens.accessToken},base='https://gmail.googleapis.com/gmail/v1/users/me/messages';
  const listResponse=await this.fetcher(`${base}?maxResults=${maxResults}&includeSpamTrash=false`,{headers,signal:AbortSignal.timeout(15000)});
  if(!listResponse.ok)throw Object.assign(new Error('Gmail message listing failed.'),{status:listResponse.status,retryAfter:listResponse.headers.get('retry-after')??undefined});
  const listed=GmailListSchema.parse(await listResponse.json());
  return Promise.all(listed.messages.map(async message=>{
   const url=new URL(base+'/'+encodeURIComponent(message.id));
   if(hasBodyScope){url.searchParams.set('format','full');}
   else{url.searchParams.set('format','metadata');for(const name of ['From','To','Subject','Date'])url.searchParams.append('metadataHeaders',name);}
   const response=await this.fetcher(url,{headers,signal:AbortSignal.timeout(15000)});
   if(!response.ok)throw Object.assign(new Error('Gmail message retrieval failed.'),{status:response.status,retryAfter:response.headers.get('retry-after')??undefined});
   const parsed=GmailMessageSchema.parse(await response.json());
   const headerVal=(name:string)=>parsed.payload?.headers.find(header=>header.name.toLowerCase()===name.toLowerCase())?.value??'';
   const bodyPreview=hasBodyScope?(extractPlainTextFromPayload(parsed.payload)??parsed.snippet??null):null;
   return {
    id:parsed.id,
    threadId:parsed.threadId??null,
    from:headerVal('From'),
    to:headerVal('To'),
    subject:headerVal('Subject'),
    date:headerVal('Date'),
    snippet:hasBodyScope?(parsed.snippet??''):'',
    bodyPreview,
    contentIncluded:hasBodyScope,
   };
  }));
 }
 async sendMessage(tokens:OAuthTokens,input:{to:string;recipientName?:string;subject:string;body:string;threadId?:string}):Promise<{messageId:string;threadId:string|null;labelIds:string[]}>{
  if(!tokens.scopes.includes(GMAIL_SEND)){
   throw Object.assign(new Error('Gmail send permission (gmail.send) has not been authorized yet. Grant incremental permission first.'),{status:403,code:'incremental_scope_required',requiredScope:GMAIL_SEND});
  }
  const cleanTo=sanitizeHeaderValue(input.to);
  if(!cleanTo||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanTo)){
   throw Object.assign(new Error('A valid recipient email address is required.'),{status:400});
  }
  const cleanName=input.recipientName?sanitizeHeaderValue(input.recipientName).replace(/["<>]/g,''):'';
  const toHeader=cleanName?`"${cleanName}" <${cleanTo}>`:cleanTo;
  const cleanSubject=sanitizeHeaderValue(input.subject);
  const encodedSubject=`=?UTF-8?B?${Buffer.from(cleanSubject,'utf8').toString('base64')}?=`;
  const rfc2822=[
   `To: ${toHeader}`,
   `Subject: ${encodedSubject}`,
   'MIME-Version: 1.0',
   'Content-Type: text/plain; charset="UTF-8"',
   'Content-Transfer-Encoding: 8bit',
   '',
   input.body.replace(/\r?\n/g,'\r\n'),
  ].join('\r\n');
  const raw=Buffer.from(rfc2822,'utf8').toString('base64url');
  const payload:Record<string,string>={raw};
  if(input.threadId)payload.threadId=input.threadId;
  const response=await this.fetcher('https://gmail.googleapis.com/gmail/v1/users/me/messages/send',{
   method:'POST',
   headers:{Authorization:'Bearer '+tokens.accessToken,'Content-Type':'application/json'},
   body:JSON.stringify(payload),
   signal:AbortSignal.timeout(15000),
  });
  if(!response.ok){
   const errJson=await response.json().catch(()=>null) as {error?:{message?:string;status?:string}} | null;
   const reason=errJson?.error?.message??'Gmail send request was rejected by Google.';
   throw Object.assign(new Error(reason),{status:response.status});
  }
  const parsed=GmailSendResponseSchema.parse(await response.json());
  return {messageId:parsed.id,threadId:parsed.threadId??null,labelIds:parsed.labelIds??[]};
 }
 async verifyWebhook():Promise<{deliveryId:string}>{throw new Error('Gmail push notifications are not enabled for this adapter.');}
 normalizeRecord(input:{organizationId:string;record:unknown}):NormalizedExternalRecord{
  const profile=GmailProfileSchema.parse(input.record);
  return NormalizedExternalRecordSchema.parse({organizationId:input.organizationId,providerId:this.provider.id,externalId:profile.emailAddress,recordType:'gmail_mailbox_profile',sourceMetadata:{provider:'Google Gmail API',historyId:profile.historyId},payload:{emailAddress:profile.emailAddress,messagesTotal:profile.messagesTotal,threadsTotal:profile.threadsTotal}});
 }
 async sync(input:{organizationId:string;connectionId:string;cursor?:string;tokens?:OAuthTokens;signal?:AbortSignal}):Promise<{records:NormalizedExternalRecord[];nextCursor?:string}>{
  if(!input.tokens)throw new Error('Gmail sync requires server-loaded OAuth credentials.');
  const profile=await this.getMailboxProfile(input.tokens);
  return {records:[this.normalizeRecord({organizationId:input.organizationId,record:profile})],nextCursor:profile.historyId};
 }
}
