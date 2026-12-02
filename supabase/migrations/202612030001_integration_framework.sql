begin;
create table if not exists public.integration_oauth_states(
 nonce uuid primary key,
 organization_id uuid not null references public.organizations(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 provider_id text not null,
 expires_at timestamptz not null,
 consumed_at timestamptz not null default now()
);
create index if not exists integration_oauth_state_expiry_idx on public.integration_oauth_states(expires_at);
create table if not exists public.integration_connections(
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id) on delete cascade,
 provider_id text not null check(provider_id ~ '^[a-z0-9][a-z0-9-]{1,80}$'),
 status text not null default 'pending_authorization' check(status in ('pending_authorization','connected','degraded','revoked','disconnected','reauthorization_required')),
 granted_scopes text[] not null default '{}',
 connected_by uuid references auth.users(id),
 connected_at timestamptz,
 last_successful_sync_at timestamptz,
 last_sync_at timestamptz,
 last_error_code text,
 last_error_at timestamptz,
 external_account_ref text,
 sync_cursor text,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(organization_id,provider_id),
 unique(organization_id,id)
);
create table if not exists public.integration_credentials(
 organization_id uuid not null,
 connection_id uuid not null,
 provider_id text not null,
 envelope_version smallint not null check(envelope_version=1),
 key_id text not null,
 encrypted_access_token text,
 encrypted_refresh_token text,
 encrypted_client_material text,
 token_expires_at timestamptz,
 rotated_at timestamptz not null default now(),
 created_at timestamptz not null default now(),
 primary key(organization_id,connection_id),
 foreign key(organization_id,connection_id) references public.integration_connections(organization_id,id) on delete cascade
);
create table if not exists public.integration_sync_runs(
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null,
 connection_id uuid not null,
 provider_id text not null,
 status text not null check(status in ('queued','running','succeeded','partial','failed','cancelled')),
 started_at timestamptz not null default now(),
 finished_at timestamptz,
 records_seen integer not null default 0 check(records_seen>=0),
 records_created integer not null default 0 check(records_created>=0),
 records_updated integer not null default 0 check(records_updated>=0),
 records_skipped integer not null default 0 check(records_skipped>=0),
 retry_count smallint not null default 0 check(retry_count between 0 and 20),
 error_code text,
 error_summary text,
 cursor_before text,
 cursor_after text,
 created_by uuid references auth.users(id),
 foreign key(organization_id,connection_id) references public.integration_connections(organization_id,id) on delete cascade
);
create table if not exists public.integration_activity_logs(
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null,
 connection_id uuid,
 provider_id text not null,
 actor_user_id uuid references auth.users(id),
 action text not null check(action in ('authorization_started','connected','disconnected','sync_started','sync_succeeded','sync_failed','webhook_received','webhook_rejected','rate_limited','token_refreshed','conflict_detected')),
 outcome text not null check(outcome in ('success','warning','failure')),
 summary text not null,
 metadata jsonb not null default '{}',
 created_at timestamptz not null default now(),
 foreign key(organization_id,connection_id) references public.integration_connections(organization_id,id) on delete set null
);
create table if not exists public.integration_webhook_events(
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null,
 connection_id uuid not null,
 provider_id text not null,
 delivery_id text not null,
 payload_sha256 text not null check(payload_sha256 ~ '^[a-f0-9]{64}$'),
 status text not null default 'received' check(status in ('received','processing','processed','duplicate','failed')),
 received_at timestamptz not null default now(),
 processed_at timestamptz,
 error_code text,
 unique(organization_id,connection_id,delivery_id),
 foreign key(organization_id,connection_id) references public.integration_connections(organization_id,id) on delete cascade
);
create table if not exists public.integration_external_records(
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id) on delete cascade,
 provider_id text not null,
 external_id text not null,
 record_type text not null,
 source_version text,
 source_metadata jsonb not null default '{}',
 external_payload jsonb not null default '{}',
 payload_sha256 text not null check(payload_sha256 ~ '^[a-f0-9]{64}$'),
 observed_at timestamptz not null default now(),
 imported_at timestamptz not null default now(),
 conflict_state text not null default 'none' check(conflict_state in ('none','provider_changed','human_resolution_required')),
 internal_entity_type text,
 internal_entity_id uuid,
 unique(organization_id,provider_id,external_id)
);
create index if not exists integration_connections_org_status_idx on public.integration_connections(organization_id,status);
create index if not exists integration_sync_org_idx on public.integration_sync_runs(organization_id,connection_id,started_at desc);
create index if not exists integration_activity_org_idx on public.integration_activity_logs(organization_id,created_at desc);
create index if not exists integration_webhook_pending_idx on public.integration_webhook_events(status,received_at) where status in ('received','failed');
create index if not exists integration_external_org_type_idx on public.integration_external_records(organization_id,record_type,observed_at desc);

alter table public.integration_oauth_states enable row level security;
alter table public.integration_connections enable row level security;
alter table public.integration_credentials enable row level security;
alter table public.integration_sync_runs enable row level security;
alter table public.integration_activity_logs enable row level security;
alter table public.integration_webhook_events enable row level security;
alter table public.integration_external_records enable row level security;

revoke all on public.integration_oauth_states,public.integration_connections,public.integration_credentials,public.integration_sync_runs,public.integration_activity_logs,public.integration_webhook_events,public.integration_external_records from anon,authenticated;
grant select on public.integration_connections,public.integration_sync_runs,public.integration_activity_logs,public.integration_external_records to authenticated;
grant all on public.integration_oauth_states,public.integration_credentials,public.integration_webhook_events to service_role;
grant select,insert,update,delete on public.integration_connections,public.integration_sync_runs,public.integration_activity_logs,public.integration_external_records to service_role;
create policy integration_connection_select_member on public.integration_connections for select to authenticated using(public.is_org_member(organization_id));
create policy integration_sync_select_member on public.integration_sync_runs for select to authenticated using(public.is_org_member(organization_id));
create policy integration_activity_select_member on public.integration_activity_logs for select to authenticated using(public.is_org_member(organization_id));
create policy integration_external_select_member on public.integration_external_records for select to authenticated using(public.is_org_member(organization_id));

create or replace function public.disconnect_integration(p_organization_id uuid,p_provider_id text)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare connection_row public.integration_connections%rowtype;
begin
 if not public.has_org_role(p_organization_id,array['admin']) then raise exception 'Administrator role required'; end if;
 update public.integration_connections set status='disconnected',updated_at=now(),last_error_code=null
 where organization_id=p_organization_id and provider_id=p_provider_id returning * into connection_row;
 if not found then return false; end if;
 delete from public.integration_credentials where organization_id=p_organization_id and connection_id=connection_row.id;
 insert into public.integration_activity_logs(organization_id,connection_id,provider_id,actor_user_id,action,outcome,summary)
 values(p_organization_id,connection_row.id,p_provider_id,auth.uid(),'disconnected','success','Local credentials removed. Provider-side revocation requires an enabled adapter.');
 insert into public.audit_events(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
 values(p_organization_id,auth.uid(),'integration.disconnected','integration_connection',connection_row.id,jsonb_build_object('provider_id',p_provider_id,'remote_revocation','not_verified'));
 return true;
end $$;
revoke all on function public.disconnect_integration(uuid,text) from public,anon;
grant execute on function public.disconnect_integration(uuid,text) to authenticated;
commit;
