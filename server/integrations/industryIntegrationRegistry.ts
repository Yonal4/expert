import type {IndustryId} from '../../shared/types';

export type IntegrationState='not_configured'|'connected'|'degraded';
export type IndustryCapability=
 |'trade.document_exchange'|'trade.shipment_tracking'|'trade.customs_reference'
 |'insurance.policy_lookup'|'insurance.claim_sync'
 |'medical.eligibility_270_271'|'medical.remittance_835'|'medical.claim_837'
 |'finance.bank_feed'|'finance.ledger_sync'|'finance.tax_sources';

export interface IntegrationStatus { providerId:string;industry:IndustryId;state:IntegrationState;capabilities:IndustryCapability[];detail:string }
export interface IndustryIntegrationAdapter {
 readonly providerId:string;readonly industry:IndustryId;readonly capabilities:IndustryCapability[];
 healthCheck():Promise<{ok:boolean;detail?:string}>;
}
const CATALOG:Record<IndustryId,IndustryCapability[]> = {
 trade:['trade.document_exchange','trade.shipment_tracking','trade.customs_reference'],
 claims:['insurance.policy_lookup','insurance.claim_sync'],
 medical:['medical.eligibility_270_271','medical.remittance_835','medical.claim_837'],
 finance:['finance.bank_feed','finance.ledger_sync','finance.tax_sources']
};
export class IndustryIntegrationRegistry {
 private readonly adapters=new Map<string,IndustryIntegrationAdapter>();
 register(adapter:IndustryIntegrationAdapter):void{
  const key=adapter.industry+':'+adapter.providerId;
  if(this.adapters.has(key))throw new Error('An integration adapter is already registered for this provider and industry.');
  this.adapters.set(key,adapter);
 }
 async list(industry?:IndustryId):Promise<IntegrationStatus[]>{
  const industries:IndustryId[]=industry?[industry]:['trade','claims','medical','finance'];
  const rows:IntegrationStatus[]=[];
  for(const current of industries){
   const adapters=[...this.adapters.values()].filter(a=>a.industry===current);
   if(!adapters.length){rows.push({providerId:'',industry:current,state:'not_configured',capabilities:CATALOG[current],detail:'No external adapter is configured.'});continue;}
   for(const adapter of adapters){
    try{const result=await adapter.healthCheck();rows.push({providerId:adapter.providerId,industry:current,state:result.ok?'connected':'degraded',capabilities:adapter.capabilities,detail:result.detail??(result.ok?'Connection verified.':'Connection check failed.')});}
    catch{rows.push({providerId:adapter.providerId,industry:current,state:'degraded',capabilities:adapter.capabilities,detail:'Connection check failed.'});}
   }
  }
  return rows;
 }
}
export const industryIntegrationRegistry=new IndustryIntegrationRegistry();
