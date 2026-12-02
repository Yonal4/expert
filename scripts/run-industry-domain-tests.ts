import assert from 'node:assert/strict';
import { INDUSTRY_MODULES, runIndustryRules, validateIndustryPayload, type IndustrySourceDocument } from '../shared/industryDomains';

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
assert(validateIndustryPayload('trade',{requiredDocuments:['Purchase Order',42]}).length>0,'Document requirement list must be validated.');
console.log('Industry domain regression checks: ALL PASSED');
