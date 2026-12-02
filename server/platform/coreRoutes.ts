import crypto from 'node:crypto';
import express, { Router, type NextFunction, type Request, type Response } from 'express';
import { INDUSTRY_MODULES, enforceIndustryOutputBoundary, runIndustryRules, validateIndustryPayload, type IndustrySourceDocument } from '../../shared/industryDomains';
import type { IndustryId } from '../../shared/types';
import { toContractIndustry } from '../../shared/intelligenceContract';
import { FeedbackCreateSchema, FeedbackReviewSchema, PromptDraftSchema, EvaluationRequestSchema, calculateImprovementMetrics, compareEvaluationAccuracy } from '../../shared/continuousImprovement';
import { runSharedIntelligencePipeline } from '../intelligence/intelligenceEngine';
import {INTEGRATION_CATALOG,IntegrationConnectRequestSchema,integrationProvider} from '../../shared/integrations';
import {connectorRegistry,OAuthTokensSchema,freshOAuthTokens} from '../integrations/connectorFramework';
import {GoogleGmailAdapter} from '../integrations/googleGmailAdapter';
import {GoogleWorkspaceAdapter} from '../integrations/googleWorkspaceAdapter';
import {ShopifyAdapter,normalizeShopifyDomain} from '../integrations/shopifyAdapter';
import {decryptIntegrationSecret,encryptIntegrationSecret,signOAuthState,verifyOAuthState} from '../integrations/credentialVault';
import {verifyScanCallbackSignature} from '../integrations/signedScanCallback';

type JsonObject = Record<string, unknown>;
type PlatformUser = { id: string; email: string; fullName: string; title: string; createdAt: string };
type PlatformContext = { token: string; user: PlatformUser };
type Industry = 'trade' | 'claims' | 'medical' | 'finance';
type Role = 'admin' | 'supervisor' | 'specialist' | 'operator';

interface PlatformRequest extends Request { platform?: PlatformContext; rawBody?: Buffer }
class HttpError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

function env(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new HttpError(503, `Platform service is not configured (${name}).`);
  return value.replace(/\/$/, '');
}
function supabaseUrl(): string { return env('SUPABASE_URL'); }
function anonKey(): string { return env('SUPABASE_ANON_KEY'); }
function secret(name:string):string { const value=process.env[name]?.trim();if(!value)throw new HttpError(503,`Platform service is not configured (${name}).`);return value; }
function serviceRoleKey(): string { return secret('SUPABASE_SERVICE_ROLE_KEY'); }
function integrationOAuthRedirectUri(providerId:string):string{
 const configured=new URL(env('INTEGRATIONS_OAUTH_REDIRECT_URI'));
 const callback='/api/v1/integrations/oauth/callback',index=configured.pathname.lastIndexOf(callback);
 if(index<0)return configured.toString();
 const prefix=configured.pathname.slice(0,index+callback.length),suffix=configured.pathname.slice(prefix.length);
 const suffixProvider=suffix.length>1&&suffix[0]==='/'&&!suffix.slice(1).includes('/')&&/^[a-z0-9-]+$/.test(suffix.slice(1));
 if(!suffix||suffixProvider)configured.pathname=prefix+'/'+providerId;
 return configured.toString();
}
function scanWebhookSecret(): string { return secret('DOCUMENT_SCAN_WEBHOOK_SECRET'); }
function validateUploadSignature(mime:string,bytes:Buffer):void {
 const ascii=bytes.toString('latin1',0,Math.min(bytes.length,8));
 const valid=mime==='application/pdf'?ascii.startsWith('%PDF-'):
  mime==='image/png'?bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):
  mime==='image/jpeg'?bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff:
  mime==='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'?bytes[0]===0x50&&bytes[1]===0x4b&&bytes[2]===0x03&&bytes[3]===0x04:
  (mime==='text/plain'||mime==='text/csv')&&!bytes.includes(0)&&!bytes.toString('utf8').includes('\\ufffd');
 if(!valid)throw new HttpError(415,'The uploaded file content does not match its declared file type.');
}
function verifyScanSignature(req:Request):void {
 const timestamp=String(req.headers['x-scan-timestamp']??''),signature=String(req.headers['x-scan-signature']??'');
 const raw=(req as Request&{rawBody?:Buffer}).rawBody;
 if(!verifyScanCallbackSignature(scanWebhookSecret(),timestamp,raw,signature))throw new HttpError(401,'Invalid or expired scanner signature.');
}

function bodyObject(value: unknown): JsonObject {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new HttpError(400, 'A JSON object is required.');
  return value as JsonObject;
}
function text(value: unknown, label: string, min = 1, max = 500): string {
  if (typeof value !== 'string') throw new HttpError(400, `${label} must be text.`);
  const result = value.trim();
  if (result.length < min || result.length > max) throw new HttpError(400, `${label} must be between ${min} and ${max} characters.`);
  return result;
}
function maybeText(value: unknown, label: string, max = 500): string | undefined {
  if (value === undefined || value === null) return undefined;
  return text(value, label, 0, max);
}
function oneOf<T extends string>(value: unknown, label: string, choices: readonly T[]): T {
  if (typeof value !== 'string' || !choices.includes(value as T)) throw new HttpError(400, `${label} is invalid.`);
  return value as T;
}
function uuid(value: unknown, label: string): string {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new HttpError(400, `${label} must be a valid ID.`);
  }
  return value;
}
function email(value: unknown): string {
  const result = text(value, 'Email', 3, 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result)) throw new HttpError(400, 'Email address is invalid.');
  return result;
}
function industries(value: unknown): Industry[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 4) throw new HttpError(400, 'Choose one or more enabled industries.');
  return [...new Set(value.map(v => oneOf(v, 'Industry', ['trade','claims','medical','finance'] as const)))];
}
function tokenFrom(req: Request): string {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) throw new HttpError(401, 'Sign in is required.');
  return header.slice(7).trim();
}
function current(req: Request): PlatformContext {
  const ctx = (req as PlatformRequest).platform;
  if (!ctx) throw new HttpError(401, 'Sign in is required.');
  return ctx;
}
function asyncHandler(fn: (req: Request, res: Response) => Promise<void>) {
  return (req: Request, res: Response, next: NextFunction) => {
    void fn(req, res).catch(next);
  };
}

async function supabase(path: string, token: string, init: RequestInit = {}): Promise<unknown> {
  const headers = new Headers(init.headers);
  headers.set('apikey', anonKey());
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  let response: globalThis.Response;
  try {
    response = await fetch(`${supabaseUrl()}${path}`, { ...init, headers, signal: AbortSignal.timeout(15000) });
  } catch {
    throw new HttpError(503, 'Identity or data service is temporarily unavailable.');
  }
  const raw = await response.text();
  let data: unknown = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { data = null; }
  if (!response.ok) {
    const status = response.status === 401 ? 401 : response.status === 403 ? 403 : response.status >= 500 ? 503 : 400;
    const message = status >= 500 ? 'Identity or data service is temporarily unavailable.' : 'The request was rejected by the identity or data service.';
    throw new HttpError(status, message);
  }
  return data;
}

async function serviceRest(path:string,body?:unknown,method='GET',prefer?:string):Promise<unknown>{
 const serviceKey=env('SUPABASE_SERVICE_ROLE_KEY'),headers=new Headers({apikey:serviceKey,Authorization:'Bearer '+serviceKey});
 if(prefer)headers.set('Prefer',prefer);if(body!==undefined)headers.set('Content-Type','application/json');
 const response=await fetch(supabaseUrl()+path,{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(15000)});
 const raw=await response.text();let data:unknown=null;try{data=raw?JSON.parse(raw):null;}catch{data=null;}
 if(!response.ok)throw new HttpError(response.status>=500?503:400,'Secure integration storage request failed.');
 return data;
}
async function rest(path: string, ctx: PlatformContext, method = 'GET', body?: unknown, prefer?: string): Promise<unknown> {
  const headers = new Headers();
  if (prefer) headers.set('Prefer', prefer);
  return supabase(`/rest/v1/${path}`, ctx.token, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
async function rpc(name: string, ctx: PlatformContext, body: JsonObject): Promise<unknown> {
  return supabase(`/rest/v1/rpc/${name}`, ctx.token, { method: 'POST', body: JSON.stringify(body) });
}
function orgId(req: Request): string { return uuid(req.params.orgId, 'Organization ID'); }

async function loadMembership(ctx: PlatformContext, id: string): Promise<Role> {
  const rows = await rest(
    `organization_memberships?select=role&organization_id=eq.${id}&user_id=eq.${ctx.user.id}&status=eq.active&limit=1`,
    ctx,
  );
  if (!Array.isArray(rows) || !rows.length) throw new HttpError(403, 'You do not have access to this organization.');
  return oneOf((rows[0] as JsonObject).role, 'Role', ['admin','supervisor','specialist','operator'] as const);
}
async function requireRole(ctx: PlatformContext, id: string, allowed: readonly Role[]): Promise<void> {
  const role = await loadMembership(ctx, id);
  if (!allowed.includes(role)) throw new HttpError(403, 'Your role cannot perform this action.');
}
async function requireOrganizationMember(ctx: PlatformContext, org: string, userId: string): Promise<void> {
  const rows = await rest(`organization_memberships?select=id&organization_id=eq.${org}&user_id=eq.${userId}&status=eq.active&limit=1`, ctx);
  if (!Array.isArray(rows) || !rows.length) throw new HttpError(400, 'The selected user is not an active member of this organization.');
}
async function organization(ctx: PlatformContext, id: string): Promise<JsonObject> {
  const rows = await rest(`organizations?select=*&id=eq.${id}&limit=1`, ctx);
  if (!Array.isArray(rows) || !rows.length) throw new HttpError(404, 'Organization not found.');
  return rows[0] as JsonObject;
}
async function ensureProfile(token:string,user:{id:string,email:string,fullName:string}):Promise<PlatformUser>{
  const rows=await supabase(`/rest/v1/profiles?select=id,email,full_name,title,created_at&id=eq.${user.id}&limit=1`,token);
  if(Array.isArray(rows)&&rows.length){
    const row=rows[0] as JsonObject;
    return {id:user.id,email:String(row.email),fullName:String(row.full_name??''),title:String(row.title??''),createdAt:String(row.created_at)};
  }
  await supabase('/rest/v1/profiles',token,{method:'POST',body:JSON.stringify({id:user.id,email:user.email,full_name:user.fullName,title:''}),headers:{Prefer:'return=minimal'}});
  return {id:user.id,email:user.email,fullName:user.fullName,title:'',createdAt:new Date().toISOString()};
}
async function sessionOrganizations(ctx:PlatformContext):Promise<Array<{organization:JsonObject;role:unknown}>>{
  const rows=await rest(`organization_memberships?select=organization_id,role&user_id=eq.${ctx.user.id}&status=eq.active`,ctx);
  return Array.isArray(rows)?await Promise.all(rows.map(async item=>{
    const membership=item as JsonObject;
    return {organization:await organization(ctx,String(membership.organization_id)),role:membership.role};
  })):[];
}
async function loadSupabaseContext(token:string):Promise<PlatformContext>{
  const user=bodyObject(await supabase('/auth/v1/user',token));
  const id=uuid(user.id,'User ID');const userEmail=email(user.email);
  const metadata=user.user_metadata&&typeof user.user_metadata==='object'?user.user_metadata as JsonObject:{};
  const fullName=typeof metadata.full_name==='string'?metadata.full_name.slice(0,160):'';
  return {token,user:await ensureProfile(token,{id,email:userEmail,fullName})};
}
const googleGmailAdapter=new GoogleGmailAdapter();
connectorRegistry.register(googleGmailAdapter);
const googleDriveAdapter=new GoogleWorkspaceAdapter('google-drive');connectorRegistry.register(googleDriveAdapter);
const googleCalendarAdapter=new GoogleWorkspaceAdapter('google-calendar');connectorRegistry.register(googleCalendarAdapter);
const shopifyAdapter=new ShopifyAdapter();connectorRegistry.register(shopifyAdapter);
const router = Router();

const authRequired = asyncHandler(async (req, _res) => {
  const token = tokenFrom(req);
  const user = bodyObject(await supabase('/auth/v1/user', token));
  const id = uuid(user.id, 'User ID');
  const userEmail = email(user.email);
  const metadata = user.user_metadata && typeof user.user_metadata === 'object' ? user.user_metadata as JsonObject : {};
  const fullName = typeof metadata.full_name === 'string' ? metadata.full_name.slice(0,160) : '';
  const profile = await ensureProfile(token, {id,email:userEmail,fullName});
  (req as PlatformRequest).platform = { token, user: profile };
});

function handle(fn: (req: Request, res: Response, ctx: PlatformContext) => Promise<void>) {
  return asyncHandler(async (req, res) => fn(req, res, current(req)));
}

router.post(['/auth/signup','/auth/register'], asyncHandler(async (req, res) => {
  const b = bodyObject(req.body);
  const fullName = text(b.fullName, 'Full name', 2, 160);
  const userEmail = email(b.email);
  const password = text(b.password, 'Password', 12, 256);
  const result = bodyObject(await supabase('/auth/v1/signup', '', {
    method: 'POST', body: JSON.stringify({ email: userEmail, password, data: { full_name: fullName } }),
  }));
  if (!result.access_token) {
    res.status(202).json({ verificationRequired: true });
    return;
  }
  const ctx=await loadSupabaseContext(String(result.access_token));
  res.status(201).json({ token:ctx.token, accessToken:ctx.token, refreshToken:result.refresh_token, user:ctx.user, organizations:[] });
}));
router.post('/auth/login', asyncHandler(async (req, res) => {
  const b = bodyObject(req.body);
  const userEmail = email(b.email);
  const password = text(b.password, 'Password', 1, 256);
  const session = bodyObject(await supabase('/auth/v1/token?grant_type=password', '', {
    method: 'POST', body: JSON.stringify({ email: userEmail, password }),
  }));
  const ctx=await loadSupabaseContext(String(session.access_token??''));
  res.json({ token:ctx.token, accessToken:ctx.token, refreshToken:session.refresh_token, user:ctx.user, organizations:await sessionOrganizations(ctx) });
}));

router.get(['/me','/auth/me'], authRequired, handle(async (_req, res, ctx) => {
  const rows = await rest(`profiles?select=id,email,full_name,title,created_at&id=eq.${ctx.user.id}&limit=1`, ctx);
  const memberships = await rest(`organization_memberships?select=organization_id,role&user_id=eq.${ctx.user.id}&status=eq.active`, ctx);
  const orgs = Array.isArray(memberships) ? await Promise.all(memberships.map(async item => {
    const m = item as JsonObject;
    return { organization: await organization(ctx, String(m.organization_id)), role: m.role };
  })) : [];
  res.json({ user:ctx.user, profile: Array.isArray(rows) ? rows[0] ?? null : null, organizations: orgs });
}));
router.patch('/me', authRequired, handle(async (req, res, ctx) => {
  const b = bodyObject(req.body);
  const patch: JsonObject = {};
  if (b.fullName !== undefined) patch.full_name = text(b.fullName, 'Full name', 2, 160);
  if (b.title !== undefined) patch.title = text(b.title, 'Title', 0, 120);
  if (!Object.keys(patch).length) throw new HttpError(400, 'Provide a profile field to update.');
  const rows = await rest(`profiles?id=eq.${ctx.user.id}&select=id,email,full_name,title,created_at`, ctx, 'PATCH', patch, 'return=representation');
  res.json({ profile: Array.isArray(rows) ? rows[0] : null });
}));

router.get('/organizations', authRequired, handle(async (_req, res, ctx) => {
  const rows = await rest(`organization_memberships?select=organization_id,role&user_id=eq.${ctx.user.id}&status=eq.active`, ctx);
  const orgs = Array.isArray(rows) ? await Promise.all(rows.map(async item => {
    const m = item as JsonObject;
    return { organization: await organization(ctx, String(m.organization_id)), role: m.role };
  })) : [];
  res.json({ organizations: orgs });
}));
router.post('/organizations', authRequired, handle(async (req, res, ctx) => {
  const b = bodyObject(req.body);
  const name = text(b.name, 'Organization name', 2, 160);
  const country = text(b.legalCountry, 'Legal country', 2, 80);
  const primary = oneOf(b.primaryIndustry, 'Primary industry', ['trade','claims','medical','finance'] as const);
  const enabled = industries(b.enabledIndustries);
  if (!enabled.includes(primary)) throw new HttpError(400, 'Primary industry must be enabled.');
  const id = uuid(await rpc('create_organization', ctx, {
    org_name: name, org_country: country, org_primary_industry: primary, org_enabled_industries: enabled,
  }), 'Organization ID');
  res.status(201).json({ organization: await organization(ctx, id), role: 'admin' });
}));
router.get('/organizations/:orgId', authRequired, handle(async (req, res, ctx) => {
  const id = orgId(req); await loadMembership(ctx, id);
  res.json({ organization: await organization(ctx, id) });
}));
router.get('/organizations/:orgId/workspaces', authRequired, handle(async (req, res, ctx) => {
  const id = orgId(req); await loadMembership(ctx, id);
  const o = await organization(ctx, id);
  const enabled = Array.isArray(o.enabled_industries) ? o.enabled_industries : [];
  res.json({ workspaces: enabled.map(industry => ({ industry, enabled: true, href: `/workspace/${industry}` })) });
}));
router.get('/organizations/:orgId/integrations',authRequired,handle(async(req,res,ctx)=>{
 const org=orgId(req),role=await loadMembership(ctx,org);
 const [connections,syncRuns,activity]=await Promise.all([
  rest('integration_connections?select=id,provider_id,status,granted_scopes,connected_by,connected_at,last_sync_at,last_successful_sync_at,last_error_code,last_error_at,external_account_ref&organization_id=eq.'+org+'&order=updated_at.desc&limit=100',ctx),
  rest('integration_sync_runs?select=id,provider_id,status,started_at,finished_at,records_seen,records_created,records_updated,records_skipped,error_code&organization_id=eq.'+org+'&order=started_at.desc&limit=100',ctx),
  (role==='admin'||role==='supervisor'?rest('integration_activity_logs?select=id,provider_id,action,outcome,summary,metadata,created_at&organization_id=eq.'+org+'&order=created_at.desc&limit=50',ctx):Promise.resolve([]))
 ]);
 const byProvider=new Map<string,JsonObject>();if(Array.isArray(connections))for(const row of connections as JsonObject[])byProvider.set(String(row.provider_id),row);
 const latestSync=new Map<string,JsonObject>();if(Array.isArray(syncRuns))for(const row of syncRuns as JsonObject[])if(!latestSync.has(String(row.provider_id)))latestSync.set(String(row.provider_id),row);
 const integrations=INTEGRATION_CATALOG.map(provider=>{const connection=byProvider.get(provider.id),sync=latestSync.get(provider.id),adapter=connectorRegistry.get(provider.id);return {...provider,state:connection?.status??'not_connected',connectionId:connection?.id??null,grantedScopes:connection?.granted_scopes??[],connectedAt:connection?.connected_at??null,lastSyncAt:connection?.last_sync_at??null,lastSuccessfulSyncAt:connection?.last_successful_sync_at??null,lastErrorCode:connection?.last_error_code??null,lastErrorAt:connection?.last_error_at??null,lastSync:sync??null,externalAccountRef:connection?.external_account_ref??null,adapterEnabled:Boolean(adapter),adapterConfigured:adapter?.isConfigured?adapter.isConfigured():Boolean(adapter),accountVerificationEnabled:Boolean(adapter?.getAccount),resourcePreviewEnabled:Boolean(adapter?.listResources),connectedByMe:connection?.connected_by===ctx.user.id};});
 res.json({integrations,connections:Array.isArray(connections)?connections:[],activity:Array.isArray(activity)?activity:[]});
}));
router.post('/organizations/:orgId/integrations/:providerId/connect',authRequired,handle(async(req,res,ctx)=>{
 const org=orgId(req);await requireRole(ctx,org,['admin']);
 const providerId=text(req.params.providerId,'Provider ID',2,80),provider=integrationProvider(providerId);if(!provider)throw new HttpError(404,'Integration provider not found.');
 const parsed=IntegrationConnectRequestSchema.safeParse(req.body);if(!parsed.success)throw new HttpError(400,'Provide a valid access reason and requested scopes.');
 const adapter=connectorRegistry.get(providerId);if(!adapter)throw new HttpError(503,'This provider is listed, but its provider adapter is not installed.');
 if(adapter.isConfigured&&!adapter.isConfigured())throw new HttpError(503,providerId==='shopify'?'Shopify setup is incomplete. Configure SHOPIFY_CLIENT_ID, SHOPIFY_CLIENT_SECRET, INTEGRATIONS_OAUTH_REDIRECT_URI, EXPERTOS_APP_URL, INTEGRATION_OAUTH_STATE_SECRET, and INTEGRATION_CREDENTIALS_KEY on the server.':'This provider needs server OAuth credentials before it can be connected.');
 let providerData:Record<string,string>={};try{providerData=adapter.validateConnectionInput?.(parsed.data)??{};}catch(error){throw new HttpError(400,error instanceof Error?error.message:'Provider connection details are invalid.');}
 const redirectUri=integrationOAuthRedirectUri(providerId),stateSecret=env('INTEGRATION_OAUTH_STATE_SECRET');
 const scopes=parsed.data.scopes.length?parsed.data.scopes:[...adapter.requiredScopes];
 if(scopes.some(scope=>!adapter.allowedScopes.includes(scope))||adapter.requiredScopes.some(scope=>!scopes.includes(scope)))throw new HttpError(400,'Requested permissions exceed or omit the provider adapter scope policy.');
 let forceConsent=false;
 if(adapter.requiresRefreshToken){
  const existing=await serviceRest('/rest/v1/integration_connections?select=id&organization_id=eq.'+org+'&provider_id=eq.'+providerId+'&limit=1');
  if(Array.isArray(existing)&&existing.length){const row=existing[0] as JsonObject,stored=await serviceRest('/rest/v1/integration_credentials?select=encrypted_refresh_token&organization_id=eq.'+org+'&connection_id=eq.'+row.id+'&limit=1');forceConsent=!Array.isArray(stored)||!stored.length||!(stored[0] as JsonObject).encrypted_refresh_token;}
  else forceConsent=true;
 }
 const nonce=crypto.randomUUID(),expiresAt=Math.floor(Date.now()/1000)+300,codeVerifier=adapter.supportsPkce?crypto.randomBytes(32).toString('base64url'):undefined;
 const payload=JSON.stringify({orgId:org,userId:ctx.user.id,providerId,scopes,redirectUri,nonce,codeVerifier,providerData,exp:expiresAt});
 const state=signOAuthState(payload,stateSecret),authorizationUrl=adapter.buildAuthorizationUrl({state,redirectUri,scopes,codeVerifier,forceConsent,providerData});
 await serviceRest('/rest/v1/integration_oauth_states',{nonce,organization_id:org,user_id:ctx.user.id,provider_id:providerId,expires_at:new Date(expiresAt*1000).toISOString()},'POST','return=minimal');
 await serviceRest('/rest/v1/integration_activity_logs',{organization_id:org,provider_id:providerId,actor_user_id:ctx.user.id,action:'authorization_started',outcome:'success',summary:'Administrator started provider authorization.',metadata:{requested_scopes:scopes}},'POST','return=minimal');
 res.json({authorizationUrl,status:'authorization_required',providerId,requestedScopes:scopes});
}));
function sendOAuthPopup(res:Response,providerValue:string,success:boolean,errorMessage?:string):void{
 const appOrigin=new URL(env('EXPERTOS_APP_URL')).origin,providerId=/^[a-z0-9-]{1,80}$/.test(providerValue)?providerValue:'unknown',nonce=crypto.randomBytes(16).toString('hex');
 const message=JSON.stringify({type:'expertos.integration.oauth.complete',providerId,success,error:success?undefined:(errorMessage??'Provider authorization was not completed. Check provider setup and requested permissions.')});
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Content-Security-Policy',"default-src 'none'; base-uri 'none'; frame-ancestors 'none'; script-src 'nonce-"+nonce+"'");
 res.status(200).type('html').send('<!doctype html><html><head><meta charset="utf-8"><title>EXPERTOS connection</title></head><body><p>Returning to EXPERTOS…</p><script nonce="'+nonce+'">if(window.opener){window.opener.postMessage('+message+','+JSON.stringify(appOrigin)+');window.close();}</script></body></html>');
}
router.get('/organizations/:orgId/integrations/:providerId/account',authRequired,handle(async(req,res,ctx)=>{
 const org=orgId(req);await loadMembership(ctx,org);const providerId=text(req.params.providerId,'Provider ID',2,80),provider=integrationProvider(providerId);if(!provider)throw new HttpError(404,'Integration provider not found.');
 const adapter=connectorRegistry.get(providerId);if(!adapter?.getAccount)throw new HttpError(501,'Account verification is not available for this provider.');
 const rows=await rest('integration_connections?select=id,status,connected_by,granted_scopes,external_account_ref&organization_id=eq.'+org+'&provider_id=eq.'+providerId+'&limit=1',ctx);
 if(!Array.isArray(rows)||!rows.length||(rows[0] as JsonObject).status!=='connected')throw new HttpError(404,'This provider is not connected to the organization.');
 const connectionOwner=(rows[0] as JsonObject).connected_by;if(connectionOwner!==ctx.user.id)throw new HttpError(403,'Only the user who authorized this account may verify it.');
 const connection=rows[0] as JsonObject,credentials=await serviceRest('/rest/v1/integration_credentials?select=encrypted_access_token,encrypted_refresh_token,token_expires_at&organization_id=eq.'+org+'&connection_id=eq.'+connection.id+'&limit=1');
 if(!Array.isArray(credentials)||!credentials.length)throw new HttpError(503,'Encrypted provider credentials are unavailable.');
 const record=credentials[0] as JsonObject,key=env('INTEGRATION_CREDENTIALS_KEY');
 const tokens=OAuthTokensSchema.parse({accessToken:decryptIntegrationSecret(JSON.parse(String(record.encrypted_access_token)),key),refreshToken:record.encrypted_refresh_token?decryptIntegrationSecret(JSON.parse(String(record.encrypted_refresh_token)),key):undefined,expiresAt:record.token_expires_at??undefined,scopes:connection.granted_scopes??[]});
 const providerData=providerId==='shopify'?{shop:normalizeShopifyDomain(String(connection.external_account_ref??''))}:undefined;
 const fresh=await freshOAuthTokens({tenantConnectionKey:org+':'+String(connection.id),tokens,adapter,providerData,persist:async next=>{
  await serviceRest('/rest/v1/integration_credentials?organization_id=eq.'+org+'&connection_id=eq.'+connection.id,{encrypted_access_token:JSON.stringify(encryptIntegrationSecret(next.accessToken,key)),encrypted_refresh_token:next.refreshToken?JSON.stringify(encryptIntegrationSecret(next.refreshToken,key)):null,token_expires_at:next.expiresAt??null,rotated_at:new Date().toISOString()},'PATCH','return=minimal');
 }});
 try{const account=await adapter.getAccount(fresh,providerData);res.json({status:'connected',account:{email:account.email??connection.external_account_ref??null}});}
 catch(error){const status=typeof error==='object'&&error!==null&&'status'in error?Number((error as {status:unknown}).status):0;if(status===401||status===403){await serviceRest('/rest/v1/integration_connections?organization_id=eq.'+org+'&id=eq.'+connection.id,{status:status===401?'reauthorization_required':'degraded',last_error_code:status===401?'provider_unauthorized':'provider_scope_denied',last_error_at:new Date().toISOString()},'PATCH','return=minimal');throw new HttpError(status===401?409:403,providerId==='shopify'?(status===401?'Shopify authorization has expired or was revoked. Reconnect this store.':'Shopify denied account verification. Review granted scopes and customer-data approval.'):'Provider authorization or permissions need attention.');}throw error;}
}));
router.get('/organizations/:orgId/integrations/gmail/messages',authRequired,handle(async(req,res,ctx)=>{
 const org=orgId(req);await loadMembership(ctx,org);
 const rows=await rest('integration_connections?select=id,status,connected_by,granted_scopes&organization_id=eq.'+org+'&provider_id=eq.gmail&limit=1',ctx);
 if(!Array.isArray(rows)||!rows.length||(rows[0] as JsonObject).status!=='connected')throw new HttpError(404,'Gmail is not connected to this organization.');
 const connection=rows[0] as JsonObject;if(connection.connected_by!==ctx.user.id)throw new HttpError(403,'Only the user who authorized Gmail may preview its messages.');
 const credentials=await serviceRest('/rest/v1/integration_credentials?select=encrypted_access_token,encrypted_refresh_token,token_expires_at&organization_id=eq.'+org+'&connection_id=eq.'+connection.id+'&limit=1');
 if(!Array.isArray(credentials)||!credentials.length)throw new HttpError(503,'Encrypted Gmail credentials are unavailable.');
 const stored=credentials[0] as JsonObject,key=env('INTEGRATION_CREDENTIALS_KEY');
 const tokens=OAuthTokensSchema.parse({accessToken:decryptIntegrationSecret(JSON.parse(String(stored.encrypted_access_token)),key),refreshToken:stored.encrypted_refresh_token?decryptIntegrationSecret(JSON.parse(String(stored.encrypted_refresh_token)),key):undefined,expiresAt:stored.token_expires_at??undefined,scopes:connection.granted_scopes??[]});
 const fresh=await freshOAuthTokens({tenantConnectionKey:org+':'+String(connection.id),tokens,adapter:googleGmailAdapter,persist:async next=>{
  await serviceRest('/rest/v1/integration_credentials?organization_id=eq.'+org+'&connection_id=eq.'+connection.id,{encrypted_access_token:JSON.stringify(encryptIntegrationSecret(next.accessToken,key)),encrypted_refresh_token:next.refreshToken?JSON.stringify(encryptIntegrationSecret(next.refreshToken,key)):null,token_expires_at:next.expiresAt??null,rotated_at:new Date().toISOString()},'PATCH','return=minimal');
 }});
 const messages=await googleGmailAdapter.getRecentMessageMetadata(fresh);
 res.json({messages,contentIncluded:false,storedInExpertos:false});
}));
router.get('/organizations/:orgId/integrations/:providerId/resources',authRequired,handle(async(req,res,ctx)=>{
 const org=orgId(req);await loadMembership(ctx,org);const providerId=text(req.params.providerId,'Provider ID',2,80),adapter=connectorRegistry.get(providerId);
 if(!adapter?.listResources)throw new HttpError(501,'Read-only resource preview is not enabled for this provider.');
 const rows=await rest('integration_connections?select=id,status,connected_by,granted_scopes,external_account_ref&organization_id=eq.'+org+'&provider_id=eq.'+providerId+'&limit=1',ctx);
 if(!Array.isArray(rows)||!rows.length||(rows[0] as JsonObject).status!=='connected')throw new HttpError(404,'This provider is not connected to the organization.');
 const connection=rows[0] as JsonObject;if(connection.connected_by!==ctx.user.id)throw new HttpError(403,'Only the user who authorized this provider may preview its resources.');
 const credentials=await serviceRest('/rest/v1/integration_credentials?select=encrypted_access_token,encrypted_refresh_token,token_expires_at&organization_id=eq.'+org+'&connection_id=eq.'+connection.id+'&limit=1');
 if(!Array.isArray(credentials)||!credentials.length)throw new HttpError(503,'Encrypted provider credentials are unavailable.');
 const stored=credentials[0] as JsonObject,key=env('INTEGRATION_CREDENTIALS_KEY');
 const tokens=OAuthTokensSchema.parse({accessToken:decryptIntegrationSecret(JSON.parse(String(stored.encrypted_access_token)),key),refreshToken:stored.encrypted_refresh_token?decryptIntegrationSecret(JSON.parse(String(stored.encrypted_refresh_token)),key):undefined,expiresAt:stored.token_expires_at??undefined,scopes:connection.granted_scopes??[]});
 const providerData=providerId==='shopify'?{shop:normalizeShopifyDomain(String(connection.external_account_ref??''))}:undefined;
 try{
  const fresh=await freshOAuthTokens({tenantConnectionKey:org+':'+String(connection.id),tokens,adapter,providerData,persist:async next=>{
   await serviceRest('/rest/v1/integration_credentials?organization_id=eq.'+org+'&connection_id=eq.'+connection.id,{encrypted_access_token:JSON.stringify(encryptIntegrationSecret(next.accessToken,key)),encrypted_refresh_token:next.refreshToken?JSON.stringify(encryptIntegrationSecret(next.refreshToken,key)):null,token_expires_at:next.expiresAt??null,rotated_at:new Date().toISOString()},'PATCH','return=minimal');
  }});
  const resources=await adapter.listResources(fresh,providerData);
  res.json({resources,contentIncluded:false,storedInExpertos:false});
 }catch(error){
  const status=typeof error==='object'&&error!==null&&'status'in error?Number((error as {status:unknown}).status):0;
  if(status===401||status===403){const nextStatus=status===401?'reauthorization_required':'degraded',errorCode=status===401?'provider_unauthorized':'provider_scope_denied';await serviceRest('/rest/v1/integration_connections?organization_id=eq.'+org+'&id=eq.'+connection.id,{status:nextStatus,last_error_code:errorCode,last_error_at:new Date().toISOString()},'PATCH','return=minimal');throw new HttpError(status===401?409:403,providerId==='shopify'?(status===401?'Shopify authorization expired or was revoked. Reconnect this store.':'Shopify denied access. Review approved app scopes and customer-data permissions.'):'Provider authorization or permissions need attention.');}
  throw error;
 }
}));
router.get('/integrations/oauth/callback/:providerId',(req,res)=>{
 const rawProvider=String(req.params.providerId??'unknown');
 void (async()=>{
  try{
   const providerId=text(rawProvider,'Provider ID',2,80),stateToken=typeof req.query.state==='string'?req.query.state:'',code=typeof req.query.code==='string'?req.query.code:'';
   const payloadText=verifyOAuthState(stateToken,env('INTEGRATION_OAUTH_STATE_SECRET'));if(!payloadText)throw new HttpError(400,'Invalid OAuth state.');
   let payload:JsonObject;try{payload=bodyObject(JSON.parse(payloadText));}catch{throw new HttpError(400,'Malformed OAuth state.');}
   const org=uuid(payload.orgId,'Organization ID'),userId=uuid(payload.userId,'User ID'),nonce=uuid(payload.nonce,'OAuth nonce');
   if(payload.providerId!==providerId||typeof payload.redirectUri!=='string'||!Array.isArray(payload.scopes))throw new HttpError(400,'OAuth callback mismatch.');
   if(typeof req.query.error==='string'||!code)throw new HttpError(400,'Authorization was cancelled.');
   const adapter=connectorRegistry.get(providerId);if(!adapter)throw new HttpError(503,'Provider adapter is not enabled.');
   if(adapter.isConfigured&&!adapter.isConfigured())throw new HttpError(503,'Provider credentials are not configured.');
   const providerData=payload.providerData&&typeof payload.providerData==='object'?payload.providerData as Record<string,string>:{};
   adapter.verifyCallback?.({query:req.query as Record<string,string|string[]|undefined>,providerData});
   const consumed=await serviceRest('/rest/v1/integration_oauth_states?nonce=eq.'+nonce+'&organization_id=eq.'+org+'&user_id=eq.'+userId+'&provider_id=eq.'+providerId+'&consumed_at=is.null&expires_at=gt.'+encodeURIComponent(new Date().toISOString()),{consumed_at:new Date().toISOString()},'PATCH','return=representation');
   if(!Array.isArray(consumed)||!consumed.length)throw new HttpError(409,'OAuth state was already used or expired.');
   const membership=await serviceRest('/rest/v1/organization_memberships?select=id&organization_id=eq.'+org+'&user_id=eq.'+userId+'&status=eq.active&limit=1');
   if(!Array.isArray(membership)||!membership.length)throw new HttpError(403,'Authorizing user no longer has organization access.');
   if(providerId==='shopify'){const shop=normalizeShopifyDomain(String(providerData.shop??''));const existingShopConnections=await serviceRest('/rest/v1/integration_connections?select=organization_id&provider_id=eq.shopify&external_account_ref=eq.'+encodeURIComponent(shop)+'&status=in.(connected,degraded,reauthorization_required)');if(Array.isArray(existingShopConnections)&&existingShopConnections.some(row=>String((row as JsonObject).organization_id)!==org))throw new HttpError(409,'This Shopify store is already connected to another EXPERTOS organization. Disconnect it there before connecting it here.');}
   const requested=payload.scopes as string[],exchanged=OAuthTokensSchema.parse(await adapter.exchangeCode({code,redirectUri:String(payload.redirectUri),codeVerifier:typeof payload.codeVerifier==='string'?payload.codeVerifier:undefined,requestedScopes:requested,providerData}));
   const priorConnections=await serviceRest('/rest/v1/integration_connections?select=id&organization_id=eq.'+org+'&provider_id=eq.'+providerId+'&limit=1');
   let priorRefresh:string|undefined;
   if(Array.isArray(priorConnections)&&priorConnections.length){
    const prior=priorConnections[0] as JsonObject,priorCredentials=await serviceRest('/rest/v1/integration_credentials?select=encrypted_refresh_token&organization_id=eq.'+org+'&connection_id=eq.'+prior.id+'&limit=1');
    if(Array.isArray(priorCredentials)&&priorCredentials.length){const value=(priorCredentials[0] as JsonObject).encrypted_refresh_token;if(typeof value==='string'&&value)priorRefresh=decryptIntegrationSecret(JSON.parse(value),env('INTEGRATION_CREDENTIALS_KEY'));}
   }
   const tokens=OAuthTokensSchema.parse({...exchanged,refreshToken:exchanged.refreshToken??priorRefresh});
   if(adapter.requiresRefreshToken&&!tokens.refreshToken)throw new HttpError(502,'The provider did not return the required offline refresh token. Start authorization again.');
   if([...adapter.requiredScopes,...requested].some(scope=>!tokens.scopes.includes(scope)))throw new HttpError(502,'The provider did not grant all requested permissions. Review the app scope configuration and authorize again.');
   const account=adapter.getAccount?await adapter.getAccount(tokens,providerData):undefined;
   const key=env('INTEGRATION_CREDENTIALS_KEY'),connectionRows=await serviceRest('/rest/v1/integration_connections?on_conflict=organization_id,provider_id',{organization_id:org,provider_id:providerId,status:'connected',granted_scopes:tokens.scopes,connected_by:userId,connected_at:new Date().toISOString(),external_account_ref:account?.email??account?.accountId??null,last_error_code:null},'POST','resolution=merge-duplicates,return=representation');
   if(!Array.isArray(connectionRows)||!connectionRows.length)throw new HttpError(503,'Integration connection could not be saved.');
   const connectionId=String((connectionRows[0] as JsonObject).id);
   await serviceRest('/rest/v1/integration_credentials?on_conflict=organization_id,connection_id',{organization_id:org,connection_id:connectionId,provider_id:providerId,envelope_version:1,key_id:'primary',encrypted_access_token:JSON.stringify(encryptIntegrationSecret(tokens.accessToken,key)),encrypted_refresh_token:tokens.refreshToken?JSON.stringify(encryptIntegrationSecret(tokens.refreshToken,key)):null,token_expires_at:tokens.expiresAt??null,rotated_at:new Date().toISOString()},'POST','resolution=merge-duplicates,return=minimal');
   await serviceRest('/rest/v1/integration_activity_logs',{organization_id:org,connection_id:connectionId,provider_id:providerId,actor_user_id:userId,action:'connected',outcome:'success',summary:'Provider authorization and account verification completed.'},'POST','return=minimal');
   sendOAuthPopup(res,providerId,true);
  }catch(error){
   const reason=error instanceof HttpError?error.message:(rawProvider==='shopify'?'Shopify authorization could not be verified. Check the store URL, Partner app scopes, redirect URL, and OAuth configuration.':'Provider authorization could not be completed. Check the provider setup and try again.');
   try{sendOAuthPopup(res,rawProvider,false,reason);}catch{res.status(503).type('text').send('The integration callback could not be completed. Return to EXPERTOS and try again.');}
  }
 })();
});
router.delete('/organizations/:orgId/integrations/:providerId',authRequired,handle(async(req,res,ctx)=>{
 const org=orgId(req);await requireRole(ctx,org,['admin']);const providerId=text(req.params.providerId,'Provider ID',2,80);
 const provider=integrationProvider(providerId);if(!provider)throw new HttpError(404,'Integration provider not found.');
 const rows=await rest('integration_connections?select=id,status,external_account_ref&organization_id=eq.'+org+'&provider_id=eq.'+providerId+'&limit=1',ctx);
 if(!Array.isArray(rows)||!rows.length){res.json({disconnected:false,status:'not_connected'});return;}
 const adapter=connectorRegistry.get(providerId);if(!adapter)throw new HttpError(503,'Remote revocation is unavailable until this provider adapter is enabled. No connection state was changed.');
 const connection=rows[0] as JsonObject,credentials=await serviceRest('/rest/v1/integration_credentials?select=encrypted_access_token,encrypted_refresh_token&organization_id=eq.'+org+'&connection_id=eq.'+connection.id+'&limit=1');
 if(!Array.isArray(credentials)||!credentials.length)throw new HttpError(503,'Encrypted provider credentials are unavailable; remote revocation could not be confirmed.');
 const record=credentials[0] as JsonObject,key=env('INTEGRATION_CREDENTIALS_KEY');
 const access=record.encrypted_access_token?decryptIntegrationSecret(JSON.parse(String(record.encrypted_access_token)),key):'';
 const refresh=record.encrypted_refresh_token?decryptIntegrationSecret(JSON.parse(String(record.encrypted_refresh_token)),key):undefined;
 const providerData=providerId==='shopify'?{shop:normalizeShopifyDomain(String(connection.external_account_ref??''))}:undefined;
 const revocationResult=await adapter.revoke({accessToken:access,refreshToken:refresh,scopes:connection.granted_scopes??[]},providerData);
 const remoteRevocationConfirmed=revocationResult!==false;
 const googleProviderIds=['gmail','google-drive','google-calendar'];
 if(googleProviderIds.includes(providerId)){
  const accountRef=String(connection.external_account_ref??'').trim().toLowerCase();
  const related=accountRef?await rest('integration_connections?select=provider_id,external_account_ref&organization_id=eq.'+org+'&provider_id=in.('+googleProviderIds.join(',')+')&status=in.(connected,degraded,reauthorization_required)',ctx):[];
  const affected=Array.isArray(related)?(related as JsonObject[]).filter(row=>String(row.external_account_ref??'').trim().toLowerCase()===accountRef).map(row=>String(row.provider_id)):[];if(!affected.includes(providerId))affected.push(providerId);
  for(const affectedProvider of affected){const disconnected=await rpc('disconnect_integration',ctx,{p_organization_id:org,p_provider_id:affectedProvider,p_remote_revocation_confirmed:true});if(disconnected!==true)throw new HttpError(409,'Google access was revoked, but local connection cleanup was not confirmed for every Google service.');}
  res.json({disconnected:true,status:'disconnected',remoteRevocationConfirmed:true,affectedProviders:affected});return;
 }
 const disconnected=await rpc('disconnect_integration',ctx,{p_organization_id:org,p_provider_id:providerId,p_remote_revocation_confirmed:remoteRevocationConfirmed});
 if(disconnected!==true)throw new HttpError(409,'Provider access was revoked, but local connection cleanup was not confirmed.');
 res.json({disconnected:true,status:'disconnected',remoteRevocationConfirmed});
}));
router.patch('/organizations/:orgId', authRequired, handle(async (req, res, ctx) => {
  const id = orgId(req); await requireRole(ctx, id, ['admin']);
  const b = bodyObject(req.body); const patch: JsonObject = {};
  if (b.name !== undefined) patch.name = text(b.name, 'Organization name', 2, 160);
  if (b.legalCountry !== undefined) patch.legal_country = text(b.legalCountry, 'Legal country', 2, 80);
  if (b.primaryIndustry !== undefined) patch.primary_industry = oneOf(b.primaryIndustry, 'Primary industry', ['trade','claims','medical','finance'] as const);
  if (b.enabledIndustries !== undefined) patch.enabled_industries = industries(b.enabledIndustries);
  if (b.settings !== undefined) {
    const s = bodyObject(b.settings);
    if (JSON.stringify(s).length > 12000) throw new HttpError(400, 'Settings are too large.');
    patch.settings = s;
  }
  if (!Object.keys(patch).length) throw new HttpError(400, 'Provide organization settings to update.');
  const rows = await rest(`organizations?id=eq.${id}&select=*`, ctx, 'PATCH', patch, 'return=representation');
  res.json({ organization: Array.isArray(rows) ? rows[0] : null });
}));

router.get('/organizations/:orgId/members', authRequired, handle(async (req, res, ctx) => {
  const id = orgId(req); await loadMembership(ctx, id);
  const members = await rest(`organization_memberships?select=id,user_id,role,status,joined_at&organization_id=eq.${id}&status=eq.active&order=joined_at.asc`, ctx);
  const ids = Array.isArray(members) ? members.map(m => String((m as JsonObject).user_id)) : [];
  const profiles = ids.length ? await rest(`profiles?select=id,email,full_name,title&id=in.(${ids.join(',')})`, ctx) : [];
  const map = new Map(Array.isArray(profiles) ? profiles.map(p => [String((p as JsonObject).id),p]) : []);
  res.json({ members: Array.isArray(members) ? members.map(m => {
    const row = m as JsonObject; const p = map.get(String(row.user_id)) as JsonObject | undefined;
    return { membershipId: row.id, userId: row.user_id, role: row.role, status: row.status, joinedAt: row.joined_at,
      email: p?.email ?? '', fullName: p?.full_name ?? '', title: p?.title ?? '' };
  }) : [] });
}));
router.patch('/organizations/:orgId/members/:membershipId', authRequired, handle(async (req, res, ctx) => {
  const id=orgId(req);await requireRole(ctx,id,['admin']);
  const mid=uuid(req.params.membershipId,'Membership ID');const b=bodyObject(req.body);
  const existing=await rest(`organization_memberships?select=user_id&id=eq.${mid}&organization_id=eq.${id}&limit=1`,ctx);
  if(!Array.isArray(existing)||!existing.length)throw new HttpError(404,'Membership not found.');
  const targetUser=String((existing[0] as JsonObject).user_id);const patch:JsonObject={};
  if(b.role!==undefined)patch.role=oneOf(b.role,'Role',['admin','supervisor','specialist','operator'] as const);
  if(b.status!==undefined){
    const status=oneOf(b.status,'Membership status',['active','suspended'] as const);
    if(status==='suspended'&&targetUser===ctx.user.id)throw new HttpError(400,'You cannot suspend your own admin membership.');
    patch.status=status;
  }
  if(!Object.keys(patch).length)throw new HttpError(400,'Provide a role or membership status.');
  const rows=await rest(`organization_memberships?id=eq.${mid}&organization_id=eq.${id}&select=id,user_id,role,status`,ctx,'PATCH',patch,'return=representation');
  if(!Array.isArray(rows)||!rows.length)throw new HttpError(404,'Membership not found.');
  res.json({membership:rows[0]});
}));
router.get('/organizations/:orgId/invitations', authRequired, handle(async(req,res,ctx)=>{
  const id=orgId(req); await requireRole(ctx,id,['admin','supervisor']);
  const rows=await rest(`organization_invitations?select=id,email,role,status,invited_by,expires_at,created_at&organization_id=eq.${id}&order=created_at.desc`,ctx);
  res.json({invitations:rows});
}));
router.patch('/organizations/:orgId/invitations/:invitationId',authRequired,handle(async(req,res,ctx)=>{
  const id=orgId(req);await requireRole(ctx,id,['admin','supervisor']);
  const invitationId=uuid(req.params.invitationId,'Invitation ID');
  const rows=await rest(`organization_invitations?id=eq.${invitationId}&organization_id=eq.${id}&status=eq.pending&select=id,status`,ctx,'PATCH',{status:'revoked'},'return=representation');
  if(!Array.isArray(rows)||!rows.length)throw new HttpError(404,'Pending invitation not found.');
  res.json({invitation:rows[0]});
}));
router.post('/organizations/:orgId/invitations', authRequired, handle(async(req,res,ctx)=>{
  const id=orgId(req); await requireRole(ctx,id,['admin','supervisor']);
  const b=bodyObject(req.body); const target=email(b.email);
  const role=oneOf(b.role,'Role',['supervisor','specialist','operator'] as const);
  const inviteToken=crypto.randomBytes(32).toString('base64url');
  const invitationId=uuid(await rpc('create_org_invitation',ctx,{target_org_id:id,target_email:target,target_role:role,raw_token:inviteToken}),'Invitation ID');
  res.status(201).json({invitation:{id:invitationId,email:target,role,status:'pending',expiresAt:new Date(Date.now()+7*86400000).toISOString()},acceptanceToken:inviteToken});
}));
router.post('/invitations/accept', authRequired, handle(async(req,res,ctx)=>{
  const b=bodyObject(req.body); const raw=text(b.token,'Invitation token',32,200);
  const id=uuid(await rpc('accept_org_invitation',ctx,{raw_token:raw}),'Organization ID');
  res.json({organization:await organization(ctx,id)});
}));

router.get('/organizations/:orgId/cases', authRequired, handle(async(req,res,ctx)=>{
  const id=orgId(req); await loadMembership(ctx,id);
  const rows=await rest(`cases?select=*&organization_id=eq.${id}&order=updated_at.desc&limit=200`,ctx);
  res.json({cases:rows});
}));
router.post('/organizations/:orgId/cases', authRequired, handle(async(req,res,ctx)=>{
  const id=orgId(req); const role=await loadMembership(ctx,id);
  if(role==='operator') throw new HttpError(403,'Your role cannot create cases.');
  const b=bodyObject(req.body);
  const industry=oneOf(b.industry,'Industry',['trade','claims','medical','finance'] as const);
  const org=await organization(ctx,id); const enabled=org.enabled_industries as string[];
  if(!enabled.includes(industry)) throw new HttpError(400,'This industry workspace is not enabled for the organization.');
  const assigned=b.assignedUserId===undefined||b.assignedUserId===null?null:uuid(b.assignedUserId,'Assigned user');
  if(assigned) await requireOrganizationMember(ctx,id,assigned);
  const reference=`EXP-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const row={organization_id:id,reference_code:reference,title:text(b.title,'Case title',1,240),industry,
    workflow_type:text(b.workflowType,'Workflow type',1,120),priority:oneOf(b.priority??'medium','Priority',['low','medium','high','critical'] as const),
    assigned_user_id:assigned,due_at:parseDate(b.dueDate,'Due date'),jurisdiction:maybeText(b.jurisdiction,'Jurisdiction',120)??'',
    counterparty_name:maybeText(b.counterpartyName,'Counterparty',160)??'',summary:maybeText(b.summary,'Summary',4000)??'',created_by:ctx.user.id};
  const rows=await rest('cases?select=*',ctx,'POST',row,'return=representation');
  const created=Array.isArray(rows)?rows[0] as JsonObject:undefined;
  if(!created) throw new HttpError(503,'The case could not be saved.');
  res.status(201).json({caseRecord:created});
}));
router.patch('/organizations/:orgId/cases/:caseId', authRequired, handle(async(req,res,ctx)=>{
  const id=orgId(req); const caseId=uuid(req.params.caseId,'Case ID');
  const role=await loadMembership(ctx,id); const b=bodyObject(req.body); const patch:JsonObject={};
  if(b.title!==undefined)patch.title=text(b.title,'Title',1,240);
  if(b.status!==undefined)patch.status=oneOf(b.status,'Status',['intake','in_review','exception_flagged','awaiting_approval','approved','closed'] as const);
  if(b.priority!==undefined)patch.priority=oneOf(b.priority,'Priority',['low','medium','high','critical'] as const);
  if(b.assignedUserId!==undefined){if(!['admin','supervisor','specialist'].includes(role))throw new HttpError(403,'Your role cannot reassign cases.');patch.assigned_user_id=b.assignedUserId===null?null:uuid(b.assignedUserId,'Assigned user');}
  if(b.summary!==undefined)patch.summary=text(b.summary,'Summary',0,4000);
  if(!Object.keys(patch).length)throw new HttpError(400,'Provide case fields to update.');
  const rows=await rest(`cases?id=eq.${caseId}&organization_id=eq.${id}&select=*`,ctx,'PATCH',patch,'return=representation');
  if(!Array.isArray(rows)||!rows.length)throw new HttpError(404,'Case not found.');
}));
router.get('/organizations/:orgId/tasks',authRequired,handle(async(req,res,ctx)=>{
  const id=orgId(req);await loadMembership(ctx,id);
  const rows=await rest(`tasks?select=*&organization_id=eq.${id}&order=updated_at.desc&limit=300`,ctx);
  res.json({tasks:rows});
}));
router.post('/organizations/:orgId/tasks',authRequired,handle(async(req,res,ctx)=>{
  const id=orgId(req);const role=await loadMembership(ctx,id);if(role==='operator')throw new HttpError(403,'Your role cannot create tasks.');
  const b=bodyObject(req.body);const caseId=b.caseId===undefined||b.caseId===null?null:uuid(b.caseId,'Case ID');
  const assigned=b.assignedUserId===undefined||b.assignedUserId===null?null:uuid(b.assignedUserId,'Assigned user');
  if(assigned) await requireOrganizationMember(ctx,id,assigned);
  const row={organization_id:id,case_id:caseId,title:text(b.title,'Task title',1,240),description:maybeText(b.description,'Description',4000)??'',
    status:oneOf(b.status??'todo','Status',['todo','in_progress','blocked','completed'] as const),
    priority:oneOf(b.priority??'medium','Priority',['low','medium','high','critical'] as const),
    assigned_user_id:assigned,due_at:parseDate(b.dueDate,'Due date'),requires_human_approval:b.requiresHumanApproval===true,created_by:ctx.user.id};
  const rows=await rest('tasks?select=*',ctx,'POST',row,'return=representation');const created=Array.isArray(rows)?rows[0] as JsonObject:undefined;
  if(!created)throw new HttpError(503,'The task could not be saved.');
}));
router.patch('/organizations/:orgId/tasks/:taskId',authRequired,handle(async(req,res,ctx)=>{
  const id=orgId(req);const taskId=uuid(req.params.taskId,'Task ID');const role=await loadMembership(ctx,id);const b=bodyObject(req.body);const patch:JsonObject={};
  if(b.status!==undefined)patch.status=oneOf(b.status,'Status',['todo','in_progress','blocked','completed'] as const);
  if(b.title!==undefined&&role!=='operator')patch.title=text(b.title,'Title',1,240);
  if(b.description!==undefined&&role!=='operator')patch.description=text(b.description,'Description',0,4000);
  if(b.priority!==undefined&&role!=='operator')patch.priority=oneOf(b.priority,'Priority',['low','medium','high','critical'] as const);
  if(b.assignedUserId!==undefined){if(!['admin','supervisor','specialist'].includes(role))throw new HttpError(403,'Your role cannot reassign tasks.');const assigned=b.assignedUserId===null?null:uuid(b.assignedUserId,'Assigned user');if(assigned)await requireOrganizationMember(ctx,id,assigned);patch.assigned_user_id=assigned;}
  if(!Object.keys(patch).length)throw new HttpError(400,'Provide task fields to update.');
  if(role==='operator'){
    if(Object.keys(patch).some(key=>key!=='status'))throw new HttpError(403,'Operators can only update task status.');
    await rpc('update_assigned_task_status',ctx,{target_org_id:id,target_task_id:taskId,target_status:patch.status});
    const selected=await rest(`tasks?id=eq.${taskId}&organization_id=eq.${id}&select=*`,ctx);
    if(!Array.isArray(selected)||!selected.length)throw new HttpError(404,'Task not found.');
    res.json({task:selected[0]}); return;
  }
  const rows=await rest(`tasks?id=eq.${taskId}&organization_id=eq.${id}&select=*`,ctx,'PATCH',patch,'return=representation');
  if(!Array.isArray(rows)||!rows.length)throw new HttpError(404,'Task not found.');
  res.json({task:rows[0]});
}));

router.post('/internal/document-scan-result',asyncHandler(async(req,res)=>{
 verifyScanSignature(req);const b=bodyObject(req.body);
 const org=uuid(b.organizationId,'Organization ID'),documentId=uuid(b.documentId,'Document ID');
 const checksum=text(b.checksumSha256,'SHA-256 checksum',64,64).toLowerCase();
 if(!/^[a-f0-9]{64}$/.test(checksum))throw new HttpError(400,'Checksum must be a SHA-256 hex digest.');
 const status=oneOf(b.status,'Scan status',['clean','rejected','failed'] as const),scannedAt=text(b.scannedAt,'Scan timestamp',20,40);
 if(!Number.isFinite(Date.parse(scannedAt))||Math.abs(Date.now()-Date.parse(scannedAt))>5*60*1000)throw new HttpError(400,'Scan timestamp is invalid or expired.');
 const extractedText=status==='clean'?text(b.extractedText,'Extracted text',1,100000):'';
 const pageCount=b.pageCount===undefined?null:Number(b.pageCount);
 if(pageCount!==null&&(!Number.isInteger(pageCount)||pageCount<1||pageCount>10000))throw new HttpError(400,'Page count is invalid.');
 const key=serviceRoleKey();
 const rows=await supabase('/rest/v1/documents?select=id,checksum_sha256,scan_status&organization_id=eq.'+org+'&id=eq.'+documentId+'&limit=1',key);
 if(!Array.isArray(rows)||!rows.length)throw new HttpError(404,'Document not found.');
 const doc=rows[0] as JsonObject;
 if(String(doc.checksum_sha256).toLowerCase()!==checksum||doc.scan_status!=='pending')throw new HttpError(409,'The scanner result does not match a pending document.');
 const updated=await supabase('/rest/v1/documents?organization_id=eq.'+org+'&id=eq.'+documentId+'&scan_status=eq.pending',key,{
  method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({scan_status:status,scanned_at:new Date(scannedAt).toISOString(),extracted_text:extractedText,
   extraction_status:status==='clean'?'complete':'failed',extraction_page_count:pageCount})
 });
 if(!Array.isArray(updated)||!updated.length)throw new HttpError(409,'The document changed before the scan result was saved.');
 res.json({documentId,scanStatus:status,extractionStatus:status==='clean'?'complete':'failed'});
}));
router.get('/organizations/:orgId/documents',authRequired,handle(async(req,res,ctx)=>{
  const id=orgId(req);await loadMembership(ctx,id);
  const rows=await rest(`documents?select=id,organization_id,case_id,industry,file_name,media_type,byte_size,current_version,scan_status,extraction_status,scanned_at,extraction_page_count,uploaded_by,created_at,updated_at&organization_id=eq.${id}&order=created_at.desc&limit=200`,ctx);
  res.json({documents:rows});
}));
const allowedMime=new Set(['application/pdf','image/png','image/jpeg','text/plain','text/csv','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']);
router.post('/organizations/:orgId/documents',authRequired,express.raw({type:'application/octet-stream',limit:'20mb'}),handle(async(req,res,ctx)=>{
  const id=orgId(req);await requireRole(ctx,id,['admin','supervisor','specialist']);
  if(!Buffer.isBuffer(req.body)||req.body.length===0)throw new HttpError(400,'Upload a non-empty file.');
  const mime=(req.headers['x-file-media-type']??'').toString().toLowerCase().split(';')[0];
  if(!allowedMime.has(mime))throw new HttpError(415,'This file type is not allowed.');
  validateUploadSignature(mime,req.body);
  const name=text(req.headers['x-file-name'],'File name',1,255).replace(/[\/\0-\x1f]/g,'_');
  const b=bodyObject(req.query);
  const org=await organization(ctx,id);const industry=oneOf(b.industry??org.primary_industry,'Industry',['trade','claims','medical','finance'] as const);
  if(!(org.enabled_industries as string[]).includes(industry))throw new HttpError(400,'This industry workspace is not enabled.');
  if(industry==='medical'&&!await healthcarePrivacyVerified(ctx,id))throw new HttpError(403,'Medical billing uploads are blocked until verified healthcare privacy controls are configured for this organization.');
  const caseId=b.caseId?uuid(b.caseId,'Case ID'):null;
  const documentId=crypto.randomUUID();const versionId=crypto.randomUUID();
  const checksum=crypto.createHash('sha256').update(req.body).digest('hex');
  const storageKey=`${id}/${documentId}/v1-${versionId}`;
  await rpc('register_document_upload',ctx,{target_org_id:id,target_document_id:documentId,target_case_id:caseId,
    target_industry:industry,target_file_name:name,target_media_type:mime,target_byte_size:req.body.length,
    target_checksum:checksum,target_storage_key:storageKey,target_version_id:versionId});
  await storageUpload(ctx,storageKey,mime,req.body);
  res.status(201).json({document:{id:documentId,organizationId:id,fileName:name,mediaType:mime,sizeBytes:req.body.length,version:1,scanStatus:'pending'}});
}));
router.post('/organizations/:orgId/documents/:documentId/versions',authRequired,express.raw({type:'application/octet-stream',limit:'20mb'}),handle(async(req,res,ctx)=>{
  const id=orgId(req);const documentId=uuid(req.params.documentId,'Document ID');
  await requireRole(ctx,id,['admin','supervisor','specialist']);
  if(!Buffer.isBuffer(req.body)||req.body.length===0)throw new HttpError(400,'Upload a non-empty file.');
  const mime=(req.headers['x-file-media-type']??'').toString().toLowerCase().split(';')[0];
  if(!allowedMime.has(mime))throw new HttpError(415,'This file type is not allowed.');
  validateUploadSignature(mime,req.body);
  const name=text(req.headers['x-file-name'],'File name',1,255).replace(/[\/\0-\x1f]/g,'_');
  const existing=await rest(`documents?select=id,current_version,industry&organization_id=eq.${id}&id=eq.${documentId}&limit=1`,ctx);
  if(!Array.isArray(existing)||!existing.length)throw new HttpError(404,'Document not found.');
  if((existing[0] as JsonObject).industry==='medical'&&!await healthcarePrivacyVerified(ctx,id))throw new HttpError(403,'Medical document versions are blocked until verified healthcare privacy controls are configured for this organization.');
  const versionId=crypto.randomUUID();const storageKey=`${id}/${documentId}/v-${versionId}`;
  const checksum=crypto.createHash('sha256').update(req.body).digest('hex');
  const nextVersion=await rpc('register_document_version',ctx,{target_org_id:id,target_document_id:documentId,
    target_version_id:versionId,target_file_name:name,target_media_type:mime,target_byte_size:req.body.length,
    target_checksum:checksum,target_storage_key:storageKey});
  await storageUpload(ctx,storageKey,mime,req.body);
  res.status(201).json({documentId,version:nextVersion,scanStatus:'pending',fileName:name});
}));
router.get('/organizations/:orgId/documents/:documentId/access',authRequired,handle(async(req,res,ctx)=>{
  const id=orgId(req);const documentId=uuid(req.params.documentId,'Document ID');await loadMembership(ctx,id);
  const rows=await rest(`documents?select=storage_key,scan_status&organization_id=eq.${id}&id=eq.${documentId}&limit=1`,ctx);
  if(!Array.isArray(rows)||!rows.length)throw new HttpError(404,'Document not found.');
  const doc=rows[0] as JsonObject;if(doc.scan_status!=='clean')throw new HttpError(423,'Document access is locked until its security scan succeeds.');
  const signed=bodyObject(await supabase(`/storage/v1/object/sign/expertos-documents/${storagePath(String(doc.storage_key))}`,ctx.token,{method:'POST',body:JSON.stringify({expiresIn:60})}));
  const path=String(signed.signedURL??'');
  res.json({url:path.startsWith('/')?`${supabaseUrl()}${path}`:path,expiresInSeconds:60});
}));
function storagePath(key:string):string{return key.split('/').map(encodeURIComponent).join('/');}
async function documentMediaForGemini(ctx:PlatformContext,key:string,mimeType:string):Promise<{mimeType:string;dataBase64:string;pageCount?:number}>{
  if(!['application/pdf','image/jpeg','image/png','image/webp'].includes(mimeType))throw new HttpError(415,'Gemini document understanding supports PDF, JPEG, PNG, and WebP source files.');
  let response:globalThis.Response;
  try{response=await fetch(`${supabaseUrl()}/storage/v1/object/authenticated/expertos-documents/${storagePath(key)}`,{
    headers:{apikey:anonKey(),Authorization:`Bearer ${ctx.token}`},signal:AbortSignal.timeout(20000)
  });}catch{throw new HttpError(503,'Private document storage is temporarily unavailable.');}
  if(!response.ok)throw new HttpError(423,'The scanned source document could not be read from private storage.');
  const bytes=new Uint8Array(await response.arrayBuffer());if(bytes.byteLength>14*1024*1024)throw new HttpError(413,'PDF or image is too large for inline Gemini analysis.');
  let pageCount:number|undefined;
  if(mimeType==='application/pdf'){const header=new TextDecoder('latin1').decode(bytes.subarray(0,Math.min(bytes.length,2*1024*1024)));const match=header.match(/\/Type\s*\/Pages\b[\s\S]{0,512}?\/Count\s+(\d+)/);if(match)pageCount=Number(match[1]);}
  return{mimeType,dataBase64:Buffer.from(bytes).toString('base64'),...(pageCount?{pageCount}:{})};
}
async function storageUpload(ctx:PlatformContext,key:string,mime:string,data:Buffer):Promise<void>{
  const uploadBody=new Uint8Array(data.byteLength);
  uploadBody.set(data);
  let response: globalThis.Response;
  try {
    response=await fetch(`${supabaseUrl()}/storage/v1/object/expertos-documents/${storagePath(key)}`,{
      method:'POST',headers:{apikey:anonKey(),Authorization:`Bearer ${ctx.token}`,'Content-Type':mime,'x-upsert':'false'},body:uploadBody,signal:AbortSignal.timeout(30000)
    });
  } catch { throw new HttpError(503,'Private document storage is temporarily unavailable.'); }
  if(!response.ok)throw new HttpError(response.status===413?413:response.status===415?415:response.status===409?409:403,'Private document upload failed.');
}
function parseDate(v:unknown,label:string):string|null{
  if(v===undefined||v===null||v==='')return null;
  if(typeof v!=='string'||!Number.isFinite(Date.parse(v)))throw new HttpError(400,`${label} is invalid.`);
  return new Date(v).toISOString();
}

router.get('/organizations/:orgId/reviews',authRequired,handle(async(req,res,ctx)=>{
  const id=orgId(req);await loadMembership(ctx,id);
  const rows=await rest(`human_reviews?select=*&organization_id=eq.${id}&order=requested_at.desc&limit=200`,ctx);
  res.json({reviews:rows});
}));
router.post('/organizations/:orgId/reviews',authRequired,handle(async(req,res,ctx)=>{
  const id=orgId(req);await loadMembership(ctx,id);const b=bodyObject(req.body);
  const row={organization_id:id,case_id:b.caseId?uuid(b.caseId,'Case ID'):null,task_id:b.taskId?uuid(b.taskId,'Task ID'):null,
    requested_by:ctx.user.id,assigned_reviewer_id:b.assignedReviewerId?uuid(b.assignedReviewerId,'Reviewer ID'):null,
    summary:text(b.summary,'Review summary',1,3000),proposed_resolution:maybeText(b.proposedResolution,'Proposed resolution',3000)??'',
    evidence:Array.isArray(b.evidence)?b.evidence.slice(0,50):[]};
  const rows=await rest('human_reviews?select=*',ctx,'POST',row,'return=representation');const review=Array.isArray(rows)?rows[0] as JsonObject:undefined;
  if(!review)throw new HttpError(503,'The review could not be saved.');
}));
router.patch('/organizations/:orgId/reviews/:reviewId',authRequired,handle(async(req,res,ctx)=>{
  const id=orgId(req);const reviewId=uuid(req.params.reviewId,'Review ID');await requireRole(ctx,id,['admin','supervisor']);
  const b=bodyObject(req.body);const status=oneOf(b.status,'Review status',['approved','approved_with_edits','rejected'] as const);
  const rationale=text(b.decisionRationale,'Decision rationale',3,3000);
  const correction=status==='approved_with_edits'?text(b.correctedResolution,'Corrected resolution',1,3000):maybeText(b.correctedResolution,'Corrected resolution',3000)??null;
  const result=await rpc('decide_human_review',ctx,{target_org_id:id,target_review_id:reviewId,target_status:status,target_rationale:rationale,target_corrected_resolution:correction});
  res.json({reviewId:uuid(result,'Review ID'),status,caseStatus:status==='approved'?'approved':'in_review'});
}));
router.get('/organizations/:orgId/audit-events',authRequired,handle(async(req,res,ctx)=>{
  const id=orgId(req);await requireRole(ctx,id,['admin','supervisor']);
  const rows=await rest(`audit_events?select=id,organization_id,actor_user_id,action,entity_type,entity_id,request_id,metadata,created_at&organization_id=eq.${id}&order=created_at.desc&limit=200`,ctx);
  res.json({events:rows});
}));
router.get('/organizations/:orgId/notifications',authRequired,handle(async(req,res,ctx)=>{
  const id=orgId(req);await loadMembership(ctx,id);
  const rows=await rest(`notifications?select=id,organization_id,user_id,kind,title,body,resource_type,resource_id,read_at,created_at&organization_id=eq.${id}&user_id=eq.${ctx.user.id}&order=created_at.desc&limit=100`,ctx);
  res.json({notifications:rows});
}));
router.patch('/organizations/:orgId/notifications/:notificationId',authRequired,handle(async(req,res,ctx)=>{
  const id=orgId(req);await loadMembership(ctx,id);const notificationId=uuid(req.params.notificationId,'Notification ID');
  const b=bodyObject(req.body);const read=b.read;
  if(typeof read!=='boolean')throw new HttpError(400,'Read must be true or false.');
  const rows=await rest(`notifications?id=eq.${notificationId}&organization_id=eq.${id}&user_id=eq.${ctx.user.id}&select=id,read_at`,ctx,'PATCH',{read_at:read?new Date().toISOString():null},'return=representation');
  if(!Array.isArray(rows)||!rows.length)throw new HttpError(404,'Notification not found.');
  res.json({notification:rows[0]});
}));


const industryTables: Record<IndustryId,string> = {
  trade:'trade_shipments', claims:'insurance_claim_workflows', medical:'medical_billing_workflows', finance:'finance_workpapers'
};
async function healthcarePrivacyVerified(ctx:PlatformContext,org:string):Promise<boolean> {
  try { return (await rpc('healthcare_privacy_is_verified',ctx,{target_org_id:org}))===true; }
  catch { return false; }
}
function domainFieldMap(industry:IndustryId):Record<string,string> {
  if(industry==='trade')return {workflowStage:'workflow_stage',shipmentReference:'shipment_reference',purchaseOrderNumber:'purchase_order_number',
    invoiceNumber:'invoice_number',incoterms:'incoterms',currency:'currency',requiredDocuments:'required_documents',
    documentChecklist:'document_checklist',exceptions:'exceptions',notes:'notes'};
  if(industry==='claims')return {workflowStage:'workflow_stage',claimNumber:'claim_number',policyReference:'policy_reference',
    reportedLossDate:'reported_loss_date',reportedAmount:'reported_amount',currency:'currency',claimSummary:'claim_summary',
    missingEvidence:'missing_evidence',policyReferences:'policy_references'};
  if(industry==='medical')return {workflowStage:'workflow_stage',patientReferenceToken:'patient_reference_token',
    servicePeriodStart:'service_period_start',servicePeriodEnd:'service_period_end',payerName:'payer_name',
    claimControlNumber:'claim_control_number',billedAmount:'billed_amount',paidAmount:'paid_amount',currency:'currency',
    denialCodes:'denial_codes',missingBillingEvidence:'missing_billing_evidence',codingSuggestions:'coding_suggestions'};
  return {workflowStage:'workflow_stage',taxPeriod:'tax_period',baseCurrency:'base_currency',invoiceCount:'invoice_count',
    receiptCount:'receipt_count',transactionCategories:'transaction_categories',reconciliationStatus:'reconciliation_status',
    taxResearchSources:'tax_research_sources',reportSummary:'report_summary'};
}
async function industryCase(ctx:PlatformContext,org:string,caseId:string,industry:IndustryId):Promise<JsonObject>{
  const rows=await rest('cases?select=id,industry,status,title,jurisdiction,organization_id&organization_id=eq.'+org+'&id=eq.'+caseId+'&limit=1',ctx);
  if(!Array.isArray(rows)||!rows.length)throw new HttpError(404,'Case not found.');
  const row=rows[0] as JsonObject;if(row.industry!==industry)throw new HttpError(400,'Case industry does not match this workspace.');
  const o=await organization(ctx,org);if(!(o.enabled_industries as string[]).includes(industry))throw new HttpError(403,'This industry workspace is not enabled.');
  if(industry==='medical'&&!await healthcarePrivacyVerified(ctx,org))throw new HttpError(403,'Medical billing is blocked until verified healthcare privacy controls are configured for this organization.');
  return row;
}
router.get('/organizations/:orgId/industries/:industry/cases/:caseId',authRequired,handle(async(req,res,ctx)=>{
  const org=orgId(req),industry=oneOf(req.params.industry,'Industry',['trade','claims','medical','finance'] as const) as IndustryId;
  const caseId=uuid(req.params.caseId,'Case ID');await loadMembership(ctx,org);const caseRecord=await industryCase(ctx,org,caseId,industry);
  const table=industryTables[industry];
  const [workflow,runs,documents,sharedTasks,reviews]=await Promise.all([
    rest(table+'?select=*&organization_id=eq.'+org+'&case_id=eq.'+caseId+'&limit=1',ctx),
    rest('industry_ai_runs?select=id,industry,task_type,jurisdiction,source_document_ids,knowledge_source_ids,model_name,contract_version,output,status,human_review_required,actor_user_id,created_at&organization_id=eq.'+org+'&case_id=eq.'+caseId+'&order=created_at.desc&limit=20',ctx),
    rest('documents?select=id,file_name,media_type,scan_status,extracted_text,extraction_status,scanned_at,extraction_page_count,current_version,created_at&organization_id=eq.'+org+'&case_id=eq.'+caseId+'&industry=eq.'+industry+'&order=created_at.desc&limit=100',ctx),
    rest('tasks?select=id,title,status,priority,requires_human_approval,case_id,assigned_user_id,created_at&organization_id=eq.'+org+'&case_id=eq.'+caseId+'&order=created_at.desc&limit=100',ctx),
    rest('human_reviews?select=id,summary,status,requested_at,reviewed_at,evidence&organization_id=eq.'+org+'&case_id=eq.'+caseId+'&order=requested_at.desc&limit=100',ctx)
  ]);
  res.json({case:caseRecord,workflow:Array.isArray(workflow)?workflow[0]??null:null,runs,documents,sharedTasks,reviews,module:INDUSTRY_MODULES[industry]});
}));
router.put('/organizations/:orgId/industries/:industry/cases/:caseId',authRequired,handle(async(req,res,ctx)=>{
  const org=orgId(req),industry=oneOf(req.params.industry,'Industry',['trade','claims','medical','finance'] as const) as IndustryId;
  const caseId=uuid(req.params.caseId,'Case ID');await requireRole(ctx,org,['admin','supervisor','specialist']);await industryCase(ctx,org,caseId,industry);
  const b=bodyObject(req.body),errors=validateIndustryPayload(industry,b);
  if(errors.length)throw new HttpError(400,errors.join(' '));
  const map=domainFieldMap(industry),row:JsonObject={organization_id:org,case_id:caseId,jurisdiction:text(b.jurisdiction,'Jurisdiction',2,120),updated_by:ctx.user.id};
  for(const [key,column] of Object.entries(map))if(b[key]!==undefined){
    let value=b[key];
    if(value===''&&['reportedLossDate','servicePeriodStart','servicePeriodEnd','reportedAmount','billedAmount','paidAmount'].includes(key))value=null;
    if(value===''&&['invoiceCount','receiptCount'].includes(key))value=0;
    row[column]=value;
  }
  const rows=await rest(industryTables[industry]+'?on_conflict=organization_id,case_id&select=*',ctx,'POST',row,'resolution=merge-duplicates,return=representation');
  if(!Array.isArray(rows)||!rows.length)throw new HttpError(503,'The industry workflow could not be saved.');
  res.json({workflow:rows[0]});
}));
router.get('/organizations/:orgId/industries/:industry/knowledge',authRequired,handle(async(req,res,ctx)=>{
  const org=orgId(req),industry=oneOf(req.params.industry,'Industry',['trade','claims','medical','finance'] as const) as IndustryId;
  await loadMembership(ctx,org);const jurisdiction=text(req.query.jurisdiction,'Jurisdiction',2,120);
  const query=new URLSearchParams({select:'id,industry,jurisdiction,title,source_reference,version,status,approved_by,approved_at,created_at',
    organization_id:'eq.'+org,industry:'eq.'+industry,jurisdiction:'eq.'+jurisdiction,order:'updated_at.desc',limit:'100'});
  const rows=await rest('approved_knowledge_sources?'+query.toString(),ctx);
  res.json({sources:rows});
}));
router.post('/organizations/:orgId/industries/:industry/knowledge',authRequired,handle(async(req,res,ctx)=>{
  const org=orgId(req),industry=oneOf(req.params.industry,'Industry',['trade','claims','medical','finance'] as const) as IndustryId;
  await requireRole(ctx,org,['admin','supervisor']);const b=bodyObject(req.body);
  const jurisdiction=text(b.jurisdiction,'Jurisdiction',2,120);
  const rows=await rest('approved_knowledge_sources?select=id,industry,jurisdiction,title,source_reference,version,status,created_at',ctx,'POST',{
    organization_id:org,industry,jurisdiction,title:text(b.title,'Source title',2,200),source_reference:text(b.sourceReference,'Source reference',2,500),
    content:text(b.content,'Approved knowledge content',1,30000),created_by:ctx.user.id,status:'pending',version:1
  },'return=representation');
  if(!Array.isArray(rows)||!rows.length)throw new HttpError(503,'Knowledge source could not be saved.');
  res.status(201).json({source:rows[0]});
}));
router.patch('/organizations/:orgId/industries/:industry/knowledge/:sourceId',authRequired,handle(async(req,res,ctx)=>{
  const org=orgId(req),industry=oneOf(req.params.industry,'Industry',['trade','claims','medical','finance'] as const) as IndustryId;
  await requireRole(ctx,org,['admin','supervisor']);const sourceId=uuid(req.params.sourceId,'Knowledge source ID');
  const b=bodyObject(req.body),status=oneOf(b.status,'Knowledge status',['approved','retired'] as const);
  const patch:JsonObject={status,approved_by:status==='approved'?ctx.user.id:null,approved_at:status==='approved'?new Date().toISOString():null};
  const rows=await rest('approved_knowledge_sources?id=eq.'+sourceId+'&organization_id=eq.'+org+'&industry=eq.'+industry+'&select=id,status,approved_by,approved_at',ctx,'PATCH',patch,'return=representation');
  if(!Array.isArray(rows)||!rows.length)throw new HttpError(404,'Knowledge source not found.');
  res.json({source:rows[0]});
}));
router.post('/organizations/:orgId/industries/:industry/cases/:caseId/analyze',authRequired,handle(async(req,res,ctx)=>{
  const org=orgId(req),industry=oneOf(req.params.industry,'Industry',['trade','claims','medical','finance'] as const) as IndustryId;
  const caseId=uuid(req.params.caseId,'Case ID');await requireRole(ctx,org,['admin','supervisor','specialist']);
  const caseRecord=await industryCase(ctx,org,caseId,industry),b=bodyObject(req.body);
  const jurisdiction=text(b.jurisdiction,'Jurisdiction',2,120);
  const taskType=oneOf(b.taskType,'Workflow',INDUSTRY_MODULES[industry].workflowTypes);
  if(!Array.isArray(b.documents)||b.documents.length<1||b.documents.length>12)throw new HttpError(400,'Attach one to twelve clean source documents to analyze.');
  let total=0;
  const documents: Array<{id:string;fileName:string;classification:string;contentText:string;extractedFactsSummary?:string;media?:{mimeType:string;dataBase64:string;pageCount?:number}}>=[];
  const ruleDocs:IndustrySourceDocument[]=[];
  for(const item of b.documents){
    const d=bodyObject(item),documentId=uuid(d.documentId,'Document ID');
    const submittedText=typeof d.contentText==='string'?text(d.contentText,'Source text',0,20000):'';
    if(total>50000)throw new HttpError(413,'Combined source text exceeds the analysis limit.');
    const classification=oneOf(d.classification,'Document type',INDUSTRY_MODULES[industry].documentTypes);
    const rows=await rest('documents?select=id,file_name,scan_status,storage_key,media_type,extracted_text,extraction_status&organization_id=eq.'+org+'&case_id=eq.'+caseId+'&industry=eq.'+industry+'&id=eq.'+documentId+'&limit=1',ctx);
    if(!Array.isArray(rows)||!rows.length)throw new HttpError(404,'Source document is not attached to this case.');
    const source=rows[0] as JsonObject;if(source.scan_status!=='clean'||source.extraction_status!=='complete')throw new HttpError(423,'Every analysis source must have a successful security scan and text extraction.');
    const contentText=String(source.extracted_text??'');
    if(!contentText||submittedText&&submittedText!==contentText)throw new HttpError(409,'Use the server-verified extracted text for this source document.');
    total+=contentText.length;if(total>50000)throw new HttpError(413,'Combined extracted source text exceeds the analysis limit.');
    const fileName=String(source.file_name),mediaType=String(source.media_type);
    const media=/^(application\/pdf|image\/(jpeg|png|webp))$/i.test(mediaType)?await documentMediaForGemini(ctx,String(source.storage_key),mediaType):undefined;
    if(!contentText)throw new HttpError(409,'The trusted scanner has not supplied extracted text for this document.');
    documents.push({id:documentId,fileName,classification,contentText,media});
    const submittedFacts=Array.isArray(d.facts)?d.facts.slice(0,50):[];
    const facts=submittedFacts.map(f=>{
      const fact=bodyObject(f),evidenceText=text(fact.evidenceText,'Fact evidence',1,500),value=text(fact.value,'Fact value',1,500);
      const norm=(v:string)=>v.toLowerCase().replace(/[^a-z0-9.]/g,'');
      if(!contentText.toLowerCase().includes(evidenceText.toLowerCase())||!norm(evidenceText).includes(norm(value)))throw new HttpError(400,'A fact value and evidence excerpt must both be present in the verified source text.');
      return {fieldName:text(fact.fieldName,'Fact field',1,120),value,sourceDocumentId:documentId,sourceDocument:fileName,
        pageOrSection:text(fact.pageOrSection,'Page or section',1,120),evidenceText};
    });
    ruleDocs.push({id:documentId,fileName,classification,scanStatus:'clean',facts});
  }
  const knowledgeRows=jurisdiction.toUpperCase()==='UNSPECIFIED'?[]:await rest(
    'approved_knowledge_sources?select=id,title,jurisdiction,source_reference,content&organization_id=eq.'+org+'&industry=eq.'+industry+'&jurisdiction=eq.'+encodeURIComponent(jurisdiction)+'&status=eq.approved&limit=12',ctx);
  const approvedKnowledge=Array.isArray(knowledgeRows)?knowledgeRows.map(value=>{
    const row=value as JsonObject;return{id:String(row.id),title:String(row.title),jurisdiction:String(row.jurisdiction),sourceReference:String(row.source_reference),content:String(row.content).slice(0,4000)};
  }):[];
  const checks=runIndustryRules(industry,ruleDocs);
  const userPrompt=text(b.userPrompt??'Review this case using the selected workflow.', 'Workflow instructions',1,3000);
  const activePromptRows=await rest('improvement_prompt_versions?select=id,system_prompt,domain_config&organization_id=eq.'+org+'&industry=eq.'+industry+'&status=eq.active&limit=1',ctx);
  const activePrompt=Array.isArray(activePromptRows)&&activePromptRows.length?activePromptRows[0] as JsonObject:null;
  const requestSnapshot={caseId,taskType,jurisdiction:jurisdiction.toUpperCase()==='UNSPECIFIED'?null:jurisdiction,userPrompt,
    documents:documents.map(d=>({id:d.id,fileName:d.fileName,classification:d.classification,contentText:d.contentText,
      facts:ruleDocs.find(r=>r.id===d.id)?.facts??[]})),deterministicValidations:checks.map(x=>({ruleId:x.ruleId,ruleTitle:x.title,severity:x.severity,message:x.message})),
    approvedKnowledge:approvedKnowledge.map(k=>({id:k.id,title:k.title,jurisdiction:k.jurisdiction,sourceReference:k.sourceReference,content:k.content}))};
  let result: Awaited<ReturnType<typeof runSharedIntelligencePipeline>>;
  try { result=await runSharedIntelligencePipeline({
    industry:toContractIndustry(industry),taskType,jurisdiction:jurisdiction.toUpperCase()==='UNSPECIFIED'?null:jurisdiction,
    userPrompt,documents,approvedKnowledge,
    systemPromptOverride:activePrompt?String(activePrompt.system_prompt):undefined,
    domainConfigOverride:activePrompt&&activePrompt.domain_config&&typeof activePrompt.domain_config==='object'?activePrompt.domain_config as JsonObject:undefined,
    deterministicValidations:checks.map(x=>({ruleId:x.ruleId,ruleTitle:x.title,severity:x.severity,message:x.message}))
  }); } catch { throw new HttpError(503,'Industry AI service is unavailable or its response could not be validated.'); }
  const output=enforceIndustryOutputBoundary(industry,{...result.output,human_review_required:true,
    escalation_reason:result.output.escalation_reason??'Industry AI suggestions require review by an authorized employee.'});
  if(!result.contractValidation.valid)throw new HttpError(502,'AI output did not meet the required response contract.');
  const runRows=await rest('industry_ai_runs?select=id,created_at,status',ctx,'POST',{
    organization_id:org,case_id:caseId,industry,task_type:taskType,jurisdiction,source_document_ids:documents.map(d=>d.id),
    knowledge_source_ids:approvedKnowledge.map(k=>k.id),prompt_version_id:activePrompt?.id??null,request_snapshot:requestSnapshot,
    provider_name:result.provider,model_name:result.modelUsed,contract_version:'shared-intelligence-v1',
    input_tokens:result.usage.inputTokens,output_tokens:result.usage.outputTokens,total_tokens:result.usage.totalTokens,latency_ms:result.latencyMs,
    output,status:output.status,human_review_required:true,actor_user_id:ctx.user.id
  },'return=representation');
  if(!Array.isArray(runRows)||!runRows.length)throw new HttpError(503,'Analysis could not be saved to the organization audit history.');
  await rest('cases?id=eq.'+caseId+'&organization_id=eq.'+org+'&status=eq.intake',ctx,'PATCH',{status:'in_review'});
  res.status(201).json({run:runRows[0],output,deterministicChecks:checks,evidenceReferences:documents.map(d=>({documentId:d.id,fileName:d.fileName})),
    reviewRequired:true,knowledgeSources:approvedKnowledge.map(k=>({id:k.id,title:k.title,jurisdiction:k.jurisdiction,sourceReference:k.sourceReference})),
    contractValid:result.contractValidation.valid});
}));


router.get('/organizations/:orgId/improvement',authRequired,handle(async(req,res,ctx)=>{
  const org=orgId(req);await loadMembership(ctx,org);
  const [feedback,prompts,evaluations,releases,runs,tasks,evaluationCases]=await Promise.all([
    rest('improvement_feedback?select=id,case_id,task_id,ai_run_id,industry,workflow_type,field_key,feedback_type,suggested_value,corrected_value,rationale,status,submitted_by,reviewed_by,review_notes,created_at,reviewed_at&organization_id=eq.'+org+'&order=created_at.desc&limit=200',ctx),
    rest('improvement_prompt_versions?select=id,industry,version,system_prompt,domain_config,status,created_by,created_at,activated_at&organization_id=eq.'+org+'&order=industry.asc,version.desc&limit=100',ctx),
    rest('improvement_evaluation_runs?select=id,industry,baseline_prompt_version_id,candidate_prompt_version_id,status,metrics,case_count,created_by,created_at&organization_id=eq.'+org+'&order=created_at.desc&limit=100',ctx),
    rest('improvement_release_approvals?select=id,industry,prompt_version_id,evaluation_run_id,previous_prompt_version_id,action,rationale,approved_by,created_at&organization_id=eq.'+org+'&order=created_at.desc&limit=100',ctx),
    rest('industry_ai_runs?select=id,case_id,industry,task_type,status,output,model_name,prompt_version_id,created_at,latency_ms&organization_id=eq.'+org+'&order=created_at.desc&limit=1000',ctx),
    rest('tasks?select=id,status,case_id,created_at,updated_at&organization_id=eq.'+org+'&limit=1000',ctx),
    rest('improvement_evaluation_cases?select=id,approved_feedback_id,industry,workflow_type,field_key,approved_by,created_at&organization_id=eq.'+org+'&order=created_at.desc&limit=500',ctx)
  ]);
  const feedbackRows=Array.isArray(feedback)?feedback as JsonObject[]:[];
  const runRows=Array.isArray(runs)?runs as JsonObject[]:[];
  const taskRows=Array.isArray(tasks)?tasks as JsonObject[]:[];
  const evalRows=Array.isArray(evaluations)?evaluations as JsonObject[]:[];
  const byIndustry:JsonObject={};
  for(const industry of ['trade','claims','medical','finance']){
    const industryRuns=runRows.filter(r=>r.industry===industry);
    const industryFeedback=feedbackRows.filter(r=>r.industry===industry);
    const industryTasks=taskRows.filter(t=>String(t.case_id??'')&&industryRuns.some(r=>r.case_id===t.case_id));
    const latestEval=evalRows.find(e=>e.industry===industry);
    const em=latestEval?.metrics&&typeof latestEval.metrics==='object'?latestEval.metrics as JsonObject:null;
    byIndustry[industry]=calculateImprovementMetrics({
      runs:industryRuns as any,feedback:industryFeedback as any,tasks:industryTasks as any,
      evaluation:em?{correct:Number(em.candidateCorrect??0),total:Number(em.caseCount??0)}:null
    });
  }
  res.json({feedback,promptVersions:prompts,evaluationRuns:evaluations,evaluationCases,releaseApprovals:releases,metricsByIndustry:byIndustry});
}));
router.get('/organizations/:orgId/improvement/ai-runs',authRequired,handle(async(req,res,ctx)=>{
  const org=orgId(req);await loadMembership(ctx,org);
  const industry=typeof req.query.industry==='string'?oneOf(req.query.industry,'Industry',['trade','claims','medical','finance'] as const):undefined;
  const query=new URLSearchParams({select:'id,case_id,industry,task_type,status,output,model_name,prompt_version_id,created_at',organization_id:'eq.'+org,order:'created_at.desc',limit:'200'});
  if(industry)query.set('industry','eq.'+industry);
  const runs=await rest('industry_ai_runs?'+query.toString(),ctx);
  res.json({runs});
}));
router.post('/organizations/:orgId/improvement/feedback',authRequired,handle(async(req,res,ctx)=>{
  const org=orgId(req);await requireRole(ctx,org,['admin','supervisor','specialist']);
  const parsed=FeedbackCreateSchema.safeParse(req.body);if(!parsed.success)throw new HttpError(400,'Feedback fields are invalid.');
  const input=parsed.data;
  if(input.taskId){const taskRows=await rest('tasks?select=id&organization_id=eq.'+org+'&case_id=eq.'+input.caseId+'&id=eq.'+input.taskId+'&limit=1',ctx);if(!Array.isArray(taskRows)||!taskRows.length)throw new HttpError(400,'The linked task must belong to the selected case.');}
  const runRows=await rest('industry_ai_runs?select=id,case_id,industry,task_type,jurisdiction,output,request_snapshot&organization_id=eq.'+org+'&id=eq.'+input.aiRunId+'&limit=1',ctx);
  if(!Array.isArray(runRows)||!runRows.length)throw new HttpError(404,'AI run not found in this organization.');
  const run=runRows[0] as JsonObject;
  if(run.case_id!==input.caseId||run.industry!==input.industry||run.task_type!==input.workflowType)throw new HttpError(400,'Feedback must match the selected organization AI run.');
  const output=run.output&&typeof run.output==='object'?run.output as JsonObject:{};
  const fields=Array.isArray(output.extracted_fields)?output.extracted_fields as JsonObject[]:[];
  const field=fields.find(f=>String(f.field_name).toLowerCase()===input.fieldKey.toLowerCase());
  if(!field)throw new HttpError(400,'Choose a field present in the AI run output.');
  const suggestedValue=field.extracted_value;
  const correctedValue=input.feedbackType==='suggestion_approved'?suggestedValue:input.correctedValue;
  const snapshot=run.request_snapshot&&typeof run.request_snapshot==='object'?run.request_snapshot as JsonObject:{};
  const evaluationInput:JsonObject={...snapshot,caseId:input.caseId,taskType:String(run.task_type),jurisdiction:run.jurisdiction??null};
  if(!Array.isArray(evaluationInput.documents)||!evaluationInput.documents.length)throw new HttpError(409,'This AI run predates evaluation input retention and cannot be used for a regression case.');
  if(JSON.stringify(evaluationInput).length>90000)throw new HttpError(413,'The evaluation snapshot is too large.');
  const created=await rest('improvement_feedback?select=id,organization_id,case_id,task_id,ai_run_id,industry,workflow_type,field_key,feedback_type,status,created_at',ctx,'POST',{
    organization_id:org,case_id:input.caseId,task_id:input.taskId??null,ai_run_id:input.aiRunId,industry:input.industry,
    workflow_type:input.workflowType,field_key:field.field_name,feedback_type:input.feedbackType,suggested_value:suggestedValue,
    corrected_value:correctedValue??null,rationale:input.rationale,evaluation_input:evaluationInput,
    status:'submitted',submitted_by:ctx.user.id
  },'return=representation');
  if(!Array.isArray(created)||!created.length)throw new HttpError(503,'Feedback could not be saved.');
  res.status(201).json({feedback:created[0]});
}));
router.patch('/organizations/:orgId/improvement/feedback/:feedbackId',authRequired,handle(async(req,res,ctx)=>{
  const org=orgId(req);await requireRole(ctx,org,['admin','supervisor']);
  const feedbackId=uuid(req.params.feedbackId,'Feedback ID');
  const parsed=FeedbackReviewSchema.safeParse(req.body);if(!parsed.success)throw new HttpError(400,'Feedback review is invalid.');
  const pendingRows=await rest('improvement_feedback?select=feedback_type,corrected_value,suggested_value&organization_id=eq.'+org+'&id=eq.'+feedbackId+'&status=eq.submitted&limit=1',ctx);
  if(!Array.isArray(pendingRows)||!pendingRows.length)throw new HttpError(404,'Pending feedback not found in this organization.');
  const pending=pendingRows[0] as JsonObject;
  const createsCase=parsed.data.status==='approved'
    &&(['correction','suggestion_approved'].includes(String(pending.feedback_type)))
    &&(pending.corrected_value!==null||pending.feedback_type==='suggestion_approved');
  const result=await rpc('review_improvement_feedback',ctx,{target_org_id:org,target_feedback_id:feedbackId,target_status:parsed.data.status,target_notes:parsed.data.reviewNotes});
  res.json({feedbackId:uuid(result,'Feedback ID'),status:parsed.data.status,evaluationCaseCreated:createsCase});
}));
router.post('/organizations/:orgId/improvement/prompts',authRequired,handle(async(req,res,ctx)=>{
  const org=orgId(req);await requireRole(ctx,org,['admin','supervisor']);
  const parsed=PromptDraftSchema.safeParse(req.body);if(!parsed.success)throw new HttpError(400,'Prompt version is invalid.');
  const p=parsed.data;
  const versions=await rest('improvement_prompt_versions?select=version&organization_id=eq.'+org+'&industry=eq.'+p.industry+'&order=version.desc&limit=1',ctx);
  const version=Array.isArray(versions)&&versions.length?Number((versions[0] as JsonObject).version)+1:1;
  const rows=await rest('improvement_prompt_versions?select=id,industry,version,status,created_at',ctx,'POST',{
    organization_id:org,industry:p.industry,version,system_prompt:p.systemPrompt,domain_config:p.domainConfig,status:'draft',created_by:ctx.user.id
  },'return=representation');
  if(!Array.isArray(rows)||!rows.length)throw new HttpError(503,'Prompt draft could not be saved.');
  res.status(201).json({promptVersion:rows[0]});
}));
router.post('/organizations/:orgId/improvement/evaluations',authRequired,handle(async(req,res,ctx)=>{
  const org=orgId(req);await requireRole(ctx,org,['admin','supervisor']);
  const evaluationServiceKey=serviceRoleKey();
  const parsed=EvaluationRequestSchema.safeParse(req.body);if(!parsed.success)throw new HttpError(400,'Evaluation request is invalid.');
  const {industry,promptVersionId}=parsed.data;
  const candidates=await rest('improvement_prompt_versions?select=id,industry,version,system_prompt,domain_config,status&organization_id=eq.'+org+'&id=eq.'+promptVersionId+'&limit=1',ctx);
  if(!Array.isArray(candidates)||!candidates.length)throw new HttpError(404,'Prompt version not found in this organization.');
  const candidate=candidates[0] as JsonObject;if(candidate.industry!==industry||candidate.status!=='draft')throw new HttpError(409,'Evaluate a draft for the selected industry.');
  const baselineRows=await rest('improvement_prompt_versions?select=id,system_prompt,domain_config&organization_id=eq.'+org+'&industry=eq.'+industry+'&status=eq.active&limit=1',ctx);
  const baseline=Array.isArray(baselineRows)&&baselineRows.length?baselineRows[0] as JsonObject:null;
  const caseRows=await rest('improvement_evaluation_cases?select=id,approved_feedback_id,industry,workflow_type,field_key,expected_value,evaluation_input&organization_id=eq.'+org+'&industry=eq.'+industry+'&order=created_at.asc&limit=20',ctx);
  const cases=Array.isArray(caseRows)?caseRows as JsonObject[]:[];
  let baselineCorrect=0,candidateCorrect=0,baseErrors=0,candidateErrors=0,baseEscalated=0,candidateEscalated=0;
  let baselineLatency=0,candidateLatency=0,inputTokens=0,outputTokens=0;
  const caseResults:JsonObject[]=[];
  if(industry==='medical'&&!await healthcarePrivacyVerified(ctx,org))throw new HttpError(403,'Medical regression evaluation requires verified healthcare privacy controls.');
  for(const item of cases){
    const snapshot=item.evaluation_input as JsonObject,docInputs=Array.isArray(snapshot.documents)?snapshot.documents as JsonObject[]:[];
    const caseId=uuid(snapshot.caseId,'Evaluation case ID');
    const docIds=docInputs.map(d=>uuid(d.id,'Evaluation document ID'));
    const sourceRows=docIds.length?await rest('documents?select=id,file_name,scan_status,storage_key,media_type&organization_id=eq.'+org+'&case_id=eq.'+caseId+'&industry=eq.'+industry+'&id=in.('+docIds.join(',')+')',ctx):[];
    const sourceMap=new Map(Array.isArray(sourceRows)?(sourceRows as JsonObject[]).map(row=>[String(row.id),row]):[]);
    const docs=[];
    for(const d of docInputs){
      const id=String(d.id),source=sourceMap.get(id);
      if(!source||source.scan_status!=='clean')throw new HttpError(409,'An approved evaluation source is unavailable or no longer scan-cleared.');
      const mime=String(source.media_type),media=/^(application\/pdf|image\/(jpeg|png|webp))$/i.test(mime)
        ?await documentMediaForGemini(ctx,String(source.storage_key),mime):undefined;
      docs.push({id,fileName:String(source.file_name),classification:String(d.classification),contentText:String(d.contentText??''),media,
        extractedFactsSummary:Array.isArray(d.facts)?JSON.stringify(d.facts):undefined});
    }
    const knowledge=Array.isArray(snapshot.approvedKnowledge)?snapshot.approvedKnowledge as JsonObject[]:[];
    const validations=Array.isArray(snapshot.deterministicValidations)?snapshot.deterministicValidations as JsonObject[]:[];
    const baseRequest={industry:toContractIndustry(industry as IndustryId),taskType:String(snapshot.taskType??item.workflow_type),jurisdiction:typeof snapshot.jurisdiction==='string'?snapshot.jurisdiction:null,
      userPrompt:String(snapshot.userPrompt??'Evaluate this approved tenant-scoped case using its original workflow.'),documents:docs,
      approvedKnowledge:knowledge.map(k=>({id:String(k.id),title:String(k.title),jurisdiction:String(k.jurisdiction),sourceReference:String(k.sourceReference),content:String(k.content)})),
      deterministicValidations:validations.map(v=>({ruleId:String(v.ruleId),ruleTitle:String(v.ruleTitle),severity:String(v.severity),message:String(v.message)}))};
    let base:Awaited<ReturnType<typeof runSharedIntelligencePipeline>>,next:Awaited<ReturnType<typeof runSharedIntelligencePipeline>>;
    try{
      base=await runSharedIntelligencePipeline({...baseRequest,systemPromptOverride:baseline?String(baseline.system_prompt):undefined,domainConfigOverride:baseline&&baseline.domain_config&&typeof baseline.domain_config==='object'?baseline.domain_config as JsonObject:undefined});
      next=await runSharedIntelligencePipeline({...baseRequest,systemPromptOverride:String(candidate.system_prompt),domainConfigOverride:candidate.domain_config&&typeof candidate.domain_config==='object'?candidate.domain_config as JsonObject:undefined});
    }catch{throw new HttpError(503,'A regression model run failed; no evaluation result was recorded.');}
    const expected=String(item.expected_value??'').trim().toLowerCase();
    const matches=(result:typeof base)=>result.output.extracted_fields.some(f=>f.field_name.toLowerCase()===String(item.field_key).toLowerCase()&&f.extracted_value.trim().toLowerCase()===expected);
    const baseMatch=matches(base),nextMatch=matches(next);
    if(baseMatch)baselineCorrect++;if(nextMatch)candidateCorrect++;
    if(!base.contractValidation.valid||base.output.status==='cannot_determine')baseErrors++;
    if(!next.contractValidation.valid||next.output.status==='cannot_determine')candidateErrors++;
    if(base.output.status==='escalated')baseEscalated++;if(next.output.status==='escalated')candidateEscalated++;
    baselineLatency+=base.latencyMs;candidateLatency+=next.latencyMs;
    inputTokens+=base.usage.inputTokens+next.usage.inputTokens;outputTokens+=base.usage.outputTokens+next.usage.outputTokens;
    caseResults.push({evaluationCaseId:item.id,baselineCorrect:baseMatch,candidateCorrect:nextMatch,baselineStatus:base.output.status,candidateStatus:next.output.status});
  }
  const count=cases.length,accuracy=compareEvaluationAccuracy(baselineCorrect,candidateCorrect,count);
  const baselineErrorRate=count?baseErrors/count:0,candidateErrorRate=count?candidateErrors/count:0;
  const status=count<5?'insufficient_cases':candidateCorrect>=baselineCorrect&&candidateErrorRate<=baselineErrorRate?'passed':'failed';
  const metrics={...accuracy,caseCount:count,baselineCorrect,candidateCorrect,baselineValidationErrorRate:baselineErrorRate,candidateValidationErrorRate:candidateErrorRate,
    baselineEscalationRate:count?baseEscalated/count:null,candidateEscalationRate:count?candidateEscalated/count:null,
    baselineAverageProcessingTimeMs:count?Math.round(baselineLatency/count):null,candidateAverageProcessingTimeMs:count?Math.round(candidateLatency/count):null,
    inputTokens,outputTokens,caseResults,releaseRule:'At least 5 approved cases, no lower exact-field accuracy, and no higher validation/cannot-determine rate.'};
  const saved=await supabase('/rest/v1/improvement_evaluation_runs?select=id,industry,status,metrics,case_count,created_at',evaluationServiceKey,{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify({
    organization_id:org,industry,baseline_prompt_version_id:baseline?.id??null,candidate_prompt_version_id:promptVersionId,
    status,metrics,case_count:count,created_by:ctx.user.id,server_verified:true
  })});
  if(!Array.isArray(saved)||!saved.length)throw new HttpError(503,'Evaluation report could not be saved.');
  res.status(201).json({evaluationRun:saved[0]});
}));
router.post('/organizations/:orgId/improvement/prompts/:promptId/release',authRequired,handle(async(req,res,ctx)=>{
  const org=orgId(req);await requireRole(ctx,org,['admin']);const promptId=uuid(req.params.promptId,'Prompt version ID');
  const b=bodyObject(req.body),evaluationRunId=uuid(b.evaluationRunId,'Evaluation run ID'),rationale=text(b.rationale,'Release rationale',3,2000);
  const approval=await rpc('transition_improvement_prompt',ctx,{target_org_id:org,target_version_id:promptId,target_eval_run_id:evaluationRunId,target_action:'activate',target_rationale:rationale});
  res.status(201).json({approvalId:uuid(approval,'Release approval ID'),action:'activate'});
}));
router.post('/organizations/:orgId/improvement/prompts/:promptId/rollback',authRequired,handle(async(req,res,ctx)=>{
  const org=orgId(req);await requireRole(ctx,org,['admin']);const promptId=uuid(req.params.promptId,'Prompt version ID');
  const b=bodyObject(req.body),rationale=text(b.rationale,'Rollback rationale',3,2000);
  const approval=await rpc('transition_improvement_prompt',ctx,{target_org_id:org,target_version_id:promptId,target_eval_run_id:null,target_action:'rollback',target_rationale:rationale});
  res.status(201).json({approvalId:uuid(approval,'Release approval ID'),action:'rollback'});
}));

router.post('/integrations/shopify/webhooks/privacy',asyncHandler(async(req,res)=>{
 const rawBody=(req as PlatformRequest).rawBody??(Buffer.isBuffer(req.body)?req.body:undefined);
 if(!rawBody||rawBody.length>2_000_000)throw new HttpError(400,'Shopify privacy webhook body is missing or too large.');
 const topic=String(req.headers['x-shopify-topic']??'').toLowerCase(),shopHeader=String(req.headers['x-shopify-shop-domain']??'');
 if(!shopifyAdapter.isConfigured())throw new HttpError(503,'Shopify webhook verification is not configured.');
 if(!['customers/data_request','customers/redact','shop/redact'].includes(topic))throw new HttpError(400,'Unexpected Shopify privacy webhook topic.');
 let shop:string,payload:JsonObject;try{shop=normalizeShopifyDomain(shopHeader);payload=bodyObject(JSON.parse(rawBody.toString('utf8')));const payloadShop=normalizeShopifyDomain(String(payload.myshopify_domain??payload.shop_domain??''));if(payloadShop!==shop)throw new Error('Shop mismatch');}catch{throw new HttpError(400,'Shopify privacy webhook store identity is invalid.');}
 try{await shopifyAdapter.verifyWebhook({headers:{'x-shopify-hmac-sha256':String(req.headers['x-shopify-hmac-sha256']??''),'x-shopify-webhook-id':String(req.headers['x-shopify-webhook-id']??'')},body:rawBody});}catch{throw new HttpError(401,'Shopify privacy webhook signature or delivery ID is invalid.');}
 const deliveryId=String(req.headers['x-shopify-webhook-id']??''),digest=crypto.createHash('sha256').update(rawBody).digest('hex');
 const connections=await serviceRest('/rest/v1/integration_connections?select=id,organization_id&provider_id=eq.shopify&external_account_ref=eq.'+encodeURIComponent(shop));
 if(Array.isArray(connections))for(const item of connections as JsonObject[]){
  const org=String(item.organization_id),connectionId=String(item.id);
  const saved=await serviceRest('/rest/v1/integration_webhook_events?on_conflict=organization_id,connection_id,delivery_id',{organization_id:org,connection_id:connectionId,provider_id:'shopify',delivery_id:deliveryId,payload_sha256:digest,status:'received'},'POST','resolution=ignore-duplicates,return=representation');
  if(!Array.isArray(saved)||!saved.length)continue;
  if(topic==='customers/redact'){
   const customer=payload.customer&&typeof payload.customer==='object'?payload.customer as JsonObject:{};
   const customerId=String(customer.id??payload.customer_id??'');
   if(customerId)await serviceRest('/rest/v1/integration_external_records?organization_id=eq.'+org+'&provider_id=eq.shopify&external_id=in.('+encodeURIComponent(customerId)+','+encodeURIComponent('gid://shopify/Customer/'+customerId)+')',undefined,'DELETE');
  }
  if(topic==='shop/redact'){
   await serviceRest('/rest/v1/integration_external_records?organization_id=eq.'+org+'&provider_id=eq.shopify',undefined,'DELETE');
   await serviceRest('/rest/v1/integration_credentials?organization_id=eq.'+org+'&connection_id=eq.'+connectionId,undefined,'DELETE');
   await serviceRest('/rest/v1/integration_connections?organization_id=eq.'+org+'&id=eq.'+connectionId,{status:'revoked',external_account_ref:null,last_error_code:null,updated_at:new Date().toISOString()},'PATCH','return=minimal');
  }
  await serviceRest('/rest/v1/integration_webhook_events?organization_id=eq.'+org+'&connection_id=eq.'+connectionId+'&delivery_id=eq.'+encodeURIComponent(deliveryId),{status:'processed',processed_at:new Date().toISOString()},'PATCH','return=minimal');
  await serviceRest('/rest/v1/integration_activity_logs',{organization_id:org,connection_id:connectionId,provider_id:'shopify',action:topic==='shop/redact'?'disconnected':'webhook_received',outcome:'success',summary:topic==='shop/redact'?'Shopify shop-redact request processed; organization-scoped Shopify records and credentials were erased.':'Shopify privacy request processed; no customer personal fields are retained in EXPERTOS.',metadata:{topic,delivery_hash:crypto.createHash('sha256').update(deliveryId).digest('hex')}},'POST','return=minimal');
  if(topic==='shop/redact')await serviceRest('/rest/v1/audit_events',{organization_id:org,action:'integration.shop_data_erased',entity_type:'integration_connection',entity_id:connectionId,metadata:{provider_id:'shopify',source:'shop_redact_webhook'}},'POST','return=minimal');
 }
 res.status(202).json({accepted:true,topic,matchedConnections:Array.isArray(connections)?connections.length:0,customerPersonalDataStored:false});
}));
router.post('/integrations/shopify/webhooks/app-uninstalled',asyncHandler(async(req,res)=>{
 const rawBody=(req as PlatformRequest).rawBody??(Buffer.isBuffer(req.body)?req.body:undefined);
 if(!rawBody||rawBody.length>2_000_000)throw new HttpError(400,'Shopify webhook body is missing or too large.');
 const shopHeader=String(req.headers['x-shopify-shop-domain']??''),topic=String(req.headers['x-shopify-topic']??'').toLowerCase();
 if(!shopifyAdapter.isConfigured())throw new HttpError(503,'Shopify webhook verification is not configured.');
 if(topic!=='app/uninstalled')throw new HttpError(400,'Unexpected Shopify webhook topic.');
 let shop:string,payload:JsonObject;try{shop=normalizeShopifyDomain(shopHeader);payload=bodyObject(JSON.parse(rawBody.toString('utf8')));const payloadShop=normalizeShopifyDomain(String(payload.myshopify_domain??payload.shop_domain??''));if(payloadShop!==shop)throw new Error('Shop mismatch');}catch{throw new HttpError(400,'Shopify webhook store identity is invalid.');}
 try{await shopifyAdapter.verifyWebhook({headers:{'x-shopify-hmac-sha256':String(req.headers['x-shopify-hmac-sha256']??''),'x-shopify-webhook-id':String(req.headers['x-shopify-webhook-id']??'')},body:rawBody});}catch{throw new HttpError(401,'Shopify webhook signature or delivery ID is invalid.');}
 const deliveryId=String(req.headers['x-shopify-webhook-id']??''),digest=crypto.createHash('sha256').update(rawBody).digest('hex');
 const connections=await serviceRest('/rest/v1/integration_connections?select=id,organization_id,provider_id&provider_id=eq.shopify&external_account_ref=eq.'+encodeURIComponent(shop));
 if(!Array.isArray(connections)){res.status(202).json({accepted:true,matchedConnections:0});return;}
 for(const item of connections as JsonObject[]){
  const org=String(item.organization_id),connectionId=String(item.id);
  const saved=await serviceRest('/rest/v1/integration_webhook_events?on_conflict=organization_id,connection_id,delivery_id',{organization_id:org,connection_id:connectionId,provider_id:'shopify',delivery_id:deliveryId,payload_sha256:digest,status:'received'},'POST','resolution=ignore-duplicates,return=representation');
  if(!Array.isArray(saved)||!saved.length)continue;
  await serviceRest('/rest/v1/integration_credentials?organization_id=eq.'+org+'&connection_id=eq.'+connectionId,undefined,'DELETE');
  await serviceRest('/rest/v1/integration_connections?organization_id=eq.'+org+'&id=eq.'+connectionId,{status:'revoked',last_error_code:null,updated_at:new Date().toISOString()},'PATCH','return=minimal');
  await serviceRest('/rest/v1/integration_webhook_events?organization_id=eq.'+org+'&connection_id=eq.'+connectionId+'&delivery_id=eq.'+encodeURIComponent(deliveryId),{status:'processed',processed_at:new Date().toISOString()},'PATCH','return=minimal');
  await serviceRest('/rest/v1/integration_activity_logs',{organization_id:org,connection_id:connectionId,provider_id:'shopify',action:'disconnected',outcome:'success',summary:'Shopify confirmed app uninstall; encrypted credentials were removed.',metadata:{delivery_hash:crypto.createHash('sha256').update(deliveryId).digest('hex'),remote_revocation_confirmed:true}},'POST','return=minimal');
  await serviceRest('/rest/v1/audit_events',{organization_id:org,action:'integration.disconnected',entity_type:'integration_connection',entity_id:connectionId,metadata:{provider_id:'shopify',remote_revocation_confirmed:true,source:'shopify_app_uninstalled_webhook'}},'POST','return=minimal');
 }
 res.status(202).json({accepted:true,matchedConnections:connections.length,processed:true});
}));
router.post('/integrations/webhooks/:providerId/:connectionId',asyncHandler(async(req,res)=>{
 const providerId=text(req.params.providerId,'Provider ID',2,80),connectionId=uuid(req.params.connectionId,'Connection ID'),rawBody=(req as PlatformRequest).rawBody??(Buffer.isBuffer(req.body)?req.body:undefined);
 if(!rawBody||rawBody.length>2_000_000)throw new HttpError(400,'Webhook body is missing or too large.');
 const adapter=connectorRegistry.get(providerId);if(!adapter)throw new HttpError(404,'Webhook adapter is not enabled for this provider.');
 const rows=await serviceRest('/rest/v1/integration_connections?select=id,organization_id,status&provider_id=eq.'+providerId+'&id=eq.'+connectionId+'&limit=1');
 if(!Array.isArray(rows)||!rows.length)throw new HttpError(404,'Integration connection not found.');
 const connection=rows[0] as JsonObject;if(connection.status!=='connected')throw new HttpError(409,'Integration connection is not active.');
 const headers:Record<string,string|undefined>={};for(const [key,value] of Object.entries(req.headers))headers[key]=Array.isArray(value)?value.join(','):value;
 const verified=await adapter.verifyWebhook({headers,body:rawBody}),deliveryId=text(verified.deliveryId,'Webhook delivery ID',1,300);
 const digest=crypto.createHash('sha256').update(rawBody).digest('hex');
 const saved=await serviceRest('/rest/v1/integration_webhook_events?on_conflict=organization_id,connection_id,delivery_id',{organization_id:connection.organization_id,connection_id:connectionId,provider_id:providerId,delivery_id:deliveryId,payload_sha256:digest,status:'received'},'POST','resolution=ignore-duplicates,return=representation');
 const accepted=Array.isArray(saved)&&saved.length>0;
 if(accepted)await serviceRest('/rest/v1/integration_activity_logs',{organization_id:connection.organization_id,connection_id:connectionId,provider_id:providerId,action:'webhook_received',outcome:'success',summary:'Provider webhook signature verified and event persisted; worker processing is not enabled.',metadata:{delivery_hash:crypto.createHash('sha256').update(deliveryId).digest('hex')}},'POST','return=minimal');
 res.status(202).json({accepted:true,duplicate:!accepted,persisted:true,processing:accepted?'awaiting_worker':'duplicate'});
}));
export const platformRouter = router;

export function platformErrorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (res.headersSent) return;
  if (err instanceof HttpError) { res.status(err.status).json({error:err.message}); return; }
  const status = typeof err === 'object' && err !== null && 'status' in err && Number.isInteger((err as {status?:unknown}).status)
    ? Number((err as {status:number}).status) : 500;
  const message = status===413 ? 'The upload exceeds the 20 MB limit.' : status===400 ? 'The request body is invalid.' : 'The request could not be completed.';
  res.status(status>=500?500:status).json({error:message});
}
).test(suffix))configured.pathname=prefix+'/'+providerId;
 return configured.toString();
}

function scanWebhookSecret(): string { return secret('DOCUMENT_SCAN_WEBHOOK_SECRET'); }
function validateUploadSignature(mime:string,bytes:Buffer):void {
 const ascii=bytes.toString('latin1',0,Math.min(bytes.length,8));
 const valid=mime==='application/pdf'?ascii.startsWith('%PDF-'):
  mime==='image/png'?bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):
  mime==='image/jpeg'?bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff:
  mime==='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'?bytes[0]===0x50&&bytes[1]===0x4b&&bytes[2]===0x03&&bytes[3]===0x04:
  (mime==='text/plain'||mime==='text/csv')&&!bytes.includes(0)&&!bytes.toString('utf8').includes('\\ufffd');
 if(!valid)throw new HttpError(415,'The uploaded file content does not match its declared file type.');
}
function verifyScanSignature(req:Request):void {
 const timestamp=String(req.headers['x-scan-timestamp']??''),signature=String(req.headers['x-scan-signature']??'');
 const raw=(req as Request&{rawBody?:Buffer}).rawBody;
 if(!verifyScanCallbackSignature(scanWebhookSecret(),timestamp,raw,signature))throw new HttpError(401,'Invalid or expired scanner signature.');
}

function bodyObject(value: unknown): JsonObject {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new HttpError(400, 'A JSON object is required.');
  return value as JsonObject;
}
function text(value: unknown, label: string, min = 1, max = 500): string {
  if (typeof value !== 'string') throw new HttpError(400, `${label} must be text.`);
  const result = value.trim();
  if (result.length < min || result.length > max) throw new HttpError(400, `${label} must be between ${min} and ${max} characters.`);
  return result;
}
function maybeText(value: unknown, label: string, max = 500): string | undefined {
  if (value === undefined || value === null) return undefined;
  return text(value, label, 0, max);
}
function oneOf<T extends string>(value: unknown, label: string, choices: readonly T[]): T {
  if (typeof value !== 'string' || !choices.includes(value as T)) throw new HttpError(400, `${label} is invalid.`);
  return value as T;
}
function uuid(value: unknown, label: string): string {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new HttpError(400, `${label} must be a valid ID.`);
  }
  return value;
}
function email(value: unknown): string {
  const result = text(value, 'Email', 3, 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result)) throw new HttpError(400, 'Email address is invalid.');
  return result;
}
function industries(value: unknown): Industry[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 4) throw new HttpError(400, 'Choose one or more enabled industries.');
  return [...new Set(value.map(v => oneOf(v, 'Industry', ['trade','claims','medical','finance'] as const)))];
}
function tokenFrom(req: Request): string {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) throw new HttpError(401, 'Sign in is required.');
  return header.slice(7).trim();
}
function current(req: Request): PlatformContext {
  const ctx = (req as PlatformRequest).platform;
  if (!ctx) throw new HttpError(401, 'Sign in is required.');
  return ctx;
}
function asyncHandler(fn: (req: Request, res: Response) => Promise<void>) {
  return (req: Request, res: Response, next: NextFunction) => {
    void fn(req, res).catch(next);
  };
}

async function supabase(path: string, token: string, init: RequestInit = {}): Promise<unknown> {
  const headers = new Headers(init.headers);
  headers.set('apikey', anonKey());
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  let response: globalThis.Response;
  try {
    response = await fetch(`${supabaseUrl()}${path}`, { ...init, headers, signal: AbortSignal.timeout(15000) });
  } catch {
    throw new HttpError(503, 'Identity or data service is temporarily unavailable.');
  }
  const raw = await response.text();
  let data: unknown = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { data = null; }
  if (!response.ok) {
    const status = response.status === 401 ? 401 : response.status === 403 ? 403 : response.status >= 500 ? 503 : 400;
    const message = status >= 500 ? 'Identity or data service is temporarily unavailable.' : 'The request was rejected by the identity or data service.';
    throw new HttpError(status, message);
  }
  return data;
}

async function serviceRest(path:string,body?:unknown,method='GET',prefer?:string):Promise<unknown>{
 const serviceKey=env('SUPABASE_SERVICE_ROLE_KEY'),headers=new Headers({apikey:serviceKey,Authorization:'Bearer '+serviceKey});
 if(prefer)headers.set('Prefer',prefer);if(body!==undefined)headers.set('Content-Type','application/json');
 const response=await fetch(supabaseUrl()+path,{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(15000)});
 const raw=await response.text();let data:unknown=null;try{data=raw?JSON.parse(raw):null;}catch{data=null;}
 if(!response.ok)throw new HttpError(response.status>=500?503:400,'Secure integration storage request failed.');
 return data;
}
async function rest(path: string, ctx: PlatformContext, method = 'GET', body?: unknown, prefer?: string): Promise<unknown> {
  const headers = new Headers();
  if (prefer) headers.set('Prefer', prefer);
  return supabase(`/rest/v1/${path}`, ctx.token, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
async function rpc(name: string, ctx: PlatformContext, body: JsonObject): Promise<unknown> {
  return supabase(`/rest/v1/rpc/${name}`, ctx.token, { method: 'POST', body: JSON.stringify(body) });
}
function orgId(req: Request): string { return uuid(req.params.orgId, 'Organization ID'); }

async function loadMembership(ctx: PlatformContext, id: string): Promise<Role> {
  const rows = await rest(
    `organization_memberships?select=role&organization_id=eq.${id}&user_id=eq.${ctx.user.id}&status=eq.active&limit=1`,
    ctx,
  );
  if (!Array.isArray(rows) || !rows.length) throw new HttpError(403, 'You do not have access to this organization.');
  return oneOf((rows[0] as JsonObject).role, 'Role', ['admin','supervisor','specialist','operator'] as const);
}
async function requireRole(ctx: PlatformContext, id: string, allowed: readonly Role[]): Promise<void> {
  const role = await loadMembership(ctx, id);
  if (!allowed.includes(role)) throw new HttpError(403, 'Your role cannot perform this action.');
}
async function requireOrganizationMember(ctx: PlatformContext, org: string, userId: string): Promise<void> {
  const rows = await rest(`organization_memberships?select=id&organization_id=eq.${org}&user_id=eq.${userId}&status=eq.active&limit=1`, ctx);
  if (!Array.isArray(rows) || !rows.length) throw new HttpError(400, 'The selected user is not an active member of this organization.');
}
async function organization(ctx: PlatformContext, id: string): Promise<JsonObject> {
  const rows = await rest(`organizations?select=*&id=eq.${id}&limit=1`, ctx);
  if (!Array.isArray(rows) || !rows.length) throw new HttpError(404, 'Organization not found.');
  return rows[0] as JsonObject;
}
async function ensureProfile(token:string,user:{id:string,email:string,fullName:string}):Promise<PlatformUser>{
  const rows=await supabase(`/rest/v1/profiles?select=id,email,full_name,title,created_at&id=eq.${user.id}&limit=1`,token);
  if(Array.isArray(rows)&&rows.length){
    const row=rows[0] as JsonObject;
    return {id:user.id,email:String(row.email),fullName:String(row.full_name??''),title:String(row.title??''),createdAt:String(row.created_at)};
  }
  await supabase('/rest/v1/profiles',token,{method:'POST',body:JSON.stringify({id:user.id,email:user.email,full_name:user.fullName,title:''}),headers:{Prefer:'return=minimal'}});
  return {id:user.id,email:user.email,fullName:user.fullName,title:'',createdAt:new Date().toISOString()};
}
async function sessionOrganizations(ctx:PlatformContext):Promise<Array<{organization:JsonObject;role:unknown}>>{
  const rows=await rest(`organization_memberships?select=organization_id,role&user_id=eq.${ctx.user.id}&status=eq.active`,ctx);
  return Array.isArray(rows)?await Promise.all(rows.map(async item=>{
    const membership=item as JsonObject;
    return {organization:await organization(ctx,String(membership.organization_id)),role:membership.role};
  })):[];
}
async function loadSupabaseContext(token:string):Promise<PlatformContext>{
  const user=bodyObject(await supabase('/auth/v1/user',token));
  const id=uuid(user.id,'User ID');const userEmail=email(user.email);
  const metadata=user.user_metadata&&typeof user.user_metadata==='object'?user.user_metadata as JsonObject:{};
  const fullName=typeof metadata.full_name==='string'?metadata.full_name.slice(0,160):'';
  return {token,user:await ensureProfile(token,{id,email:userEmail,fullName})};
}
const googleGmailAdapter=new GoogleGmailAdapter();
connectorRegistry.register(googleGmailAdapter);
const googleDriveAdapter=new GoogleWorkspaceAdapter('google-drive');connectorRegistry.register(googleDriveAdapter);
const googleCalendarAdapter=new GoogleWorkspaceAdapter('google-calendar');connectorRegistry.register(googleCalendarAdapter);
const router = Router();

const authRequired = asyncHandler(async (req, _res) => {
  const token = tokenFrom(req);
  const user = bodyObject(await supabase('/auth/v1/user', token));
  const id = uuid(user.id, 'User ID');
  const userEmail = email(user.email);
  const metadata = user.user_metadata && typeof user.user_metadata === 'object' ? user.user_metadata as JsonObject : {};
  const fullName = typeof metadata.full_name === 'string' ? metadata.full_name.slice(0,160) : '';
  const profile = await ensureProfile(token, {id,email:userEmail,fullName});
  (req as PlatformRequest).platform = { token, user: profile };
});

function handle(fn: (req: Request, res: Response, ctx: PlatformContext) => Promise<void>) {
  return asyncHandler(async (req, res) => fn(req, res, current(req)));
}

router.post(['/auth/signup','/auth/register'], asyncHandler(async (req, res) => {
  const b = bodyObject(req.body);
  const fullName = text(b.fullName, 'Full name', 2, 160);
  const userEmail = email(b.email);
  const password = text(b.password, 'Password', 12, 256);
  const result = bodyObject(await supabase('/auth/v1/signup', '', {
    method: 'POST', body: JSON.stringify({ email: userEmail, password, data: { full_name: fullName } }),
  }));
  if (!result.access_token) {
    res.status(202).json({ verificationRequired: true });
    return;
  }
  const ctx=await loadSupabaseContext(String(result.access_token));
  res.status(201).json({ token:ctx.token, accessToken:ctx.token, refreshToken:result.refresh_token, user:ctx.user, organizations:[] });
}));
router.post('/auth/login', asyncHandler(async (req, res) => {
  const b = bodyObject(req.body);
  const userEmail = email(b.email);
  const password = text(b.password, 'Password', 1, 256);
  const session = bodyObject(await supabase('/auth/v1/token?grant_type=password', '', {
    method: 'POST', body: JSON.stringify({ email: userEmail, password }),
  }));
  const ctx=await loadSupabaseContext(String(session.access_token??''));
  res.json({ token:ctx.token, accessToken:ctx.token, refreshToken:session.refresh_token, user:ctx.user, organizations:await sessionOrganizations(ctx) });
}));

router.get(['/me','/auth/me'], authRequired, handle(async (_req, res, ctx) => {
  const rows = await rest(`profiles?select=id,email,full_name,title,created_at&id=eq.${ctx.user.id}&limit=1`, ctx);
  const memberships = await rest(`organization_memberships?select=organization_id,role&user_id=eq.${ctx.user.id}&status=eq.active`, ctx);
  const orgs = Array.isArray(memberships) ? await Promise.all(memberships.map(async item => {
    const m = item as JsonObject;
    return { organization: await organization(ctx, String(m.organization_id)), role: m.role };
  })) : [];
  res.json({ user:ctx.user, profile: Array.isArray(rows) ? rows[0] ?? null : null, organizations: orgs });
}));
router.patch('/me', authRequired, handle(async (req, res, ctx) => {
  const b = bodyObject(req.body);
  const patch: JsonObject = {};
  if (b.fullName !== undefined) patch.full_name = text(b.fullName, 'Full name', 2, 160);
  if (b.title !== undefined) patch.title = text(b.title, 'Title', 0, 120);
  if (!Object.keys(patch).length) throw new HttpError(400, 'Provide a profile field to update.');
  const rows = await rest(`profiles?id=eq.${ctx.user.id}&select=id,email,full_name,title,created_at`, ctx, 'PATCH', patch, 'return=representation');
  res.json({ profile: Array.isArray(rows) ? rows[0] : null });
}));

router.get('/organizations', authRequired, handle(async (_req, res, ctx) => {
  const rows = await rest(`organization_memberships?select=organization_id,role&user_id=eq.${ctx.user.id}&status=eq.active`, ctx);
  const orgs = Array.isArray(rows) ? await Promise.all(rows.map(async item => {
    const m = item as JsonObject;
    return { organization: await organization(ctx, String(m.organization_id)), role: m.role };
  })) : [];
  res.json({ organizations: orgs });
}));
router.post('/organizations', authRequired, handle(async (req, res, ctx) => {
  const b = bodyObject(req.body);
  const name = text(b.name, 'Organization name', 2, 160);
  const country = text(b.legalCountry, 'Legal country', 2, 80);
  const primary = oneOf(b.primaryIndustry, 'Primary industry', ['trade','claims','medical','finance'] as const);
  const enabled = industries(b.enabledIndustries);
  if (!enabled.includes(primary)) throw new HttpError(400, 'Primary industry must be enabled.');
  const id = uuid(await rpc('create_organization', ctx, {
    org_name: name, org_country: country, org_primary_industry: primary, org_enabled_industries: enabled,
  }), 'Organization ID');
  res.status(201).json({ organization: await organization(ctx, id), role: 'admin' });
}));
router.get('/organizations/:orgId', authRequired, handle(async (req, res, ctx) => {
  const id = orgId(req); await loadMembership(ctx, id);
  res.json({ organization: await organization(ctx, id) });
}));
router.get('/organizations/:orgId/workspaces', authRequired, handle(async (req, res, ctx) => {
  const id = orgId(req); await loadMembership(ctx, id);
  const o = await organization(ctx, id);
  const enabled = Array.isArray(o.enabled_industries) ? o.enabled_industries : [];
  res.json({ workspaces: enabled.map(industry => ({ industry, enabled: true, href: `/workspace/${industry}` })) });
}));
router.get('/organizations/:orgId/integrations',authRequired,handle(async(req,res,ctx)=>{
 const org=orgId(req),role=await loadMembership(ctx,org);
 const [connections,syncRuns,activity]=await Promise.all([
  rest('integration_connections?select=id,provider_id,status,granted_scopes,connected_by,connected_at,last_sync_at,last_successful_sync_at,last_error_code,last_error_at,external_account_ref&organization_id=eq.'+org+'&order=updated_at.desc&limit=100',ctx),
  rest('integration_sync_runs?select=id,provider_id,status,started_at,finished_at,records_seen,records_created,records_updated,records_skipped,error_code&organization_id=eq.'+org+'&order=started_at.desc&limit=100',ctx),
  (role==='admin'||role==='supervisor'?rest('integration_activity_logs?select=id,provider_id,action,outcome,summary,metadata,created_at&organization_id=eq.'+org+'&order=created_at.desc&limit=50',ctx):Promise.resolve([]))
 ]);
 const byProvider=new Map<string,JsonObject>();if(Array.isArray(connections))for(const row of connections as JsonObject[])byProvider.set(String(row.provider_id),row);
 const latestSync=new Map<string,JsonObject>();if(Array.isArray(syncRuns))for(const row of syncRuns as JsonObject[])if(!latestSync.has(String(row.provider_id)))latestSync.set(String(row.provider_id),row);
 const integrations=INTEGRATION_CATALOG.map(provider=>{const connection=byProvider.get(provider.id),sync=latestSync.get(provider.id),adapter=connectorRegistry.get(provider.id);return {...provider,state:connection?.status??'not_connected',connectionId:connection?.id??null,grantedScopes:connection?.granted_scopes??[],connectedAt:connection?.connected_at??null,lastSyncAt:connection?.last_sync_at??null,lastSuccessfulSyncAt:connection?.last_successful_sync_at??null,lastErrorCode:connection?.last_error_code??null,lastErrorAt:connection?.last_error_at??null,lastSync:sync??null,externalAccountRef:connection?.external_account_ref??null,adapterEnabled:Boolean(adapter),adapterConfigured:adapter?.isConfigured?adapter.isConfigured():Boolean(adapter),accountVerificationEnabled:Boolean(adapter?.getAccount),resourcePreviewEnabled:Boolean(adapter?.listResources),connectedByMe:connection?.connected_by===ctx.user.id};});
 res.json({integrations,connections:Array.isArray(connections)?connections:[],activity:Array.isArray(activity)?activity:[]});
}));
router.post('/organizations/:orgId/integrations/:providerId/connect',authRequired,handle(async(req,res,ctx)=>{
 const org=orgId(req);await requireRole(ctx,org,['admin']);
 const providerId=text(req.params.providerId,'Provider ID',2,80),provider=integrationProvider(providerId);if(!provider)throw new HttpError(404,'Integration provider not found.');
 const parsed=IntegrationConnectRequestSchema.safeParse(req.body);if(!parsed.success)throw new HttpError(400,'Provide a valid access reason and requested scopes.');
 const adapter=connectorRegistry.get(providerId);if(!adapter)throw new HttpError(503,'This provider is listed, but its provider adapter is not installed.');
 if(adapter.isConfigured&&!adapter.isConfigured())throw new HttpError(503,'This provider needs server OAuth credentials before it can be connected.');
 const redirectUri=integrationOAuthRedirectUri(providerId),stateSecret=env('INTEGRATION_OAUTH_STATE_SECRET');
 const scopes=parsed.data.scopes.length?parsed.data.scopes:[...adapter.requiredScopes];
 if(scopes.some(scope=>!adapter.allowedScopes.includes(scope))||adapter.requiredScopes.some(scope=>!scopes.includes(scope)))throw new HttpError(400,'Requested permissions exceed or omit the provider adapter scope policy.');
 let forceConsent=false;
 if(adapter.requiresRefreshToken){
  const existing=await serviceRest('/rest/v1/integration_connections?select=id&organization_id=eq.'+org+'&provider_id=eq.'+providerId+'&limit=1');
  if(Array.isArray(existing)&&existing.length){const row=existing[0] as JsonObject,stored=await serviceRest('/rest/v1/integration_credentials?select=encrypted_refresh_token&organization_id=eq.'+org+'&connection_id=eq.'+row.id+'&limit=1');forceConsent=!Array.isArray(stored)||!stored.length||!(stored[0] as JsonObject).encrypted_refresh_token;}
  else forceConsent=true;
 }
 const nonce=crypto.randomUUID(),expiresAt=Math.floor(Date.now()/1000)+300,codeVerifier=adapter.supportsPkce?crypto.randomBytes(32).toString('base64url'):undefined;
 const payload=JSON.stringify({orgId:org,userId:ctx.user.id,providerId,scopes,redirectUri,nonce,codeVerifier,exp:expiresAt});
 const state=signOAuthState(payload,stateSecret),authorizationUrl=adapter.buildAuthorizationUrl({state,redirectUri,scopes,codeVerifier,forceConsent});
 await serviceRest('/rest/v1/integration_oauth_states',{nonce,organization_id:org,user_id:ctx.user.id,provider_id:providerId,expires_at:new Date(expiresAt*1000).toISOString()},'POST','return=minimal');
 await serviceRest('/rest/v1/integration_activity_logs',{organization_id:org,provider_id:providerId,actor_user_id:ctx.user.id,action:'authorization_started',outcome:'success',summary:'Administrator started provider authorization.',metadata:{requested_scopes:scopes}},'POST','return=minimal');
 res.json({authorizationUrl,status:'authorization_required',providerId,requestedScopes:scopes});
}));
function sendOAuthPopup(res:Response,providerValue:string,success:boolean):void{
 const appOrigin=new URL(env('EXPERTOS_APP_URL')).origin,providerId=/^[a-z0-9-]{1,80}$/.test(providerValue)?providerValue:'unknown',nonce=crypto.randomBytes(16).toString('hex');
 const message=JSON.stringify({type:'expertos.integration.oauth.complete',providerId,success,error:success?undefined:'authorization_failed'});
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Content-Security-Policy',"default-src 'none'; base-uri 'none'; frame-ancestors 'none'; script-src 'nonce-"+nonce+"'");
 res.status(200).type('html').send('<!doctype html><html><head><meta charset="utf-8"><title>EXPERTOS connection</title></head><body><p>Returning to EXPERTOS…</p><script nonce="'+nonce+'">if(window.opener){window.opener.postMessage('+message+','+JSON.stringify(appOrigin)+');window.close();}</script></body></html>');
}
router.get('/organizations/:orgId/integrations/:providerId/account',authRequired,handle(async(req,res,ctx)=>{
 const org=orgId(req);await loadMembership(ctx,org);const providerId=text(req.params.providerId,'Provider ID',2,80),provider=integrationProvider(providerId);if(!provider)throw new HttpError(404,'Integration provider not found.');
 const adapter=connectorRegistry.get(providerId);if(!adapter?.getAccount)throw new HttpError(501,'Account verification is not available for this provider.');
 const rows=await rest('integration_connections?select=id,status,connected_by,granted_scopes,external_account_ref&organization_id=eq.'+org+'&provider_id=eq.'+providerId+'&limit=1',ctx);
 if(!Array.isArray(rows)||!rows.length||(rows[0] as JsonObject).status!=='connected')throw new HttpError(404,'This provider is not connected to the organization.');
 const connectionOwner=(rows[0] as JsonObject).connected_by;if(connectionOwner!==ctx.user.id)throw new HttpError(403,'Only the user who authorized this account may verify it.');
 const connection=rows[0] as JsonObject,credentials=await serviceRest('/rest/v1/integration_credentials?select=encrypted_access_token,encrypted_refresh_token,token_expires_at&organization_id=eq.'+org+'&connection_id=eq.'+connection.id+'&limit=1');
 if(!Array.isArray(credentials)||!credentials.length)throw new HttpError(503,'Encrypted provider credentials are unavailable.');
 const record=credentials[0] as JsonObject,key=env('INTEGRATION_CREDENTIALS_KEY');
 const tokens=OAuthTokensSchema.parse({accessToken:decryptIntegrationSecret(JSON.parse(String(record.encrypted_access_token)),key),refreshToken:record.encrypted_refresh_token?decryptIntegrationSecret(JSON.parse(String(record.encrypted_refresh_token)),key):undefined,expiresAt:record.token_expires_at??undefined,scopes:connection.granted_scopes??[]});
 const providerData=providerId==='shopify'?{shop:normalizeShopifyDomain(String(connection.external_account_ref??''))}:undefined;
 const fresh=await freshOAuthTokens({tenantConnectionKey:org+':'+String(connection.id),tokens,adapter,providerData,persist:async next=>{
  await serviceRest('/rest/v1/integration_credentials?organization_id=eq.'+org+'&connection_id=eq.'+connection.id,{encrypted_access_token:JSON.stringify(encryptIntegrationSecret(next.accessToken,key)),encrypted_refresh_token:next.refreshToken?JSON.stringify(encryptIntegrationSecret(next.refreshToken,key)):null,token_expires_at:next.expiresAt??null,rotated_at:new Date().toISOString()},'PATCH','return=minimal');
 }});
 try{const account=await adapter.getAccount(fresh);res.json({status:'connected',account:{email:account.email??connection.external_account_ref??null}});}
 catch(error){if(typeof error==='object'&&error!==null&&'status'in error&&Number((error as {status:unknown}).status)===401){await serviceRest('/rest/v1/integration_connections?organization_id=eq.'+org+'&id=eq.'+connection.id,{status:'reauthorization_required',last_error_code:'provider_unauthorized',last_error_at:new Date().toISOString()},'PATCH','return=minimal');throw new HttpError(409,'Google authorization has expired or was revoked. Reconnect this account.');}throw error;}
}));
router.get('/organizations/:orgId/integrations/gmail/messages',authRequired,handle(async(req,res,ctx)=>{
 const org=orgId(req);await loadMembership(ctx,org);
 const rows=await rest('integration_connections?select=id,status,connected_by,granted_scopes&organization_id=eq.'+org+'&provider_id=eq.gmail&limit=1',ctx);
 if(!Array.isArray(rows)||!rows.length||(rows[0] as JsonObject).status!=='connected')throw new HttpError(404,'Gmail is not connected to this organization.');
 const connection=rows[0] as JsonObject;if(connection.connected_by!==ctx.user.id)throw new HttpError(403,'Only the user who authorized Gmail may preview its messages.');
 const credentials=await serviceRest('/rest/v1/integration_credentials?select=encrypted_access_token,encrypted_refresh_token,token_expires_at&organization_id=eq.'+org+'&connection_id=eq.'+connection.id+'&limit=1');
 if(!Array.isArray(credentials)||!credentials.length)throw new HttpError(503,'Encrypted Gmail credentials are unavailable.');
 const stored=credentials[0] as JsonObject,key=env('INTEGRATION_CREDENTIALS_KEY');
 const tokens=OAuthTokensSchema.parse({accessToken:decryptIntegrationSecret(JSON.parse(String(stored.encrypted_access_token)),key),refreshToken:stored.encrypted_refresh_token?decryptIntegrationSecret(JSON.parse(String(stored.encrypted_refresh_token)),key):undefined,expiresAt:stored.token_expires_at??undefined,scopes:connection.granted_scopes??[]});
 const fresh=await freshOAuthTokens({tenantConnectionKey:org+':'+String(connection.id),tokens,adapter:googleGmailAdapter,persist:async next=>{
  await serviceRest('/rest/v1/integration_credentials?organization_id=eq.'+org+'&connection_id=eq.'+connection.id,{encrypted_access_token:JSON.stringify(encryptIntegrationSecret(next.accessToken,key)),encrypted_refresh_token:next.refreshToken?JSON.stringify(encryptIntegrationSecret(next.refreshToken,key)):null,token_expires_at:next.expiresAt??null,rotated_at:new Date().toISOString()},'PATCH','return=minimal');
 }});
 const messages=await googleGmailAdapter.getRecentMessageMetadata(fresh);
 res.json({messages,contentIncluded:false,storedInExpertos:false});
}));
router.get('/integrations/oauth/callback/:providerId',(req,res)=>{
 const rawProvider=String(req.params.providerId??'unknown');
 void (async()=>{
  try{
   const providerId=text(rawProvider,'Provider ID',2,80),stateToken=typeof req.query.state==='string'?req.query.state:'',code=typeof req.query.code==='string'?req.query.code:'';
   const payloadText=verifyOAuthState(stateToken,env('INTEGRATION_OAUTH_STATE_SECRET'));if(!payloadText)throw new HttpError(400,'Invalid OAuth state.');
   let payload:JsonObject;try{payload=bodyObject(JSON.parse(payloadText));}catch{throw new HttpError(400,'Malformed OAuth state.');}
   const org=uuid(payload.orgId,'Organization ID'),userId=uuid(payload.userId,'User ID'),nonce=uuid(payload.nonce,'OAuth nonce');
   if(payload.providerId!==providerId||typeof payload.redirectUri!=='string'||!Array.isArray(payload.scopes))throw new HttpError(400,'OAuth callback mismatch.');
   const consumed=await serviceRest('/rest/v1/integration_oauth_states?nonce=eq.'+nonce+'&organization_id=eq.'+org+'&user_id=eq.'+userId+'&provider_id=eq.'+providerId+'&consumed_at=is.null&expires_at=gt.'+encodeURIComponent(new Date().toISOString()),{consumed_at:new Date().toISOString()},'PATCH','return=representation');
   if(!Array.isArray(consumed)||!consumed.length)throw new HttpError(409,'OAuth state was already used or expired.');
   if(typeof req.query.error==='string'||!code)throw new HttpError(400,'Authorization was cancelled.');
   const adapter=connectorRegistry.get(providerId);if(!adapter)throw new HttpError(503,'Provider adapter is not enabled.');
   if(adapter.isConfigured&&!adapter.isConfigured())throw new HttpError(503,'Provider credentials are not configured.');
   const membership=await serviceRest('/rest/v1/organization_memberships?select=id&organization_id=eq.'+org+'&user_id=eq.'+userId+'&status=eq.active&limit=1');
   if(!Array.isArray(membership)||!membership.length)throw new HttpError(403,'Authorizing user no longer has organization access.');
   const requested=payload.scopes as string[],exchanged=OAuthTokensSchema.parse(await adapter.exchangeCode({code,redirectUri:String(payload.redirectUri),codeVerifier:typeof payload.codeVerifier==='string'?payload.codeVerifier:undefined,requestedScopes:requested}));
   const priorConnections=await serviceRest('/rest/v1/integration_connections?select=id&organization_id=eq.'+org+'&provider_id=eq.'+providerId+'&limit=1');
   let priorRefresh:string|undefined;
   if(Array.isArray(priorConnections)&&priorConnections.length){
    const prior=priorConnections[0] as JsonObject,priorCredentials=await serviceRest('/rest/v1/integration_credentials?select=encrypted_refresh_token&organization_id=eq.'+org+'&connection_id=eq.'+prior.id+'&limit=1');
    if(Array.isArray(priorCredentials)&&priorCredentials.length){const value=(priorCredentials[0] as JsonObject).encrypted_refresh_token;if(typeof value==='string'&&value)priorRefresh=decryptIntegrationSecret(JSON.parse(value),env('INTEGRATION_CREDENTIALS_KEY'));}
   }
   const tokens=OAuthTokensSchema.parse({...exchanged,refreshToken:exchanged.refreshToken??priorRefresh});
   if(adapter.requiresRefreshToken&&!tokens.refreshToken)throw new HttpError(502,'Google did not provide offline access. Start the consent flow again.');
   const account=adapter.getAccount?await adapter.getAccount(tokens):undefined;
   const key=env('INTEGRATION_CREDENTIALS_KEY'),connectionRows=await serviceRest('/rest/v1/integration_connections?on_conflict=organization_id,provider_id',{organization_id:org,provider_id:providerId,status:'connected',granted_scopes:tokens.scopes,connected_by:userId,connected_at:new Date().toISOString(),external_account_ref:account?.email??account?.accountId??null,last_error_code:null},'POST','resolution=merge-duplicates,return=representation');
   if(!Array.isArray(connectionRows)||!connectionRows.length)throw new HttpError(503,'Integration connection could not be saved.');
   const connectionId=String((connectionRows[0] as JsonObject).id);
   await serviceRest('/rest/v1/integration_credentials?on_conflict=organization_id,connection_id',{organization_id:org,connection_id:connectionId,provider_id:providerId,envelope_version:1,key_id:'primary',encrypted_access_token:JSON.stringify(encryptIntegrationSecret(tokens.accessToken,key)),encrypted_refresh_token:tokens.refreshToken?JSON.stringify(encryptIntegrationSecret(tokens.refreshToken,key)):null,token_expires_at:tokens.expiresAt??null,rotated_at:new Date().toISOString()},'POST','resolution=merge-duplicates,return=minimal');
   await serviceRest('/rest/v1/integration_activity_logs',{organization_id:org,connection_id:connectionId,provider_id:providerId,actor_user_id:userId,action:'connected',outcome:'success',summary:'Provider authorization and account verification completed.'},'POST','return=minimal');
   sendOAuthPopup(res,providerId,true);
  }catch{
   try{sendOAuthPopup(res,rawProvider,false);}catch{res.status(503).type('text').send('The integration callback could not be completed. Return to EXPERTOS and try again.');}
  }
 })();
});
router.delete('/organizations/:orgId/integrations/:providerId',authRequired,handle(async(req,res,ctx)=>{
 const org=orgId(req);await requireRole(ctx,org,['admin']);const providerId=text(req.params.providerId,'Provider ID',2,80);
 const provider=integrationProvider(providerId);if(!provider)throw new HttpError(404,'Integration provider not found.');
 const rows=await rest('integration_connections?select=id,status&organization_id=eq.'+org+'&provider_id=eq.'+providerId+'&limit=1',ctx);
 if(!Array.isArray(rows)||!rows.length){res.json({disconnected:false,status:'not_connected'});return;}
 const adapter=connectorRegistry.get(providerId);if(!adapter)throw new HttpError(503,'Remote revocation is unavailable until this provider adapter is enabled. No connection state was changed.');
 const connection=rows[0] as JsonObject,credentials=await serviceRest('/rest/v1/integration_credentials?select=encrypted_access_token,encrypted_refresh_token&organization_id=eq.'+org+'&connection_id=eq.'+connection.id+'&limit=1');
 if(!Array.isArray(credentials)||!credentials.length)throw new HttpError(503,'Encrypted provider credentials are unavailable; remote revocation could not be confirmed.');
 const record=credentials[0] as JsonObject,key=env('INTEGRATION_CREDENTIALS_KEY');
 const access=record.encrypted_access_token?decryptIntegrationSecret(JSON.parse(String(record.encrypted_access_token)),key):'';
 const refresh=record.encrypted_refresh_token?decryptIntegrationSecret(JSON.parse(String(record.encrypted_refresh_token)),key):undefined;
 await adapter.revoke({accessToken:access,refreshToken:refresh,scopes:[]});
 const disconnected=await rpc('disconnect_integration',ctx,{p_organization_id:org,p_provider_id:providerId});
 if(disconnected!==true)throw new HttpError(409,'Provider access was revoked, but local connection cleanup was not confirmed.');
 res.json({disconnected:true,status:'disconnected',remoteRevocationConfirmed:true});
}));
router.patch('/organizations/:orgId', authRequired, handle(async (req, res, ctx) => {
  const id = orgId(req); await requireRole(ctx, id, ['admin']);
  const b = bodyObject(req.body); const patch: JsonObject = {};
  if (b.name !== undefined) patch.name = text(b.name, 'Organization name', 2, 160);
  if (b.legalCountry !== undefined) patch.legal_country = text(b.legalCountry, 'Legal country', 2, 80);
  if (b.primaryIndustry !== undefined) patch.primary_industry = oneOf(b.primaryIndustry, 'Primary industry', ['trade','claims','medical','finance'] as const);
  if (b.enabledIndustries !== undefined) patch.enabled_industries = industries(b.enabledIndustries);
  if (b.settings !== undefined) {
    const s = bodyObject(b.settings);
    if (JSON.stringify(s).length > 12000) throw new HttpError(400, 'Settings are too large.');
    patch.settings = s;
  }
  if (!Object.keys(patch).length) throw new HttpError(400, 'Provide organization settings to update.');
  const rows = await rest(`organizations?id=eq.${id}&select=*`, ctx, 'PATCH', patch, 'return=representation');
  res.json({ organization: Array.isArray(rows) ? rows[0] : null });
}));

router.get('/organizations/:orgId/members', authRequired, handle(async (req, res, ctx) => {
  const id = orgId(req); await loadMembership(ctx, id);
  const members = await rest(`organization_memberships?select=id,user_id,role,status,joined_at&organization_id=eq.${id}&status=eq.active&order=joined_at.asc`, ctx);
  const ids = Array.isArray(members) ? members.map(m => String((m as JsonObject).user_id)) : [];
  const profiles = ids.length ? await rest(`profiles?select=id,email,full_name,title&id=in.(${ids.join(',')})`, ctx) : [];
  const map = new Map(Array.isArray(profiles) ? profiles.map(p => [String((p as JsonObject).id),p]) : []);
  res.json({ members: Array.isArray(members) ? members.map(m => {
    const row = m as JsonObject; const p = map.get(String(row.user_id)) as JsonObject | undefined;
    return { membershipId: row.id, userId: row.user_id, role: row.role, status: row.status, joinedAt: row.joined_at,
      email: p?.email ?? '', fullName: p?.full_name ?? '', title: p?.title ?? '' };
  }) : [] });
}));
router.patch('/organizations/:orgId/members/:membershipId', authRequired, handle(async (req, res, ctx) => {
  const id=orgId(req);await requireRole(ctx,id,['admin']);
  const mid=uuid(req.params.membershipId,'Membership ID');const b=bodyObject(req.body);
  const existing=await rest(`organization_memberships?select=user_id&id=eq.${mid}&organization_id=eq.${id}&limit=1`,ctx);
  if(!Array.isArray(existing)||!existing.length)throw new HttpError(404,'Membership not found.');
  const targetUser=String((existing[0] as JsonObject).user_id);const patch:JsonObject={};
  if(b.role!==undefined)patch.role=oneOf(b.role,'Role',['admin','supervisor','specialist','operator'] as const);
  if(b.status!==undefined){
    const status=oneOf(b.status,'Membership status',['active','suspended'] as const);
    if(status==='suspended'&&targetUser===ctx.user.id)throw new HttpError(400,'You cannot suspend your own admin membership.');
    patch.status=status;
  }
  if(!Object.keys(patch).length)throw new HttpError(400,'Provide a role or membership status.');
  const rows=await rest(`organization_memberships?id=eq.${mid}&organization_id=eq.${id}&select=id,user_id,role,status`,ctx,'PATCH',patch,'return=representation');
  if(!Array.isArray(rows)||!rows.length)throw new HttpError(404,'Membership not found.');
  res.json({membership:rows[0]});
}));
router.get('/organizations/:orgId/invitations', authRequired, handle(async(req,res,ctx)=>{
  const id=orgId(req); await requireRole(ctx,id,['admin','supervisor']);
  const rows=await rest(`organization_invitations?select=id,email,role,status,invited_by,expires_at,created_at&organization_id=eq.${id}&order=created_at.desc`,ctx);
  res.json({invitations:rows});
}));
router.patch('/organizations/:orgId/invitations/:invitationId',authRequired,handle(async(req,res,ctx)=>{
  const id=orgId(req);await requireRole(ctx,id,['admin','supervisor']);
  const invitationId=uuid(req.params.invitationId,'Invitation ID');
  const rows=await rest(`organization_invitations?id=eq.${invitationId}&organization_id=eq.${id}&status=eq.pending&select=id,status`,ctx,'PATCH',{status:'revoked'},'return=representation');
  if(!Array.isArray(rows)||!rows.length)throw new HttpError(404,'Pending invitation not found.');
  res.json({invitation:rows[0]});
}));
router.post('/organizations/:orgId/invitations', authRequired, handle(async(req,res,ctx)=>{
  const id=orgId(req); await requireRole(ctx,id,['admin','supervisor']);
  const b=bodyObject(req.body); const target=email(b.email);
  const role=oneOf(b.role,'Role',['supervisor','specialist','operator'] as const);
  const inviteToken=crypto.randomBytes(32).toString('base64url');
  const invitationId=uuid(await rpc('create_org_invitation',ctx,{target_org_id:id,target_email:target,target_role:role,raw_token:inviteToken}),'Invitation ID');
  res.status(201).json({invitation:{id:invitationId,email:target,role,status:'pending',expiresAt:new Date(Date.now()+7*86400000).toISOString()},acceptanceToken:inviteToken});
}));
router.post('/invitations/accept', authRequired, handle(async(req,res,ctx)=>{
  const b=bodyObject(req.body); const raw=text(b.token,'Invitation token',32,200);
  const id=uuid(await rpc('accept_org_invitation',ctx,{raw_token:raw}),'Organization ID');
  res.json({organization:await organization(ctx,id)});
}));

router.get('/organizations/:orgId/cases', authRequired, handle(async(req,res,ctx)=>{
  const id=orgId(req); await loadMembership(ctx,id);
  const rows=await rest(`cases?select=*&organization_id=eq.${id}&order=updated_at.desc&limit=200`,ctx);
  res.json({cases:rows});
}));
router.post('/organizations/:orgId/cases', authRequired, handle(async(req,res,ctx)=>{
  const id=orgId(req); const role=await loadMembership(ctx,id);
  if(role==='operator') throw new HttpError(403,'Your role cannot create cases.');
  const b=bodyObject(req.body);
  const industry=oneOf(b.industry,'Industry',['trade','claims','medical','finance'] as const);
  const org=await organization(ctx,id); const enabled=org.enabled_industries as string[];
  if(!enabled.includes(industry)) throw new HttpError(400,'This industry workspace is not enabled for the organization.');
  const assigned=b.assignedUserId===undefined||b.assignedUserId===null?null:uuid(b.assignedUserId,'Assigned user');
  if(assigned) await requireOrganizationMember(ctx,id,assigned);
  const reference=`EXP-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const row={organization_id:id,reference_code:reference,title:text(b.title,'Case title',1,240),industry,
    workflow_type:text(b.workflowType,'Workflow type',1,120),priority:oneOf(b.priority??'medium','Priority',['low','medium','high','critical'] as const),
    assigned_user_id:assigned,due_at:parseDate(b.dueDate,'Due date'),jurisdiction:maybeText(b.jurisdiction,'Jurisdiction',120)??'',
    counterparty_name:maybeText(b.counterpartyName,'Counterparty',160)??'',summary:maybeText(b.summary,'Summary',4000)??'',created_by:ctx.user.id};
  const rows=await rest('cases?select=*',ctx,'POST',row,'return=representation');
  const created=Array.isArray(rows)?rows[0] as JsonObject:undefined;
  if(!created) throw new HttpError(503,'The case could not be saved.');
  res.status(201).json({caseRecord:created});
}));
router.patch('/organizations/:orgId/cases/:caseId', authRequired, handle(async(req,res,ctx)=>{
  const id=orgId(req); const caseId=uuid(req.params.caseId,'Case ID');
  const role=await loadMembership(ctx,id); const b=bodyObject(req.body); const patch:JsonObject={};
  if(b.title!==undefined)patch.title=text(b.title,'Title',1,240);
  if(b.status!==undefined)patch.status=oneOf(b.status,'Status',['intake','in_review','exception_flagged','awaiting_approval','approved','closed'] as const);
  if(b.priority!==undefined)patch.priority=oneOf(b.priority,'Priority',['low','medium','high','critical'] as const);
  if(b.assignedUserId!==undefined){if(!['admin','supervisor','specialist'].includes(role))throw new HttpError(403,'Your role cannot reassign cases.');patch.assigned_user_id=b.assignedUserId===null?null:uuid(b.assignedUserId,'Assigned user');}
  if(b.summary!==undefined)patch.summary=text(b.summary,'Summary',0,4000);
  if(!Object.keys(patch).length)throw new HttpError(400,'Provide case fields to update.');
  const rows=await rest(`cases?id=eq.${caseId}&organization_id=eq.${id}&select=*`,ctx,'PATCH',patch,'return=representation');
  if(!Array.isArray(rows)||!rows.length)throw new HttpError(404,'Case not found.');
}));
router.get('/organizations/:orgId/tasks',authRequired,handle(async(req,res,ctx)=>{
  const id=orgId(req);await loadMembership(ctx,id);
  const rows=await rest(`tasks?select=*&organization_id=eq.${id}&order=updated_at.desc&limit=300`,ctx);
  res.json({tasks:rows});
}));
router.post('/organizations/:orgId/tasks',authRequired,handle(async(req,res,ctx)=>{
  const id=orgId(req);const role=await loadMembership(ctx,id);if(role==='operator')throw new HttpError(403,'Your role cannot create tasks.');
  const b=bodyObject(req.body);const caseId=b.caseId===undefined||b.caseId===null?null:uuid(b.caseId,'Case ID');
  const assigned=b.assignedUserId===undefined||b.assignedUserId===null?null:uuid(b.assignedUserId,'Assigned user');
  if(assigned) await requireOrganizationMember(ctx,id,assigned);
  const row={organization_id:id,case_id:caseId,title:text(b.title,'Task title',1,240),description:maybeText(b.description,'Description',4000)??'',
    status:oneOf(b.status??'todo','Status',['todo','in_progress','blocked','completed'] as const),
    priority:oneOf(b.priority??'medium','Priority',['low','medium','high','critical'] as const),
    assigned_user_id:assigned,due_at:parseDate(b.dueDate,'Due date'),requires_human_approval:b.requiresHumanApproval===true,created_by:ctx.user.id};
  const rows=await rest('tasks?select=*',ctx,'POST',row,'return=representation');const created=Array.isArray(rows)?rows[0] as JsonObject:undefined;
  if(!created)throw new HttpError(503,'The task could not be saved.');
}));
router.patch('/organizations/:orgId/tasks/:taskId',authRequired,handle(async(req,res,ctx)=>{
  const id=orgId(req);const taskId=uuid(req.params.taskId,'Task ID');const role=await loadMembership(ctx,id);const b=bodyObject(req.body);const patch:JsonObject={};
  if(b.status!==undefined)patch.status=oneOf(b.status,'Status',['todo','in_progress','blocked','completed'] as const);
  if(b.title!==undefined&&role!=='operator')patch.title=text(b.title,'Title',1,240);
  if(b.description!==undefined&&role!=='operator')patch.description=text(b.description,'Description',0,4000);
  if(b.priority!==undefined&&role!=='operator')patch.priority=oneOf(b.priority,'Priority',['low','medium','high','critical'] as const);
  if(b.assignedUserId!==undefined){if(!['admin','supervisor','specialist'].includes(role))throw new HttpError(403,'Your role cannot reassign tasks.');const assigned=b.assignedUserId===null?null:uuid(b.assignedUserId,'Assigned user');if(assigned)await requireOrganizationMember(ctx,id,assigned);patch.assigned_user_id=assigned;}
  if(!Object.keys(patch).length)throw new HttpError(400,'Provide task fields to update.');
  if(role==='operator'){
    if(Object.keys(patch).some(key=>key!=='status'))throw new HttpError(403,'Operators can only update task status.');
    await rpc('update_assigned_task_status',ctx,{target_org_id:id,target_task_id:taskId,target_status:patch.status});
    const selected=await rest(`tasks?id=eq.${taskId}&organization_id=eq.${id}&select=*`,ctx);
    if(!Array.isArray(selected)||!selected.length)throw new HttpError(404,'Task not found.');
    res.json({task:selected[0]}); return;
  }
  const rows=await rest(`tasks?id=eq.${taskId}&organization_id=eq.${id}&select=*`,ctx,'PATCH',patch,'return=representation');
  if(!Array.isArray(rows)||!rows.length)throw new HttpError(404,'Task not found.');
  res.json({task:rows[0]});
}));

router.post('/internal/document-scan-result',asyncHandler(async(req,res)=>{
 verifyScanSignature(req);const b=bodyObject(req.body);
 const org=uuid(b.organizationId,'Organization ID'),documentId=uuid(b.documentId,'Document ID');
 const checksum=text(b.checksumSha256,'SHA-256 checksum',64,64).toLowerCase();
 if(!/^[a-f0-9]{64}$/.test(checksum))throw new HttpError(400,'Checksum must be a SHA-256 hex digest.');
 const status=oneOf(b.status,'Scan status',['clean','rejected','failed'] as const),scannedAt=text(b.scannedAt,'Scan timestamp',20,40);
 if(!Number.isFinite(Date.parse(scannedAt))||Math.abs(Date.now()-Date.parse(scannedAt))>5*60*1000)throw new HttpError(400,'Scan timestamp is invalid or expired.');
 const extractedText=status==='clean'?text(b.extractedText,'Extracted text',1,100000):'';
 const pageCount=b.pageCount===undefined?null:Number(b.pageCount);
 if(pageCount!==null&&(!Number.isInteger(pageCount)||pageCount<1||pageCount>10000))throw new HttpError(400,'Page count is invalid.');
 const key=serviceRoleKey();
 const rows=await supabase('/rest/v1/documents?select=id,checksum_sha256,scan_status&organization_id=eq.'+org+'&id=eq.'+documentId+'&limit=1',key);
 if(!Array.isArray(rows)||!rows.length)throw new HttpError(404,'Document not found.');
 const doc=rows[0] as JsonObject;
 if(String(doc.checksum_sha256).toLowerCase()!==checksum||doc.scan_status!=='pending')throw new HttpError(409,'The scanner result does not match a pending document.');
 const updated=await supabase('/rest/v1/documents?organization_id=eq.'+org+'&id=eq.'+documentId+'&scan_status=eq.pending',key,{
  method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({scan_status:status,scanned_at:new Date(scannedAt).toISOString(),extracted_text:extractedText,
   extraction_status:status==='clean'?'complete':'failed',extraction_page_count:pageCount})
 });
 if(!Array.isArray(updated)||!updated.length)throw new HttpError(409,'The document changed before the scan result was saved.');
 res.json({documentId,scanStatus:status,extractionStatus:status==='clean'?'complete':'failed'});
}));
router.get('/organizations/:orgId/documents',authRequired,handle(async(req,res,ctx)=>{
  const id=orgId(req);await loadMembership(ctx,id);
  const rows=await rest(`documents?select=id,organization_id,case_id,industry,file_name,media_type,byte_size,current_version,scan_status,extraction_status,scanned_at,extraction_page_count,uploaded_by,created_at,updated_at&organization_id=eq.${id}&order=created_at.desc&limit=200`,ctx);
  res.json({documents:rows});
}));
const allowedMime=new Set(['application/pdf','image/png','image/jpeg','text/plain','text/csv','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']);
router.post('/organizations/:orgId/documents',authRequired,express.raw({type:'application/octet-stream',limit:'20mb'}),handle(async(req,res,ctx)=>{
  const id=orgId(req);await requireRole(ctx,id,['admin','supervisor','specialist']);
  if(!Buffer.isBuffer(req.body)||req.body.length===0)throw new HttpError(400,'Upload a non-empty file.');
  const mime=(req.headers['x-file-media-type']??'').toString().toLowerCase().split(';')[0];
  if(!allowedMime.has(mime))throw new HttpError(415,'This file type is not allowed.');
  validateUploadSignature(mime,req.body);
  const name=text(req.headers['x-file-name'],'File name',1,255).replace(/[\/\0-\x1f]/g,'_');
  const b=bodyObject(req.query);
  const org=await organization(ctx,id);const industry=oneOf(b.industry??org.primary_industry,'Industry',['trade','claims','medical','finance'] as const);
  if(!(org.enabled_industries as string[]).includes(industry))throw new HttpError(400,'This industry workspace is not enabled.');
  if(industry==='medical'&&!await healthcarePrivacyVerified(ctx,id))throw new HttpError(403,'Medical billing uploads are blocked until verified healthcare privacy controls are configured for this organization.');
  const caseId=b.caseId?uuid(b.caseId,'Case ID'):null;
  const documentId=crypto.randomUUID();const versionId=crypto.randomUUID();
  const checksum=crypto.createHash('sha256').update(req.body).digest('hex');
  const storageKey=`${id}/${documentId}/v1-${versionId}`;
  await rpc('register_document_upload',ctx,{target_org_id:id,target_document_id:documentId,target_case_id:caseId,
    target_industry:industry,target_file_name:name,target_media_type:mime,target_byte_size:req.body.length,
    target_checksum:checksum,target_storage_key:storageKey,target_version_id:versionId});
  await storageUpload(ctx,storageKey,mime,req.body);
  res.status(201).json({document:{id:documentId,organizationId:id,fileName:name,mediaType:mime,sizeBytes:req.body.length,version:1,scanStatus:'pending'}});
}));
router.post('/organizations/:orgId/documents/:documentId/versions',authRequired,express.raw({type:'application/octet-stream',limit:'20mb'}),handle(async(req,res,ctx)=>{
  const id=orgId(req);const documentId=uuid(req.params.documentId,'Document ID');
  await requireRole(ctx,id,['admin','supervisor','specialist']);
  if(!Buffer.isBuffer(req.body)||req.body.length===0)throw new HttpError(400,'Upload a non-empty file.');
  const mime=(req.headers['x-file-media-type']??'').toString().toLowerCase().split(';')[0];
  if(!allowedMime.has(mime))throw new HttpError(415,'This file type is not allowed.');
  validateUploadSignature(mime,req.body);
  const name=text(req.headers['x-file-name'],'File name',1,255).replace(/[\/\0-\x1f]/g,'_');
  const existing=await rest(`documents?select=id,current_version,industry&organization_id=eq.${id}&id=eq.${documentId}&limit=1`,ctx);
  if(!Array.isArray(existing)||!existing.length)throw new HttpError(404,'Document not found.');
  if((existing[0] as JsonObject).industry==='medical'&&!await healthcarePrivacyVerified(ctx,id))throw new HttpError(403,'Medical document versions are blocked until verified healthcare privacy controls are configured for this organization.');
  const versionId=crypto.randomUUID();const storageKey=`${id}/${documentId}/v-${versionId}`;
  const checksum=crypto.createHash('sha256').update(req.body).digest('hex');
  const nextVersion=await rpc('register_document_version',ctx,{target_org_id:id,target_document_id:documentId,
    target_version_id:versionId,target_file_name:name,target_media_type:mime,target_byte_size:req.body.length,
    target_checksum:checksum,target_storage_key:storageKey});
  await storageUpload(ctx,storageKey,mime,req.body);
  res.status(201).json({documentId,version:nextVersion,scanStatus:'pending',fileName:name});
}));
router.get('/organizations/:orgId/documents/:documentId/access',authRequired,handle(async(req,res,ctx)=>{
  const id=orgId(req);const documentId=uuid(req.params.documentId,'Document ID');await loadMembership(ctx,id);
  const rows=await rest(`documents?select=storage_key,scan_status&organization_id=eq.${id}&id=eq.${documentId}&limit=1`,ctx);
  if(!Array.isArray(rows)||!rows.length)throw new HttpError(404,'Document not found.');
  const doc=rows[0] as JsonObject;if(doc.scan_status!=='clean')throw new HttpError(423,'Document access is locked until its security scan succeeds.');
  const signed=bodyObject(await supabase(`/storage/v1/object/sign/expertos-documents/${storagePath(String(doc.storage_key))}`,ctx.token,{method:'POST',body:JSON.stringify({expiresIn:60})}));
  const path=String(signed.signedURL??'');
  res.json({url:path.startsWith('/')?`${supabaseUrl()}${path}`:path,expiresInSeconds:60});
}));
function storagePath(key:string):string{return key.split('/').map(encodeURIComponent).join('/');}
async function documentMediaForGemini(ctx:PlatformContext,key:string,mimeType:string):Promise<{mimeType:string;dataBase64:string;pageCount?:number}>{
  if(!['application/pdf','image/jpeg','image/png','image/webp'].includes(mimeType))throw new HttpError(415,'Gemini document understanding supports PDF, JPEG, PNG, and WebP source files.');
  let response:globalThis.Response;
  try{response=await fetch(`${supabaseUrl()}/storage/v1/object/authenticated/expertos-documents/${storagePath(key)}`,{
    headers:{apikey:anonKey(),Authorization:`Bearer ${ctx.token}`},signal:AbortSignal.timeout(20000)
  });}catch{throw new HttpError(503,'Private document storage is temporarily unavailable.');}
  if(!response.ok)throw new HttpError(423,'The scanned source document could not be read from private storage.');
  const bytes=new Uint8Array(await response.arrayBuffer());if(bytes.byteLength>14*1024*1024)throw new HttpError(413,'PDF or image is too large for inline Gemini analysis.');
  let pageCount:number|undefined;
  if(mimeType==='application/pdf'){const header=new TextDecoder('latin1').decode(bytes.subarray(0,Math.min(bytes.length,2*1024*1024)));const match=header.match(/\/Type\s*\/Pages\b[\s\S]{0,512}?\/Count\s+(\d+)/);if(match)pageCount=Number(match[1]);}
  return{mimeType,dataBase64:Buffer.from(bytes).toString('base64'),...(pageCount?{pageCount}:{})};
}
async function storageUpload(ctx:PlatformContext,key:string,mime:string,data:Buffer):Promise<void>{
  const uploadBody=new Uint8Array(data.byteLength);
  uploadBody.set(data);
  let response: globalThis.Response;
  try {
    response=await fetch(`${supabaseUrl()}/storage/v1/object/expertos-documents/${storagePath(key)}`,{
      method:'POST',headers:{apikey:anonKey(),Authorization:`Bearer ${ctx.token}`,'Content-Type':mime,'x-upsert':'false'},body:uploadBody,signal:AbortSignal.timeout(30000)
    });
  } catch { throw new HttpError(503,'Private document storage is temporarily unavailable.'); }
  if(!response.ok)throw new HttpError(response.status===413?413:response.status===415?415:response.status===409?409:403,'Private document upload failed.');
}
function parseDate(v:unknown,label:string):string|null{
  if(v===undefined||v===null||v==='')return null;
  if(typeof v!=='string'||!Number.isFinite(Date.parse(v)))throw new HttpError(400,`${label} is invalid.`);
  return new Date(v).toISOString();
}

router.get('/organizations/:orgId/reviews',authRequired,handle(async(req,res,ctx)=>{
  const id=orgId(req);await loadMembership(ctx,id);
  const rows=await rest(`human_reviews?select=*&organization_id=eq.${id}&order=requested_at.desc&limit=200`,ctx);
  res.json({reviews:rows});
}));
router.post('/organizations/:orgId/reviews',authRequired,handle(async(req,res,ctx)=>{
  const id=orgId(req);await loadMembership(ctx,id);const b=bodyObject(req.body);
  const row={organization_id:id,case_id:b.caseId?uuid(b.caseId,'Case ID'):null,task_id:b.taskId?uuid(b.taskId,'Task ID'):null,
    requested_by:ctx.user.id,assigned_reviewer_id:b.assignedReviewerId?uuid(b.assignedReviewerId,'Reviewer ID'):null,
    summary:text(b.summary,'Review summary',1,3000),proposed_resolution:maybeText(b.proposedResolution,'Proposed resolution',3000)??'',
    evidence:Array.isArray(b.evidence)?b.evidence.slice(0,50):[]};
  const rows=await rest('human_reviews?select=*',ctx,'POST',row,'return=representation');const review=Array.isArray(rows)?rows[0] as JsonObject:undefined;
  if(!review)throw new HttpError(503,'The review could not be saved.');
}));
router.patch('/organizations/:orgId/reviews/:reviewId',authRequired,handle(async(req,res,ctx)=>{
  const id=orgId(req);const reviewId=uuid(req.params.reviewId,'Review ID');await requireRole(ctx,id,['admin','supervisor']);
  const b=bodyObject(req.body);const status=oneOf(b.status,'Review status',['approved','approved_with_edits','rejected'] as const);
  const rationale=text(b.decisionRationale,'Decision rationale',3,3000);
  const correction=status==='approved_with_edits'?text(b.correctedResolution,'Corrected resolution',1,3000):maybeText(b.correctedResolution,'Corrected resolution',3000)??null;
  const result=await rpc('decide_human_review',ctx,{target_org_id:id,target_review_id:reviewId,target_status:status,target_rationale:rationale,target_corrected_resolution:correction});
  res.json({reviewId:uuid(result,'Review ID'),status,caseStatus:status==='approved'?'approved':'in_review'});
}));
router.get('/organizations/:orgId/audit-events',authRequired,handle(async(req,res,ctx)=>{
  const id=orgId(req);await requireRole(ctx,id,['admin','supervisor']);
  const rows=await rest(`audit_events?select=id,organization_id,actor_user_id,action,entity_type,entity_id,request_id,metadata,created_at&organization_id=eq.${id}&order=created_at.desc&limit=200`,ctx);
  res.json({events:rows});
}));
router.get('/organizations/:orgId/notifications',authRequired,handle(async(req,res,ctx)=>{
  const id=orgId(req);await loadMembership(ctx,id);
  const rows=await rest(`notifications?select=id,organization_id,user_id,kind,title,body,resource_type,resource_id,read_at,created_at&organization_id=eq.${id}&user_id=eq.${ctx.user.id}&order=created_at.desc&limit=100`,ctx);
  res.json({notifications:rows});
}));
router.patch('/organizations/:orgId/notifications/:notificationId',authRequired,handle(async(req,res,ctx)=>{
  const id=orgId(req);await loadMembership(ctx,id);const notificationId=uuid(req.params.notificationId,'Notification ID');
  const b=bodyObject(req.body);const read=b.read;
  if(typeof read!=='boolean')throw new HttpError(400,'Read must be true or false.');
  const rows=await rest(`notifications?id=eq.${notificationId}&organization_id=eq.${id}&user_id=eq.${ctx.user.id}&select=id,read_at`,ctx,'PATCH',{read_at:read?new Date().toISOString():null},'return=representation');
  if(!Array.isArray(rows)||!rows.length)throw new HttpError(404,'Notification not found.');
  res.json({notification:rows[0]});
}));


const industryTables: Record<IndustryId,string> = {
  trade:'trade_shipments', claims:'insurance_claim_workflows', medical:'medical_billing_workflows', finance:'finance_workpapers'
};
async function healthcarePrivacyVerified(ctx:PlatformContext,org:string):Promise<boolean> {
  try { return (await rpc('healthcare_privacy_is_verified',ctx,{target_org_id:org}))===true; }
  catch { return false; }
}
function domainFieldMap(industry:IndustryId):Record<string,string> {
  if(industry==='trade')return {workflowStage:'workflow_stage',shipmentReference:'shipment_reference',purchaseOrderNumber:'purchase_order_number',
    invoiceNumber:'invoice_number',incoterms:'incoterms',currency:'currency',requiredDocuments:'required_documents',
    documentChecklist:'document_checklist',exceptions:'exceptions',notes:'notes'};
  if(industry==='claims')return {workflowStage:'workflow_stage',claimNumber:'claim_number',policyReference:'policy_reference',
    reportedLossDate:'reported_loss_date',reportedAmount:'reported_amount',currency:'currency',claimSummary:'claim_summary',
    missingEvidence:'missing_evidence',policyReferences:'policy_references'};
  if(industry==='medical')return {workflowStage:'workflow_stage',patientReferenceToken:'patient_reference_token',
    servicePeriodStart:'service_period_start',servicePeriodEnd:'service_period_end',payerName:'payer_name',
    claimControlNumber:'claim_control_number',billedAmount:'billed_amount',paidAmount:'paid_amount',currency:'currency',
    denialCodes:'denial_codes',missingBillingEvidence:'missing_billing_evidence',codingSuggestions:'coding_suggestions'};
  return {workflowStage:'workflow_stage',taxPeriod:'tax_period',baseCurrency:'base_currency',invoiceCount:'invoice_count',
    receiptCount:'receipt_count',transactionCategories:'transaction_categories',reconciliationStatus:'reconciliation_status',
    taxResearchSources:'tax_research_sources',reportSummary:'report_summary'};
}
async function industryCase(ctx:PlatformContext,org:string,caseId:string,industry:IndustryId):Promise<JsonObject>{
  const rows=await rest('cases?select=id,industry,status,title,jurisdiction,organization_id&organization_id=eq.'+org+'&id=eq.'+caseId+'&limit=1',ctx);
  if(!Array.isArray(rows)||!rows.length)throw new HttpError(404,'Case not found.');
  const row=rows[0] as JsonObject;if(row.industry!==industry)throw new HttpError(400,'Case industry does not match this workspace.');
  const o=await organization(ctx,org);if(!(o.enabled_industries as string[]).includes(industry))throw new HttpError(403,'This industry workspace is not enabled.');
  if(industry==='medical'&&!await healthcarePrivacyVerified(ctx,org))throw new HttpError(403,'Medical billing is blocked until verified healthcare privacy controls are configured for this organization.');
  return row;
}
router.get('/organizations/:orgId/industries/:industry/cases/:caseId',authRequired,handle(async(req,res,ctx)=>{
  const org=orgId(req),industry=oneOf(req.params.industry,'Industry',['trade','claims','medical','finance'] as const) as IndustryId;
  const caseId=uuid(req.params.caseId,'Case ID');await loadMembership(ctx,org);const caseRecord=await industryCase(ctx,org,caseId,industry);
  const table=industryTables[industry];
  const [workflow,runs,documents,sharedTasks,reviews]=await Promise.all([
    rest(table+'?select=*&organization_id=eq.'+org+'&case_id=eq.'+caseId+'&limit=1',ctx),
    rest('industry_ai_runs?select=id,industry,task_type,jurisdiction,source_document_ids,knowledge_source_ids,model_name,contract_version,output,status,human_review_required,actor_user_id,created_at&organization_id=eq.'+org+'&case_id=eq.'+caseId+'&order=created_at.desc&limit=20',ctx),
    rest('documents?select=id,file_name,media_type,scan_status,extracted_text,extraction_status,scanned_at,extraction_page_count,current_version,created_at&organization_id=eq.'+org+'&case_id=eq.'+caseId+'&industry=eq.'+industry+'&order=created_at.desc&limit=100',ctx),
    rest('tasks?select=id,title,status,priority,requires_human_approval,case_id,assigned_user_id,created_at&organization_id=eq.'+org+'&case_id=eq.'+caseId+'&order=created_at.desc&limit=100',ctx),
    rest('human_reviews?select=id,summary,status,requested_at,reviewed_at,evidence&organization_id=eq.'+org+'&case_id=eq.'+caseId+'&order=requested_at.desc&limit=100',ctx)
  ]);
  res.json({case:caseRecord,workflow:Array.isArray(workflow)?workflow[0]??null:null,runs,documents,sharedTasks,reviews,module:INDUSTRY_MODULES[industry]});
}));
router.put('/organizations/:orgId/industries/:industry/cases/:caseId',authRequired,handle(async(req,res,ctx)=>{
  const org=orgId(req),industry=oneOf(req.params.industry,'Industry',['trade','claims','medical','finance'] as const) as IndustryId;
  const caseId=uuid(req.params.caseId,'Case ID');await requireRole(ctx,org,['admin','supervisor','specialist']);await industryCase(ctx,org,caseId,industry);
  const b=bodyObject(req.body),errors=validateIndustryPayload(industry,b);
  if(errors.length)throw new HttpError(400,errors.join(' '));
  const map=domainFieldMap(industry),row:JsonObject={organization_id:org,case_id:caseId,jurisdiction:text(b.jurisdiction,'Jurisdiction',2,120),updated_by:ctx.user.id};
  for(const [key,column] of Object.entries(map))if(b[key]!==undefined){
    let value=b[key];
    if(value===''&&['reportedLossDate','servicePeriodStart','servicePeriodEnd','reportedAmount','billedAmount','paidAmount'].includes(key))value=null;
    if(value===''&&['invoiceCount','receiptCount'].includes(key))value=0;
    row[column]=value;
  }
  const rows=await rest(industryTables[industry]+'?on_conflict=organization_id,case_id&select=*',ctx,'POST',row,'resolution=merge-duplicates,return=representation');
  if(!Array.isArray(rows)||!rows.length)throw new HttpError(503,'The industry workflow could not be saved.');
  res.json({workflow:rows[0]});
}));
router.get('/organizations/:orgId/industries/:industry/knowledge',authRequired,handle(async(req,res,ctx)=>{
  const org=orgId(req),industry=oneOf(req.params.industry,'Industry',['trade','claims','medical','finance'] as const) as IndustryId;
  await loadMembership(ctx,org);const jurisdiction=text(req.query.jurisdiction,'Jurisdiction',2,120);
  const query=new URLSearchParams({select:'id,industry,jurisdiction,title,source_reference,version,status,approved_by,approved_at,created_at',
    organization_id:'eq.'+org,industry:'eq.'+industry,jurisdiction:'eq.'+jurisdiction,order:'updated_at.desc',limit:'100'});
  const rows=await rest('approved_knowledge_sources?'+query.toString(),ctx);
  res.json({sources:rows});
}));
router.post('/organizations/:orgId/industries/:industry/knowledge',authRequired,handle(async(req,res,ctx)=>{
  const org=orgId(req),industry=oneOf(req.params.industry,'Industry',['trade','claims','medical','finance'] as const) as IndustryId;
  await requireRole(ctx,org,['admin','supervisor']);const b=bodyObject(req.body);
  const jurisdiction=text(b.jurisdiction,'Jurisdiction',2,120);
  const rows=await rest('approved_knowledge_sources?select=id,industry,jurisdiction,title,source_reference,version,status,created_at',ctx,'POST',{
    organization_id:org,industry,jurisdiction,title:text(b.title,'Source title',2,200),source_reference:text(b.sourceReference,'Source reference',2,500),
    content:text(b.content,'Approved knowledge content',1,30000),created_by:ctx.user.id,status:'pending',version:1
  },'return=representation');
  if(!Array.isArray(rows)||!rows.length)throw new HttpError(503,'Knowledge source could not be saved.');
  res.status(201).json({source:rows[0]});
}));
router.patch('/organizations/:orgId/industries/:industry/knowledge/:sourceId',authRequired,handle(async(req,res,ctx)=>{
  const org=orgId(req),industry=oneOf(req.params.industry,'Industry',['trade','claims','medical','finance'] as const) as IndustryId;
  await requireRole(ctx,org,['admin','supervisor']);const sourceId=uuid(req.params.sourceId,'Knowledge source ID');
  const b=bodyObject(req.body),status=oneOf(b.status,'Knowledge status',['approved','retired'] as const);
  const patch:JsonObject={status,approved_by:status==='approved'?ctx.user.id:null,approved_at:status==='approved'?new Date().toISOString():null};
  const rows=await rest('approved_knowledge_sources?id=eq.'+sourceId+'&organization_id=eq.'+org+'&industry=eq.'+industry+'&select=id,status,approved_by,approved_at',ctx,'PATCH',patch,'return=representation');
  if(!Array.isArray(rows)||!rows.length)throw new HttpError(404,'Knowledge source not found.');
  res.json({source:rows[0]});
}));
router.post('/organizations/:orgId/industries/:industry/cases/:caseId/analyze',authRequired,handle(async(req,res,ctx)=>{
  const org=orgId(req),industry=oneOf(req.params.industry,'Industry',['trade','claims','medical','finance'] as const) as IndustryId;
  const caseId=uuid(req.params.caseId,'Case ID');await requireRole(ctx,org,['admin','supervisor','specialist']);
  const caseRecord=await industryCase(ctx,org,caseId,industry),b=bodyObject(req.body);
  const jurisdiction=text(b.jurisdiction,'Jurisdiction',2,120);
  const taskType=oneOf(b.taskType,'Workflow',INDUSTRY_MODULES[industry].workflowTypes);
  if(!Array.isArray(b.documents)||b.documents.length<1||b.documents.length>12)throw new HttpError(400,'Attach one to twelve clean source documents to analyze.');
  let total=0;
  const documents: Array<{id:string;fileName:string;classification:string;contentText:string;extractedFactsSummary?:string;media?:{mimeType:string;dataBase64:string;pageCount?:number}}>=[];
  const ruleDocs:IndustrySourceDocument[]=[];
  for(const item of b.documents){
    const d=bodyObject(item),documentId=uuid(d.documentId,'Document ID');
    const submittedText=typeof d.contentText==='string'?text(d.contentText,'Source text',0,20000):'';
    if(total>50000)throw new HttpError(413,'Combined source text exceeds the analysis limit.');
    const classification=oneOf(d.classification,'Document type',INDUSTRY_MODULES[industry].documentTypes);
    const rows=await rest('documents?select=id,file_name,scan_status,storage_key,media_type,extracted_text,extraction_status&organization_id=eq.'+org+'&case_id=eq.'+caseId+'&industry=eq.'+industry+'&id=eq.'+documentId+'&limit=1',ctx);
    if(!Array.isArray(rows)||!rows.length)throw new HttpError(404,'Source document is not attached to this case.');
    const source=rows[0] as JsonObject;if(source.scan_status!=='clean'||source.extraction_status!=='complete')throw new HttpError(423,'Every analysis source must have a successful security scan and text extraction.');
    const contentText=String(source.extracted_text??'');
    if(!contentText||submittedText&&submittedText!==contentText)throw new HttpError(409,'Use the server-verified extracted text for this source document.');
    total+=contentText.length;if(total>50000)throw new HttpError(413,'Combined extracted source text exceeds the analysis limit.');
    const fileName=String(source.file_name),mediaType=String(source.media_type);
    const media=/^(application\/pdf|image\/(jpeg|png|webp))$/i.test(mediaType)?await documentMediaForGemini(ctx,String(source.storage_key),mediaType):undefined;
    if(!contentText)throw new HttpError(409,'The trusted scanner has not supplied extracted text for this document.');
    documents.push({id:documentId,fileName,classification,contentText,media});
    const submittedFacts=Array.isArray(d.facts)?d.facts.slice(0,50):[];
    const facts=submittedFacts.map(f=>{
      const fact=bodyObject(f),evidenceText=text(fact.evidenceText,'Fact evidence',1,500),value=text(fact.value,'Fact value',1,500);
      const norm=(v:string)=>v.toLowerCase().replace(/[^a-z0-9.]/g,'');
      if(!contentText.toLowerCase().includes(evidenceText.toLowerCase())||!norm(evidenceText).includes(norm(value)))throw new HttpError(400,'A fact value and evidence excerpt must both be present in the verified source text.');
      return {fieldName:text(fact.fieldName,'Fact field',1,120),value,sourceDocumentId:documentId,sourceDocument:fileName,
        pageOrSection:text(fact.pageOrSection,'Page or section',1,120),evidenceText};
    });
    ruleDocs.push({id:documentId,fileName,classification,scanStatus:'clean',facts});
  }
  const knowledgeRows=jurisdiction.toUpperCase()==='UNSPECIFIED'?[]:await rest(
    'approved_knowledge_sources?select=id,title,jurisdiction,source_reference,content&organization_id=eq.'+org+'&industry=eq.'+industry+'&jurisdiction=eq.'+encodeURIComponent(jurisdiction)+'&status=eq.approved&limit=12',ctx);
  const approvedKnowledge=Array.isArray(knowledgeRows)?knowledgeRows.map(value=>{
    const row=value as JsonObject;return{id:String(row.id),title:String(row.title),jurisdiction:String(row.jurisdiction),sourceReference:String(row.source_reference),content:String(row.content).slice(0,4000)};
  }):[];
  const checks=runIndustryRules(industry,ruleDocs);
  const userPrompt=text(b.userPrompt??'Review this case using the selected workflow.', 'Workflow instructions',1,3000);
  const activePromptRows=await rest('improvement_prompt_versions?select=id,system_prompt,domain_config&organization_id=eq.'+org+'&industry=eq.'+industry+'&status=eq.active&limit=1',ctx);
  const activePrompt=Array.isArray(activePromptRows)&&activePromptRows.length?activePromptRows[0] as JsonObject:null;
  const requestSnapshot={caseId,taskType,jurisdiction:jurisdiction.toUpperCase()==='UNSPECIFIED'?null:jurisdiction,userPrompt,
    documents:documents.map(d=>({id:d.id,fileName:d.fileName,classification:d.classification,contentText:d.contentText,
      facts:ruleDocs.find(r=>r.id===d.id)?.facts??[]})),deterministicValidations:checks.map(x=>({ruleId:x.ruleId,ruleTitle:x.title,severity:x.severity,message:x.message})),
    approvedKnowledge:approvedKnowledge.map(k=>({id:k.id,title:k.title,jurisdiction:k.jurisdiction,sourceReference:k.sourceReference,content:k.content}))};
  let result: Awaited<ReturnType<typeof runSharedIntelligencePipeline>>;
  try { result=await runSharedIntelligencePipeline({
    industry:toContractIndustry(industry),taskType,jurisdiction:jurisdiction.toUpperCase()==='UNSPECIFIED'?null:jurisdiction,
    userPrompt,documents,approvedKnowledge,
    systemPromptOverride:activePrompt?String(activePrompt.system_prompt):undefined,
    domainConfigOverride:activePrompt&&activePrompt.domain_config&&typeof activePrompt.domain_config==='object'?activePrompt.domain_config as JsonObject:undefined,
    deterministicValidations:checks.map(x=>({ruleId:x.ruleId,ruleTitle:x.title,severity:x.severity,message:x.message}))
  }); } catch { throw new HttpError(503,'Industry AI service is unavailable or its response could not be validated.'); }
  const output=enforceIndustryOutputBoundary(industry,{...result.output,human_review_required:true,
    escalation_reason:result.output.escalation_reason??'Industry AI suggestions require review by an authorized employee.'});
  if(!result.contractValidation.valid)throw new HttpError(502,'AI output did not meet the required response contract.');
  const runRows=await rest('industry_ai_runs?select=id,created_at,status',ctx,'POST',{
    organization_id:org,case_id:caseId,industry,task_type:taskType,jurisdiction,source_document_ids:documents.map(d=>d.id),
    knowledge_source_ids:approvedKnowledge.map(k=>k.id),prompt_version_id:activePrompt?.id??null,request_snapshot:requestSnapshot,
    provider_name:result.provider,model_name:result.modelUsed,contract_version:'shared-intelligence-v1',
    input_tokens:result.usage.inputTokens,output_tokens:result.usage.outputTokens,total_tokens:result.usage.totalTokens,latency_ms:result.latencyMs,
    output,status:output.status,human_review_required:true,actor_user_id:ctx.user.id
  },'return=representation');
  if(!Array.isArray(runRows)||!runRows.length)throw new HttpError(503,'Analysis could not be saved to the organization audit history.');
  await rest('cases?id=eq.'+caseId+'&organization_id=eq.'+org+'&status=eq.intake',ctx,'PATCH',{status:'in_review'});
  res.status(201).json({run:runRows[0],output,deterministicChecks:checks,evidenceReferences:documents.map(d=>({documentId:d.id,fileName:d.fileName})),
    reviewRequired:true,knowledgeSources:approvedKnowledge.map(k=>({id:k.id,title:k.title,jurisdiction:k.jurisdiction,sourceReference:k.sourceReference})),
    contractValid:result.contractValidation.valid});
}));


router.get('/organizations/:orgId/improvement',authRequired,handle(async(req,res,ctx)=>{
  const org=orgId(req);await loadMembership(ctx,org);
  const [feedback,prompts,evaluations,releases,runs,tasks,evaluationCases]=await Promise.all([
    rest('improvement_feedback?select=id,case_id,task_id,ai_run_id,industry,workflow_type,field_key,feedback_type,suggested_value,corrected_value,rationale,status,submitted_by,reviewed_by,review_notes,created_at,reviewed_at&organization_id=eq.'+org+'&order=created_at.desc&limit=200',ctx),
    rest('improvement_prompt_versions?select=id,industry,version,system_prompt,domain_config,status,created_by,created_at,activated_at&organization_id=eq.'+org+'&order=industry.asc,version.desc&limit=100',ctx),
    rest('improvement_evaluation_runs?select=id,industry,baseline_prompt_version_id,candidate_prompt_version_id,status,metrics,case_count,created_by,created_at&organization_id=eq.'+org+'&order=created_at.desc&limit=100',ctx),
    rest('improvement_release_approvals?select=id,industry,prompt_version_id,evaluation_run_id,previous_prompt_version_id,action,rationale,approved_by,created_at&organization_id=eq.'+org+'&order=created_at.desc&limit=100',ctx),
    rest('industry_ai_runs?select=id,case_id,industry,task_type,status,output,model_name,prompt_version_id,created_at,latency_ms&organization_id=eq.'+org+'&order=created_at.desc&limit=1000',ctx),
    rest('tasks?select=id,status,case_id,created_at,updated_at&organization_id=eq.'+org+'&limit=1000',ctx),
    rest('improvement_evaluation_cases?select=id,approved_feedback_id,industry,workflow_type,field_key,approved_by,created_at&organization_id=eq.'+org+'&order=created_at.desc&limit=500',ctx)
  ]);
  const feedbackRows=Array.isArray(feedback)?feedback as JsonObject[]:[];
  const runRows=Array.isArray(runs)?runs as JsonObject[]:[];
  const taskRows=Array.isArray(tasks)?tasks as JsonObject[]:[];
  const evalRows=Array.isArray(evaluations)?evaluations as JsonObject[]:[];
  const byIndustry:JsonObject={};
  for(const industry of ['trade','claims','medical','finance']){
    const industryRuns=runRows.filter(r=>r.industry===industry);
    const industryFeedback=feedbackRows.filter(r=>r.industry===industry);
    const industryTasks=taskRows.filter(t=>String(t.case_id??'')&&industryRuns.some(r=>r.case_id===t.case_id));
    const latestEval=evalRows.find(e=>e.industry===industry);
    const em=latestEval?.metrics&&typeof latestEval.metrics==='object'?latestEval.metrics as JsonObject:null;
    byIndustry[industry]=calculateImprovementMetrics({
      runs:industryRuns as any,feedback:industryFeedback as any,tasks:industryTasks as any,
      evaluation:em?{correct:Number(em.candidateCorrect??0),total:Number(em.caseCount??0)}:null
    });
  }
  res.json({feedback,promptVersions:prompts,evaluationRuns:evaluations,evaluationCases,releaseApprovals:releases,metricsByIndustry:byIndustry});
}));
router.get('/organizations/:orgId/improvement/ai-runs',authRequired,handle(async(req,res,ctx)=>{
  const org=orgId(req);await loadMembership(ctx,org);
  const industry=typeof req.query.industry==='string'?oneOf(req.query.industry,'Industry',['trade','claims','medical','finance'] as const):undefined;
  const query=new URLSearchParams({select:'id,case_id,industry,task_type,status,output,model_name,prompt_version_id,created_at',organization_id:'eq.'+org,order:'created_at.desc',limit:'200'});
  if(industry)query.set('industry','eq.'+industry);
  const runs=await rest('industry_ai_runs?'+query.toString(),ctx);
  res.json({runs});
}));
router.post('/organizations/:orgId/improvement/feedback',authRequired,handle(async(req,res,ctx)=>{
  const org=orgId(req);await requireRole(ctx,org,['admin','supervisor','specialist']);
  const parsed=FeedbackCreateSchema.safeParse(req.body);if(!parsed.success)throw new HttpError(400,'Feedback fields are invalid.');
  const input=parsed.data;
  if(input.taskId){const taskRows=await rest('tasks?select=id&organization_id=eq.'+org+'&case_id=eq.'+input.caseId+'&id=eq.'+input.taskId+'&limit=1',ctx);if(!Array.isArray(taskRows)||!taskRows.length)throw new HttpError(400,'The linked task must belong to the selected case.');}
  const runRows=await rest('industry_ai_runs?select=id,case_id,industry,task_type,jurisdiction,output,request_snapshot&organization_id=eq.'+org+'&id=eq.'+input.aiRunId+'&limit=1',ctx);
  if(!Array.isArray(runRows)||!runRows.length)throw new HttpError(404,'AI run not found in this organization.');
  const run=runRows[0] as JsonObject;
  if(run.case_id!==input.caseId||run.industry!==input.industry||run.task_type!==input.workflowType)throw new HttpError(400,'Feedback must match the selected organization AI run.');
  const output=run.output&&typeof run.output==='object'?run.output as JsonObject:{};
  const fields=Array.isArray(output.extracted_fields)?output.extracted_fields as JsonObject[]:[];
  const field=fields.find(f=>String(f.field_name).toLowerCase()===input.fieldKey.toLowerCase());
  if(!field)throw new HttpError(400,'Choose a field present in the AI run output.');
  const suggestedValue=field.extracted_value;
  const correctedValue=input.feedbackType==='suggestion_approved'?suggestedValue:input.correctedValue;
  const snapshot=run.request_snapshot&&typeof run.request_snapshot==='object'?run.request_snapshot as JsonObject:{};
  const evaluationInput:JsonObject={...snapshot,caseId:input.caseId,taskType:String(run.task_type),jurisdiction:run.jurisdiction??null};
  if(!Array.isArray(evaluationInput.documents)||!evaluationInput.documents.length)throw new HttpError(409,'This AI run predates evaluation input retention and cannot be used for a regression case.');
  if(JSON.stringify(evaluationInput).length>90000)throw new HttpError(413,'The evaluation snapshot is too large.');
  const created=await rest('improvement_feedback?select=id,organization_id,case_id,task_id,ai_run_id,industry,workflow_type,field_key,feedback_type,status,created_at',ctx,'POST',{
    organization_id:org,case_id:input.caseId,task_id:input.taskId??null,ai_run_id:input.aiRunId,industry:input.industry,
    workflow_type:input.workflowType,field_key:field.field_name,feedback_type:input.feedbackType,suggested_value:suggestedValue,
    corrected_value:correctedValue??null,rationale:input.rationale,evaluation_input:evaluationInput,
    status:'submitted',submitted_by:ctx.user.id
  },'return=representation');
  if(!Array.isArray(created)||!created.length)throw new HttpError(503,'Feedback could not be saved.');
  res.status(201).json({feedback:created[0]});
}));
router.patch('/organizations/:orgId/improvement/feedback/:feedbackId',authRequired,handle(async(req,res,ctx)=>{
  const org=orgId(req);await requireRole(ctx,org,['admin','supervisor']);
  const feedbackId=uuid(req.params.feedbackId,'Feedback ID');
  const parsed=FeedbackReviewSchema.safeParse(req.body);if(!parsed.success)throw new HttpError(400,'Feedback review is invalid.');
  const pendingRows=await rest('improvement_feedback?select=feedback_type,corrected_value,suggested_value&organization_id=eq.'+org+'&id=eq.'+feedbackId+'&status=eq.submitted&limit=1',ctx);
  if(!Array.isArray(pendingRows)||!pendingRows.length)throw new HttpError(404,'Pending feedback not found in this organization.');
  const pending=pendingRows[0] as JsonObject;
  const createsCase=parsed.data.status==='approved'
    &&(['correction','suggestion_approved'].includes(String(pending.feedback_type)))
    &&(pending.corrected_value!==null||pending.feedback_type==='suggestion_approved');
  const result=await rpc('review_improvement_feedback',ctx,{target_org_id:org,target_feedback_id:feedbackId,target_status:parsed.data.status,target_notes:parsed.data.reviewNotes});
  res.json({feedbackId:uuid(result,'Feedback ID'),status:parsed.data.status,evaluationCaseCreated:createsCase});
}));
router.post('/organizations/:orgId/improvement/prompts',authRequired,handle(async(req,res,ctx)=>{
  const org=orgId(req);await requireRole(ctx,org,['admin','supervisor']);
  const parsed=PromptDraftSchema.safeParse(req.body);if(!parsed.success)throw new HttpError(400,'Prompt version is invalid.');
  const p=parsed.data;
  const versions=await rest('improvement_prompt_versions?select=version&organization_id=eq.'+org+'&industry=eq.'+p.industry+'&order=version.desc&limit=1',ctx);
  const version=Array.isArray(versions)&&versions.length?Number((versions[0] as JsonObject).version)+1:1;
  const rows=await rest('improvement_prompt_versions?select=id,industry,version,status,created_at',ctx,'POST',{
    organization_id:org,industry:p.industry,version,system_prompt:p.systemPrompt,domain_config:p.domainConfig,status:'draft',created_by:ctx.user.id
  },'return=representation');
  if(!Array.isArray(rows)||!rows.length)throw new HttpError(503,'Prompt draft could not be saved.');
  res.status(201).json({promptVersion:rows[0]});
}));
router.post('/organizations/:orgId/improvement/evaluations',authRequired,handle(async(req,res,ctx)=>{
  const org=orgId(req);await requireRole(ctx,org,['admin','supervisor']);
  const evaluationServiceKey=serviceRoleKey();
  const parsed=EvaluationRequestSchema.safeParse(req.body);if(!parsed.success)throw new HttpError(400,'Evaluation request is invalid.');
  const {industry,promptVersionId}=parsed.data;
  const candidates=await rest('improvement_prompt_versions?select=id,industry,version,system_prompt,domain_config,status&organization_id=eq.'+org+'&id=eq.'+promptVersionId+'&limit=1',ctx);
  if(!Array.isArray(candidates)||!candidates.length)throw new HttpError(404,'Prompt version not found in this organization.');
  const candidate=candidates[0] as JsonObject;if(candidate.industry!==industry||candidate.status!=='draft')throw new HttpError(409,'Evaluate a draft for the selected industry.');
  const baselineRows=await rest('improvement_prompt_versions?select=id,system_prompt,domain_config&organization_id=eq.'+org+'&industry=eq.'+industry+'&status=eq.active&limit=1',ctx);
  const baseline=Array.isArray(baselineRows)&&baselineRows.length?baselineRows[0] as JsonObject:null;
  const caseRows=await rest('improvement_evaluation_cases?select=id,approved_feedback_id,industry,workflow_type,field_key,expected_value,evaluation_input&organization_id=eq.'+org+'&industry=eq.'+industry+'&order=created_at.asc&limit=20',ctx);
  const cases=Array.isArray(caseRows)?caseRows as JsonObject[]:[];
  let baselineCorrect=0,candidateCorrect=0,baseErrors=0,candidateErrors=0,baseEscalated=0,candidateEscalated=0;
  let baselineLatency=0,candidateLatency=0,inputTokens=0,outputTokens=0;
  const caseResults:JsonObject[]=[];
  if(industry==='medical'&&!await healthcarePrivacyVerified(ctx,org))throw new HttpError(403,'Medical regression evaluation requires verified healthcare privacy controls.');
  for(const item of cases){
    const snapshot=item.evaluation_input as JsonObject,docInputs=Array.isArray(snapshot.documents)?snapshot.documents as JsonObject[]:[];
    const caseId=uuid(snapshot.caseId,'Evaluation case ID');
    const docIds=docInputs.map(d=>uuid(d.id,'Evaluation document ID'));
    const sourceRows=docIds.length?await rest('documents?select=id,file_name,scan_status,storage_key,media_type&organization_id=eq.'+org+'&case_id=eq.'+caseId+'&industry=eq.'+industry+'&id=in.('+docIds.join(',')+')',ctx):[];
    const sourceMap=new Map(Array.isArray(sourceRows)?(sourceRows as JsonObject[]).map(row=>[String(row.id),row]):[]);
    const docs=[];
    for(const d of docInputs){
      const id=String(d.id),source=sourceMap.get(id);
      if(!source||source.scan_status!=='clean')throw new HttpError(409,'An approved evaluation source is unavailable or no longer scan-cleared.');
      const mime=String(source.media_type),media=/^(application\/pdf|image\/(jpeg|png|webp))$/i.test(mime)
        ?await documentMediaForGemini(ctx,String(source.storage_key),mime):undefined;
      docs.push({id,fileName:String(source.file_name),classification:String(d.classification),contentText:String(d.contentText??''),media,
        extractedFactsSummary:Array.isArray(d.facts)?JSON.stringify(d.facts):undefined});
    }
    const knowledge=Array.isArray(snapshot.approvedKnowledge)?snapshot.approvedKnowledge as JsonObject[]:[];
    const validations=Array.isArray(snapshot.deterministicValidations)?snapshot.deterministicValidations as JsonObject[]:[];
    const baseRequest={industry:toContractIndustry(industry as IndustryId),taskType:String(snapshot.taskType??item.workflow_type),jurisdiction:typeof snapshot.jurisdiction==='string'?snapshot.jurisdiction:null,
      userPrompt:String(snapshot.userPrompt??'Evaluate this approved tenant-scoped case using its original workflow.'),documents:docs,
      approvedKnowledge:knowledge.map(k=>({id:String(k.id),title:String(k.title),jurisdiction:String(k.jurisdiction),sourceReference:String(k.sourceReference),content:String(k.content)})),
      deterministicValidations:validations.map(v=>({ruleId:String(v.ruleId),ruleTitle:String(v.ruleTitle),severity:String(v.severity),message:String(v.message)}))};
    let base:Awaited<ReturnType<typeof runSharedIntelligencePipeline>>,next:Awaited<ReturnType<typeof runSharedIntelligencePipeline>>;
    try{
      base=await runSharedIntelligencePipeline({...baseRequest,systemPromptOverride:baseline?String(baseline.system_prompt):undefined,domainConfigOverride:baseline&&baseline.domain_config&&typeof baseline.domain_config==='object'?baseline.domain_config as JsonObject:undefined});
      next=await runSharedIntelligencePipeline({...baseRequest,systemPromptOverride:String(candidate.system_prompt),domainConfigOverride:candidate.domain_config&&typeof candidate.domain_config==='object'?candidate.domain_config as JsonObject:undefined});
    }catch{throw new HttpError(503,'A regression model run failed; no evaluation result was recorded.');}
    const expected=String(item.expected_value??'').trim().toLowerCase();
    const matches=(result:typeof base)=>result.output.extracted_fields.some(f=>f.field_name.toLowerCase()===String(item.field_key).toLowerCase()&&f.extracted_value.trim().toLowerCase()===expected);
    const baseMatch=matches(base),nextMatch=matches(next);
    if(baseMatch)baselineCorrect++;if(nextMatch)candidateCorrect++;
    if(!base.contractValidation.valid||base.output.status==='cannot_determine')baseErrors++;
    if(!next.contractValidation.valid||next.output.status==='cannot_determine')candidateErrors++;
    if(base.output.status==='escalated')baseEscalated++;if(next.output.status==='escalated')candidateEscalated++;
    baselineLatency+=base.latencyMs;candidateLatency+=next.latencyMs;
    inputTokens+=base.usage.inputTokens+next.usage.inputTokens;outputTokens+=base.usage.outputTokens+next.usage.outputTokens;
    caseResults.push({evaluationCaseId:item.id,baselineCorrect:baseMatch,candidateCorrect:nextMatch,baselineStatus:base.output.status,candidateStatus:next.output.status});
  }
  const count=cases.length,accuracy=compareEvaluationAccuracy(baselineCorrect,candidateCorrect,count);
  const baselineErrorRate=count?baseErrors/count:0,candidateErrorRate=count?candidateErrors/count:0;
  const status=count<5?'insufficient_cases':candidateCorrect>=baselineCorrect&&candidateErrorRate<=baselineErrorRate?'passed':'failed';
  const metrics={...accuracy,caseCount:count,baselineCorrect,candidateCorrect,baselineValidationErrorRate:baselineErrorRate,candidateValidationErrorRate:candidateErrorRate,
    baselineEscalationRate:count?baseEscalated/count:null,candidateEscalationRate:count?candidateEscalated/count:null,
    baselineAverageProcessingTimeMs:count?Math.round(baselineLatency/count):null,candidateAverageProcessingTimeMs:count?Math.round(candidateLatency/count):null,
    inputTokens,outputTokens,caseResults,releaseRule:'At least 5 approved cases, no lower exact-field accuracy, and no higher validation/cannot-determine rate.'};
  const saved=await supabase('/rest/v1/improvement_evaluation_runs?select=id,industry,status,metrics,case_count,created_at',evaluationServiceKey,{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify({
    organization_id:org,industry,baseline_prompt_version_id:baseline?.id??null,candidate_prompt_version_id:promptVersionId,
    status,metrics,case_count:count,created_by:ctx.user.id,server_verified:true
  })});
  if(!Array.isArray(saved)||!saved.length)throw new HttpError(503,'Evaluation report could not be saved.');
  res.status(201).json({evaluationRun:saved[0]});
}));
router.post('/organizations/:orgId/improvement/prompts/:promptId/release',authRequired,handle(async(req,res,ctx)=>{
  const org=orgId(req);await requireRole(ctx,org,['admin']);const promptId=uuid(req.params.promptId,'Prompt version ID');
  const b=bodyObject(req.body),evaluationRunId=uuid(b.evaluationRunId,'Evaluation run ID'),rationale=text(b.rationale,'Release rationale',3,2000);
  const approval=await rpc('transition_improvement_prompt',ctx,{target_org_id:org,target_version_id:promptId,target_eval_run_id:evaluationRunId,target_action:'activate',target_rationale:rationale});
  res.status(201).json({approvalId:uuid(approval,'Release approval ID'),action:'activate'});
}));
router.post('/organizations/:orgId/improvement/prompts/:promptId/rollback',authRequired,handle(async(req,res,ctx)=>{
  const org=orgId(req);await requireRole(ctx,org,['admin']);const promptId=uuid(req.params.promptId,'Prompt version ID');
  const b=bodyObject(req.body),rationale=text(b.rationale,'Rollback rationale',3,2000);
  const approval=await rpc('transition_improvement_prompt',ctx,{target_org_id:org,target_version_id:promptId,target_eval_run_id:null,target_action:'rollback',target_rationale:rationale});
  res.status(201).json({approvalId:uuid(approval,'Release approval ID'),action:'rollback'});
}));

router.post('/integrations/webhooks/:providerId/:connectionId',asyncHandler(async(req,res)=>{
 const providerId=text(req.params.providerId,'Provider ID',2,80),connectionId=uuid(req.params.connectionId,'Connection ID'),rawBody=(req as PlatformRequest).rawBody??(Buffer.isBuffer(req.body)?req.body:undefined);
 if(!rawBody||rawBody.length>2_000_000)throw new HttpError(400,'Webhook body is missing or too large.');
 const adapter=connectorRegistry.get(providerId);if(!adapter)throw new HttpError(404,'Webhook adapter is not enabled for this provider.');
 const rows=await serviceRest('/rest/v1/integration_connections?select=id,organization_id,status&provider_id=eq.'+providerId+'&id=eq.'+connectionId+'&limit=1');
 if(!Array.isArray(rows)||!rows.length)throw new HttpError(404,'Integration connection not found.');
 const connection=rows[0] as JsonObject;if(connection.status!=='connected')throw new HttpError(409,'Integration connection is not active.');
 const headers:Record<string,string|undefined>={};for(const [key,value] of Object.entries(req.headers))headers[key]=Array.isArray(value)?value.join(','):value;
 const verified=await adapter.verifyWebhook({headers,body:rawBody}),deliveryId=text(verified.deliveryId,'Webhook delivery ID',1,300);
 const digest=crypto.createHash('sha256').update(rawBody).digest('hex');
 const saved=await serviceRest('/rest/v1/integration_webhook_events?on_conflict=organization_id,connection_id,delivery_id',{organization_id:connection.organization_id,connection_id:connectionId,provider_id:providerId,delivery_id:deliveryId,payload_sha256:digest,status:'received'},'POST','resolution=ignore-duplicates,return=representation');
 const accepted=Array.isArray(saved)&&saved.length>0;
 if(accepted)await serviceRest('/rest/v1/integration_activity_logs',{organization_id:connection.organization_id,connection_id:connectionId,provider_id:providerId,action:'webhook_received',outcome:'success',summary:'Provider webhook signature verified and event persisted; worker processing is not enabled.',metadata:{delivery_hash:crypto.createHash('sha256').update(deliveryId).digest('hex')}},'POST','return=minimal');
 res.status(202).json({accepted:true,duplicate:!accepted,persisted:true,processing:accepted?'awaiting_worker':'duplicate'});
}));
export const platformRouter = router;

export function platformErrorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (res.headersSent) return;
  if (err instanceof HttpError) { res.status(err.status).json({error:err.message}); return; }
  const status = typeof err === 'object' && err !== null && 'status' in err && Number.isInteger((err as {status?:unknown}).status)
    ? Number((err as {status:number}).status) : 500;
  const message = status===413 ? 'The upload exceeds the 20 MB limit.' : status===400 ? 'The request body is invalid.' : 'The request could not be completed.';
  res.status(status>=500?500:status).json({error:message});
}
