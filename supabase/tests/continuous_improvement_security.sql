begin;
insert into auth.users(id,email) values
 ('11000000-0000-4000-8000-000000000001','ci-improve-admin-a@example.test'),
 ('11000000-0000-4000-8000-000000000002','ci-improve-admin-b@example.test'),
 ('11000000-0000-4000-8000-000000000003','ci-improve-supervisor-a@example.test');

select set_config('request.jwt.claims','{"sub":"11000000-0000-4000-8000-000000000001","email":"ci-improve-admin-a@example.test","role":"authenticated"}',true);
select set_config('test.improve_org_a',public.create_organization('Improvement tenant A','LK','trade',array['trade'])::text,true);
select set_config('request.jwt.claims','{"sub":"11000000-0000-4000-8000-000000000002","email":"ci-improve-admin-b@example.test","role":"authenticated"}',true);
select set_config('test.improve_org_b',public.create_organization('Improvement tenant B','GB','trade',array['trade'])::text,true);
insert into public.organization_memberships(organization_id,user_id,role)
values(current_setting('test.improve_org_a')::uuid,'11000000-0000-4000-8000-000000000003','supervisor');

insert into public.cases(id,organization_id,reference_code,title,industry,workflow_type,created_by) values
 ('21000000-0000-4000-8000-000000000001',current_setting('test.improve_org_a')::uuid,'IA-1','Tenant A invoice','trade','invoice_review','11000000-0000-4000-8000-000000000001'),
 ('21000000-0000-4000-8000-000000000002',current_setting('test.improve_org_b')::uuid,'IB-1','Tenant B invoice','trade','invoice_review','11000000-0000-4000-8000-000000000002');
insert into public.tasks(id,organization_id,case_id,title,created_by) values
 ('31000000-0000-4000-8000-000000000001',current_setting('test.improve_org_a')::uuid,'21000000-0000-4000-8000-000000000001','Check invoice','11000000-0000-4000-8000-000000000001');
insert into public.industry_ai_runs(id,organization_id,case_id,industry,task_type,jurisdiction,model_name,contract_version,output,status,human_review_required,actor_user_id,request_snapshot)
values('41000000-0000-4000-8000-000000000001',current_setting('test.improve_org_a')::uuid,'21000000-0000-4000-8000-000000000001',
 'trade','invoice_review','LK','synthetic-test','v1',
 '{"summary":"Synthetic invoice review","extracted_fields":[{"field_name":"invoice_total","extracted_value":"120.00","source_document":"invoice.txt","page_or_section":"p. 1","evidence_text":"Total 120.00","confidence":"high"}]}'::jsonb,
 'ready_for_review',true,'11000000-0000-4000-8000-000000000001',
 '{"caseId":"21000000-0000-4000-8000-000000000001","taskType":"invoice_review","jurisdiction":"LK","userPrompt":"Check the synthetic invoice.","documents":[{"id":"51000000-0000-4000-8000-000000000001","fileName":"invoice.txt","classification":"Commercial Invoice","contentText":"Total 120.00","facts":[]}],"approvedKnowledge":[]}'::jsonb);

select set_config('request.jwt.claims','{"sub":"11000000-0000-4000-8000-000000000001","email":"ci-improve-admin-a@example.test","role":"authenticated"}',true);
insert into public.improvement_feedback(id,organization_id,case_id,task_id,ai_run_id,industry,workflow_type,field_key,feedback_type,
 suggested_value,corrected_value,rationale,evaluation_input,status,submitted_by)
values('61000000-0000-4000-8000-000000000001',current_setting('test.improve_org_a')::uuid,
 '21000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001','41000000-0000-4000-8000-000000000001',
 'trade','invoice_review','invoice_total','correction','120.00','125.00','Verified from synthetic source page 1.',
 '{"caseId":"21000000-0000-4000-8000-000000000001","documents":[{"id":"51000000-0000-4000-8000-000000000001"}]}','submitted','11000000-0000-4000-8000-000000000001');
insert into public.improvement_feedback(id,organization_id,case_id,ai_run_id,industry,workflow_type,field_key,feedback_type,
 suggested_value,rationale,evaluation_input,status,submitted_by)
values('61000000-0000-4000-8000-000000000002',current_setting('test.improve_org_a')::uuid,
 '21000000-0000-4000-8000-000000000001','41000000-0000-4000-8000-000000000001',
 'trade','invoice_review','invoice_total','suggestion_rejected','120.00','Rejected against the synthetic invoice source.',
 '{"caseId":"21000000-0000-4000-8000-000000000001","documents":[{"id":"51000000-0000-4000-8000-000000000001"}]}','submitted','11000000-0000-4000-8000-000000000001');

select set_config('request.jwt.claims','{"sub":"11000000-0000-4000-8000-000000000003","email":"ci-improve-supervisor-a@example.test","role":"authenticated"}',true);
set local role authenticated;
do $$
begin
 if (select count(*) from public.improvement_feedback where organization_id=current_setting('test.improve_org_a')::uuid)<>2 then
  raise exception 'supervisor must see feedback from their organization';
 end if;
 if (select count(*) from public.improvement_feedback where organization_id=current_setting('test.improve_org_b')::uuid)<>0 then
  raise exception 'tenant A supervisor read tenant B improvement feedback';
 end if;
 perform public.review_improvement_feedback(current_setting('test.improve_org_a')::uuid,
  '61000000-0000-4000-8000-000000000001','approved','Supervisor verified the source.');
end $$;
do $$
begin
 if (select count(*) from public.improvement_evaluation_cases where organization_id=current_setting('test.improve_org_a')::uuid)<>1 then
  raise exception 'approved correction should materialize exactly one evaluation case';
 end if;
 if (select expected_value from public.improvement_evaluation_cases where approved_feedback_id='61000000-0000-4000-8000-000000000001')<>to_jsonb(125.00::numeric) then
  raise exception 'evaluation case must use the supervisor-approved correction';
 end if;
 perform public.review_improvement_feedback(current_setting('test.improve_org_a')::uuid,
  '61000000-0000-4000-8000-000000000002','approved','The suggestion was reviewed and remains incorrect.');
 if (select count(*) from public.improvement_evaluation_cases where organization_id=current_setting('test.improve_org_a')::uuid)<>1 then
  raise exception 'an approved rejection must not become a trusted evaluation case';
 end if;
end $$;
reset role;

select set_config('request.jwt.claims','{"sub":"11000000-0000-4000-8000-000000000003","email":"ci-improve-supervisor-a@example.test","role":"authenticated"}',true);
set local role authenticated;
do $$
declare version_id uuid;
begin
 if has_table_privilege('authenticated','public.improvement_evaluation_runs','INSERT') then
  raise exception 'authenticated users must not be able to insert evaluation evidence directly';
 end if;
 insert into public.improvement_prompt_versions(organization_id,industry,version,system_prompt,domain_config,status,created_by)
 values(current_setting('test.improve_org_a')::uuid,'trade',1,'Synthetic draft prompt for review safety checks.','{}'::jsonb,'draft',auth.uid())
 returning id into version_id;
 begin
  perform public.transition_improvement_prompt(current_setting('test.improve_org_a')::uuid,version_id,null,'rollback','Test release gate.');
  raise exception 'supervisor unexpectedly released a prompt version';
 exception when insufficient_privilege then null;
 end;
end $$;
reset role;
rollback;
