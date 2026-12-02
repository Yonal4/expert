begin;

create or replace function public.decide_human_review(
 target_org_id uuid,target_review_id uuid,target_status text,target_rationale text,target_corrected_resolution text default null
) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare item public.human_reviews%rowtype;
begin
 if not public.has_org_role(target_org_id,array['admin','supervisor']) then
  raise exception 'insufficient organization role' using errcode='42501';
 end if;
 if target_status not in ('approved','approved_with_edits','rejected') then
  raise exception 'invalid review status' using errcode='22023';
 end if;
 if target_rationale is null or char_length(trim(target_rationale))<3 or char_length(target_rationale)>3000 then
  raise exception 'decision rationale is required' using errcode='22023';
 end if;
 if target_status='approved_with_edits' and (target_corrected_resolution is null or char_length(trim(target_corrected_resolution))<1 or char_length(target_corrected_resolution)>3000) then
  raise exception 'corrected resolution is required' using errcode='22023';
 end if;
 select * into item from public.human_reviews
 where organization_id=target_org_id and id=target_review_id and status='pending' for update;
 if item.id is null then raise exception 'pending review not found in this organization' using errcode='P0002'; end if;
 if item.case_id is not null and target_status in ('approved','approved_with_edits') and not exists(
  select 1 from public.cases c where c.organization_id=target_org_id and c.id=item.case_id and c.status='awaiting_approval'
 ) then
  raise exception 'all case tasks must be complete before final approval' using errcode='22023';
 end if;
 update public.human_reviews set status=target_status,reviewed_by=auth.uid(),reviewed_at=now(),
  decision_rationale=left(trim(target_rationale),3000),
  corrected_resolution=case when target_status='approved_with_edits' then left(trim(target_corrected_resolution),3000) else null end
 where organization_id=target_org_id and id=item.id returning * into item;
 if item.case_id is not null then
  update public.cases set status=case when target_status='approved' then 'approved' else 'in_review' end
  where organization_id=target_org_id and id=item.case_id and status<>'closed';
 end if;
 return item.id;
end $$;
revoke all on function public.decide_human_review(uuid,uuid,text,text,text) from public;
grant execute on function public.decide_human_review(uuid,uuid,text,text,text) to authenticated;

commit;
