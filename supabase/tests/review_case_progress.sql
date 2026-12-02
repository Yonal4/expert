begin;
insert into auth.users(id,email) values
 ('13000000-0000-4000-8000-000000000001','review-admin@example.test');
select set_config('request.jwt.claims','{"sub":"13000000-0000-4000-8000-000000000001","email":"review-admin@example.test","role":"authenticated"}',true);
select set_config('test.review_org',public.create_organization('Review case tests','LK','trade',array['trade'])::text,true);
insert into public.cases(id,organization_id,reference_code,title,industry,workflow_type,status,created_by) values
 ('23000000-0000-4000-8000-000000000001',current_setting('test.review_org')::uuid,'REVIEW-A','Approve case','trade','review','awaiting_approval','13000000-0000-4000-8000-000000000001'),
 ('23000000-0000-4000-8000-000000000002',current_setting('test.review_org')::uuid,'REVIEW-E','Edited case','trade','review','awaiting_approval','13000000-0000-4000-8000-000000000001'),
 ('23000000-0000-4000-8000-000000000003',current_setting('test.review_org')::uuid,'REVIEW-R','Returned case','trade','review','awaiting_approval','13000000-0000-4000-8000-000000000001'),
 ('23000000-0000-4000-8000-000000000004',current_setting('test.review_org')::uuid,'REVIEW-P','Pending tasks case','trade','review','in_review','13000000-0000-4000-8000-000000000001');
insert into public.human_reviews(id,organization_id,case_id,requested_by,status,summary)
values
 ('33000000-0000-4000-8000-000000000001',current_setting('test.review_org')::uuid,'23000000-0000-4000-8000-000000000001','13000000-0000-4000-8000-000000000001','pending','Approve synthetic review'),
 ('33000000-0000-4000-8000-000000000002',current_setting('test.review_org')::uuid,'23000000-0000-4000-8000-000000000002','13000000-0000-4000-8000-000000000001','pending','Edit synthetic review'),
 ('33000000-0000-4000-8000-000000000003',current_setting('test.review_org')::uuid,'23000000-0000-4000-8000-000000000003','13000000-0000-4000-8000-000000000001','pending','Return synthetic review'),
 ('33000000-0000-4000-8000-000000000004',current_setting('test.review_org')::uuid,'23000000-0000-4000-8000-000000000004','13000000-0000-4000-8000-000000000001','pending','Approval before task completion');
set local role authenticated;
do $$
begin
 perform public.decide_human_review(current_setting('test.review_org')::uuid,'33000000-0000-4000-8000-000000000001','approved','Evidence reviewed and confirmed.',null);
 if (select status from public.cases where id='23000000-0000-4000-8000-000000000001')<>'approved' then raise exception 'approved review did not approve its case';end if;
 perform public.decide_human_review(current_setting('test.review_org')::uuid,'33000000-0000-4000-8000-000000000002','approved_with_edits','Correction is supported by the cited source.','Corrected invoice total: 125.00');
 if (select status from public.cases where id='23000000-0000-4000-8000-000000000002')<>'in_review' then raise exception 'edited approval must leave case in review';end if;
 if (select corrected_resolution from public.human_reviews where id='33000000-0000-4000-8000-000000000002')<>'Corrected invoice total: 125.00' then raise exception 'edited approval did not persist its correction';end if;
 perform public.decide_human_review(current_setting('test.review_org')::uuid,'33000000-0000-4000-8000-000000000003','rejected','Evidence is incomplete; return to the handler.',null);
 if (select status from public.cases where id='23000000-0000-4000-8000-000000000003')<>'in_review' then raise exception 'returned review must return case to in-review';end if;
 begin
  perform public.decide_human_review(current_setting('test.review_org')::uuid,'33000000-0000-4000-8000-000000000004','approved','Trying to approve before case work is done.',null);
  raise exception 'approval succeeded while case tasks were still incomplete';
 exception when invalid_parameter_value then null;
 end;
 if (select status from public.human_reviews where id='33000000-0000-4000-8000-000000000004')<>'pending' then raise exception 'blocked approval changed review state';end if;
end $$;
reset role;
rollback;
