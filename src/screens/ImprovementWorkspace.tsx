import React,{useEffect,useMemo,useState} from 'react';
import {platformApi,type Industry,type Role,type Row} from '../services/platformApi';

const industries:Industry[]=['trade','claims','medical','finance'];
const labels:Record<Industry,string>={trade:'Trade',claims:'Insurance',medical:'Medical billing',finance:'Tax & finance'};
const pretty=(v:unknown)=>String(v??'—').replaceAll('_',' ');
const stamp=(v:unknown)=>v?new Date(String(v)).toLocaleString():'—';
const percent=(v:unknown)=>typeof v==='number'?Math.round(v*100)+'%':'Not enough approved evaluation cases';

export function ImprovementWorkspace({orgId,role}:{orgId:string;role:Role}){
 const [data,setData]=useState<Row|null>(null),[runs,setRuns]=useState<Row[]>([]),[tasks,setTasks]=useState<Row[]>([]);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [runId,setRunId]=useState(''),[fieldKey,setFieldKey]=useState(''),[taskId,setTaskId]=useState('');
 const [feedbackType,setFeedbackType]=useState<'correction'|'suggestion_approved'|'suggestion_rejected'>('correction');
 const [correctedValue,setCorrectedValue]=useState(''),[feedbackRationale,setFeedbackRationale]=useState('');
 const [promptIndustry,setPromptIndustry]=useState<Industry>('trade'),[promptText,setPromptText]=useState('');
 const [domainConfigText,setDomainConfigText]=useState('{}'),[releaseRationale,setReleaseRationale]=useState('');
 const [reviewNotes,setReviewNotes]=useState('Reviewed against source evidence and workflow rules.');
 const canReview=role==='admin'||role==='supervisor',canRelease=role==='admin',canSubmit=role!=='operator';
 const refresh=async()=>{
  setBusy(true);setError('');
  try{const [d,r,t]=await Promise.all([platformApi.improvement(orgId),platformApi.improvementRuns(orgId),platformApi.tasks(orgId)]);
   setData(d);setRuns(r.runs??[]);setTasks(t.tasks??[]);
  }catch(e){setError(e instanceof Error?e.message:'Unable to load improvement data.');}
  finally{setBusy(false);}
 };
 useEffect(()=>{void refresh();},[orgId]);
 const selectedRun=runs.find(x=>x.id===runId);
 const extractedFields=Array.isArray(selectedRun?.output?.extractedFields)?selectedRun.output.extractedFields as Row[]:[];
 const feedback=Array.isArray(data?.feedback)?data.feedback as Row[]:[];
 const prompts=Array.isArray(data?.promptVersions)?data.promptVersions as Row[]:[];
 const evaluations=Array.isArray(data?.evaluationRuns)?data.evaluationRuns as Row[]:[];
 const evaluationCases=Array.isArray(data?.evaluationCases)?data.evaluationCases as Row[]:[];
 const approvals=Array.isArray(data?.releaseApprovals)?data.releaseApprovals as Row[]:[];
 const metrics=(data?.metricsByIndustry??{}) as Record<string,Row>;
 const action=async(fn:()=>Promise<unknown>,message:string)=>{
  setBusy(true);setError('');setNotice('');
  try{await fn();setNotice(message);await refresh();}
  catch(e){setError(e instanceof Error?e.message:'The improvement action failed.');}
  finally{setBusy(false);}
 };
 const submitFeedback=async(e:React.FormEvent)=>{
  e.preventDefault();if(!selectedRun){setError('Select an AI run first.');return;}
  await action(()=>platformApi.submitImprovementFeedback(orgId,{
   caseId:selectedRun.caseId,taskId:taskId||null,aiRunId:runId,industry:selectedRun.industry,workflowType:selectedRun.taskType,
   fieldKey,feedbackType,...(feedbackType==='correction'?{correctedValue}:{}),rationale:feedbackRationale
  }),'Feedback submitted for supervisor review.');
  setFeedbackRationale('');setCorrectedValue('');
 };
 const createPrompt=async(e:React.FormEvent)=>{
  e.preventDefault();
  try{const domainConfig=JSON.parse(domainConfigText);await action(()=>platformApi.createPromptVersion(orgId,{industry:promptIndustry,systemPrompt:promptText,domainConfig}),'Prompt draft saved.');setPromptText('');}
  catch(e){setError(e instanceof Error?e.message:'Domain configuration must be valid JSON.');}
 };
 const evaluate=async(version:Row)=>{
  await action(()=>platformApi.evaluatePromptVersion(orgId,{industry:version.industry,promptVersionId:version.id}),'Regression evaluation finished.');
 };
 const release=async(version:Row,evaluation:Row)=>{
  if(!releaseRationale.trim()){setError('Enter a release rationale before approval.');return;}
  await action(()=>platformApi.releasePromptVersion(orgId,version.id,{evaluationRunId:evaluation.id,rationale:releaseRationale}),'Prompt version released with approval.');
  setReleaseRationale('');
 };
 const rollback=async(version:Row)=>{
  if(!releaseRationale.trim()){setError('Enter a rollback rationale before approval.');return;}
  await action(()=>platformApi.rollbackPromptVersion(orgId,version.id,{rationale:releaseRationale}),'Prompt rollback recorded and activated.');
  setReleaseRationale('');
 };
 return <div className="ci-workspace">
  {error&&<p className="pc-error" role="alert">{error}</p>}{notice&&<p className="pc-notice" role="status">{notice}</p>}
  <section className="pc-card"><div className="ci-heading"><div><h2>Performance dashboard</h2><p>Accuracy uses only supervisor-approved evaluation cases. Empty values mean there is not enough labeled data yet.</p></div><button className="pc-secondary" onClick={()=>void refresh()} disabled={busy}>Refresh</button></div>
   <div className="ci-industry-grid">{industries.map(i=>{const m=metrics[i]??{};const sizes=(m.sampleSizes??{}) as Row;return <article className="ci-industry" key={i}>
    <h3>{labels[i]}</h3><div className="ci-metrics">
     <Metric label="Extraction accuracy" value={percent(m.extractionAccuracy)} sample={sizes.evaluationCases}/>
     <Metric label="Validation errors" value={percent(m.validationErrorRate)} sample={sizes.runs}/>
     <Metric label="Human corrections" value={percent(m.humanCorrectionRate)} sample={sizes.runs}/>
     <Metric label="Escalations" value={percent(m.escalationRate)} sample={sizes.runs}/>
     <Metric label="Task completion" value={percent(m.taskCompletionRate)} sample={sizes.tasks}/>
     <Metric label="Avg processing" value={typeof m.averageProcessingTimeMs==='number'?Math.round(m.averageProcessingTimeMs)+' ms':'No run timing data'} sample={sizes.runs}/>
    </div></article>;})}</div>
  </section>
  <section className="pc-card"><h2>Employee feedback</h2><p>Corrections and suggestion decisions are pending until an authorized supervisor reviews them. Feedback alone never changes production prompts.</p>
   {canSubmit&&<form className="ci-form" onSubmit={submitFeedback}>
    <label>AI run<select required value={runId} onChange={e=>{setRunId(e.target.value);setFieldKey('');}}><option value="">Select a recent run</option>{runs.map(r=><option key={r.id} value={r.id}>{labels[r.industry as Industry]??r.industry} · {r.taskType} · {stamp(r.createdAt)}</option>)}</select></label>
    <label>Field<select required value={fieldKey} onChange={e=>setFieldKey(e.target.value)}><option value="">Select an extracted field</option>{extractedFields.map((field,i)=><option key={i} value={field.fieldName}>{field.fieldName}: {field.extractedValue}</option>)}</select></label>
    <label>Related task (optional)<select value={taskId} onChange={e=>setTaskId(e.target.value)}><option value="">No task linked</option>{tasks.filter(t=>!selectedRun||t.caseId===selectedRun.caseId).map(t=><option value={t.id} key={t.id}>{t.title}</option>)}</select></label>
    <label>Feedback type<select value={feedbackType} onChange={e=>setFeedbackType(e.target.value as typeof feedbackType)}><option value="correction">Correct an extracted value</option><option value="suggestion_approved">Approve a model suggestion</option><option value="suggestion_rejected">Reject a model suggestion</option></select></label>
    {feedbackType==='correction'&&<label>Correct value<input required maxLength={1000} value={correctedValue} onChange={e=>setCorrectedValue(e.target.value)}/></label>}
    <label className="ci-wide">Why is this feedback correct? Include the source or procedure checked.<textarea required minLength={3} maxLength={3000} rows={3} value={feedbackRationale} onChange={e=>setFeedbackRationale(e.target.value)}/></label>
    <button className="pc-primary" disabled={busy||!runId||!fieldKey}>Submit for review</button>
   </form>}
   <div className="pc-list">{feedback.map(f=><article key={f.id}><div><strong>{labels[f.industry as Industry]??f.industry} · {f.fieldKey} · {pretty(f.feedbackType)}</strong><small>{pretty(f.status)} · submitted {stamp(f.createdAt)} · {f.rationale}</small>{f.reviewNotes&&<small>Reviewer: {f.reviewNotes}</small>}</div>
    {canReview&&f.status==='submitted'&&<div className="ci-actions"><button onClick={()=>void action(()=>platformApi.reviewImprovementFeedback(orgId,f.id,{status:'approved',reviewNotes}),'Feedback approved. Eligible corrections are now evaluation cases.')}>Approve</button><button onClick={()=>void action(()=>platformApi.reviewImprovementFeedback(orgId,f.id,{status:'rejected',reviewNotes}),'Feedback rejected and retained in history.')}>Reject</button></div>}
   </article>)}{!feedback.length&&<Empty>No employee feedback has been submitted.</Empty>}</div>
   {canReview&&<label className="ci-review-note">Supervisor review note<input maxLength={2000} value={reviewNotes} onChange={e=>setReviewNotes(e.target.value)}/></label>}
  </section>
  <section className="pc-card"><h2>Approved evaluation cases</h2><p>Only human-approved corrections and approved suggestions appear here. Each case is scoped to this organization and industry.</p><DataTable rows={evaluationCases} columns={['industry','workflowType','fieldKey','approvedBy','createdAt']}/></section>
  <section className="pc-card"><h2>Prompt and domain configuration versions</h2><p>Drafts stay inactive until they pass regression evaluation and an organization admin approves release. Versions are retained so an earlier release can be restored.</p>
   {canReview&&<form className="ci-form" onSubmit={createPrompt}>
    <label>Industry<select value={promptIndustry} onChange={e=>setPromptIndustry(e.target.value as Industry)}>{industries.map(i=><option key={i} value={i}>{labels[i]}</option>)}</select></label>
    <label className="ci-wide">System prompt<textarea required minLength={20} maxLength={20000} rows={6} value={promptText} onChange={e=>setPromptText(e.target.value)} placeholder="Write a versioned organization prompt. Keep safety and human-review rules intact."/></label>
    <label className="ci-wide">Domain configuration (JSON)<textarea rows={3} value={domainConfigText} onChange={e=>setDomainConfigText(e.target.value)}/></label>
    <button className="pc-primary" disabled={busy||promptText.trim().length<20}>Save draft</button>
   </form>}
   <div className="ci-version-list">{prompts.map(version=>{
    const versionEvals=evaluations.filter(e=>e.candidatePromptVersionId===version.id);
    const latest=versionEvals[0],everReleased=approvals.some(a=>a.promptVersionId===version.id&&a.action==='activate');
    return <article className="ci-version" key={version.id}><div className="ci-version-head"><div><strong>{labels[version.industry as Industry]??version.industry} · v{version.version}</strong><small>{pretty(version.status)} · created {stamp(version.createdAt)}</small></div>
     {canReview&&version.status==='draft'&&<button disabled={busy} onClick={()=>void evaluate(version)}>Run regression evaluation</button>}
    </div>
    {latest&&<div className="ci-report"><strong>Latest report · {pretty(latest.status)} · {latest.caseCount} approved cases</strong><p>Accuracy {percent(latest.metrics?.baselineAccuracy)} → {percent(latest.metrics?.candidateAccuracy)} · Δ {typeof latest.metrics?.accuracyDelta==='number'?Math.round(latest.metrics.accuracyDelta*100)+' pp':'—'}</p><small>Validation errors {percent(latest.metrics?.baselineValidationErrorRate)} → {percent(latest.metrics?.candidateValidationErrorRate)} · average time {latest.metrics?.candidateAverageProcessingTimeMs??'—'} ms</small></div>}
    {canRelease&&version.status==='draft'&&latest?.status==='passed'&&<div className="ci-release"><input aria-label="Release rationale" placeholder="Release rationale" value={releaseRationale} onChange={e=>setReleaseRationale(e.target.value)}/><button className="pc-primary" disabled={busy} onClick={()=>void release(version,latest)}>Approve and release</button></div>}
    {canRelease&&everReleased&&version.status!=='active'&&<div className="ci-release"><input aria-label="Rollback rationale" placeholder="Rollback rationale" value={releaseRationale} onChange={e=>setReleaseRationale(e.target.value)}/><button className="pc-secondary" disabled={busy} onClick={()=>void rollback(version)}>Rollback to this version</button></div>}
   </article>;
   })}{!prompts.length&&<Empty>No prompt versions. Create a draft to start a measured release.</Empty>}</div>
  </section>
  <section className="pc-card"><h2>Evaluation history and releases</h2><DataTable rows={evaluations} columns={['industry','candidatePromptVersionId','status','caseCount','createdAt']}/><h3>Authorized releases and rollbacks</h3><DataTable rows={approvals} columns={['industry','action','promptVersionId','previousPromptVersionId','approvedBy','createdAt']}/></section>
  <p className="ci-footnote">Evaluation requests compare the current active version with the draft over up to 20 approved cases. Fewer than five cases are marked insufficient and cannot be released. Model output remains advisory; release approval is a separate admin action.</p>
 </div>;
}
function Metric({label,value,sample}:{label:string;value:string;sample:unknown}){
 return <div><span>{label}</span><strong>{value}</strong><small>n={String(sample??0)}</small></div>;
}
function Empty({children}:{children:React.ReactNode}){return <p className="pc-empty">{children}</p>}
function DataTable({rows,columns}:{rows:Row[];columns:string[]}){
 if(!rows.length)return <Empty>No records yet.</Empty>;
 return <div className="pc-table-wrap"><table><thead><tr>{columns.map(c=><th key={c}>{pretty(c)}</th>)}</tr></thead><tbody>{rows.map((row,i)=><tr key={row.id??i}>{columns.map(c=><td key={c}>{c.toLowerCase().includes('at')?stamp(row[c]):pretty(row[c])}</td>)}</tr>)}</tbody></table></div>;
}
