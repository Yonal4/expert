import type { IndustryId } from './types';

export interface IndustryModuleDefinition {
  id: IndustryId; title: string; description: string; workflowTypes: string[];
  documentTypes: string[]; defaultRequiredDocuments: string[]; humanControl: string;
  jurisdictionRule: string; aiInstruction: string;
  rules: Array<{id:string;title:string;description:string}>;
}
export const INDUSTRY_MODULES: Record<IndustryId,IndustryModuleDefinition> = {
 trade:{id:'trade',title:'Global Trade Operations',description:'Review purchase orders, invoices, packing lists, shipment documents, and cross-document exceptions.',workflowTypes:['purchase_order_analysis','invoice_extraction','packing_list_verification','cross_document_comparison','shipment_exception_review'],documentTypes:['Purchase Order','Commercial Invoice','Packing List','Shipping Instruction','Bill of Lading','Certificate of Origin'],defaultRequiredDocuments:['Purchase Order','Commercial Invoice','Packing List'],humanControl:'Trade specialists confirm material discrepancies and any customs, tariff, sanctions, or counterparty decision.',jurisdictionRule:'Require an explicit jurisdiction. If UNSPECIFIED, do not apply country rules or claim compliance.',aiInstruction:'Compare purchase order, invoice, packing list, and shipping records. Treat extracted fields as evidence only. Never make customs declarations, tariff rulings, sanctions clearance, or binding trade decisions.',rules:[{id:'TRD-COMPLETE',title:'Core shipment packet',description:'Purchase order, commercial invoice, and packing list should be present.'},{id:'TRD-QUANTITY',title:'Quantity consistency',description:'Compare ordered, invoiced, and packed quantities.'},{id:'TRD-TOTAL',title:'Invoice arithmetic',description:'Compare quantity multiplied by unit price and documented invoice total.'},{id:'TRD-PARTIES',title:'Party consistency',description:'Compare shipper, consignee, and destination evidence.'}]},
 claims:{id:'claims',title:'Insurance Claims Operations',description:'Capture claim intake, policy references, missing evidence, summaries, and the next human review step.',workflowTypes:['claim_intake','policy_extraction','missing_evidence_check','claim_summary','claim_review'],documentTypes:['Claim Form','Policy Schedule','Policy Wording','Loss Adjuster Report','Incident Report','Repair Estimate','Explanation of Benefits'],defaultRequiredDocuments:['Claim Form','Policy Schedule'],humanControl:'AI never approves or rejects claims and does not decide coverage, liability, reserves, or settlement. Authorized claims staff decide.',jurisdictionRule:'Require explicit jurisdiction. Policy wording and local requirements must come from approved knowledge for that jurisdiction.',aiInstruction:'Extract policy references and evidence gaps, summarize facts, and prepare human review. Never approve, reject, settle, assess liability, or make an autonomous coverage decision.',rules:[{id:'CLM-INTAKE',title:'Claim intake evidence',description:'Claim form and policy schedule are expected before coverage review.'},{id:'CLM-DATE',title:'Reported date evidence',description:'Loss and reporting dates need source references.'},{id:'CLM-REVIEW',title:'Claims decision boundary',description:'Coverage and claim outcome decisions stay with authorized human reviewers.'}]},
 medical:{id:'medical',title:'Medical Billing Operations',description:'Check billing packets, support eligibility and denial workflows, and prepare coding suggestions for qualified review.',workflowTypes:['billing_completeness','eligibility_support','denial_analysis','coding_suggestion','appeal_preparation'],documentTypes:['CMS-1500','UB-04','EOB / ERA','Payer Denial Letter','Eligibility Record','Prior Authorization Notice','Clinical Note'],defaultRequiredDocuments:['CMS-1500','EOB / ERA'],humanControl:'Coding suggestions require qualified review. Never diagnose, make medical-necessity determinations, or submit appeals automatically.',jurisdictionRule:'Require explicit payer and jurisdiction context; do not assume US coding or payer rules.',aiInstruction:'Billing administration only. Never provide a clinical diagnosis or infer one. Coding observations are suggestions for qualified coders. Never determine medical necessity or submit an appeal.',rules:[{id:'MED-PACKET',title:'Billing packet completeness',description:'Check billing form and remittance/denial evidence.'},{id:'MED-ARITH',title:'Remittance arithmetic',description:'Compare billed, paid, adjustments, and patient responsibility when available.'},{id:'MED-QUALIFIED',title:'Qualified review required',description:'Coding suggestions and appeal preparation require qualified human approval.'},{id:'MED-PRIVACY',title:'Healthcare privacy gate',description:'Real patient information is blocked unless privacy controls are verified for the organization.'}]},
 finance:{id:'finance',title:'Tax & Finance Operations',description:'Extract invoices and receipts, support categorization and reconciliation, and prepare source-grounded tax workpapers.',workflowTypes:['invoice_receipt_extraction','bookkeeping_assistance','transaction_categorization','reconciliation','tax_document_processing','tax_research','financial_reporting'],documentTypes:['Vendor Invoice','Expense Receipt','Bank Statement','General Ledger','Tax Document','Reconciliation Workpaper'],defaultRequiredDocuments:['Vendor Invoice','Bank Statement'],humanControl:'Tax professionals review tax research and reporting. Never submit returns or authorize, initiate, or approve transactions.',jurisdictionRule:'Require jurisdiction and tax period. Tax sources must be approved for that exact jurisdiction and period.',aiInstruction:'Support bookkeeping, categorization, reconciliation, tax-document extraction, and source-grounded research. Never submit a tax return or authorize, initiate, or approve a financial transaction.',rules:[{id:'FIN-SOURCE',title:'Source document evidence',description:'Invoices, receipts, and statements must be traceable to attached documents.'},{id:'FIN-RECON',title:'Reconciliation variance',description:'Report unmatched amounts for accountant review.'},{id:'FIN-TAX-SOURCE',title:'Jurisdiction-specific tax source',description:'Use only approved knowledge for the stated jurisdiction and period.'},{id:'FIN-REVIEW',title:'Professional review required',description:'Tax workpapers and reporting remain drafts until professional review.'}]}
};
export interface IndustryFact{fieldName:string;value:string;sourceDocumentId:string;sourceDocument:string;pageOrSection:string;evidenceText:string}
export interface IndustrySourceDocument{id:string;fileName:string;classification:string;scanStatus:string;facts?:IndustryFact[]}
export interface IndustryRuleResult{ruleId:string;title:string;severity:'info'|'warning'|'high';message:string;evidence:Array<{sourceDocumentId:string;sourceDocument:string;pageOrSection:string;excerpt:string}>}
function norm(s:string){return s.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim()}
function classHas(d:IndustrySourceDocument,kind:string){
 const c=norm(d.classification+' '+d.fileName), k=norm(kind);
 const synonyms:Record<string,string[]>={'purchase order':['purchase order'],'commercial invoice':['commercial invoice','invoice'],'packing list':['packing list'],'claim form':['claim form','fnol'],'policy schedule':['policy schedule','policy document'],'cms 1500':['cms 1500','cms1500'],'ub 04':['ub 04','ub04'],'eob era':['eob','era','remittance advice'],'vendor invoice':['vendor invoice','commercial invoice','invoice'],'bank statement':['bank statement','card statement','ledger']};
 return (synonyms[k]??[k]).some(term=>c.includes(norm(term)));
}
function ev(facts:IndustryFact[]){return facts.slice(0,5).map(f=>({sourceDocumentId:f.sourceDocumentId,sourceDocument:f.sourceDocument,pageOrSection:f.pageOrSection,excerpt:f.evidenceText.slice(0,500)}))}
function facts(docs:IndustrySourceDocument[],p:RegExp){return docs.flatMap(d=>d.facts??[]).filter(f=>p.test(norm(f.fieldName)))}
function amount(v:string):number|null{const s=v.replace(/[^0-9,.-]/g,'').replace(/,(?=\d{3}(?:\D|$))/g,'');if(!s)return null;const n=Number(s);return Number.isFinite(n)?n:null}
function result(ruleId:string,title:string,severity:IndustryRuleResult['severity'],message:string,fs:IndustryFact[]=[]):IndustryRuleResult{return{ruleId,title,severity,message,evidence:ev(fs)}}
export function runIndustryRules(industry:IndustryId,documents:IndustrySourceDocument[]):IndustryRuleResult[]{
 const clean=documents.filter(d=>d.scanStatus==='clean'), out:IndustryRuleResult[]=[];
 const missing=INDUSTRY_MODULES[industry].defaultRequiredDocuments.filter(k=>!clean.some(d=>classHas(d,k)));
 out.push(result(industry.toUpperCase()+'-PACKET','Required document check',missing.length?'warning':'info',missing.length?'Missing expected evidence: '+missing.join(', ')+'.':'All default required document types are represented.'));
 if(industry==='trade') for(const [p,title] of [[/quantity|units/,'Quantity consistency'],[/total amount|invoice total|line total/,'Invoice amount consistency']] as const){
  const fs=facts(clean,p), byDoc=new Map<string,IndustryFact[]>();for(const f of fs)byDoc.set(f.sourceDocumentId,[...(byDoc.get(f.sourceDocumentId)??[]),f]);
  const vals=[...byDoc.values()].map(a=>a[a.length-1]);if(vals.length>1&&new Set(vals.map(f=>norm(f.value))).size>1)out.push(result('TRD-XDOC',title,'high','Conflicting '+title.toLowerCase()+' values were extracted across documents. A trade specialist must compare source records.',vals));
 }
 if(industry==='claims'&&!clean.some(d=>classHas(d,'Policy Schedule')))out.push(result('CLM-POLICY','Policy reference missing','high','No policy schedule was found among clean attached documents.'));
 if(industry==='medical'){
  const billed=facts(clean,/billed amount|total billed/).map(f=>({f,n:amount(f.value)})).filter(x=>x.n!==null);
  const parts=[...facts(clean,/paid amount|amount paid/),...facts(clean,/adjustment amount|adjustments/),...facts(clean,/patient responsibility/)].map(f=>({f,n:amount(f.value)})).filter(x=>x.n!==null);
  if(billed.length&&parts.length>=2){const sum=parts.reduce((a,x)=>a+(x.n??0),0);if(Math.abs((billed[0].n??0)-sum)>0.02)out.push(result('MED-ARITH','Remittance arithmetic','high','Billed amount does not equal available paid, adjustment, and patient responsibility amounts.',[billed[0].f,...parts.map(x=>x.f)]))}
 }
 if(industry==='finance'){const fs=facts(clean,/invoice total|receipt total|transaction amount/).map(f=>({f,n:amount(f.value)})).filter(x=>x.n!==null);if(fs.length>1&&new Set(fs.map(x=>x.n)).size>1)out.push(result('FIN-RECON','Reconciliation variance','warning','Source amounts do not match exactly; reconcile currency, dates, and transaction references.',fs.map(x=>x.f)))}
 if(documents.some(d=>d.scanStatus!=='clean'))out.push(result(industry.toUpperCase()+'-QUARANTINE','Document quarantine','high','Unclean documents were excluded from domain checks.'));
 return out;
}
export function validateIndustryPayload(industry:IndustryId,value:Record<string,unknown>):string[]{
 const errors:string[]=[];
 const choice=(key:string,values:string[])=>{if(value[key]!==undefined&&value[key]!==''&&!values.includes(String(value[key])))errors.push(key+' is not a supported workflow value.')};
 const bounded=(key:string,max:number)=>{if(value[key]!==undefined&&(typeof value[key]!=='string'||String(value[key]).length>max))errors.push(key+' must be text with at most '+max+' characters.')};
 if(industry==='trade')choice('workflowStage',['intake','document_collection','comparison','exception_review','ready_for_human_review','closed']);
 if(industry==='claims')choice('workflowStage',['intake','evidence_collection','specialist_review','decision_pending','closed']);
 if(industry==='medical')choice('workflowStage',['intake','completeness_check','eligibility_support','denial_analysis','qualified_review','appeal_preparation','closed']);
 if(industry==='finance'){choice('workflowStage',['intake','extraction','categorization','reconciliation','tax_research','professional_review','closed']);choice('reconciliationStatus',['not_started','in_progress','balanced','variance_found','professional_review'])}
 for(const k of ['notes','claimSummary','reportSummary','shipmentReference','purchaseOrderNumber','invoiceNumber','incoterms','currency','claimNumber','policyReference','payerName','claimControlNumber','patientReferenceToken','taxPeriod','baseCurrency'])bounded(k,4000);
 for(const k of ['reportedAmount','billedAmount','paidAmount'])if(value[k]!==undefined&&value[k]!==null&&(!Number.isFinite(Number(value[k]))||Number(value[k])<0))errors.push(k+' must be a non-negative number.');
 for(const k of ['missingEvidence','denialCodes','missingBillingEvidence','requiredDocuments'])if(value[k]!==undefined&&(!Array.isArray(value[k])||value[k].length>30||value[k].some(v=>typeof v!=='string'||v.length>160)))errors.push(k+' must be a list of at most 30 short text values.');
 if(industry==='trade'&&Array.isArray(value.requiredDocuments)&&value.requiredDocuments.some(v=>!INDUSTRY_MODULES.trade.documentTypes.includes(String(v))))errors.push('requiredDocuments contains an unsupported trade document type.');
 for(const k of ['documentChecklist','exceptions','policyReferences','codingSuggestions','transactionCategories','taxResearchSources']){
  if(value[k]!==undefined&&(!Array.isArray(value[k])||value[k].length>100||JSON.stringify(value[k]).length>20000))errors.push(k+' must be a JSON list of at most 100 entries and 20 KB.');
 }
 for(const k of ['reportedLossDate','servicePeriodStart','servicePeriodEnd'])if(value[k]!==undefined&&value[k]!==null&&value[k]!==''&&(typeof value[k]!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value[k] as string)||!Number.isFinite(Date.parse(value[k] as string))))errors.push(k+' must be an ISO date (YYYY-MM-DD).');
 if(industry==='finance')for(const k of ['invoiceCount','receiptCount'])if(value[k]!==undefined&&(!Number.isInteger(Number(value[k]))||Number(value[k])<0))errors.push(k+' must be a non-negative whole number.');
 if(industry==='medical'&&value.patientReferenceToken!==undefined&&value.patientReferenceToken!==''&&!/^tok_[A-Za-z0-9_-]{16,96}$/.test(String(value.patientReferenceToken)))errors.push('patientReferenceToken must be an opaque token, not a patient identifier.');
 return errors;
}

export function enforceIndustryOutputBoundary<T extends Record<string,unknown>>(industry:IndustryId,output:T):T{
 const policy:Record<IndustryId,RegExp>={
  trade:/\b(submit|file|make|clear)\b.{0,50}\b(customs declaration|customs entry|tariff ruling)\b|\b(customs declaration|customs entry)\b.{0,50}\b(file|submit|make|clear)\b|\b(authorize|approve)\b.{0,40}\b(sanctions|tariff|customs)\b/i,
  claims:/\b(approv(?:e|es|ed|ing)|reject(?:s|ed|ing)|den(?:y|ies|ied|ying)|declin(?:e|es|ed|ing)|settle(?:s|d|ing|ment))\b.{0,60}\b(claim|coverage|settlement)\b|\b(claim|coverage)\b.{0,60}\b(should be approved|should be rejected|should be denied|must be denied)\b/i,
  medical:/\b(clinical diagnosis|diagnos(?:e|es|ed|ing|is)|medical necessity determined|medically necessary|recommend(?:s|ed)? treatment)\b/i,
  finance:/\b(submit|file|transmit)\b.{0,50}\b(tax return|vat return|tax filing)\b|\b(tax return|vat return|tax filing)\b.{0,50}\b(submit|file|transmit)\b|\b(authorize|approve|execute|initiate)\b.{0,50}\b(payment|transfer|financial transaction)\b/i,
 };
 const blocked=policy[industry],safeNote=industry==='claims'?'Claim outcomes, coverage, liability, and settlement require an authorized claims professional.':
  industry==='medical'?'Clinical diagnosis and medical-necessity decisions are outside this billing workflow; refer clinical questions to a qualified clinician.':
  industry==='finance'?'Tax returns and financial transactions require an authorized professional and separate approval.':
  'Customs, tariff, and sanctions actions require an authorized trade professional.';
 let changed=false;
 const cleanText=(value:unknown):unknown=>{
  if(typeof value!=='string')return value;
  if(!blocked.test(value))return value;
  changed=true;return safeNote;
 };
 const next={...output};
 next.summary=cleanText(next.summary) as T[keyof T];
 next.escalation_reason=cleanText(next.escalation_reason) as T[keyof T];
 if(Array.isArray(next.recommended_actions))next.recommended_actions=next.recommended_actions.map(cleanText).filter((value,index,array)=>typeof value==='string'&&array.indexOf(value)===index) as T[keyof T];
 if(Array.isArray(next.findings))next.findings=next.findings.map(item=>{
  if(!item||typeof item!=='object')return item;
  const finding={...(item as Record<string,unknown>)};
  finding.description=cleanText(finding.description);
  finding.recommended_next_step=cleanText(finding.recommended_next_step);
  return finding;
 }) as T[keyof T];
 if(changed){
  next.human_review_required=true as T[keyof T];
  next.status='escalated' as T[keyof T];
  next.escalation_reason=safeNote as T[keyof T];
  next.recommended_actions=[safeNote] as T[keyof T];
 }
 return next;
}
