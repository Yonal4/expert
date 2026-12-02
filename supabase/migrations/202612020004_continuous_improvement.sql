begin;

alter table public.industry_ai_runs
  add column if not exists request_snapshot jsonb not null default '{}'::jsonb;
alter table public.industry_ai_runs
  add constraint industry_ai_runs_org_id_unique unique (organization_id,id);

create table public.improvement_feedback (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  case_id uuid not null,
  task_id uuid,
  ai_run_id uuid not null,
  industry text not null check(industry in ('trade','claims','medical','finance')),
  workflow_type text not null,
  field_key text not null check(char_length(trim(field_key)) between 1 and 160),
  feedback_type text not null check(feedback_type in ('correction','suggestion_approved','suggestion_rejected')),
  suggested_value jsonb,
  corrected_value jsonb,
  rationale text not null check(char_length(trim(rationale)) between 3 and 3000),
  evaluation_input jsonb not null default '{}'::jsonb,
  status text not null default 'submitted' check(status in ('submitted','approved','rejected')),
  submitted_by uuid not null references auth.users(id),
  reviewed_by uuid references auth.users(id),
  review_notes text,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  foreign key (organization_id,case_id) references public.cases(organization_id,id) on delete cascade,
  foreign key (organization_id,task_id) references public.tasks(organization_id,id) on delete set null (task_id),
  foreign key (organization_id,ai_run_id) references public.industry_ai_runs(organization_id,id) on delete cascade,
  unique (organization_id,id)
);

create or replace function public.validate_improvement_feedback_scope()
returns trigger language plpgsql set search_path=public,pg_temp as $$
declare run_case uuid; run_industry text; run_workflow text; task_case uuid;
begin
 select case_id,industry,task_type into run_case,run_industry,run_workflow from public.industry_ai_runs
  where organization_id=new.organization_id and id=new.ai_run_id;
 if not found or run_case<>new.case_id or run_industry<>new.industry or run_workflow<>new.workflow_type then
  raise exception 'feedback must match its tenant AI run and case' using errcode='23514';
 end if;
 if new.task_id is not null then
  select case_id into task_case from public.tasks where organization_id=new.organization_id and id=new.task_id;
  if not found or task_case is distinct from new.case_id then raise exception 'feedback task must belong to the same case' using errcode='23514'; end if;
 end if;
 return new;
end $$;
create trigger improvement_feedback_scope_guard before insert on public.improvement_feedback
for each row execute function public.validate_improvement_feedback_scope();

create index improvement_feedback_org_created on public.improvement_feedback(organization_id,created_at desc);
create index improvement_feedback_org_review on public.improvement_feedback(organization_id,status,created_at desc);

create table public.improvement_evaluation_cases (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  approved_feedback_id uuid not null,
  industry text not null check(industry in ('trade','claims','medical','finance')),
  workflow_type text not null,
  field_key text not null,
  expected_value jsonb not null,
  evaluation_input jsonb not null,
  approved_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  foreign key (organization_id,approved_feedback_id) references public.improvement_feedback(organization_id,id) on delete cascade,
  unique (organization_id,approved_feedback_id),
  unique (organization_id,id)
);
create index improvement_eval_cases_org_industry on public.improvement_evaluation_cases(organization_id,industry,created_at desc);

create table public.improvement_prompt_versions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  industry text not null check(industry in ('trade','claims','medical','finance')),
  version integer not null check(version>0),
  system_prompt text not null check(char_length(trim(system_prompt)) between 20 and 20000),
  domain_config jsonb not null default '{}'::jsonb,
  status text not null default 'draft' check(status in ('draft','active','retired')),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  activated_at timestamptz,
  unique (organization_id,industry,version),
  unique (organization_id,id)
);
create unique index improvement_prompt_one_active on public.improvement_prompt_versions(organization_id,industry) where status='active';

alter table public.industry_ai_runs
  add column if not exists prompt_version_id uuid;
alter table public.industry_ai_runs
  add constraint industry_ai_runs_prompt_version_fk
  foreign key (organization_id,prompt_version_id)
  references public.improvement_prompt_versions(organization_id,id) on delete set null;

create table public.improvement_evaluation_runs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  industry text not null check(industry in ('trade','claims','medical','finance')),
  baseline_prompt_version_id uuid,
  candidate_prompt_version_id uuid not null,
  status text not null check(status in ('passed','failed','insufficient_cases')),
  metrics jsonb not null default '{}'::jsonb,
  case_count integer not null default 0 check(case_count>=0),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  foreign key (organization_id,baseline_prompt_version_id) references public.improvement_prompt_versions(organization_id,id),
  foreign key (organization_id,candidate_prompt_version_id) references public.improvement_prompt_versions(organization_id,id),
  unique (organization_id,id)
);
create index improvement_eval_runs_org_history on public.improvement_evaluation_runs(organization_id,industry,created_at desc);

create table public.improvement_release_approvals (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  industry text not null check(industry in ('trade','claims','medical','finance')),
  prompt_version_id uuid not null,
  evaluation_run_id uuid,
  previous_prompt_version_id uuid,
  action text not null check(action in ('activate','rollback')),
  rationale text not null check(char_length(trim(rationale)) between 3 and 2000),
  approved_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  foreign key (organization_id,prompt_version_id) references public.improvement_prompt_versions(organization_id,id),
  foreign key (organization_id,evaluation_run_id) references public.improvement_evaluation_runs(organization_id,id),
  foreign key (organization_id,previous_prompt_version_id) references public.improvement_prompt_versions(organization_id,id)
);
create index improvement_release_org_history on public.improvement_release_approvals(organization_id,industry,created_at desc);

alter table public.improvement_feedback enable row level security;
alter table public.improvement_evaluation_cases enable row level security;
alter table public.improvement_prompt_versions enable row level security;
alter table public.improvement_evaluation_runs enable row level security;
alter table public.improvement_release_approvals enable row level security;

grant select on public.improvement_feedback,public.improvement_evaluation_cases,public.improvement_prompt_versions,public.improvement_evaluation_runs,public.improvement_release_approvals to authenticated;
grant insert on public.improvement_feedback,public.improvement_evaluation_runs to authenticated;
grant insert,update on public.improvement_prompt_versions to authenticated;

create policy improvement_feedback_member_read on public.improvement_feedback for select to authenticated
using(public.is_org_member(organization_id));
create policy improvement_feedback_staff_insert on public.improvement_feedback for insert to authenticated
with check(public.has_org_role(organization_id,array['admin','supervisor','specialist']) and submitted_by=auth.uid());
create policy improvement_evaluation_cases_member_read on public.improvement_evaluation_cases for select to authenticated
using(public.is_org_member(organization_id));
create policy improvement_prompts_member_read on public.improvement_prompt_versions for select to authenticated
using(public.is_org_member(organization_id));
create policy improvement_prompts_staff_insert on public.improvement_prompt_versions for insert to authenticated
with check(public.has_org_role(organization_id,array['admin','supervisor']) and created_by=auth.uid() and status='draft');
create policy improvement_prompts_staff_update on public.improvement_prompt_versions for update to authenticated
using(public.has_org_role(organization_id,array['admin','supervisor']) and status='draft')
with check(public.has_org_role(organization_id,array['admin','supervisor']) and status='draft');
create policy improvement_evaluation_runs_member_read on public.improvement_evaluation_runs for select to authenticated
using(public.is_org_member(organization_id));
create policy improvement_evaluation_runs_staff_insert on public.improvement_evaluation_runs for insert to authenticated
with check(public.has_org_role(organization_id,array['admin','supervisor']) and created_by=auth.uid());
create policy improvement_release_member_read on public.improvement_release_approvals for select to authenticated
using(public.is_org_member(organization_id));

create or replace function public.materialize_approved_improvement_case()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if old.status='submitted' and new.status='approved'
    and new.feedback_type in ('correction','suggestion_approved')
    and (new.corrected_value is not null or new.feedback_type='suggestion_approved') then
  insert into public.improvement_evaluation_cases(
   organization_id,approved_feedback_id,industry,workflow_type,field_key,expected_value,evaluation_input,approved_by
  ) values(
   new.organization_id,new.id,new.industry,new.workflow_type,new.field_key,
   coalesce(new.corrected_value,new.suggested_value),new.evaluation_input,new.reviewed_by
  ) on conflict(organization_id,approved_feedback_id) do nothing;
 end if;
 return new;
end $$;
create trigger improvement_feedback_approved_case
after update of status on public.improvement_feedback
for each row execute function public.materialize_approved_improvement_case();

create or replace function public.review_improvement_feedback(
 target_org_id uuid,target_feedback_id uuid,target_status text,target_notes text
) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare updated_id uuid;
begin
 if not public.has_org_role(target_org_id,array['admin','supervisor']) then
  raise exception 'insufficient organization role' using errcode='42501';
 end if;
 if target_status not in ('approved','rejected') then raise exception 'invalid review status' using errcode='22023'; end if;
 if target_notes is null or char_length(trim(target_notes))<3 or char_length(target_notes)>2000 then raise exception 'review rationale is required' using errcode='22023'; end if;
 update public.improvement_feedback set status=target_status,review_notes=left(trim(target_notes),2000),
  reviewed_by=auth.uid(),reviewed_at=now()
 where organization_id=target_org_id and id=target_feedback_id and status='submitted'
 returning id into updated_id;
 if updated_id is null then raise exception 'feedback is not pending in this organization' using errcode='P0002'; end if;
 insert into public.audit_events(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
 values(target_org_id,auth.uid(),'improvement_feedback.'||target_status,'improvement_feedback',updated_id,
 jsonb_build_object('feedback_id',updated_id,'status',target_status));
 return updated_id;
end $$;
revoke all on function public.review_improvement_feedback(uuid,uuid,text,text) from public;
grant execute on function public.review_improvement_feedback(uuid,uuid,text,text) to authenticated;

create or replace function public.transition_improvement_prompt(
 target_org_id uuid,target_version_id uuid,target_eval_run_id uuid,target_action text,target_rationale text
) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare target public.improvement_prompt_versions%rowtype; prior_id uuid; approval_id uuid;
begin
 if not public.has_org_role(target_org_id,array['admin']) then
  raise exception 'admin role required for prompt release' using errcode='42501';
 end if;
 if target_action not in ('activate','rollback') then raise exception 'invalid release action' using errcode='22023'; end if;
 select * into target from public.improvement_prompt_versions
 where organization_id=target_org_id and id=target_version_id for update;
 if target.id is null then raise exception 'prompt version not found in this organization' using errcode='P0002'; end if;
 select id into prior_id from public.improvement_prompt_versions
 where organization_id=target_org_id and industry=target.industry and status='active' for update;
 if target_action='activate' then
  if target.status<>'draft' or target_eval_run_id is null or not exists(
   select 1 from public.improvement_evaluation_runs e where e.organization_id=target_org_id and e.id=target_eval_run_id
    and e.candidate_prompt_version_id=target.id and e.industry=target.industry and e.status='passed' and e.case_count>=5
    and coalesce((e.metrics->>'accuracyDelta')::numeric,-1)>=0
    and coalesce((e.metrics->>'candidateValidationErrorRate')::numeric,1)<=coalesce((e.metrics->>'baselineValidationErrorRate')::numeric,0)
    and (select count(*) from public.improvement_evaluation_cases c where c.organization_id=target_org_id and c.industry=target.industry)>=5
  ) then raise exception 'a passing evaluation of this draft is required' using errcode='22023'; end if;
 else
  if not exists(select 1 from public.improvement_release_approvals a where a.organization_id=target_org_id
    and a.prompt_version_id=target.id and a.action='activate') then
   raise exception 'rollback target was never released in this organization' using errcode='22023';
  end if;
 end if;
 update public.improvement_prompt_versions set status='retired' where organization_id=target_org_id
  and industry=target.industry and status='active';
 update public.improvement_prompt_versions set status='active',activated_at=now()
 where organization_id=target_org_id and id=target.id;
 insert into public.improvement_release_approvals(organization_id,industry,prompt_version_id,evaluation_run_id,
  previous_prompt_version_id,action,rationale,approved_by)
 values(target_org_id,target.industry,target.id,target_eval_run_id,prior_id,target_action,left(trim(target_rationale),2000),auth.uid())
 returning id into approval_id;
 insert into public.audit_events(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
 values(target_org_id,auth.uid(),'improvement_prompt.'||target_action,'improvement_prompt_version',target.id,
 jsonb_build_object('industry',target.industry,'evaluation_run_id',target_eval_run_id,'previous_prompt_version_id',prior_id));
 return approval_id;
end $$;
revoke all on function public.transition_improvement_prompt(uuid,uuid,uuid,text,text) from public;
grant execute on function public.transition_improvement_prompt(uuid,uuid,uuid,text,text) to authenticated;


create or replace function public.protect_improvement_prompt_identity()
returns trigger language plpgsql set search_path=public,pg_temp as $$
begin
 if new.organization_id<>old.organization_id or new.industry<>old.industry or new.version<>old.version or new.created_by<>old.created_by then
  raise exception 'prompt version tenant and identity fields are immutable' using errcode='42501';
 end if;
 return new;
end $$;
create trigger improvement_prompt_identity_guard before update on public.improvement_prompt_versions
for each row execute function public.protect_improvement_prompt_identity();

create or replace function public.audit_improvement_submission()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if tg_table_name='improvement_feedback' then
  insert into public.audit_events(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
   values(new.organization_id,new.submitted_by,'improvement_feedback.submitted','improvement_feedback',new.id,
    jsonb_build_object('industry',new.industry,'feedback_type',new.feedback_type,'field_key',new.field_key));
 elsif tg_table_name='improvement_prompt_versions' then
  insert into public.audit_events(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
   values(new.organization_id,new.created_by,'improvement_prompt.draft_created','improvement_prompt_version',new.id,
    jsonb_build_object('industry',new.industry,'version',new.version));
 elsif tg_table_name='improvement_evaluation_runs' then
  insert into public.audit_events(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
   values(new.organization_id,new.created_by,'improvement_evaluation.completed','improvement_evaluation_run',new.id,
    jsonb_build_object('industry',new.industry,'status',new.status,'case_count',new.case_count));
 end if;
 return new;
end $$;
create trigger improvement_feedback_audit after insert on public.improvement_feedback
for each row execute function public.audit_improvement_submission();
create trigger improvement_prompt_audit after insert on public.improvement_prompt_versions
for each row execute function public.audit_improvement_submission();
create trigger improvement_evaluation_audit after insert on public.improvement_evaluation_runs
for each row execute function public.audit_improvement_submission();

commit;
