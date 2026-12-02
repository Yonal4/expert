import assert from 'node:assert/strict';
import {buildIndustryReportHtml} from '../src/services/industryReport';
import {IndustryIntegrationRegistry} from '../server/integrations/industryIntegrationRegistry';
import {createScanCallbackSignature,verifyScanCallbackSignature} from '../server/integrations/signedScanCallback';

const report=buildIndustryReportHtml({
 organizationName:'ACME <Operations>',
 industry:'Global Trade Operations',
 caseRecord:{referenceCode:'EXP-001',title:'Shipment <review>',status:'in_review',priority:'high',jurisdiction:'LK',summary:'Checked & pending.'},
 workflow:{workflowStage:'comparison',invoiceNumber:'INV-22'},
 documents:[{fileName:'invoice.pdf',mediaType:'application/pdf',scanStatus:'clean',extractionStatus:'complete',currentVersion:1}],
 runs:[{output:{status:'ready_for_review',humanReviewRequired:true,summary:'Invoice total verified.',extractedFields:[{fieldName:'invoice_total',extractedValue:'125.00',sourceDocument:'invoice.pdf',pageOrSection:'Page 1',evidenceText:'Total 125.00'}],findings:[],missingInformation:['Packing list'],recommendedActions:['Request packing list']}}],
 reviews:[{status:'approved',summary:'Supervisor review',decisionRationale:'Matches invoice evidence.'}],
 tasks:[{title:'Verify shipment',status:'completed',priority:'high',assignedUserId:'Analyst A'}]
});
assert(report.includes('ACME &lt;Operations&gt;'),'Report must escape organization names.');
assert(report.includes('Shipment &lt;review&gt;'),'Report must escape case content.');
assert(report.includes('invoice.pdf')&&report.includes('Total 125.00'),'Report must include source-linked facts.');
assert(report.includes('Packing list')&&report.includes('Request packing list'),'Report must include missing data and next actions.');
assert(report.includes('Matches invoice evidence.')&&report.includes('Analyst A'),'Report must include decisions and task ownership.');
assert(!report.includes('Shipment <review>'),'Untrusted values must not be inserted as HTML.');
const registry=new IndustryIntegrationRegistry();
const missing=await registry.list('trade');
assert.equal(missing[0].state,'not_configured','Unconnected external systems must be reported honestly.');
registry.register({providerId:'synthetic-test',industry:'trade',capabilities:['trade.shipment_tracking'],healthCheck:async()=>({ok:true,detail:'Synthetic connection verified.'})});
assert.equal((await registry.list('trade'))[0].state,'connected','Registered adapters must expose their verified health result.');
const raw=Buffer.from('{"documentId":"synthetic"}','utf8'),timestamp='1764662400',secret='synthetic-shared-secret';
const signature=createScanCallbackSignature(secret,timestamp,raw),nowMs=Number(timestamp)*1000;
assert.equal(verifyScanCallbackSignature(secret,timestamp,raw,signature,nowMs),true,'Valid scanner HMAC must verify.');
assert.equal(verifyScanCallbackSignature(secret,timestamp,Buffer.from('{"documentId":"other"}'),signature,nowMs),false,'Modified callback bytes must fail verification.');
assert.equal(verifyScanCallbackSignature(secret,timestamp,raw,signature,nowMs+301000),false,'Expired scanner callbacks must fail.');
console.log('Customer workflow, integration, report, and scanner-signature checks: ALL PASSED');
