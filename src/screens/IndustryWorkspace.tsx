import React,{useCallback,useEffect,useMemo,useState} from 'react';
import {INDUSTRY_MODULES} from '../../shared/industryDomains';
import {platformApi,type Industry,type Role,type Row} from '../services/platformApi';
import {downloadIndustryReport} from '../services/industryReport';

type Props={orgId:string;orgName:string;industry:Industry;role:Role;cases:Row[]};
type WorkspaceData={case:Row;workflow:Row|null;runs:Row[];documents:Row[];sharedTasks:Row[];reviews:Row[];module:Row};
const jsonFields:Record<Industry,string[]>={trade:['documentChecklist','exceptions'],claims:['policyReferences'],medical:['codingSuggestions'],finance:['transactionCategories','taxResearchSources']};
const listFields:Record<Industry,string[]>={trade:['requiredDocuments'],claims:['missingEvidence'],medical:['denialCodes','missingBillingEvidence'],finance:[]};
const fields:Record<Industry,Array<{key:string;label:string;type?:string}>>={
 trade:[{key:'shipmentReference',label:'Shipment reference'},{key:'purchaseOrderNumber',label:'Purchase order number'},{key:'invoiceNumber',label:'Invoice number'},{key:'incoterms',label:'Incoterms'},{key:'currency',label:'Currency'},{key:'notes',label:'Notes',type:'textarea'}],
 claims:[{key:'claimNumber',label:'Claim number'},{key:'policyReference',label:'Policy reference'},{key:'reportedLossDate',label:'Loss date',type:'date'},{key:'reportedAmount',label:'Reported amount',type:'number'},{key:'currency',label:'Currency'},{key:'claimSummary',label:'Claim summary',type:'textarea'}],
 medical:[{key:'patientReferenceToken',label:'Pseudonymous patient token'},{key:'servicePeriodStart',label:'Service period start',type:'date'},{key:'servicePeriodEnd',label:'Service period end',type:'date'},{key:'payerName',label:'Payer'},{key:'claimControlNumber',label:'Claim control number'},{key:'billedAmount',label:'Billed amount',type:'number'},{key:'paidAmount',label:'Paid amount',type:'number'},{key:'currency',label:'Currency'}],
 finance:[{key:'taxPeriod',label:'Tax period'},{key:'baseCurrency',label:'Base currency'},{key:'invoiceCount',label:'Invoice count',type:'number'},{key:'receiptCount',label:'Receipt count',type:'number'},{key:'reportSummary',label:'Report draft summary',type:'textarea'}],
};
const stages:Record<Industry,string[]>={trade:['intake','document_collection','comparison','exception_review','ready_for_human_review','closed'],claims:['intake','evidence_collection','specialist_review','decision_pending','closed'],medical:['intake','completeness_check','eligibility_support','denial_analysis','qualified_review','appeal_preparation','closed'],finance:['intake','extraction','categorization','reconciliation','tax_research','professional_review','closed']};
const pretty=(s:string)=>s.replaceAll('_',' ');
const fieldMap:Record<Industry,Record<string,string>>={
 trade:{purchase_order_number:'purchaseOrderNumber',invoice_number:'invoiceNumber',shipment_reference:'shipmentReference',incoterms:'incoterms',currency:'currency'},
 claims:{claim_number:'claimNumber',policy_reference:'policyReference',incident_date:'reportedLossDate',reported_loss_date:'reportedLossDate',claimed_amount:'reportedAmount',reported_amount:'reportedAmount',currency:'currency',claim_summary:'claimSummary'},
 medical:{billed_amount:'billedAmount',paid_amount:'paidAmount',payer_name:'payerName',claim_control_number:'claimControlNumber',service_period_start:'servicePeriodStart',service_period_end:'servicePeriodEnd',currency:'currency'},
 finance:{tax_period:'taxPeriod',base_currency:'baseCurrency',currency:'baseCurrency',invoice_count:'invoiceCount',receipt_count:'receiptCount'}
};
const docsFor:Record<Industry,string[]>={trade:INDUSTRY_MODULES.trade.documentTypes,claims:INDUSTRY_MODULES.claims.documentTypes,medical:INDUSTRY_MODULES.medical.documentTypes,finance:INDUSTRY_MODULES.finance.documentTypes};
export function IndustryWorkspace({orgId,orgName,industry,role,cases}:Props){
 const module=INDUSTRY_MODULES[industry], eligible=useMemo(()=>cases.filter(c=>c.industry===industry),[cases]);
 const [caseId,setCaseId]=useState(''),[data,setData]=useState<WorkspaceData|null>(null),[draft,setDraft]=useState<Row>({}),[jurisdiction,setJurisdiction]=useState('');
 const [loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [sourceType,setSourceType]=useState<Record<string,string>>({}),[reviewReasons,setReviewReasons]=useState<Record<string,string>>({}),[reviewCorrections,setReviewCorrections]=useState<Record<string,string>>({}),[members,setMembers]=useState<Row[]>([]);
 const [taskType,setTaskType]=useState(module.workflowTypes[0]),[analysis,setAnalysis]=useState<Row|null>(null);
 const [knowledge,setKnowledge]=useState<Row[]>([]),[knowledgeDraft,setKnowledgeDraft]=useState({title:'',sourceReference:'',content:''});
 const canManage=role==='admin'||role==='supervisor';
 const refresh=useCallback(async(id:string,selectedCase:string)=>{
  if(!selectedCase){setData(null);return;}
  setLoading(true);setError('');
  try{
   const result=await platformApi.industryCase(id,industry,selectedCase) as any;
   setData(result as WorkspaceData);
   setAnalysis((result.runs??[]).length?(result.runs[0] as Row).output??null:null);
   setDraft(result.workflow??{workflowStage:'intake'});
   setJurisdiction(result.workflow?.jurisdiction??'');
   setKnowledge([]);
   try{const team=await platformApi.members(id) as any;setMembers(team.members??[]);}catch{setMembers([])}
   if(result.workflow?.jurisdiction){
    try{const k=await platformApi.industryKnowledge(id,industry,result.workflow.jurisdiction) as any;setKnowledge(k.sources??[]);}catch{}
   }
  }catch(e){setError(e instanceof Error?e.message:'Industry workspace could not be loaded.');setData(null);}
  finally{setLoading(false);}
 },[orgId,industry]);
 useEffect(()=>{if(eligible.length){setCaseId(v=>eligible.some(c=>c.id===v)?v:eligible[0].id)}else{setCaseId('');setData(null)}},[eligible]);
 useEffect(()=>{setTaskType(INDUSTRY_MODULES[industry].workflowTypes[0]);setAnalysis(null)},[industry]);
 useEffect(()=>{if(caseId)void refresh(orgId,caseId)},[orgId,industry,caseId,refresh]);
 useEffect(()=>{if(!caseId||!data?.documents?.some(d=>d.scanStatus==='pending'))return;const timer=window.setInterval(()=>void refresh(orgId,caseId),15000);return()=>window.clearInterval(timer)},[orgId,caseId,data?.documents,refresh]);
 function setValue(key:string,value:unknown){setDraft((d:Row)=>({...d,[key]:value}))}
 function parsePayload():Row{
  const payload:Row={...draft,jurisdiction};
  for(const key of listFields[industry]??[]){const raw=String(draft[key]??'');payload[key]=raw.split(',').map(x=>x.trim()).filter(Boolean)}
  for(const key of jsonFields[industry]??[]){const raw=draft[key];if(typeof raw==='string'&&raw.trim())payload[key]=JSON.parse(raw);else if(typeof raw==='string')payload[key]=[]}
  return payload;
 }
 async function run(action:()=>Promise<any>,success:string){
  setBusy(true);setError('');setNotice('');
  try{const result=await action();setNotice(success);return result}
  catch(e){setError(e instanceof Error?e.message:'The operation could not be completed.');return null}
  finally{setBusy(false)}
 }
 async function save(e:React.FormEvent){e.preventDefault();let payload:Row;try{payload=parsePayload()}catch{setError('JSON fields must contain valid JSON.');return}
  await run(()=>platformApi.saveIndustryWorkflow(orgId,industry,caseId,payload),'Industry workflow saved to the case.').then(async()=>refresh(orgId,caseId));
 }
 async function upload(file:File){
  if(!caseId)return;
  await run(()=>platformApi.upload(orgId,file,industry,caseId),'Document uploaded to the shared private quarantine.').then(async()=>refresh(orgId,caseId));
 }
 async function analyze(){
  const selected=(data?.documents??[]).filter(d=>d.scanStatus==='clean'&&d.extractionStatus==='complete'&&String(d.extractedText??'').trim());
  if(!selected.length){setError('Add source text for at least one clean document.');return}
  await run(async()=>{
   parsePayload();
   const result=await platformApi.analyzeIndustry(orgId,industry,caseId,{jurisdiction,taskType,
    userPrompt:'Perform the selected domain workflow. Keep every claim tied to evidence. Report missing information and exceptions. Do not decide regulated outcomes.',
    documents:selected.map(d=>({documentId:d.id,classification:sourceType[d.id]??docsFor[industry][0]}))});
   setAnalysis((result as any).output??null);await refresh(orgId,caseId);return result;
  },'Analysis saved. A shared human review and task were created.');
 }
 function applyAnalysisToDraft(){
  const fields=Array.isArray(analysis?.extractedFields)?analysis.extractedFields as Row[]:[];
  const patch:Row={};
  for(const field of fields){const key=fieldMap[industry][String(field.fieldName??'').toLowerCase()];if(!key)continue;
   const value=String(field.extractedValue??'').trim();if(!value)continue;
   patch[key]=['reportedAmount','billedAmount','paidAmount','invoiceCount','receiptCount'].includes(key)?Number(value.replace(/[^0-9.-]/g,'')):value;
  }
  setDraft(v=>({...v,...patch}));setNotice(Object.keys(patch).length?'Evidence-linked fields copied into the workflow draft. Review each value, then save the workflow.':'This result contains no directly mappable fields for this workflow.');
 }
 async function loadKnowledge(j:string){
  setJurisdiction(j);
  if(!j.trim()){setKnowledge([]);return}
  try{const k=await platformApi.industryKnowledge(orgId,industry,j) as any;setKnowledge(k.sources??[])}catch(e){setError(e instanceof Error?e.message:'Knowledge could not be loaded.')}
 }
 async function addKnowledge(e:React.FormEvent){e.preventDefault();
  const result=await run(()=>platformApi.createIndustryKnowledge(orgId,industry,{...knowledgeDraft,jurisdiction}),'Knowledge source submitted for approval.');
  if(result){setKnowledgeDraft({title:'',sourceReference:'',content:''});await loadKnowledge(jurisdiction)}
 }
 async function changeKnowledge(id:string,status:'approved'|'retired'){
  await run(()=>platformApi.updateIndustryKnowledge(orgId,industry,id,status),'Knowledge status updated.');
  await loadKnowledge(jurisdiction);
 }
 return <div className="industry-workspace">
  <section className="pc-card"><div className="iw-heading"><div><p className="pc-kicker">INDUSTRY MODULE</p><h2>{module.title}</h2><p>{module.description}</p></div><span className="pc-role">{industry.toUpperCase()}</span></div>
   <div className="iw-safety"><strong>Human control</strong><p>{module.humanControl}</p><strong>Jurisdiction handling</strong><p>{module.jurisdictionRule}</p></div>
   {industry==='medical'&&<p className="pc-error">Privacy gate: medical billing APIs and uploads are disabled unless this organization is allow-listed through verified healthcare privacy configuration. Do not enter real patient information here.</p>}
   <label className="iw-case">Shared case<select value={caseId} onChange={e=>{setCaseId(e.target.value);setAnalysis(null)}}><option value="">Choose a case</option>{eligible.map(c=><option key={c.id} value={c.id}>{c.referenceCode} · {c.title}</option>)}</select></label>
   {!eligible.length&&<p className="pc-muted">Create a {industry} case from the Cases workspace first.</p>}
   {error&&<p className="pc-error" role="alert">{error}</p>}{notice&&<p className="pc-notice" role="status">{notice}</p>}
   {loading&&<p className="pc-muted">Loading case workflow…</p>}
  </section>
  {caseId&&data&&<>
   <section className="pc-card"><h3>Domain workflow</h3><form className="iw-form" onSubmit={save}>
    <label>Jurisdiction (required)<input required maxLength={120} value={jurisdiction} placeholder="Country or jurisdiction code, e.g. LK, GB, or UNSPECIFIED" onChange={e=>{setJurisdiction(e.target.value);setValue('jurisdiction',e.target.value)}}/></label>
    <label>Workflow<select value={draft.workflowStage??'intake'} onChange={e=>setValue('workflowStage',e.target.value)}>{stages[industry].map(s=><option key={s} value={s}>{pretty(s)}</option>)}</select></label>
    {fields[industry].map(field=><label key={field.key}>{field.label}{field.type==='textarea'?<textarea rows={3} value={draft[field.key]??''} onChange={e=>setValue(field.key,e.target.value)}/>:<input type={field.type??'text'} min={field.type==='number'?'0':undefined} value={draft[field.key]??''} onChange={e=>setValue(field.key,e.target.value)}/>}</label>)}
    {listFields[industry]?.map(key=><label key={key}>{pretty(key)} (comma separated)<input value={Array.isArray(draft[key])?draft[key].join(', '):draft[key]??''} placeholder={key==='requiredDocuments'?INDUSTRY_MODULES[industry].defaultRequiredDocuments.join(', '):''} onChange={e=>setValue(key,e.target.value)}/></label>)}
    {industry==='finance'&&<label>Reconciliation status<select value={draft.reconciliationStatus??'not_started'} onChange={e=>setValue('reconciliationStatus',e.target.value)}>{['not_started','in_progress','balanced','variance_found','professional_review'].map(s=><option key={s} value={s}>{pretty(s)}</option>)}</select></label>}
    {(jsonFields[industry]??[]).map(key=><label key={key}>{pretty(key)} (JSON)<textarea rows={3} value={typeof draft[key]==='string'?draft[key]:JSON.stringify(draft[key]??[],null,2)} onChange={e=>setValue(key,e.target.value)}/></label>)}
    <button className="pc-primary" disabled={busy}>Save domain workflow</button>
   </form></section>
   <section className="pc-card"><div className="iw-heading"><div><h3>Shared case documents</h3><p>Uploads stay private and quarantined until the connected scanner verifies the file and returns extracted text. The workspace checks for completed scans automatically.</p></div><label className="pc-secondary">Upload<input type="file" hidden accept=".pdf,.png,.jpg,.jpeg,.txt,.csv,.xlsx" onChange={e=>{const file=e.currentTarget.files?.[0];if(file)void upload(file);e.currentTarget.value=''}}/></label></div>
    <div className="iw-documents">{data.documents.map(doc=><article key={doc.id}><div><strong>{doc.fileName}</strong><small>{pretty(doc.scanStatus)} · {pretty(doc.extractionStatus??'pending')} text · version {doc.currentVersion}</small></div>{doc.scanStatus==='clean'&&<><select aria-label={'Document type for '+doc.fileName} value={sourceType[doc.id]??docsFor[industry][0]} onChange={e=>setSourceType(v=>({...v,[doc.id]:e.target.value}))}>{docsFor[industry].map(t=><option key={t}>{t}</option>)}</select><details><summary>Verified extracted text</summary><pre className="iw-extracted-text">{doc.extractedText||'Extraction has not completed.'}</pre></details></>}</article>)}{!data.documents.length&&<p className="pc-muted">No documents attached to this case.</p>}</div>
   </section>
   <section className="pc-card"><div className="iw-heading"><div><h3>AI workflow analysis</h3><p>Analysis is advisory, cites attached documents and exact-jurisdiction approved knowledge, and always creates a human review and shared task.</p></div><button className="pc-secondary" disabled={!data.runs.length} onClick={()=>{const caseRecord=eligible.find(c=>c.id===caseId);if(caseRecord)downloadIndustryReport({organizationName:orgName,industry:module.title,caseRecord,workflow:data.workflow,documents:data.documents,runs:data.runs,reviews:data.reviews,tasks:data.sharedTasks});}}>Download report</button></div>
    <form className="iw-form" onSubmit={e=>{e.preventDefault();void analyze()}}><label>Workflow task<select value={taskType} onChange={e=>setTaskType(e.target.value)}>{module.workflowTypes.map(w=><option key={w} value={w}>{pretty(w)}</option>)}</select></label>
     <button className="pc-primary" disabled={busy||!data.documents.some(d=>d.scanStatus==='clean'&&d.extractionStatus==='complete'&&String(d.extractedText??'').trim())}>Run analysis</button></form>
    {data.runs.length>1&&<details><summary>Earlier saved analyses ({data.runs.length-1})</summary>{data.runs.slice(1).map((run:Row)=><button key={run.id} type="button" className="pc-secondary" onClick={()=>setAnalysis(run.output)}>{pretty(run.taskType)} · {run.createdAt?new Date(run.createdAt).toLocaleString():''}</button>)}</details>}{analysis&&<div className="iw-analysis"><button type="button" className="pc-secondary" onClick={applyAnalysisToDraft}>Apply extracted fields to workflow draft</button><h4>{pretty(String(analysis.status??'analysis'))} · Human review required</h4><p>{analysis.summary}</p>{analysis.findings?.length>0&&<ul>{analysis.findings.map((f:Row,i:number)=><li key={i}><strong>{pretty(f.severity)}:</strong> {f.description} <small>{f.evidence}</small></li>)}</ul>}
     {analysis.missingInformation?.length>0&&<p><strong>Missing:</strong> {analysis.missingInformation.join(', ')}</p>}
     {analysis.recommendedActions?.length>0&&<ul>{analysis.recommendedActions.map((a:string,i:number)=><li key={i}>{a}</li>)}</ul>}
     {analysis.evidence?.length>0&&<details><summary>Evidence references</summary><ul>{analysis.evidence.map((e:Row,i:number)=><li key={i}>{e.sourceDocument} · {e.pageOrSection} · {e.excerpt}</li>)}</ul></details>}
    </div>}
   </section>
   <section className="pc-card"><h3>Human review and shared tasks</h3><div className="iw-documents">{data.reviews.map(r=>{const linkedRunId=Array.isArray(r.evidence)?r.evidence.find((e:Row)=>e.type==='industry_ai_run')?.runId:null;const linkedRun=(data.runs??[]).find((run:Row)=>run.id===linkedRunId);return <article key={r.id}><strong>{r.summary}</strong><small>{pretty(r.status)} · {r.requestedAt?new Date(r.requestedAt).toLocaleString():''}</small>{linkedRun&&<details><summary>Review AI result and source evidence</summary><p>{linkedRun.output?.summary}</p>{linkedRun.output?.findings?.map((finding:Row,i:number)=><p key={i}><strong>{pretty(finding.severity)}:</strong> {finding.description} <small>{finding.evidence}</small></p>)}{linkedRun.output?.extractedFields?.map((field:Row,i:number)=><p key={i}><strong>{field.fieldName}:</strong> {field.extractedValue} · {field.sourceDocument} · {field.pageOrSection}<small>{field.evidenceText}</small></p>)}</details>}{r.status==='pending'&&canManage&&<>{data.case?.status!=='awaiting_approval'&&<small>Complete all case tasks before final approval.</small>}<label>Decision rationale<textarea required minLength={3} maxLength={3000} value={reviewReasons[r.id]??''} onChange={e=>setReviewReasons(v=>({...v,[r.id]:e.target.value}))}/></label><label>Correction (required for edited approval)<textarea maxLength={3000} value={reviewCorrections[r.id]??''} onChange={e=>setReviewCorrections(v=>({...v,[r.id]:e.target.value}))}/></label><button disabled={busy||!reviewReasons[r.id]?.trim()||data.case?.status!=='awaiting_approval'} onClick={()=>void run(()=>platformApi.decideReview(orgId,r.id,{status:'approved',decisionRationale:reviewReasons[r.id]}),'Review decision saved.').then(()=>refresh(orgId,caseId))}>Approve analysis</button><button disabled={busy||!reviewReasons[r.id]?.trim()||!reviewCorrections[r.id]?.trim()||data.case?.status!=='awaiting_approval'} onClick={()=>void run(()=>platformApi.decideReview(orgId,r.id,{status:'approved_with_edits',decisionRationale:reviewReasons[r.id],correctedResolution:reviewCorrections[r.id]}),'Edited review saved.').then(()=>refresh(orgId,caseId))}>Approve with edits</button><button disabled={busy||!reviewReasons[r.id]?.trim()} onClick={()=>void run(()=>platformApi.decideReview(orgId,r.id,{status:'rejected',decisionRationale:reviewReasons[r.id]}),'Review returned for more work.').then(()=>refresh(orgId,caseId))}>Return for more work</button></>}</article>})}{!data.reviews.length&&<p className="pc-muted">No review record for this case yet.</p>}{data.sharedTasks.map(t=><article key={t.id}><strong>{t.title}</strong><small>{pretty(t.status)} · {pretty(t.priority)} · {t.assignedUserId?members.find(m=>m.userId===t.assignedUserId)?.fullName??'Assigned':'Unassigned'} · human approval required</small>{canManage&&<label>Assign to<select value={t.assignedUserId??''} onChange={e=>void run(()=>platformApi.updateTask(orgId,t.id,{assignedUserId:e.target.value||null}),'Task assignment saved.').then(()=>refresh(orgId,caseId))}><option value="">Unassigned</option>{members.map(m=><option key={m.userId} value={m.userId}>{m.fullName||m.email}</option>)}</select></label>}<select aria-label={'Task status for '+t.title} value={t.status} onChange={e=>void run(()=>platformApi.updateTask(orgId,t.id,{status:e.target.value}),'Task progress saved.').then(()=>refresh(orgId,caseId))}><option value="todo">To do</option><option value="in_progress">In progress</option><option value="blocked">Blocked</option><option value="completed">Completed</option></select></article>)}</div></section>
   <section className="pc-card"><h3>Approved knowledge · exact jurisdiction</h3><p>Only organization-owned sources matching the selected jurisdiction are provided to AI. No country fallback is used.</p>
    {canManage&&<form className="iw-form" onSubmit={addKnowledge}><label>Source jurisdiction<input required value={jurisdiction} onChange={e=>setJurisdiction(e.target.value)}/></label><label>Title<input required maxLength={200} value={knowledgeDraft.title} onChange={e=>setKnowledgeDraft({...knowledgeDraft,title:e.target.value})}/></label><label>Source reference<input required maxLength={500} value={knowledgeDraft.sourceReference} onChange={e=>setKnowledgeDraft({...knowledgeDraft,sourceReference:e.target.value})}/></label><label>Approved procedure or rule text<textarea required maxLength={30000} rows={4} value={knowledgeDraft.content} onChange={e=>setKnowledgeDraft({...knowledgeDraft,content:e.target.value})}/></label><button className="pc-secondary" disabled={busy}>Submit knowledge for approval</button></form>}
    <div className="iw-documents">{knowledge.map(k=><article key={k.id}><div><strong>{k.title}</strong><small>{k.jurisdiction} · {k.sourceReference} · {pretty(k.status)} · v{k.version}</small></div>{canManage&&k.status==='pending'&&<button onClick={()=>void changeKnowledge(k.id,'approved')}>Approve source</button>}</article>)}{!knowledge.length&&<p className="pc-muted">No knowledge sources match this exact jurisdiction.</p>}</div>
   </section>
  </>}
 </div>;
}
