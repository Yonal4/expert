import assert from 'node:assert/strict';
import {decryptIntegrationSecret,encryptIntegrationSecret,signOAuthState,verifyOAuthState,opaqueIdempotencyKey} from '../server/integrations/credentialVault';
import {assertNoConsequentialAction,boundedRetryDelay,ConnectorRegistry,recordIdempotencyKey,retryTransient,OAuthTokensSchema,NormalizedExternalRecordSchema,freshOAuthTokens,type ConnectorAdapter} from '../server/integrations/connectorFramework';
import {INTEGRATION_CATALOG,integrationProvider,IntegrationConnectRequestSchema} from '../shared/integrations';
import {GoogleGmailAdapter} from '../server/integrations/googleGmailAdapter';
import {GoogleWorkspaceAdapter} from '../server/integrations/googleWorkspaceAdapter';
const key=Buffer.alloc(32,7).toString('base64'),encrypted=encryptIntegrationSecret('synthetic-token',key);
assert.equal(decryptIntegrationSecret(encrypted,key),'synthetic-token');assert.throws(()=>decryptIntegrationSecret(encrypted,Buffer.alloc(32,8).toString('base64')));
const now=1_800_000_000,secret='test-only-oauth-secret-that-is-long-enough',state=signOAuthState(JSON.stringify({orgId:'synthetic-org',exp:now+300}),secret);
assert.equal(JSON.parse(verifyOAuthState(state,secret,now)!).orgId,'synthetic-org');assert.equal(verifyOAuthState(state+'x',secret,now),null);
assert.equal(verifyOAuthState(signOAuthState(JSON.stringify({exp:now-1}),secret),secret,now),null);
assert.equal(opaqueIdempotencyKey('x','delivery'),opaqueIdempotencyKey('x','delivery'));assert.notEqual(opaqueIdempotencyKey('x','delivery'),opaqueIdempotencyKey('y','delivery'));
assert.equal(recordIdempotencyKey('x',' id '),'x:id');assert.equal(boundedRetryDelay(1,'3'),3000);assert.equal(boundedRetryDelay(0,'Thu, 01 Jan 1970 00:00:05 GMT',0),5000);
assert.throws(()=>assertNoConsequentialAction('tax_submission'));assert.doesNotThrow(()=>assertNoConsequentialAction('tax_submission','synthetic-supervisor'));
assert.equal(new ConnectorRegistry().list().length,0);assert.equal(INTEGRATION_CATALOG.length>=20,true);assert.equal(integrationProvider('quickbooks-online')?.readiness,'framework_only');
for(const id of ['gmail','google-drive','google-calendar','shopify','slack','microsoft-365','dropbox','quickbooks-online','dhl','fedex','ups'])assert.ok(integrationProvider(id),`Integration Center is missing ${id}.`);
assert.equal(IntegrationConnectRequestSchema.safeParse({reason:'customer approved access',scopes:['read']}).success,true);assert.equal(IntegrationConnectRequestSchema.safeParse({reason:'ok',extra:true}).success,false);
let calls=0;const result=await retryTransient(async()=>{calls++;if(calls<3)throw {status:503};return 'ok';},{maxAttempts:3,wait:async()=>{}});
assert.equal(result,'ok');assert.equal(calls,3);
assert.equal(OAuthTokensSchema.safeParse({accessToken:'synthetic',scopes:['read'],unexpected:'secret'}).success,false);
assert.equal(NormalizedExternalRecordSchema.safeParse({organizationId:'not-a-uuid',providerId:'p',externalId:'x',recordType:'invoice',sourceMetadata:{},payload:{}}).success,false);
let refreshCalls=0,persistCalls=0;
const adapter={refreshTokens:async()=>{refreshCalls++;await new Promise(resolve=>setTimeout(resolve,5));return {accessToken:'new-token',refreshToken:'new-refresh',expiresAt:new Date(Date.now()+3600000).toISOString(),scopes:['read']};}} as unknown as ConnectorAdapter;
const expired={accessToken:'old-token',refreshToken:'old-refresh',expiresAt:new Date(0).toISOString(),scopes:['read']};
const persist=async()=>{persistCalls++;};
const refreshed=await Promise.all([freshOAuthTokens({tenantConnectionKey:'org-a:conn-a',tokens:expired,adapter,persist}),freshOAuthTokens({tenantConnectionKey:'org-a:conn-a',tokens:expired,adapter,persist})]);
assert.equal(refreshed[0].accessToken,'new-token');assert.equal(refreshed[1].accessToken,'new-token');assert.equal(refreshCalls,1);assert.equal(persistCalls,1);
let aborted=false;await assert.rejects(()=>retryTransient(signal=>new Promise((_resolve,reject)=>{signal.addEventListener('abort',()=>{aborted=true;reject(new Error('aborted'));});}),{maxAttempts:1,timeoutMs:5}),/aborted/);assert.equal(aborted,true);

const gmailScopes=['openid','email','https://www.googleapis.com/auth/gmail.metadata'];
const gmailCalls:string[]=[];
const gmailFetcher:typeof fetch=async(input,init={})=>{
 const url=String(input);gmailCalls.push(url);
 if(url==='https://oauth2.googleapis.com/token'){
  const form=new URLSearchParams(String(init.body??''));
  if(form.get('grant_type')==='authorization_code')return new Response(JSON.stringify({access_token:'gmail-access',refresh_token:'gmail-refresh',expires_in:3600,scope:gmailScopes.join(' ')}),{status:200});
  if(form.get('grant_type')==='refresh_token')return new Response(JSON.stringify({access_token:'gmail-refreshed',expires_in:3600,scope:gmailScopes.join(' ')}),{status:200});
 }
 if(url==='https://oauth2.googleapis.com/revoke')return new Response('',{status:200});
 if(url==='https://openidconnect.googleapis.com/v1/userinfo')return new Response(JSON.stringify({sub:'synthetic-google-user',email:'synthetic@example.test',email_verified:true}),{status:200});
 if(url==='https://gmail.googleapis.com/gmail/v1/users/me/profile')return new Response(JSON.stringify({emailAddress:'synthetic@example.test',messagesTotal:12,threadsTotal:8,historyId:'42'}),{status:200});
 if(url==='https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=5&includeSpamTrash=false')return new Response(JSON.stringify({messages:[{id:'synthetic-message'}]}),{status:200});
 if(url.includes('/messages/synthetic-message?'))return new Response(JSON.stringify({id:'synthetic-message',internalDate:'0',payload:{headers:[{name:'From',value:'sender@example.test'},{name:'Subject',value:'Synthetic subject'},{name:'Date',value:'Tue, 01 Dec 2026 10:00:00 +0000'}]}}),{status:200});
 return new Response('{}',{status:404});
};
const gmail=new GoogleGmailAdapter(gmailFetcher,{GOOGLE_OAUTH_CLIENT_ID:'synthetic-client',GOOGLE_OAUTH_CLIENT_SECRET:'synthetic-secret',GOOGLE_OAUTH_PRODUCTION_APPROVED:'true',INTEGRATIONS_OAUTH_REDIRECT_URI:'https://app.example.test/api/v1/integrations/oauth/callback',EXPERTOS_APP_URL:'https://app.example.test',INTEGRATION_OAUTH_STATE_SECRET:'synthetic-oauth-state-secret-at-least-32',INTEGRATION_CREDENTIALS_KEY:Buffer.alloc(32,9).toString('base64')});
assert.equal(gmail.isConfigured(),true);
assert.equal(new GoogleGmailAdapter(gmailFetcher,{GOOGLE_OAUTH_CLIENT_ID:'synthetic-client',GOOGLE_OAUTH_CLIENT_SECRET:'synthetic-secret'}).isConfigured(),false);
const authUrl=new URL(gmail.buildAuthorizationUrl({state:'synthetic-state',redirectUri:'https://app.example.test/api/v1/integrations/oauth/callback/gmail',scopes:[...gmailScopes],codeVerifier:'synthetic-verifier',forceConsent:true}));
assert.equal(authUrl.origin,'https://accounts.google.com');assert.equal(authUrl.searchParams.get('access_type'),'offline');assert.equal(authUrl.searchParams.get('prompt'),'select_account consent');assert.equal(authUrl.searchParams.get('code_challenge_method'),'S256');
const gmailTokens=await gmail.exchangeCode({code:'synthetic-code',redirectUri:'https://app.example.test/api/v1/integrations/oauth/callback/gmail',requestedScopes:[...gmailScopes]});
assert.equal(gmailTokens.refreshToken,'gmail-refresh');assert.equal(gmailTokens.scopes.includes('https://www.googleapis.com/auth/gmail.metadata'),true);
const mailbox=await gmail.getAccount(gmailTokens);assert.equal(mailbox.email,'synthetic@example.test');
assert.equal((await gmail.getMailboxProfile(gmailTokens)).emailAddress,'synthetic@example.test');
const refreshedGmail=await gmail.refreshTokens({refreshToken:gmailTokens.refreshToken!,scopes:gmailTokens.scopes});
assert.equal(refreshedGmail.refreshToken,'gmail-refresh');
const headers=await gmail.getRecentMessageMetadata(refreshedGmail);
assert.deepEqual(headers.map(({from,subject})=>({from,subject})),[{from:'sender@example.test',subject:'Synthetic subject'}]);
assert.equal(JSON.stringify(headers).includes('body'),false);
assert.equal(gmailCalls.some(call=>call.includes('format=metadata')),true);assert.equal(gmailCalls.some(call=>call.includes('format=full')||call.includes('?q=')),false);
await gmail.revoke(refreshedGmail);
assert.equal(OAuthTokensSchema.safeParse({accessToken:'token',scopes:[],expiresAt:'2026-12-01T10:00:00+05:30'}).success,true);


function googleWorkspaceFetcher(scopes:string[]):typeof fetch{
 return async(input,init={})=>{
  const url=String(input);
  if(url==='https://oauth2.googleapis.com/token')return new Response(JSON.stringify({access_token:'workspace-access',refresh_token:'workspace-refresh',expires_in:3600,scope:scopes.join(' ')}),{status:200});
  if(url.startsWith('https://www.googleapis.com/drive/v3/files?'))return new Response(JSON.stringify({files:[{id:'synthetic-drive-file',name:'Synthetic invoice.pdf',mimeType:'application/pdf',modifiedTime:'2026-12-01T10:00:00Z',webViewLink:'https://drive.google.test/file'}]}),{status:200});
  if(url.startsWith('https://www.googleapis.com/calendar/v3/calendars/primary/events?'))return new Response(JSON.stringify({items:[{id:'synthetic-calendar-event',summary:'Synthetic review',start:{dateTime:'2026-12-03T10:00:00Z'},end:{dateTime:'2026-12-03T10:30:00Z'},status:'confirmed'}]}),{status:200});
  return gmailFetcher(input,init);
 };
}
const workspaceEnv={GOOGLE_OAUTH_CLIENT_ID:'synthetic-client',GOOGLE_OAUTH_CLIENT_SECRET:'synthetic-secret',GOOGLE_OAUTH_PRODUCTION_APPROVED:'true',INTEGRATIONS_OAUTH_REDIRECT_URI:'https://app.example.test/api/v1/integrations/oauth/callback',EXPERTOS_APP_URL:'https://app.example.test',INTEGRATION_OAUTH_STATE_SECRET:'synthetic-oauth-state-secret-at-least-32',INTEGRATION_CREDENTIALS_KEY:Buffer.alloc(32,9).toString('base64')};
const driveAdapter=new GoogleWorkspaceAdapter('google-drive',googleWorkspaceFetcher(['openid','email','https://www.googleapis.com/auth/drive.metadata.readonly']),workspaceEnv);
assert.equal(driveAdapter.isConfigured(),true);
const driveTokens=await driveAdapter.exchangeCode({code:'synthetic-drive-code',redirectUri:'https://app.example.test/api/v1/integrations/oauth/callback/google-drive',requestedScopes:[...driveAdapter.requiredScopes]});
assert.equal((await driveAdapter.getAccount(driveTokens)).email,'synthetic@example.test');
const driveAuth=new URL(driveAdapter.buildAuthorizationUrl({state:'synthetic',redirectUri:'https://app.example.test/api/v1/integrations/oauth/callback/google-drive',scopes:[...driveAdapter.requiredScopes]}));assert.equal(driveAuth.searchParams.get('prompt'),'select_account');
const driveResources=await driveAdapter.listResources(driveTokens);assert.equal(driveResources.length,1);assert.equal(driveResources[0].name,'Synthetic invoice.pdf');assert.equal('content' in driveResources[0],false);
const driveSync=await driveAdapter.sync({organizationId:'00000000-0000-4000-8000-000000000001',connectionId:'00000000-0000-4000-8000-000000000002',tokens:driveTokens});
assert.equal(driveSync.records[0].recordType,'drive_file_metadata');
const calendarAdapter=new GoogleWorkspaceAdapter('google-calendar',googleWorkspaceFetcher(['openid','email','https://www.googleapis.com/auth/calendar.events.readonly']),workspaceEnv);
const calendarTokens=await calendarAdapter.exchangeCode({code:'synthetic-calendar-code',redirectUri:'https://app.example.test/api/v1/integrations/oauth/callback/google-calendar',requestedScopes:[...calendarAdapter.requiredScopes]});
const events=await calendarAdapter.listResources(calendarTokens);assert.equal(events.length,1);assert.equal(events[0].summary,'Synthetic review');assert.equal('attendees' in events[0],false);
const calendarSync=await calendarAdapter.sync({organizationId:'00000000-0000-4000-8000-000000000001',connectionId:'00000000-0000-4000-8000-000000000003',tokens:calendarTokens});
assert.equal(calendarSync.records[0].recordType,'calendar_event');

const localDevEnv={NODE_ENV:'development',GOOGLE_OAUTH_CLIENT_ID:'synthetic-client',GOOGLE_OAUTH_CLIENT_SECRET:'synthetic-secret',GOOGLE_OAUTH_PRODUCTION_APPROVED:'false',INTEGRATIONS_OAUTH_REDIRECT_URI:'http://localhost:3000/api/v1/integrations/oauth/callback',EXPERTOS_APP_URL:'http://localhost:3000',INTEGRATION_OAUTH_STATE_SECRET:'synthetic-oauth-state-secret-at-least-32',INTEGRATION_CREDENTIALS_KEY:Buffer.alloc(32,9).toString('base64')};
assert.equal(new GoogleGmailAdapter(gmailFetcher,localDevEnv).isConfigured(),true);
assert.equal(new GoogleWorkspaceAdapter('google-drive',gmailFetcher,localDevEnv).isConfigured(),true);
assert.equal(new GoogleWorkspaceAdapter('google-calendar',gmailFetcher,localDevEnv).isConfigured(),true);
const localAuthUrl=new URL(new GoogleGmailAdapter(gmailFetcher,localDevEnv).buildAuthorizationUrl({state:'synthetic-local-state',redirectUri:'http://localhost:3000/api/v1/integrations/oauth/callback/gmail',scopes:[...gmailScopes],codeVerifier:'synthetic-verifier',forceConsent:true}));
assert.equal(localAuthUrl.searchParams.get('redirect_uri'),'http://localhost:3000/api/v1/integrations/oauth/callback/gmail');
assert.equal(new GoogleGmailAdapter(gmailFetcher,{...localDevEnv,NODE_ENV:'production'}).isConfigured(),false);
assert.throws(()=>new GoogleGmailAdapter(gmailFetcher,{...localDevEnv,NODE_ENV:'production'}).buildAuthorizationUrl({state:'s',redirectUri:'http://localhost:3000/api/v1/integrations/oauth/callback/gmail',scopes:[...gmailScopes]}));
assert.equal(new GoogleGmailAdapter(gmailFetcher,{...localDevEnv,INTEGRATIONS_OAUTH_REDIRECT_URI:'https://app.example.test/api/v1/integrations/oauth/callback',EXPERTOS_APP_URL:'https://app.example.test'}).isConfigured(),false);
assert.equal(new GoogleGmailAdapter(gmailFetcher,{...localDevEnv,EXPERTOS_APP_URL:'https://app.example.test'}).isConfigured(),false);

const previewUrl='https://ais-dev-demo-123.asia-east1.run.app';
const previewEnv={NODE_ENV:'development',APP_URL:previewUrl,GOOGLE_OAUTH_CLIENT_ID:'synthetic-client',GOOGLE_OAUTH_CLIENT_SECRET:'synthetic-secret',GOOGLE_OAUTH_PRODUCTION_APPROVED:'false',INTEGRATION_OAUTH_STATE_SECRET:'synthetic-oauth-state-secret-at-least-32',INTEGRATION_CREDENTIALS_KEY:Buffer.alloc(32,9).toString('base64')};
assert.equal(new GoogleGmailAdapter(gmailFetcher,previewEnv).isConfigured(),true);
assert.equal(new GoogleWorkspaceAdapter('google-drive',gmailFetcher,previewEnv).isConfigured(),true);
assert.equal(new GoogleWorkspaceAdapter('google-calendar',gmailFetcher,previewEnv).isConfigured(),true);
assert.equal(new GoogleGmailAdapter(gmailFetcher,{...previewEnv,EXPERTOS_APP_URL:'http://localhost:3000',INTEGRATIONS_OAUTH_REDIRECT_URI:'http://localhost:3000/api/v1/integrations/oauth/callback'}).isConfigured(),true);
assert.equal(new GoogleGmailAdapter(gmailFetcher,{...previewEnv,NODE_ENV:'production'}).isConfigured(),false);
assert.equal(new GoogleGmailAdapter(gmailFetcher,{...previewEnv,APP_URL:'https://public-custom-host.run.app'}).isConfigured(),false);

const canonicalGmailFetcher:typeof fetch=async(input,init={})=>{
 if(String(input)==='https://oauth2.googleapis.com/token'){
  return new Response(JSON.stringify({access_token:'canon-access',refresh_token:'canon-refresh',expires_in:3600,scope:'openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/gmail.metadata'}),{status:200});
 }
 return gmailFetcher(input,init);
};
const canonicalGmail=new GoogleGmailAdapter(canonicalGmailFetcher,previewEnv);
const canonicalTokens=await canonicalGmail.exchangeCode({code:'synthetic-code',redirectUri:`${previewUrl}/api/v1/integrations/oauth/callback/gmail`,requestedScopes:[...gmailScopes]});
assert.equal(canonicalTokens.scopes.includes('email'),true);
assert.equal(canonicalTokens.scopes.includes('https://www.googleapis.com/auth/gmail.metadata'),true);

const canonicalDrive=new GoogleWorkspaceAdapter('google-drive',googleWorkspaceFetcher(['openid','https://www.googleapis.com/auth/userinfo.email','https://www.googleapis.com/auth/drive.metadata.readonly']),previewEnv);
const canonicalDriveTokens=await canonicalDrive.exchangeCode({code:'synthetic-code',redirectUri:`${previewUrl}/api/v1/integrations/oauth/callback/google-drive`,requestedScopes:[...canonicalDrive.requiredScopes]});
assert.equal(canonicalDriveTokens.scopes.includes('email'),true);

const partialGmail=new GoogleGmailAdapter(async(input)=>{
 if(String(input)==='https://oauth2.googleapis.com/token'){
  return new Response(JSON.stringify({access_token:'partial-access',refresh_token:'partial-refresh',expires_in:3600,scope:'openid https://www.googleapis.com/auth/userinfo.email'}),{status:200});
 }
 return new Response('{}',{status:404});
},previewEnv);
await assert.rejects(()=>partialGmail.exchangeCode({code:'synthetic-code',redirectUri:`${previewUrl}/api/v1/integrations/oauth/callback/gmail`,requestedScopes:[...gmailScopes]}),/required Gmail permissions/);

const failedTokenGmail=new GoogleGmailAdapter(async(input)=>{
 if(String(input)==='https://oauth2.googleapis.com/token'){
  return new Response(JSON.stringify({error:'redirect_uri_mismatch',error_description:'Bad redirect URI'}),{status:400});
 }
 return new Response('{}',{status:404});
},previewEnv);
await assert.rejects(
 ()=>failedTokenGmail.exchangeCode({code:'synthetic-code',redirectUri:`${previewUrl}/api/v1/integrations/oauth/callback/gmail`,requestedScopes:[...gmailScopes]}),
 (err:unknown)=>typeof err==='object'&&err!==null&&(err as {oauthError?:string}).oauthError==='redirect_uri_mismatch'
);

console.log('Integration framework and Google Workspace synthetic tests passed.');
