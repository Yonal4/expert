begin;
insert into auth.users(id,email) values
 ('12000000-0000-4000-8000-000000000001','progress-admin@example.test'),
 ('12000000-0000-4000-8000-000000000002','progress-operator@example.test');
select set_config('request.jwt.claims','{"sub":"12000000-0000-4000-8000-000000000001","email":"progress-admin@example.test","role":"authenticated"}',true);
select set_config('test.progress_org',public.create_organization('Progress test','LK','trade',array['trade'])::text,true);
insert into public.organization_memberships(organization_id,user_id,role)
values(current_setting('test.progress_org')::uuid,'12000000-0000-4000-8000-000000000002','operator');
insert into public.cases(id,organization_id,reference_code,title,industry,workflow_type,status,created_by)
values('22000000-0000-4000-8000-000000000001',current_setting('test.progress_org')::uuid,'PROGRESS-1','Progress test case','trade','review','in_review','12000000-0000-4000-8000-000000000001');
insert into public.tasks(id,organization_id,case_id,title,assigned_user_id,created_by)
values('32000000-0000-4000-8000-000000000001',current_setting('test.progress_org')::uuid,
 '22000000-0000-4000-8000-000000000001','Finish review','12000000-0000-4000-8000-000000000002','12000000-0000-4000-8000-000000000001');
select set_config('request.jwt.claims','{"sub":"12000000-0000-4000-8000-000000000002","email":"progress-operator@example.test","role":"authenticated"}',true);
set local role authenticated;
do $$
begin
 if not public.update_assigned_task_status(current_setting('test.progress_org')::uuid,'32000000-0000-4000-8000-000000000001','completed') then
  raise exception 'assigned employee could not complete their task';
 end if;
 if (select status from public.cases where id='22000000-0000-4000-8000-000000000001')<>'awaiting_approval' then
  raise exception 'completing all tasks did not advance the case to human approval';
 end if;
 if not public.update_assigned_task_status(current_setting('test.progress_org')::uuid,'32000000-0000-4000-8000-000000000001','in_progress') then
  raise exception 'assigned employee could not reopen their task';
 end if;
 if (select status from public.cases where id='22000000-0000-4000-8000-000000000001')<>'in_review' then
  raise exception 'reopened task did not return case to review';
 end if;
end $$;
reset role;
update public.tasks set status='completed' where id='32000000-0000-4000-8000-000000000001';
do $$ begin
 if (select status from public.cases where id='22000000-0000-4000-8000-000000000001')<>'awaiting_approval' then raise exception 'completing all tasks did not restore approval state';end if;
end $$;
insert into public.tasks(organization_id,case_id,title,assigned_user_id,created_by)
values(current_setting('test.progress_org')::uuid,'22000000-0000-4000-8000-000000000001','Follow-up task','12000000-0000-4000-8000-000000000002','12000000-0000-4000-8000-000000000001');
do $$ begin
 if (select status from public.cases where id='22000000-0000-4000-8000-000000000001')<>'in_review' then raise exception 'new case task did not reopen the case';end if;
end $$;
rollback;
