import crypto from 'node:crypto';
import type { IntegrationProvider } from '../../shared/integrations';
import { integrationProvider } from '../../shared/integrations';
import { OAuthTokensSchema, retryTransient, type ConnectorAdapter, type NormalizedExternalRecord, type OAuthTokens } from './connectorFramework';

type ProviderData = Record<string,string>;
type QueryValue = string | string[] | undefined;
const SHOPIFY_PROVIDER = integrationProvider('shopify') as IntegrationProvider;
const DEFAULT_API_VERSION = '2026-10';
const requiredScopes = ['read_products','read_orders','read_inventory','read_locations'] as const;
const allowedScopes = [...requiredScopes,'read_customers'] as const;

export function normalizeShopifyDomain(value:string):string {
 const input=value.trim().toLowerCase();
 if(!input||input.length>255)throw new Error('Enter your Shopify store URL (for example, acme.myshopify.com).');
 let hostname:string;
 try {
  const url=new URL(input.includes('://')?input:'https://'+input);
  if(url.protocol!=='https:'||url.username||url.password||url.port||url.search||url.hash||(url.pathname!=='/'&&url.pathname!==''))throw new Error();
  hostname=url.hostname;
 } catch { throw new Error('Use a Shopify myshopify.com store URL without a path.'); }
 if(!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.myshopify\.com$/.test(hostname))throw new Error('Use your canonical store domain, such as acme.myshopify.com.');
 return hostname;
}
function asQuery(query:Record<string,QueryValue>):Record<string,string>{
 const result:Record<string,string>={};
 for(const [key,value] of Object.entries(query))if(typeof value==='string')result[key]=value;
 return result;
}
export function verifyShopifyHmac(query:Record<string,QueryValue>,secret:string):boolean{
 const values=asQuery(query),provided=values.hmac;
 if(!provided||!/^[a-f0-9]{64}$/i.test(provided))return false;
 const message=Object.keys(values).filter(key=>key!=='hmac'&&key!=='signature').sort().map(key=>key+'='+values[key]).join('&');
 const expected=crypto.createHmac('sha256',secret).update(message).digest();
 const actual=Buffer.from(provided,'hex');
 return actual.length===expected.length&&crypto.timingSafeEqual(actual,expected);
}
function shopifyError(message:string,status:number):Error&{status:number}{return Object.assign(new Error(message),{status});}

export class ShopifyAdapter implements ConnectorAdapter {
 readonly provider=SHOPIFY_PROVIDER;
 readonly allowedScopes=allowedScopes;
 readonly requiredScopes=requiredScopes;
 readonly supportsPkce=false;
 readonly requiresRefreshToken=true;
 constructor(private readonly config:{env?:(name:string)=>string|undefined;fetcher?:typeof fetch}={}){}
 private getEnv(name:string){const readEnv=this.config.env??((key:string)=>process.env[key]);return readEnv(name)?.trim()??'';}
 private get clientId(){return this.getEnv('SHOPIFY_CLIENT_ID');}
 private get clientSecret(){return this.getEnv('SHOPIFY_CLIENT_SECRET');}
 private get apiVersion(){return this.getEnv('SHOPIFY_API_VERSION')||DEFAULT_API_VERSION;}
 isConfigured(){
  if(!this.clientId||!this.clientSecret||!/^20\d{2}-(01|04|07|10)$/.test(this.apiVersion))return false;
  try{
   const callback=new URL(this.getEnv('INTEGRATIONS_OAUTH_REDIRECT_URI')),app=new URL(this.getEnv('EXPERTOS_APP_URL'));
   const local=new Set(['localhost','127.0.0.1']);
   if((callback.protocol!=='https:'&&!local.has(callback.hostname))||(app.protocol!=='https:'&&!local.has(app.hostname)))return false;
   if(!callback.pathname.includes('/api/v1/integrations/oauth/callback'))return false;
   if(this.getEnv('INTEGRATION_OAUTH_STATE_SECRET').length<32)return false;
   if(Buffer.from(this.getEnv('INTEGRATION_CREDENTIALS_KEY'),'base64').length!==32)return false;
   return true;
  }catch{return false;}
 }
 validateConnectionInput(input:Record<string,unknown>):ProviderData{
  if(typeof input.storeDomain!=='string')throw new Error('Enter the Shopify store URL to connect.');
  return {shop:normalizeShopifyDomain(input.storeDomain)};
 }
 buildAuthorizationUrl(input:{state:string;redirectUri:string;scopes:string[];providerData?:ProviderData}):string{
  if(!this.isConfigured())throw new Error('Shopify OAuth is not configured on the EXPERTOS server.');
  const shop=normalizeShopifyDomain(input.providerData?.shop??'');
  if(input.scopes.some(scope=>!this.allowedScopes.includes(scope as typeof allowedScopes[number]))||this.requiredScopes.some(scope=>!input.scopes.includes(scope)))throw new Error('The requested Shopify permissions do not match the connector policy.');
  const url=new URL('https://'+shop+'/admin/oauth/authorize');
  url.searchParams.set('client_id',this.clientId);
  url.searchParams.set('scope',input.scopes.join(','));
  url.searchParams.set('redirect_uri',input.redirectUri);
  url.searchParams.set('state',input.state);
  return url.toString();
 }
 verifyCallback(input:{query:Record<string,QueryValue>;providerData?:ProviderData}):void{
  if(!this.isConfigured())throw new Error('Shopify OAuth is not configured on the EXPERTOS server.');
  const query=asQuery(input.query),expectedShop=normalizeShopifyDomain(input.providerData?.shop??'');
  if(!verifyShopifyHmac(input.query,this.clientSecret))throw new Error('Shopify callback signature is invalid.');
  if(normalizeShopifyDomain(query.shop??'')!==expectedShop)throw new Error('Shopify callback store does not match the store that started authorization.');
  const timestamp=Number(query.timestamp),now=Math.floor(Date.now()/1000);
  if(!Number.isInteger(timestamp)||Math.abs(now-timestamp)>300)throw new Error('Shopify callback timestamp is expired.');
  if(!query.code)throw new Error('Shopify authorization did not return an authorization code.');
 }
 private async tokenRequest(shop:string,body:Record<string,string>,fallbackScopes:string[]=[]):Promise<OAuthTokens>{
  const fetcher=this.config.fetcher??fetch;
  return retryTransient(async signal=>{
   const response=await fetcher('https://'+shop+'/admin/oauth/access_token',{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify(body),signal});
   const data=await response.json() as Record<string,unknown>;
   if(!response.ok)throw shopifyError('Shopify token exchange or refresh failed.',response.status);
   const scopes=typeof data.scope==='string'?data.scope.split(',').map(scope=>scope.trim()).filter(Boolean):fallbackScopes;
  const expiresIn=Number(data.expires_in);
  const tokens=OAuthTokensSchema.parse({
   accessToken:data.access_token,
   refreshToken:data.refresh_token,
   expiresAt:Number.isFinite(expiresIn)&&expiresIn>0?new Date(Date.now()+expiresIn*1000).toISOString():undefined,
   scopes
  });
  return tokens;
  },{maxAttempts:3,timeoutMs:15000,shouldRetry:error=>typeof error==='object'&&error!==null&&'status'in error&&[429,500,502,503,504].includes(Number((error as {status:number}).status))});
 }
 async exchangeCode(input:{code:string;redirectUri:string;providerData?:ProviderData}):Promise<OAuthTokens>{
  const shop=normalizeShopifyDomain(input.providerData?.shop??'');
  return this.tokenRequest(shop,{client_id:this.clientId,client_secret:this.clientSecret,code:input.code,expiring:'1'});
 }
 async refreshTokens(input:{refreshToken:string;scopes?:string[];providerData?:ProviderData}):Promise<OAuthTokens>{
  const shop=normalizeShopifyDomain(input.providerData?.shop??'');
  try{return await this.tokenRequest(shop,{client_id:this.clientId,client_secret:this.clientSecret,grant_type:'refresh_token',refresh_token:input.refreshToken},input.scopes??[]);}
  catch(error){if(typeof error==='object'&&error!==null&&'status'in error&&[400,401].includes(Number((error as {status:number}).status)))throw shopifyError('Shopify refresh token expired or was revoked. Reauthorize the store.',401);throw error;}
 }
 async getAccount(tokens:OAuthTokens,providerData?:ProviderData):Promise<{accountId:string}>{
  const shop=normalizeShopifyDomain(providerData?.shop??'');
  const result=await this.graphql(tokens,shop,'query ExpertosShop { shop { id name myshopifyDomain } }');
  const info=result.data?.shop as Record<string,unknown>|undefined;
  if(!info||normalizeShopifyDomain(String(info.myshopifyDomain??''))!==shop)throw shopifyError('The Shopify authorization could not be verified against the selected store.',502);
  return {accountId:shop};
 }
 async listResources(tokens:OAuthTokens,providerData?:ProviderData):Promise<Array<Record<string,unknown>>>{
  const shop=normalizeShopifyDomain(providerData?.shop??'');
  const scopes=new Set(tokens.scopes),resources:Array<Record<string,unknown>>=[];
  const add=async(query:string)=>this.graphql(tokens,shop,query);
  const store=await add('query ExpertosShop { shop { id name myshopifyDomain primaryDomain { host } currencyCode } }');
  const shopInfo=store.data?.shop as Record<string,unknown>|undefined;
  if(shopInfo)resources.push({id:String(shopInfo.id),recordType:'store',name:String(shopInfo.name??shop),domain:String(shopInfo.myshopifyDomain??shop),primaryDomain:(shopInfo.primaryDomain as Record<string,unknown>|undefined)?.host??null,currencyCode:shopInfo.currencyCode??null});
  if(scopes.has('read_products')){
   const data=await add('query ExpertosProducts { products(first: 10, sortKey: UPDATED_AT, reverse: true) { nodes { id title handle status updatedAt variants(first: 10) { nodes { id sku inventoryQuantity } } } } }');
   for(const product of ((data.data?.products as Record<string,unknown>|undefined)?.nodes as Array<Record<string,unknown>>|undefined)??[])resources.push({id:String(product.id),recordType:'product',name:product.title??'',handle:product.handle??'',status:product.status??'',updatedAt:product.updatedAt??null,variants:product.variants??{nodes:[]}});
  }
  if(scopes.has('read_orders')){
   const data=await add('query ExpertosOrders { orders(first: 10, sortKey: CREATED_AT, reverse: true) { nodes { id name createdAt displayFinancialStatus displayFulfillmentStatus totalPriceSet { shopMoney { amount currencyCode } } } } }');
   for(const order of ((data.data?.orders as Record<string,unknown>|undefined)?.nodes as Array<Record<string,unknown>>|undefined)??[])resources.push({id:String(order.id),recordType:'order',name:order.name??'',createdAt:order.createdAt??null,financialStatus:order.displayFinancialStatus??null,fulfillmentStatus:order.displayFulfillmentStatus??null,total:order.totalPriceSet??null});
  }
  if(scopes.has('read_inventory')){
   const data=await add('query ExpertosInventory { inventoryItems(first: 10) { nodes { id sku tracked inventoryLevels(first: 10) { nodes { location { id name } quantities(names: ["available"]) { name quantity } } } } } }');
   for(const item of ((data.data?.inventoryItems as Record<string,unknown>|undefined)?.nodes as Array<Record<string,unknown>>|undefined)??[])resources.push({id:String(item.id),recordType:'inventory_item',name:String(item.sku??item.id),tracked:Boolean(item.tracked),levels:item.inventoryLevels??{nodes:[]}});
  }
  if(scopes.has('read_customers')){
   const data=await add('query ExpertosCustomers { customers(first: 10, sortKey: CREATED_AT, reverse: true) { nodes { id createdAt state } } }');
   for(const customer of ((data.data?.customers as Record<string,unknown>|undefined)?.nodes as Array<Record<string,unknown>>|undefined)??[])resources.push({id:String(customer.id),recordType:'customer',name:'Customer record',createdAt:customer.createdAt??null,state:customer.state??null,personalDataIncluded:false});
  }else resources.push({id:'shopify:customers:permission',recordType:'permission',name:'Customer records not authorized',detail:'Reconnect and explicitly request read_customers after Shopify approves access to the required customer data.'});
  return resources;
 }
 private async graphql(tokens:OAuthTokens,shop:string,query:string):Promise<{data?:Record<string,unknown>}>{
  const url='https://'+shop+'/admin/api/'+this.apiVersion+'/graphql.json',fetcher=this.config.fetcher??fetch;
  return retryTransient(async signal=>{
   const response=await fetcher(url,{method:'POST',headers:{'Content-Type':'application/json','X-Shopify-Access-Token':tokens.accessToken},body:JSON.stringify({query}),signal});
   if(response.status===429||response.status>=500)throw shopifyError('Shopify API is temporarily unavailable or rate limited.',response.status);
   if(response.status===401)throw shopifyError('Shopify authorization expired. Reconnect the store.',401);
   if(!response.ok)throw shopifyError('Shopify API rejected the requested operation.',response.status);
   const result=await response.json() as {data?:Record<string,unknown>;errors?:Array<{message?:string;extensions?:{code?:string}}>} ;
   if(result.errors?.length){
    if(result.errors.some(error=>error.extensions?.code==='ACCESS_DENIED'))throw shopifyError('Shopify denied this operation. Review granted scopes and customer-data approval.',403);
    if(result.errors.some(error=>error.extensions?.code==='THROTTLED'))throw shopifyError('Shopify API is rate limited.',429);
    throw shopifyError('Shopify could not complete the requested data operation.',502);
   }
   return result;
  },{maxAttempts:3,timeoutMs:15000,shouldRetry:error=>typeof error==='object'&&error!==null&&'status'in error&&[429,500,502,503,504].includes(Number((error as {status:number}).status)),retryDelay:error=>typeof error==='object'&&error!==null&&'retryAfter'in error?Number((error as {retryAfter:number}).retryAfter):1000});
 }
 async revoke(_tokens:OAuthTokens,_providerData?:ProviderData):Promise<boolean>{
  // Shopify provides no general remote uninstall/revoke endpoint for an installed offline token.
  // Clearing the local credential is not reported as Shopify-side revocation. The app/uninstalled
  // webhook is the authoritative confirmation that Shopify revoked access.
  return false;
 }
 async verifyWebhook(input:{headers:Record<string,string|undefined>;body:Buffer}):Promise<{deliveryId:string}>{
  const hmac=input.headers['x-shopify-hmac-sha256'],deliveryId=input.headers['x-shopify-webhook-id'];
  if(!hmac||!deliveryId||!/^[A-Za-z0-9-]{8,200}$/.test(deliveryId))throw new Error('Shopify webhook headers are invalid.');
  const expected=crypto.createHmac('sha256',this.clientSecret).update(input.body).digest();
  let actual:Buffer;try{actual=Buffer.from(hmac,'base64');}catch{throw new Error('Shopify webhook signature is invalid.');}
  if(actual.length!==expected.length||!crypto.timingSafeEqual(actual,expected))throw new Error('Shopify webhook signature is invalid.');
  return {deliveryId};
 }
 normalizeRecord(input:{organizationId:string;record:unknown}){
  const record=input.record as Record<string,unknown>;
  return {organizationId:input.organizationId,providerId:'shopify',externalId:String(record.id??''),recordType:String(record.recordType??'unknown'),sourceMetadata:{provider:'shopify'},payload:record};
 }
 async sync(_input:{organizationId:string;connectionId:string;cursor?:string;tokens?:OAuthTokens;signal?:AbortSignal}):Promise<{records:NormalizedExternalRecord[];nextCursor?:string}>{
  throw new Error('Shopify resource preview is available; background synchronization is not configured yet.');
 }
}