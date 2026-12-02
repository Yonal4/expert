import type {IntegrationProvider} from '../../shared/integrations';
export interface OAuthTokens {accessToken:string;refreshToken?:string;expiresAt?:string;scopes:string[]}
export interface NormalizedExternalRecord {organizationId:string;providerId:string;externalId:string;recordType:string;sourceMetadata:Record<string,unknown>;payload:Record<string,unknown>}
export interface ConnectorAdapter {
 readonly provider:IntegrationProvider;
 readonly allowedScopes:readonly string[];
 readonly requiredScopes:readonly string[];
 buildAuthorizationUrl(input:{state:string;redirectUri:string;scopes:string[]}):string;
 exchangeCode(input:{code:string;redirectUri:string}):Promise<OAuthTokens>;
 refreshTokens(input:{refreshToken:string}):Promise<OAuthTokens>;
 revoke(input:OAuthTokens):Promise<void>;
 verifyWebhook(input:{headers:Record<string,string|undefined>;body:Buffer}):Promise<{deliveryId:string}>;
 normalizeRecord(input:{organizationId:string;record:unknown}):NormalizedExternalRecord;
 sync(input:{organizationId:string;connectionId:string;cursor?:string}):Promise<{records:NormalizedExternalRecord[];nextCursor?:string}>;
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
export async function retryTransient<T>(operation:()=>Promise<T>,options:{maxAttempts?:number;timeoutMs?:number;wait?:(ms:number)=>Promise<void>}={}):Promise<T>{
 const max=Math.max(1,Math.min(5,options.maxAttempts??3)),wait=options.wait??(ms=>new Promise(resolve=>setTimeout(resolve,ms)));
 for(let attempt=0;attempt<max;attempt++){
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{return await Promise.race([operation(),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new Error('Connector operation timed out.')),options.timeoutMs??15_000);})]);}
  catch(error){if(attempt+1===max)throw error;await wait(boundedRetryDelay(attempt));}
  finally{if(timer)clearTimeout(timer);}
 }
 throw new Error('Connector retry limit reached.');
}
