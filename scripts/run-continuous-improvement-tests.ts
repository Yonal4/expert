import assert from 'node:assert/strict';
import {FeedbackCreateSchema,FeedbackReviewSchema,PromptDraftSchema,calculateImprovementMetrics,compareEvaluationAccuracy} from '../shared/continuousImprovement';

const baseFeedback={caseId:'00000000-0000-4000-8000-000000000001',taskId:null,aiRunId:'00000000-0000-4000-8000-000000000002',
 industry:'trade',workflowType:'document_review',fieldKey:'invoice_total',feedbackType:'correction',correctedValue:'125.00',
 rationale:'Checked against the source invoice total on page 2.'};
assert.equal(FeedbackCreateSchema.safeParse(baseFeedback).success,true,'Valid correction feedback must pass schema validation.');
assert.equal(FeedbackCreateSchema.safeParse({...baseFeedback,correctedValue:undefined}).success,false,'A correction must include a corrected value.');
assert.equal(FeedbackCreateSchema.safeParse({...baseFeedback,correctedValue:{amount:125}}).success,false,'Correction values must match the string extraction contract.');
assert.equal(FeedbackCreateSchema.safeParse({...baseFeedback,tenantId:'another-tenant'}).success,false,'Strict feedback schema must reject tenant scope supplied by a client.');
assert.equal(FeedbackReviewSchema.safeParse({status:'approved',reviewNotes:'Verified by supervisor.'}).success,true,'Authorized review decisions need a rationale.');
assert.equal(FeedbackReviewSchema.safeParse({status:'approved'}).success,false,'Review rationale is required.');
assert.equal(PromptDraftSchema.safeParse({industry:'finance',systemPrompt:'Review invoices and cite their source pages.',domainConfig:{jurisdiction:'LK'}}).success,true,'Prompt draft and versioned config should validate.');
assert.equal(PromptDraftSchema.safeParse({industry:'finance',systemPrompt:'short',domainConfig:{}}).success,false,'Prompt drafts must meet minimum length.');

const metrics=calculateImprovementMetrics({
 runs:[{status:'escalated',latency_ms:1400,output:{findings:[{severity:'high'}]}},{status:'ready_for_review',latency_ms:600,output:{findings:[]}}],
 feedback:[{feedback_type:'correction'}],tasks:[{status:'completed'},{status:'todo'}],evaluation:{correct:4,total:5}
});
assert.equal(metrics.extractionAccuracy,0.8);
assert.equal(metrics.validationErrorRate,0.5);
assert.equal(metrics.humanCorrectionRate,0.5);
assert.equal(metrics.escalationRate,0.5);
assert.equal(metrics.taskCompletionRate,0.5);
assert.equal(metrics.averageProcessingTimeMs,1000);
assert.equal(calculateImprovementMetrics({runs:[],feedback:[],tasks:[],evaluation:null}).extractionAccuracy,null,'Accuracy must be unavailable without approved labels.');
assert.deepEqual(compareEvaluationAccuracy(3,4,5),{baselineAccuracy:0.6,candidateAccuracy:0.8,accuracyDelta:0.2});
console.log('Continuous improvement regression checks: ALL PASSED');
