import { z } from 'zod';

export const ImprovementIndustrySchema = z.enum(['trade','claims','medical','finance']);
export const FeedbackCreateSchema = z.object({
  caseId:z.string().uuid(), taskId:z.string().uuid().nullable().optional(), aiRunId:z.string().uuid(),
  industry:ImprovementIndustrySchema, workflowType:z.string().trim().min(1).max(160),
  fieldKey:z.string().trim().min(1).max(160),
  feedbackType:z.enum(['correction','suggestion_approved','suggestion_rejected']),
  correctedValue:z.string().trim().min(1).max(4000).optional(), rationale:z.string().trim().min(3).max(3000),
}).strict().superRefine((v,ctx)=>{
  if(v.feedbackType==='correction'&&v.correctedValue===undefined)ctx.addIssue({code:'custom',path:['correctedValue'],message:'A correction value is required.'});
});
export const PromptDraftSchema = z.object({
  industry:ImprovementIndustrySchema, systemPrompt:z.string().trim().min(20).max(20000),
  domainConfig:z.record(z.string(),z.unknown()).default({}),
}).strict();
export const FeedbackReviewSchema=z.object({status:z.enum(['approved','rejected']),reviewNotes:z.string().trim().min(3).max(2000)}).strict();
export const EvaluationRequestSchema=z.object({industry:ImprovementIndustrySchema,promptVersionId:z.string().uuid()}).strict();

export interface ImprovementMetrics {
  extractionAccuracy:number|null;
  validationErrorRate:number|null;
  humanCorrectionRate:number|null;
  escalationRate:number|null;
  taskCompletionRate:number|null;
  averageProcessingTimeMs:number|null;
  sampleSizes:{runs:number;feedback:number;tasks:number;evaluationCases:number};
}
const rate=(numerator:number,denominator:number):number|null=>denominator?Number((numerator/denominator).toFixed(4)):null;
export function calculateImprovementMetrics(input:{
  runs:Array<{status?:string;latency_ms?:number|null;output?:{findings?:Array<{severity?:string}>}}>;
  feedback:Array<{feedback_type?:string;ai_run_id?:string}>;
  tasks:Array<{status?:string}>;
  evaluation:{correct?:number;total?:number}|null;
}):ImprovementMetrics{
  const runs=input.runs;
  const evaluations=input.evaluation?.total??0;
  const latencies=runs.map(r=>r.latency_ms).filter((n):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>=0);
  return {
    extractionAccuracy:rate(input.evaluation?.correct??0,evaluations),
    validationErrorRate:rate(runs.filter(r=>r.status==='cannot_determine'||r.output?.findings?.some(f=>f.severity==='high'||f.severity==='critical')).length,runs.length),
    humanCorrectionRate:rate(new Set(input.feedback.filter(f=>f.feedback_type==='correction'&&f.ai_run_id).map(f=>f.ai_run_id)).size||input.feedback.filter(f=>f.feedback_type==='correction').length,runs.length),
    escalationRate:rate(runs.filter(r=>r.status==='escalated').length,runs.length),
    taskCompletionRate:rate(input.tasks.filter(t=>t.status==='completed').length,input.tasks.length),
    averageProcessingTimeMs:latencies.length?Math.round(latencies.reduce((a,b)=>a+b,0)/latencies.length):null,
    sampleSizes:{runs:runs.length,feedback:input.feedback.length,tasks:input.tasks.length,evaluationCases:evaluations},
  };
}
export function compareEvaluationAccuracy(baselineCorrect:number,candidateCorrect:number,total:number){
  return {baselineAccuracy:rate(baselineCorrect,total),candidateAccuracy:rate(candidateCorrect,total),
    accuracyDelta:total?Number(((candidateCorrect-baselineCorrect)/total).toFixed(4)):null};
}
