begin;
insert into auth.users(id,email) values
 ('15000000-0000-4000-8000-000000000001','int-admin-a@example.test'),
 ('15000000-0000-4000-8000-000000000002','int-admin-b@example.test'),
 ('15000000-0000-4000-8000-000000000003','int-operator-a@example.test');
select set_config('request.jwt.claims','{"sub":"15000000-0000-4000-8000-000000000001","email":"int-admin-a@example.test","role":"authenticated"}',true);
select set_config('test.integration_org_a',public.create_organization('Integration A','LK','trade',array['trade'])::text,true);
select set_config('request.jwt.claims','{"sub":"15000000-0000-4000-8000-000000000002","email":"int-admin-b@example.test","role":"authenticated"}',true);
select set_config('test.integration_org_b',public.create_organization('Integration B','GB','finance',array['finance'])::text,true);
reset role;
insert into public.organization_memberships(organization_id,user_id,role)
values(current_setting('test.integration_org_a')::uuid,'15000000-0000-4000-8000-000000000003','operator');
insert into public.integration_connections(id,organization_id,provider_id,status)
values('25000000-0000-4000-8000-000000000001',current_setting('test.integration_org_a')::uuid,'google-drive','connected'),
 ('25000000-0000-4000-8000-000000000002',current_setting('test.integration_org_b')::uuid,'xero','connected'),
 ('25000000-0000-4000-8000-000000000003',current_setting('test.integration_org_a')::uuid,'shopify','connected');
update public.integration_connections set external_account_ref='store-a.myshopify.com' where id='25000000-0000-4000-8000-000000000003';
do $ begin
 begin
  insert into public.integration_connections(id,organization_id,provider_id,status,external_account_ref)
  values('25000000-0000-4000-8000-000000000004',current_setting('test.integration_org_b')::uuid,'shopify','connected','store-a.myshopify.com');
  raise exception 'same Shopify store was connected to multiple organizations';
 exception when unique_violation then null;
 end;
end $;
insert into public.integration_credentials(organization_id,connection_id,provider_id,envelope_version,key_id,encrypted_access_token)
values(current_setting('test.integration_org_a')::uuid,'25000000-0000-4000-8000-000000000001','google-drive',1,'test','synthetic-ciphertext'),
 (current_setting('test.integration_org_a')::uuid,'25000000-0000-4000-8000-000000000003','shopify',1,'test','synthetic-shopify-ciphertext');
select set_config('request.jwt.claims','{"sub":"15000000-0000-4000-8000-000000000001","email":"int-admin-a@example.test","role":"authenticated"}',true);
set local role authenticated;
do $$
begin
 if (select count(*) from public.integration_connections)<>2 then raise exception 'organization A should see only its own Google and Shopify connections';end if;
 begin perform * from public.integration_credentials;raise exception 'credential table unexpectedly readable';exception when insufficient_privilege then null;end;
 if not public.disconnect_integration(current_setting('test.integration_org_a')::uuid,'google-drive',false) then raise exception 'administrator disconnect did not find connection';end if;
 if (select status from public.integration_connections where provider_id='google-drive')<>'disconnected' then raise exception 'administrator disconnect status was not recorded';end if;
 if not public.disconnect_integration(current_setting('test.integration_org_a')::uuid,'shopify',false) then raise exception 'Shopify administrator disconnect did not find connection';end if;
 if (select status from public.integration_connections where provider_id='shopify')<>'disconnected' then raise exception 'Shopify local disconnect status was not recorded';end if;
end $$;
reset role;
do $$ begin
 if exists(select 1 from public.integration_credentials where organization_id=current_setting('test.integration_org_a')::uuid) then raise exception 'local credential remained after disconnect';end if;
end $$;
select set_config('request.jwt.claims','{"sub":"15000000-0000-4000-8000-000000000002","email":"int-admin-b@example.test","role":"authenticated"}',true);
set local role authenticated;
do $$
begin
 if exists(select 1 from public.integration_connections where organization_id=current_setting('test.integration_org_a')::uuid) then raise exception 'tenant B read tenant A connection';end if;
end $$;
reset role;
select set_config('request.jwt.claims','{"sub":"15000000-0000-4000-8000-000000000003","email":"int-operator-a@example.test","role":"authenticated"}',true);
set local role authenticated;
do $$
begin
 begin perform public.disconnect_integration(current_setting('test.integration_org_a')::uuid,'google-drive',false);raise exception 'operator disconnected an integration';exception when others then if sqlerrm='operator disconnected an integration' then raise;end if;end;
end $$;
rollback;
