begin;

-- Evaluation reports are release evidence, so clients must not be able to forge them.
alter table public.improvement_evaluation_runs
  add column if not exists server_verified boolean not null default false;

revoke insert on public.improvement_evaluation_runs from authenticated;
drop policy if exists improvement_evaluation_runs_staff_insert on public.improvement_evaluation_runs;

create or replace function public.transition_improvement_prompt(
 target_org_id uuid,target_version_id uuid,target_eval_run_id uuid,target_action text,target_rationale text
) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare target public.improvement_prompt_versions%rowtype; prior_id uuid; approval_id uuid;
begin
 if not public.has_org_role(target_org_id,array['admin']) then
  raise exception 'admin role required for prompt release' using errcode='42501';
 end if;
 if target_action not in ('activate','rollback') then raise exception 'invalid release action' using errcode='22023'; end if;
 if target_rationale is null or char_length(trim(target_rationale))<3 or char_length(target_rationale)>2000 then
  raise exception 'release rationale is required' using errcode='22023';
 end if;
 select * into target from public.improvement_prompt_versions
 where organization_id=target_org_id and id=target_version_id for update;
 if target.id is null then raise exception 'prompt version not found in this organization' using errcode='P0002'; end if;
 select id into prior_id from public.improvement_prompt_versions
 where organization_id=target_org_id and industry=target.industry and status='active' for update;
 if target_action='activate' then
  if target.status<>'draft' or target_eval_run_id is null or not exists(
   select 1 from public.improvement_evaluation_runs e where e.organization_id=target_org_id and e.id=target_eval_run_id
    and e.candidate_prompt_version_id=target.id and e.industry=target.industry and e.status='passed' and e.server_verified
    and e.case_count>=5 and coalesce((e.metrics->>'accuracyDelta')::numeric,-1)>=0
    and coalesce((e.metrics->>'candidateValidationErrorRate')::numeric,1)<=coalesce((e.metrics->>'baselineValidationErrorRate')::numeric,0)
    and (select count(*) from public.improvement_evaluation_cases c where c.organization_id=target_org_id and c.industry=target.industry)>=5
  ) then raise exception 'a server-verified passing evaluation of this draft is required' using errcode='22023'; end if;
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

commit;
