begin;

insert into auth.users(id,email) values
 ('10000000-0000-4000-8000-000000000001','admin-a@example.test'),
 ('10000000-0000-4000-8000-000000000002','admin-b@example.test'),
 ('10000000-0000-4000-8000-000000000003','operator-a@example.test');

select set_config('request.jwt.claims',
  '{"sub":"10000000-0000-4000-8000-000000000001","email":"admin-a@example.test","role":"authenticated","user_metadata":{"full_name":"Admin A"}}',true);
select set_config('test.org_a',
  public.create_organization('Tenant A','US','trade',array['trade','finance'])::text,true);
select set_config('request.jwt.claims',
  '{"sub":"10000000-0000-4000-8000-000000000002","email":"admin-b@example.test","role":"authenticated","user_metadata":{"full_name":"Admin B"}}',true);
select set_config('test.org_b',
  public.create_organization('Tenant B','US','claims',array['claims'])::text,true);

insert into public.organization_memberships(organization_id,user_id,role)
values(current_setting('test.org_a')::uuid,'10000000-0000-4000-8000-000000000003','operator');

insert into public.cases(id,organization_id,reference_code,title,industry,workflow_type,created_by)
values
 ('20000000-0000-4000-8000-000000000001',current_setting('test.org_a')::uuid,'A-1','Tenant A case','trade','review','10000000-0000-4000-8000-000000000001'),
 ('20000000-0000-4000-8000-000000000002',current_setting('test.org_b')::uuid,'B-1','Tenant B case','claims','review','10000000-0000-4000-8000-000000000002');
insert into public.cases(id,organization_id,reference_code,title,industry,workflow_type,created_by)
values('20000000-0000-4000-8000-000000000003',current_setting('test.org_a')::uuid,'A-MED-1','Synthetic medical case','medical','billing_review','10000000-0000-4000-8000-000000000001');

insert into public.trade_shipments(organization_id,case_id,jurisdiction,shipment_reference,updated_by)
values(current_setting('test.org_b')::uuid,'20000000-0000-4000-8000-000000000002','GB','TENANT-B-SHIPMENT','10000000-0000-4000-8000-000000000002');
insert into public.insurance_claim_workflows(organization_id,case_id,jurisdiction,claim_number,updated_by)
values(current_setting('test.org_b')::uuid,'20000000-0000-4000-8000-000000000002','GB','TENANT-B-CLAIM','10000000-0000-4000-8000-000000000002');

insert into public.tasks(id,organization_id,case_id,title,assigned_user_id,created_by)
values('30000000-0000-4000-8000-000000000001',current_setting('test.org_a')::uuid,
 '20000000-0000-4000-8000-000000000001','Assigned operator task',
 '10000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000001');

insert into public.documents(id,organization_id,case_id,industry,file_name,media_type,byte_size,checksum_sha256,storage_key,uploaded_by)
values('40000000-0000-4000-8000-000000000001',current_setting('test.org_b')::uuid,
 '20000000-0000-4000-8000-000000000002','claims','b.pdf','application/pdf',20,
 repeat('a',64),current_setting('test.org_b')||'/40000000-0000-4000-8000-000000000001/v1','10000000-0000-4000-8000-000000000002');
insert into public.document_versions(organization_id,document_id,version_number,storage_key,file_name,media_type,byte_size,checksum_sha256,uploaded_by)
values(current_setting('test.org_b')::uuid,'40000000-0000-4000-8000-000000000001',1,
 current_setting('test.org_b')||'/40000000-0000-4000-8000-000000000001/v1','b.pdf','application/pdf',20,repeat('a',64),
 '10000000-0000-4000-8000-000000000002');
insert into storage.objects(bucket_id,name) values('expertos-documents',
 current_setting('test.org_b')||'/40000000-0000-4000-8000-000000000001/v1');

select set_config('request.jwt.claims',
  '{"sub":"10000000-0000-4000-8000-000000000001","email":"admin-a@example.test","role":"authenticated"}',true);
set local role authenticated;

do $$
begin
  if (select count(*) from public.cases) <> 1 then raise exception 'tenant A should see only its own case'; end if;
  if public.healthcare_privacy_is_verified(current_setting('test.org_a')::uuid) then raise exception 'unverified organization passed healthcare privacy gate'; end if;
  if (select count(*) from public.cases where id='20000000-0000-4000-8000-000000000003') <> 0 then
    raise exception 'unverified medical case was visible';
  end if;
  if (select count(*) from public.cases where organization_id=current_setting('test.org_b')::uuid) <> 0 then
    raise exception 'tenant A read tenant B case';
  end if;
  if (select count(*) from public.documents) <> 0 then raise exception 'tenant A read tenant B document'; end if;
  if (select count(*) from public.trade_shipments) <> 0 then raise exception 'tenant A read tenant B trade shipment'; end if;
  if (select count(*) from public.insurance_claim_workflows) <> 0 then raise exception 'tenant A read tenant B insurance workflow'; end if;
  if (select count(*) from storage.objects where bucket_id='expertos-documents') <> 0 then
    raise exception 'tenant A read tenant B storage object';
  end if;
  begin
    insert into public.cases(organization_id,reference_code,title,industry,workflow_type,created_by)
    values(current_setting('test.org_b')::uuid,'A-LEAK','Should be blocked','claims','review',auth.uid());
    raise exception 'cross-tenant case insert unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
end $$;

insert into public.industry_ai_runs(organization_id,case_id,industry,task_type,jurisdiction,model_name,contract_version,output,status,human_review_required,actor_user_id)
values(current_setting('test.org_a')::uuid,'20000000-0000-4000-8000-000000000001','trade','cross_document_comparison','UNSPECIFIED',
  'test-model','test-v1','{"summary":"Synthetic review trigger check","escalation_reason":"Human review is required."}'::jsonb,
  'ready_for_review',true,auth.uid());
do $$
begin
  if (select count(*) from public.human_reviews where organization_id=current_setting('test.org_a')::uuid
      and case_id='20000000-0000-4000-8000-000000000001' and status='pending') <> 1 then
    raise exception 'industry analysis did not enter shared human review';
  end if;
  if (select count(*) from public.tasks where organization_id=current_setting('test.org_a')::uuid
      and case_id='20000000-0000-4000-8000-000000000001' and title='Review trade analysis'
      and requires_human_approval) <> 1 then
    raise exception 'industry analysis did not create a shared review task';
  end if;
end $$;

reset role;
insert into public.healthcare_privacy_verifications(organization_id,controls_reference,verified_by)
values(current_setting('test.org_a')::uuid,'synthetic reviewed controls reference','10000000-0000-4000-8000-000000000001');
select set_config('request.jwt.claims',
  '{"sub":"10000000-0000-4000-8000-000000000001","email":"admin-a@example.test","role":"authenticated"}',true);
set local role authenticated;
do $
begin
  if not public.healthcare_privacy_is_verified(current_setting('test.org_a')::uuid) then
    raise exception 'active healthcare verification was not recognized';
  end if;
  if (select count(*) from public.cases where id='20000000-0000-4000-8000-000000000003') <> 1 then
    raise exception 'verified organization could not access its medical case';
  end if;
end $;
reset role;
reset role;
select set_config('request.jwt.claims',
  '{"sub":"10000000-0000-4000-8000-000000000003","email":"operator-a@example.test","role":"authenticated"}',true);
set local role authenticated;

do $$
declare
  changed_rows integer;
begin
  update public.tasks set title='unauthorized edit' where id='30000000-0000-4000-8000-000000000001';
  get diagnostics changed_rows = row_count;
  if changed_rows <> 0 then raise exception 'operator task edit unexpectedly succeeded'; end if;
  if not public.update_assigned_task_status(
    current_setting('test.org_a')::uuid,'30000000-0000-4000-8000-000000000001','in_progress'
  ) then raise exception 'assigned operator could not update task status'; end if;
  if (select status from public.tasks where id='30000000-0000-4000-8000-000000000001') <> 'in_progress' then
    raise exception 'task status update did not persist';
  end if;
end $$;

rollback;
