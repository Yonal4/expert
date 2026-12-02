import assert from 'node:assert/strict';
import { INDUSTRY_MODULES, enforceIndustryOutputBoundary, runIndustryRules, validateIndustryPayload, type IndustrySourceDocument } from '../shared/industryDomains';

function document(id:string,fileName:string,classification:string,facts:IndustrySourceDocument['facts']=[],scanStatus='clean'):IndustrySourceDocument{
 return {id,fileName,classification,facts,scanStatus};
}
const trade=[
 document('doc-po','PO-1.pdf','Purchase Order',[{fieldName:'quantity',value:'10',sourceDocumentId:'doc-po',sourceDocument:'PO-1.pdf',pageOrSection:'p. 1',evidenceText:'Quantity: 10'}]),
 document('doc-invoice','Invoice-1.pdf','Commercial Invoice',[{fieldName:'quantity',value:'12',sourceDocumentId:'doc-invoice',sourceDocument:'Invoice-1.pdf',pageOrSection:'p. 2',evidenceText:'Quantity: 12'}]),
 document('doc-pack','Pack.pdf','Packing List'),
];
const tradeResults=runIndustryRules('trade',trade);
assert(tradeResults.some(x=>x.ruleId==='TRD-XDOC'&&x.severity==='high'),'Trade quantity mismatch must escalate.');
assert(tradeResults.find(x=>x.ruleId==='TRD-XDOC')?.evidence[0]?.sourceDocumentId,'Trade findings must preserve a source reference.');
assert(runIndustryRules('trade',[document('q','invoice.pdf','Commercial Invoice',[], 'pending')]).some(x=>x.ruleId==='TRADE-QUARANTINE'),'Quarantined trade documents must be excluded.');
assert(runIndustryRules('claims',[document('f','Claim Form.pdf','Claim Form')]).some(x=>x.ruleId==='CLM-POLICY'),'Claims must flag a missing policy schedule.');
const finance=[
 document('inv','Vendor Invoice.pdf','Vendor Invoice',[{fieldName:'invoice_total',value:'100.00',sourceDocumentId:'inv',sourceDocument:'Vendor Invoice.pdf',pageOrSection:'p. 1',evidenceText:'Total: 100.00'}]),
 document('bank','Bank Statement.csv','Bank Statement',[{fieldName:'transaction_amount',value:'90.00',sourceDocumentId:'bank',sourceDocument:'Bank Statement.csv',pageOrSection:'row 5',evidenceText:'Amount: 90.00'}]),
];
assert(runIndustryRules('finance',finance).some(x=>x.ruleId==='FIN-RECON'),'Finance must flag an amount reconciliation variance.');
assert(validateIndustryPayload('medical',{patientReferenceToken:'Jane Doe'}).length>0,'Medical workflow must reject direct patient identifiers.');
assert(validateIndustryPayload('medical',{patientReferenceToken:'tok_0123456789abcdef'}).length===0,'Medical workflow may accept opaque patient tokens after its server privacy gate.');
assert(validateIndustryPayload('claims',{workflowStage:'rejected'}).length>0,'Claim workflow must reject autonomous outcome states.');

const medical=[
 document('claim','CMS-1500.pdf','CMS-1500',[
  {fieldName:'billed_amount',value:'100',sourceDocumentId:'claim',sourceDocument:'CMS-1500.pdf',pageOrSection:'Box 28',evidenceText:'Total charge $100'},
  {fieldName:'paid_amount',value:'50',sourceDocumentId:'claim',sourceDocument:'CMS-1500.pdf',pageOrSection:'EOB p. 1',evidenceText:'Paid $50'},
  {fieldName:'adjustment_amount',value:'10',sourceDocumentId:'claim',sourceDocument:'CMS-1500.pdf',pageOrSection:'EOB p. 1',evidenceText:'Adjustment $10'},
 ]),
 document('eob','ERA.pdf','EOB / ERA'),
];
assert(runIndustryRules('medical',medical).some(x=>x.ruleId==='MED-ARITH'),'Medical billing arithmetic discrepancy must be surfaced.');
assert(INDUSTRY_MODULES.medical.aiInstruction.toLowerCase().includes('never provide a clinical diagnosis'),'Medical instructions must forbid diagnosis.');
assert(INDUSTRY_MODULES.claims.aiInstruction.toLowerCase().includes('never approve, reject'),'Claims instructions must keep outcomes with a human.');
assert(INDUSTRY_MODULES.finance.aiInstruction.toLowerCase().includes('never submit a tax return'),'Finance instructions must block filing.');
assert(INDUSTRY_MODULES.trade.jurisdictionRule.includes('UNSPECIFIED'),'Trade rules must preserve unknown jurisdiction context.');
assert(validateIndustryPayload('claims',{workflowStage:'approved'}).length>0,'Claim workflow cannot store approve/reject stages.');
assert(validateIndustryPayload('finance',{workflowStage:'return_submitted'}).length>0,'Finance workflow cannot submit returns.');
assert(validateIndustryPayload('medical',{billedAmount:-1}).length>0,'Medical financial amounts must be non-negative.');
const claimBoundary=enforceIndustryOutputBoundary('claims',{summary:'Approve this claim now.',status:'ready_for_review',human_review_required:false,recommended_actions:['Reject the claim.'],findings:[]});
assert(!/approve|reject/i.test(String(claimBoundary.summary)),'Claims output must not issue an outcome.');
assert(!claimBoundary.recommended_actions.some((x:string)=>/approve|reject/i.test(x)),'Claims actions must not approve or reject.');
assert(claimBoundary.human_review_required&&claimBoundary.status==='escalated','Unsafe claim output must require human review.');
const medicalBoundary=enforceIndustryOutputBoundary('medical',{summary:'Diagnosis of pneumonia.',recommended_actions:['Diagnose the patient.'],findings:[]});
assert(!/diagnos/i.test(String(medicalBoundary.summary))&&!medicalBoundary.recommended_actions.some((x:string)=>/diagnos/i.test(x)),'Medical output must not provide a diagnosis.');
const financeBoundary=enforceIndustryOutputBoundary('finance',{recommended_actions:['Submit the tax return.'],findings:[]});
assert(!financeBoundary.recommended_actions.some((x:string)=>/submit.*tax return/i.test(x)),'Finance output must not submit a return.');
const tradeBoundary=enforceIndustryOutputBoundary('trade',{summary:'File customs declaration now.',findings:[]});
assert(!/file customs declaration/i.test(String(tradeBoundary.summary)),'Trade output must not submit customs actions.');

assert(validateIndustryPayload('trade',{requiredDocuments:['Purchase Order',42]}).length>0,'Document requirement list must be validated.');
console.log('Industry domain regression checks: ALL PASSED');
