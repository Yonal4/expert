import {z} from 'zod';
import type {IntegrationProvider} from '../../shared/integrations';
export const OAuthTokensSchema=z.object({accessToken:z.string().min(1).max(16384),refreshToken:z.string().min(1).max(16384).optional(),expiresAt:z.string().datetime({offset:true}).optional(),scopes:z.array(z.string().min(1).max(200)).max(100)}).strict();
export type OAuthTokens=z.infer<typeof OAuthTokensSchema>;
export const NormalizedExternalRecordSchema=z.object({organizationId:z.string().uuid(),providerId:z.string().min(2).max(80),externalId:z.string().min(1).max(300),recordType:z.string().min(1).max(100),sourceMetadata:z.record(z.string(),z.unknown()),payload:z.record(z.string(),z.unknown())}).strict();
export type NormalizedExternalRecord=z.infer<typeof NormalizedExternalRecordSchema>;
export interface ConnectorAdapter {
 readonly provider:IntegrationProvider;
 readonly allowedScopes:readonly string[];
 readonly requiredScopes:readonly string[];
 readonly supportsPkce:boolean;
 readonly requiresRefreshToken?:boolean;
 isConfigured?():boolean;\n validateConnectionInput?(input:Record<string,unknown>):Record<string,string>;
 buildAuthorizationUrl(input:{state:string;redirectUri:string;scopes:string[];codeVerifier?:string;forceConsent?:boolean;providerData?:Record<string,string>}):string;
 exchangeCode(input:{code:string;redirectUri:string;codeVerifier?:string;requestedScopes?:string[];providerData?:Record<string,string>}):Promise<OAuthTokens>;
 refreshTokens(input:{refreshToken:string;scopes?:string[];signal?:AbortSignal;providerData?:Record<string,string>}):Promise<OAuthTokens>;
 getAccount?(tokens:OAuthTokens,providerData?:Record<string,string>):Promise<{accountId:string;email?:string}>;
 listResources?(tokens:OAuthTokens,providerData?:Record<string,string>):Promise<Array<Record<string,unknown>>>;
 verifyCallback?(input:{query:Record<string,string|string[]|undefined>;providerData?:Record<string,string>}):void;\n revoke(input:OAuthTokens,providerData?:Record<string,string>):Promise<void|boolean>;
 verifyWebhook(input:{headers:Record<string,string|undefined>;body:Buffer}):Promise<{deliveryId:string}>;
 normalizeRecord(input:{organizationId:string;record:unknown}):NormalizedExternalRecord;
 sync(input:{organizationId:string;connectionId:string;cursor?:string;tokens?:OAuthTokens;signal?:AbortSignal}):Promise<{records:NormalizedExternalRecord[];nextCursor?:string}>;
}
export class ConnectorRegistry{
 private readonly adapters=new Map<string,ConnectorAdapter>();
 register(adapter:ConnectorAdapter){if(this.adapters.has(adapter.provider.id))throw new Error('Connector already registered: '+adapter.provider.id);this.adapters.set(adapter.provider.id,adapter);}
 get(providerId:string){return this.adapters.get(providerId);}
 list(){return [...this.adapters.values()].map(adapter=>adapter.provider.id);}
}
export const connectorRegistry=new ConnectorRegistry();
export function boundedRetryDelay(attempt:number,retryAfterHeader?:string,now=Date.now()):number{
 if(retryAfterHeader){const seconds=Number(retryAfterHeader);if(Number.isFinite(seconds)&&seconds>=0)return Math.min(300_000,seconds*1000);const date=Date.parse(retryAfterHeader);if(Number.isFinite(date))return Math.min(300_000,Math.max(0,date-now));}
 return Math.min(60_000,500*2**Math.max(0,Math.min(attempt,7)));
}
export function recordIdempotencyKey(providerId:string,externalId:string):string{return providerId+':'+externalId.trim();}
export function assertNoConsequentialAction(action:string,approvedBy?:string):void{
 const consequential=new Set(['claim_decision','tax_submission','financial_transaction','medical_billing_submission','customs_declaration','signature_send']);
 if(consequential.has(action)&&!approvedBy)throw new Error('Authorized human approval is required for this action.');
}
export async function retryTransient<T>(operation:(signal:AbortSignal)=>Promise<T>,options:{maxAttempts?:number;timeoutMs?:number;wait?:(ms:number)=>Promise<void>;shouldRetry?:(error:unknown)=>boolean;retryDelay?:(error:unknown,attempt:number)=>number}={}):Promise<T>{
 const max=Math.max(1,Math.min(5,options.maxAttempts??3)),wait=options.wait??(ms=>new Promise(resolve=>setTimeout(resolve,ms)));
 for(let attempt=0;attempt<max;attempt++){
  const controller=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined;
  try{return await Promise.race([operation(controller.signal),new Promise<never>((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(new Error('Connector operation timed out.'));},options.timeoutMs??15_000);})]);}
  catch(error){const retryable=options.shouldRetry?.(error)??(typeof error==='object'&&error!==null&&'status'in error&&(Number((error as {status:unknown}).status)===429||Number((error as {status:unknown}).status)>=500));
   if(!retryable||attempt+1===max)throw error;await wait(options.retryDelay?.(error,attempt)??boundedRetryDelay(attempt));}
  finally{if(timer)clearTimeout(timer);}
 }
 throw new Error('Connector retry limit reached.');
}
const refreshFlights=new Map<string,Promise<OAuthTokens>>();
export async function freshOAuthTokens(input:{tenantConnectionKey:string;tokens:OAuthTokens;adapter:ConnectorAdapter;persist:(tokens:OAuthTokens)=>Promise<void>;providerData?:Record<string,string>;now?:number;refreshSkewMs?:number}):Promise<OAuthTokens>{
 const {tenantConnectionKey,tokens,adapter,persist}=input,now=input.now??Date.now(),skew=input.refreshSkewMs??60_000;
 if(tokens.expiresAt&&Date.parse(tokens.expiresAt)>now+skew)return tokens;
 if(!tokens.refreshToken)throw new Error('Provider authorization must be renewed before synchronization.');
 const existing=refreshFlights.get(tenantConnectionKey);if(existing)return existing;
 const flight=(async()=>{const refreshed=OAuthTokensSchema.parse(await adapter.refreshTokens({refreshToken:tokens.refreshToken!,scopes:tokens.scopes,providerData:input.providerData}));await persist(refreshed);return refreshed;})();
 refreshFlights.set(tenantConnectionKey,flight);
 try{return await flight;}finally{refreshFlights.delete(tenantConnectionKey);}
}
