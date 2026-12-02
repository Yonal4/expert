import React,{useCallback,useEffect,useState} from 'react';
import {Activity,Bell,Building2,CheckCircle2,ChevronRight,FileText,FolderKanban,Globe2,HeartPulse,LayoutDashboard,ListTodo,LogOut,Menu,PanelLeftClose,PanelLeftOpen,Search,ShieldCheck,Users,WalletCards,CircleHelp,Sparkles,Settings} from 'lucide-react';
import {platformApi,type Industry,type Role,type Row} from '../services/platformApi';
import {IndustryWorkspace} from './IndustryWorkspace';
import {ImprovementWorkspace} from './ImprovementWorkspace';

type Tab='overview'|'cases'|'tasks'|'documents'|'reviews'|'team'|'notifications'|'settings'|'audit'|'improve'|Industry;
const industries:Industry[]=['trade','claims','medical','finance'];
const titles:Record<Industry,string>={trade:'Global Trade',claims:'Insurance Claims',medical:'Medical Billing',finance:'Tax & Finance'};
const text=(v:unknown)=>String(v??'—').replaceAll('_',' ');
const date=(v:unknown)=>v?new Date(String(v)).toLocaleDateString():'—';

export function PlatformCoreView(){
 const [signedIn,setSignedIn]=useState(false),[signUp,setSignUp]=useState(false),[busy,setBusy]=useState(false);
 const [error,setError]=useState(''),[notice,setNotice]=useState('');
 const [email,setEmail]=useState(''),[password,setPassword]=useState(''),[fullName,setFullName]=useState('');
 const [profile,setProfile]=useState<Row|null>(null),[profileName,setProfileName]=useState(''),[profileTitle,setProfileTitle]=useState(''),[memberships,setMemberships]=useState<Array<{organization:Row;role:Role}>>([]),[orgId,setOrgId]=useState('');
 const [tab,setTab]=useState<Tab>('overview'),[records,setRecords]=useState<Record<string,Row[]>>({});
 const [sidebarCollapsed,setSidebarCollapsed]=useState(false),[mobileNavOpen,setMobileNavOpen]=useState(false);
 const [searchValue,setSearchValue]=useState(''),[helpOpen,setHelpOpen]=useState(false);
 const [improvement,setImprovement]=useState<Row|null>(null);
 const [name,setName]=useState(''),[country,setCountry]=useState(''),[primary,setPrimary]=useState<Industry>('trade'),[enabled,setEnabled]=useState<Industry[]>(['trade']);
 const [caseTitle,setCaseTitle]=useState(''),[caseIndustry,setCaseIndustry]=useState<Industry>('trade'),[taskTitle,setTaskTitle]=useState('');
 const [uploadIndustry,setUploadIndustry]=useState<Industry>('trade'),[inviteEmail,setInviteEmail]=useState(''),[inviteRole,setInviteRole]=useState<Role>('operator');
 const [inviteToken,setInviteToken]=useState(''),[decisionText,setDecisionText]=useState(''),[reviewCaseId,setReviewCaseId]=useState('');

 const org=memberships.find(m=>m.organization.id===orgId)?.organization??null;
 const role=memberships.find(m=>m.organization.id===orgId)?.role??'operator';
 const canManage=role==='admin'||role==='supervisor';

 const setSession=useCallback(async()=>{
   const result=await platformApi.me();
   setProfile(result.profile??result.user);setProfileName(result.profile?.fullName??result.user?.fullName??'');setProfileTitle(result.profile?.title??result.user?.title??'');setMemberships(result.organizations);
   if(result.organizations.length)setOrgId(id=>result.organizations.some(m=>m.organization.id===id)?id:result.organizations[0].organization.id);
   setSignedIn(true);
 },[]);
 const refresh=useCallback(async(id:string)=>{
   setBusy(true);setError('');
   try{
     const jobs:Array<[string,Promise<any>]>=[
       ['cases',platformApi.cases(id)],['tasks',platformApi.tasks(id)],['documents',platformApi.documents(id)],
       ['reviews',platformApi.reviews(id)],['notifications',platformApi.notifications(id)]
     ];
     if(canManage){jobs.push(['members',platformApi.members(id)],['invitations',platformApi.invitations(id)]);}
     const [values,improvementValue]=await Promise.all([
       Promise.all(jobs.map(async([key,promise])=>[key,await promise] as const)),
       platformApi.improvement(id).catch(()=>null)
     ]);
     const next:Record<string,Row[]>={};for(const [key,value] of values)next[key]=(value as any)[key]??[];
     if(canManage){try{next.audit=(await platformApi.audit(id)).events;}catch{next.audit=[];}}
     setRecords(next);setImprovement(improvementValue as Row|null);
   }catch(e){setError(e instanceof Error?e.message:'Unable to load this workspace.');}
   finally{setBusy(false);}
 },[canManage]);
 useEffect(()=>{if(signedIn&&orgId)void refresh(orgId);},[signedIn,orgId,refresh]);
 useEffect(()=>{setName(org?.name??'');setCountry(org?.legalCountry??'');},[org?.id]);

 async function submitAuth(e:React.FormEvent){
   e.preventDefault();setBusy(true);setError('');setNotice('');
   try{
     if(signUp){
       const result=await platformApi.signup({fullName,email,password});
       if(result.verificationRequired){setNotice('Check your email to verify the account, then sign in.');return;}
       if(result.token){platformApi.setToken(result.token);await setSession();}
     }else{await platformApi.login({email,password});await setSession();}
   }catch(err){setError(err instanceof Error?err.message:'Authentication failed.');}
   finally{setBusy(false);}
 }
 async function action(fn:()=>Promise<unknown>,message?:string){
   setBusy(true);setError('');setNotice('');
   try{await fn();if(message)setNotice(message);if(orgId)await refresh(orgId);}
   catch(e){setError(e instanceof Error?e.message:'The operation failed.');}
   finally{setBusy(false);}
 }
 async function createOrg(e:React.FormEvent){
   e.preventDefault();await action(async()=>{
     const result=await platformApi.createOrganization({name,legalCountry:country,primaryIndustry:primary,enabledIndustries:enabled});
     const current=await platformApi.me();setMemberships(current.organizations);setOrgId(result.organization.id);setName('');setCountry('');
   },'Organization created.');
 }
 function leave(){platformApi.signOut();setSignedIn(false);setProfile(null);setMemberships([]);setOrgId('');setRecords({});}

 if(!signedIn)return <main className="pc-auth"><form className="pc-card pc-auth-card" onSubmit={submitAuth}>
   <p className="pc-kicker">EXPERTOS · SECURE WORKSPACE</p><h1>{signUp?'Create your account':'Sign in'}</h1>
   <p>Authentication uses Supabase Auth. Your session stays in memory in this browser tab.</p>
   {signUp&&<label>Full name<input required minLength={2} maxLength={160} value={fullName} onChange={e=>setFullName(e.target.value)}/></label>}
   <label>Email<input type="email" required autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)}/></label>
   <label>Password<input type="password" required minLength={signUp?12:1} autoComplete={signUp?'new-password':'current-password'} value={password} onChange={e=>setPassword(e.target.value)}/></label>
   {error&&<p className="pc-error">{error}</p>}{notice&&<p className="pc-notice">{notice}</p>}
   <button className="pc-primary" disabled={busy}>{busy?'Working…':signUp?'Create account':'Sign in'}</button>
   <button className="pc-link" type="button" onClick={()=>{setSignUp(v=>!v);setError('');setNotice('');}}>{signUp?'Already have an account? Sign in':'Create an account'}</button>
 </form></main>;

 const nav:Array<{id:Tab;label:string}>=[
   {id:'overview',label:'Overview'},...industries.filter(i=>org?.enabledIndustries?.includes(i)).map(i=>({id:i,label:titles[i]})),
   {id:'cases',label:'Cases'},{id:'tasks',label:'Tasks'},{id:'documents',label:'Documents'},{id:'reviews',label:'Human review'},
   {id:'team',label:'Team'},{id:'notifications',label:'Notifications'},{id:'settings',label:'Settings'},
   ...(role!=='operator'?[{id:'improve' as Tab,label:'Continuous improvement'}]:[]),
   ...(canManage?[{id:'audit' as Tab,label:'Audit trail'}]:[])
 ];
 const orgPicker=<select aria-label="Organization" value={orgId} onChange={e=>setOrgId(e.target.value)}>{memberships.map(m=><option key={m.organization.id} value={m.organization.id}>{m.organization.name}</option>)}</select>;
 const navIcons:Record<string,React.ComponentType<any>>={overview:LayoutDashboard,trade:Globe2,claims:ShieldCheck,medical:HeartPulse,finance:WalletCards,cases:FolderKanban,tasks:ListTodo,documents:FileText,reviews:CheckCircle2,team:Users,notifications:Bell,settings:Settings,improve:Sparkles,audit:Activity};
 const tabTitle=nav.find(i=>i.id===tab)?.label??'Workspace';
 const metricsByIndustry=(improvement?.metricsByIndustry??{}) as Record<string,Row>;
 const industryMetrics=Object.values(metricsByIndustry);
 const runSampleCount=industryMetrics.reduce((sum,m)=>sum+Number(m.sampleSizes?.runs??0),0);
 const validationPassRate=runSampleCount?Math.round((1-industryMetrics.reduce((sum,m)=>sum+(Number(m.validationErrorRate??0)*Number(m.sampleSizes?.runs??0)),0)/runSampleCount)*100):null;
 const searchTerm=searchValue.trim().toLowerCase();
 const searchResults=searchTerm?[
   ...nav.filter(item=>item.label.toLowerCase().includes(searchTerm)).map(item=>({id:String(item.id),label:item.label,detail:'Workspace',tab:item.id})),
   ...(records.cases??[]).filter(item=>[item.title,item.referenceCode,item.industry].some(v=>String(v??'').toLowerCase().includes(searchTerm))).slice(0,4).map(item=>({id:String(item.id),label:String(item.title??'Case'),detail:String(item.referenceCode??'Case'),tab:'cases' as Tab})),
   ...(records.tasks??[]).filter(item=>String(item.title??'').toLowerCase().includes(searchTerm)).slice(0,4).map(item=>({id:String(item.id),label:String(item.title??'Task'),detail:'Task',tab:'tasks' as Tab})),
   ...(records.documents??[]).filter(item=>String(item.fileName??'').toLowerCase().includes(searchTerm)).slice(0,4).map(item=>({id:String(item.id),label:String(item.fileName??'Document'),detail:'Private document',tab:'documents' as Tab}))
 ].slice(0,8):[];
 const goTo=(nextTab:Tab)=>{setTab(nextTab);setMobileNavOpen(false);};

 if(!org)return <main className="pc-auth"><section className="pc-card pc-auth-card"><p className="pc-kicker">ORGANIZATION SETUP</p><h1>Create a workspace</h1>
  <form onSubmit={createOrg}><label>Name<input required minLength={2} maxLength={160} value={name} onChange={e=>setName(e.target.value)}/></label><label>Legal country<input required value={country} onChange={e=>setCountry(e.target.value)}/></label>
   <label>Primary industry<select value={primary} onChange={e=>{const value=e.target.value as Industry;setPrimary(value);setEnabled(v=>v.includes(value)?v:[...v,value]);}}>{industries.map(i=><option key={i} value={i}>{titles[i]}</option>)}</select></label>
   <fieldset><legend>Enabled industry workspaces</legend>{industries.map(i=><label className="pc-check" key={i}><input type="checkbox" checked={enabled.includes(i)} onChange={e=>setEnabled(v=>e.target.checked?[...v,i]:v.filter(x=>x!==i))}/>{titles[i]}</label>)}</fieldset>
   <button className="pc-primary" disabled={busy}>Create organization</button></form>
   <form onSubmit={e=>{e.preventDefault();void action(async()=>{await platformApi.acceptInvitation(inviteToken);await setSession();},'Invitation accepted.');}}><label>Invitation token<input minLength={32} maxLength={200} required value={inviteToken} onChange={e=>setInviteToken(e.target.value)}/></label><button className="pc-secondary">Accept invitation</button></form>
   {error&&<p className="pc-error">{error}</p>}{notice&&<p className="pc-notice">{notice}</p>}<button className="pc-link" onClick={leave}>Sign out</button>
 </section></main>;

 return <div className="pc-shell"><aside className="pc-sidebar"><div className="pc-brand"><b>E</b><div><strong>EXPERTOS</strong><small>AI expert workforce</small></div></div>
  <label className="pc-picker">ORGANIZATION{orgPicker}</label><p className="pc-kicker">WORKSPACE</p><nav>{nav.map(item=><button key={item.id} className={tab===item.id?'active':''} onClick={()=>setTab(item.id)}>{item.label}</button>)}</nav>
  <div className="pc-user"><strong>{profile?.fullName||profile?.email}</strong><small>{role}</small><button className="pc-link" onClick={leave}>Sign out</button></div></aside>
  <main className="pc-main"><header className="pc-header"><div><p className="pc-kicker">{org.name} · {titles[tab as Industry]??'SHARED PLATFORM'}</p><h1>{nav.find(i=>i.id===tab)?.label??'Workspace'}</h1></div><span className="pc-role">{role}</span></header>
   {error&&<p className="pc-error pc-banner" role="alert">{error}<button onClick={()=>setError('')}>Dismiss</button></p>}{notice&&<p className="pc-notice pc-banner" role="status">{notice}<button onClick={()=>setNotice('')}>Dismiss</button></p>}
   {busy&&<p className="pc-muted" role="status">Updating…</p>}
   {tab==='overview'&&<><section className="pc-stats">{[['Open cases',(records.cases??[]).filter(x=>x.status!=='closed').length],['Active tasks',(records.tasks??[]).filter(x=>x.status!=='completed').length],['Pending reviews',(records.reviews??[]).filter(x=>x.status==='pending').length],['Unread notices',(records.notifications??[]).filter(x=>!x.readAt).length]].map(([k,v])=><article className="pc-card pc-stat" key={String(k)}><span>{k}</span><strong>{v}</strong></article>)}</section><section className="pc-card"><h2>Industry workspaces</h2><div className="pc-workspaces">{nav.filter(i=>industries.includes(i.id as Industry)).map(i=><button key={i.id} onClick={()=>setTab(i.id)}><strong>{i.label}</strong><span>Open workspace →</span></button>)}</div></section><section className="pc-card"><h2>Recent cases</h2><CaseTable rows={(records.cases??[]).slice(0,8)}/></section></>}
   {industries.includes(tab as Industry)&&<IndustryWorkspace orgId={orgId} industry={tab as Industry} role={role} cases={records.cases??[]}/>}
   {tab==='cases'&&<section className="pc-card"><h2>Organization cases</h2>
    {role!=='operator'&&<form className="pc-inline" onSubmit={e=>{e.preventDefault();void action(()=>platformApi.createCase(orgId,{title:caseTitle,industry:caseIndustry,workflowType:'intake',priority:'medium'}),'Case created.').then(()=>setCaseTitle(''));}}><input placeholder="Case title" required value={caseTitle} onChange={e=>setCaseTitle(e.target.value)}/><select value={caseIndustry} onChange={e=>setCaseIndustry(e.target.value as Industry)}>{org.enabledIndustries.map((i:Industry)=><option key={i} value={i}>{titles[i]}</option>)}</select><button className="pc-primary">Create case</button></form>}
    <CaseTable rows={records.cases??[]}/>
   </section>}
   {tab==='tasks'&&<section className="pc-card"><h2>Tasks</h2>{role!=='operator'&&<form className="pc-inline" onSubmit={e=>{e.preventDefault();void action(()=>platformApi.createTask(orgId,{title:taskTitle,status:'todo',priority:'medium'}),'Task created.').then(()=>setTaskTitle(''));}}><input required placeholder="Task title" value={taskTitle} onChange={e=>setTaskTitle(e.target.value)}/><button className="pc-primary">Create task</button></form>}<div className="pc-list">{(records.tasks??[]).map(task=><article key={task.id}><div><strong>{task.title}</strong><small>{text(task.priority)} · due {date(task.dueAt)}</small></div><select aria-label={`Status for ${task.title}`} value={task.status} onChange={e=>void action(()=>platformApi.updateTask(orgId,task.id,{status:e.target.value}),'Task updated.')}><option value="todo">To do</option><option value="in_progress">In progress</option><option value="blocked">Blocked</option><option value="completed">Completed</option></select></article>)}{!records.tasks?.length&&<Empty>No tasks in this organization yet.</Empty>}</div></section>}
   {tab==='documents'&&<section className="pc-card"><h2>Private documents</h2><p>Files are stored in a private bucket. Access remains locked until a scanner marks a version clean.</p><form className="pc-inline" onSubmit={async e=>{e.preventDefault();const currentForm=e.currentTarget;const form=new FormData(currentForm);const file=form.get('file');if(!(file instanceof File))return;await action(()=>platformApi.upload(orgId,file,uploadIndustry),'File uploaded to private quarantine.');currentForm.reset();}}><select aria-label="Industry" value={uploadIndustry} onChange={e=>setUploadIndustry(e.target.value as Industry)}>{org.enabledIndustries.map((i:Industry)=><option key={i} value={i}>{titles[i]}</option>)}</select><input name="file" type="file" required accept=".pdf,.png,.jpg,.jpeg,.txt,.csv,.xlsx"/><button className="pc-primary">Upload</button></form><div className="pc-list">{(records.documents??[]).map(doc=><article key={doc.id}><div><strong>{doc.fileName}</strong><small>{titles[doc.industry as Industry]??text(doc.industry)} · v{doc.currentVersion} · {text(doc.scanStatus)}</small></div><div className="pc-doc-actions"><button disabled={doc.scanStatus!=='clean'} onClick={async()=>{try{const signed=await platformApi.documentAccess(orgId,doc.id);window.open(signed.url,'_blank','noopener,noreferrer');}catch(err){setError(err instanceof Error?err.message:'Document access failed.');}}}>Open</button>{role!=='operator'&&<label className="pc-file-version">New version<input type="file" accept=".pdf,.png,.jpg,.jpeg,.txt,.csv,.xlsx" onChange={async e=>{const input=e.currentTarget;const file=input.files?.[0];if(!file)return;await action(()=>platformApi.uploadVersion(orgId,doc.id,file),'New version uploaded to private quarantine.');input.value='';}}/></label>}</div></article>)}{!records.documents?.length&&<Empty>No documents have been uploaded to this organization.</Empty>}</div></section>}
   {tab==='reviews'&&<section className="pc-card"><h2>Human review queue</h2><form className="pc-inline" onSubmit={e=>{e.preventDefault();if(!reviewCaseId){setError('Select a case for the review.');return;}void action(()=>platformApi.createReview(orgId,{caseId:reviewCaseId,summary:decisionText,evidence:[]}), 'Review requested.').then(()=>setDecisionText(''));}}><select required aria-label="Case" value={reviewCaseId} onChange={e=>setReviewCaseId(e.target.value)}><option value="">Select case</option>{(records.cases??[]).map(c=><option key={c.id} value={c.id}>{c.referenceCode} · {c.title}</option>)}</select><input required placeholder="What needs review?" value={decisionText} onChange={e=>setDecisionText(e.target.value)}/><button className="pc-primary">Request review</button></form><div className="pc-list">{(records.reviews??[]).map(review=><article key={review.id}><div><strong>{review.summary}</strong><small>{text(review.status)} · {date(review.requestedAt)}</small></div>{review.status==='pending'&&canManage&&<div><button onClick={()=>void action(()=>platformApi.decideReview(orgId,review.id,{status:'approved',decisionRationale:'Reviewed by supervisor.'}),'Review approved.')}>Approve</button> <button onClick={()=>void action(()=>platformApi.decideReview(orgId,review.id,{status:'rejected',decisionRationale:'More information required.'}),'Review returned.')}>Return</button></div>}</article>)}{!records.reviews?.length&&<Empty>No review requests yet.</Empty>}</div></section>}
   {tab==='team'&&<section className="pc-card"><h2>Team and invitations</h2>{canManage&&<form className="pc-inline" onSubmit={async e=>{e.preventDefault();try{const result=await platformApi.invite(orgId,{email:inviteEmail,role:inviteRole});setInviteEmail('');setNotice(`One-time invite token: ${result.acceptanceToken}`);await refresh(orgId);}catch(err){setError(err instanceof Error?err.message:'Invite failed.');}}}><input type="email" placeholder="Member email" required value={inviteEmail} onChange={e=>setInviteEmail(e.target.value)}/><select value={inviteRole} onChange={e=>setInviteRole(e.target.value as Role)}>{(['supervisor','specialist','operator'] as Role[]).map(r=><option key={r}>{r}</option>)}</select><button className="pc-primary">Invite</button></form>}<div className="pc-list">{(records.members??[]).map(member=><article key={member.membershipId}><div><strong>{member.fullName||member.email}</strong><small>{member.email} · joined {date(member.joinedAt)}</small></div>{role==='admin'?<select aria-label={`Role for ${member.email}`} value={member.role} onChange={e=>void action(()=>platformApi.changeRole(orgId,member.membershipId,e.target.value as Role),'Member role updated.')}><option value="admin">Admin</option><option value="supervisor">Supervisor</option><option value="specialist">Specialist</option><option value="operator">Operator</option></select>:<span>{text(member.role)}</span>}</article>)}{!records.members?.length&&<Empty>No team members are visible.</Empty>}</div><h3>Pending invitations</h3><div className="pc-list">{(records.invitations??[]).filter(i=>i.status==='pending').map(inv=><article key={inv.id}><div><strong>{inv.email}</strong><small>{text(inv.role)} · expires {date(inv.expiresAt)}</small></div>{canManage&&<button className="pc-danger" onClick={()=>void action(()=>platformApi.revokeInvitation(orgId,inv.id),'Invitation revoked.')}>Revoke</button>}</article>)}{!(records.invitations??[]).some(i=>i.status==='pending')&&<Empty>No pending invitations.</Empty>}</div></section>}
   {tab==='notifications'&&<section className="pc-card"><h2>Notifications</h2><div className="pc-list">{(records.notifications??[]).map(n=><article key={n.id}><div><strong>{n.title}</strong><small>{n.body} · {date(n.createdAt)}</small></div>{!n.readAt&&<button onClick={()=>void action(()=>platformApi.markNotificationRead(orgId,n.id,true),'Marked as read.')}>Mark read</button>}</article>)}{!records.notifications?.length&&<Empty>No notifications for this organization.</Empty>}</div></section>}
   {tab==='settings'&&<section className="pc-card"><h2>Profile and organization settings</h2><form className="pc-settings" onSubmit={e=>{e.preventDefault();void action(()=>platformApi.updateProfile({fullName:profileName,title:profileTitle}),'Profile saved.');}}><label>Email<input disabled value={profile?.email??''}/></label><label>Full name<input required minLength={2} maxLength={160} value={profileName} onChange={e=>setProfileName(e.target.value)}/></label><label>Job title<input maxLength={120} value={profileTitle} onChange={e=>setProfileTitle(e.target.value)}/></label><button className="pc-secondary">Save profile</button></form><form className="pc-settings" onSubmit={e=>{e.preventDefault();void action(()=>platformApi.updateOrganization(orgId,{name,legalCountry:country}),'Organization settings saved.');}}><label>Organization name<input disabled={role!=='admin'} required value={name} onChange={e=>setName(e.target.value)}/></label><label>Legal country<input disabled={role!=='admin'} required value={country} onChange={e=>setCountry(e.target.value)}/></label><button className="pc-secondary" disabled={role!=='admin'}>Save organization settings</button></form></section>}
   {tab==='improve'&&<ImprovementWorkspace orgId={orgId} role={role}/>}
   {tab==='audit'&&<section className="pc-card"><h2>Organization audit events</h2><DataTable rows={records.audit??[]} columns={['action','entityType','entityId','actorUserId','createdAt']}/></section>}
   <footer className="pc-footer">Tenant boundaries are checked by API membership rules and PostgreSQL row-level security.</footer>
  </main>
 </div>;
}
function CaseTable({rows}:{rows:Row[]}){
 return <DataTable rows={rows} columns={['referenceCode','title','industry','priority','status','updatedAt']}/>;
}
function DataTable({rows,columns}:{rows:Row[];columns:string[]}){
 if(!rows?.length)return <Empty>No records to show.</Empty>;
 return <div className="pc-table-wrap"><table><thead><tr>{columns.map(c=><th key={c}>{text(c)}</th>)}</tr></thead><tbody>{rows.map((row,i)=><tr key={row.id??i}>{columns.map(c=><td key={c}>{c.toLowerCase().includes('at')?date(row[c]):text(row[c])}</td>)}</tr>)}</tbody></table></div>;
}
function Empty({children}:{children:React.ReactNode}){return <div className="pc-empty">{children}</div>}
