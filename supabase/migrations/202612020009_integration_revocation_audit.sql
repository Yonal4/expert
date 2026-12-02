begin;
drop function if exists public.disconnect_integration(uuid,text);
create function public.disconnect_integration(p_organization_id uuid,p_provider_id text,p_remote_revocation_confirmed boolean)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare connection_row public.integration_connections%rowtype;
begin
 if not public.has_org_role(p_organization_id,array['admin']) then raise exception 'Administrator role required'; end if;
 update public.integration_connections set status='disconnected',updated_at=now(),last_error_code=null
 where organization_id=p_organization_id and provider_id=p_provider_id returning * into connection_row;
 if not found then return false; end if;
 delete from public.integration_credentials where organization_id=p_organization_id and connection_id=connection_row.id;
 insert into public.integration_activity_logs(organization_id,connection_id,provider_id,actor_user_id,action,outcome,summary,metadata)
 values(p_organization_id,connection_row.id,p_provider_id,auth.uid(),'disconnected','success',
  case when p_remote_revocation_confirmed then 'Provider authorization was revoked and encrypted credentials were removed.' else 'Encrypted credentials were removed; remote revocation was not confirmed.' end,
  jsonb_build_object('remote_revocation_confirmed',p_remote_revocation_confirmed));
 insert into public.audit_events(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
 values(p_organization_id,auth.uid(),'integration.disconnected','integration_connection',connection_row.id,
  jsonb_build_object('provider_id',p_provider_id,'remote_revocation_confirmed',p_remote_revocation_confirmed));
 return true;
end $$;
revoke all on function public.disconnect_integration(uuid,text,boolean) from public,anon;
grant execute on function public.disconnect_integration(uuid,text,boolean) to authenticated;
commit;
