-- EXPERTOS shared platform core
-- Apply with Supabase CLI after reviewing the target project and taking a backup.
begin;

create extension if not exists pgcrypto with schema extensions;

create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin new.updated_at = now(); return new; end $$;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text not null default '',
  title text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 160),
  legal_country text not null check (char_length(trim(legal_country)) between 2 and 80),
  primary_industry text not null check (primary_industry in ('trade','claims','medical','finance')),
  enabled_industries text[] not null default '{}',
  plan text not null default 'pilot' check (plan in ('pilot','team','enterprise')),
  retention_days integer not null default 365 check (retention_days between 1 and 3650),
  no_cross_customer_learning boolean not null default true check (no_cross_customer_learning),
  settings jsonb not null default '{}'::jsonb,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (primary_industry = any(enabled_industries)),
  check (enabled_industries <@ array['trade','claims','medical','finance']::text[])
);

create table if not exists public.organization_memberships (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('admin','supervisor','specialist','operator')),
  status text not null default 'active' check (status in ('active','suspended')),
  joined_at timestamptz not null default now(),
  unique (organization_id, user_id)
);

create table if not exists public.organization_invitations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  email text not null,
  role text not null check (role in ('admin','supervisor','specialist','operator')),
  token_hash text not null unique,
  invited_by uuid not null references auth.users(id),
  status text not null default 'pending' check (status in ('pending','accepted','revoked','expired')),
  expires_at timestamptz not null,
  accepted_by uuid references auth.users(id),
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.cases (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  reference_code text not null,
  title text not null check (char_length(trim(title)) between 1 and 240),
  industry text not null check (industry in ('trade','claims','medical','finance')),
  workflow_type text not null,
  status text not null default 'intake' check (status in ('intake','in_review','exception_flagged','awaiting_approval','approved','closed')),
  priority text not null default 'medium' check (priority in ('low','medium','high','critical')),
  assigned_user_id uuid references auth.users(id),
  due_at timestamptz,
  jurisdiction text not null default '',
  counterparty_name text not null default '',
  summary text not null default '',
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, reference_code),
  unique (organization_id, id)
);

create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  case_id uuid,
  title text not null check (char_length(trim(title)) between 1 and 240),
  description text not null default '',
  status text not null default 'todo' check (status in ('todo','in_progress','blocked','completed')),
  priority text not null default 'medium' check (priority in ('low','medium','high','critical')),
  assigned_user_id uuid references auth.users(id),
  due_at timestamptz,
  requires_human_approval boolean not null default false,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organization_id, case_id) references public.cases(organization_id, id) on delete cascade
);

create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  case_id uuid,
  industry text not null check (industry in ('trade','claims','medical','finance')),
  file_name text not null check (char_length(file_name) between 1 and 255),
  media_type text not null,
  byte_size bigint not null check (byte_size > 0 and byte_size <= 20971520),
  checksum_sha256 text not null,
  storage_key text not null unique,
  current_version integer not null default 1 check (current_version > 0),
  scan_status text not null default 'pending' check (scan_status in ('pending','clean','rejected','failed')),
  uploaded_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organization_id, case_id) references public.cases(organization_id, id) on delete restrict,
  unique (organization_id, id)
);

create table if not exists public.document_versions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  document_id uuid not null,
  version_number integer not null check (version_number > 0),
  storage_key text not null unique,
  file_name text not null,
  media_type text not null,
  byte_size bigint not null check (byte_size > 0 and byte_size <= 20971520),
  checksum_sha256 text not null,
  uploaded_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  foreign key (organization_id, document_id) references public.documents(organization_id, id) on delete cascade,
  unique (document_id, version_number)
);

create table if not exists public.human_reviews (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  case_id uuid,
  task_id uuid,
  requested_by uuid not null references auth.users(id),
  assigned_reviewer_id uuid references auth.users(id),
  status text not null default 'pending' check (status in ('pending','approved','approved_with_edits','rejected')),
  summary text not null,
  proposed_resolution text not null default '',
  evidence jsonb not null default '[]'::jsonb,
  decision_rationale text,
  corrected_resolution text,
  reviewed_by uuid references auth.users(id),
  requested_at timestamptz not null default now(),
  reviewed_at timestamptz,
  check (case_id is not null or task_id is not null),
  foreign key (organization_id, case_id) references public.cases(organization_id, id) on delete cascade,
  foreign key (organization_id, task_id) references public.tasks(organization_id, id) on delete cascade
);

create table if not exists public.audit_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  actor_user_id uuid references auth.users(id),
  action text not null,
  entity_type text not null,
  entity_id uuid,
  request_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  title text not null,
  body text not null default '',
  resource_type text,
  resource_id uuid,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists memberships_user_idx on public.organization_memberships(user_id, organization_id) where status = 'active';
create index if not exists invitations_org_idx on public.organization_invitations(organization_id, status, expires_at);
create index if not exists cases_org_updated_idx on public.cases(organization_id, updated_at desc);
create index if not exists tasks_org_assignee_idx on public.tasks(organization_id, assigned_user_id, status);
create index if not exists documents_org_case_idx on public.documents(organization_id, case_id, created_at desc);
create index if not exists reviews_org_status_idx on public.human_reviews(organization_id, status, requested_at);
create index if not exists audit_org_created_idx on public.audit_events(organization_id, created_at desc);
create index if not exists notifications_user_unread_idx on public.notifications(user_id, created_at desc) where read_at is null;

drop trigger if exists profiles_updated_at on public.profiles;
create trigger profiles_updated_at before update on public.profiles for each row execute function public.set_updated_at();
drop trigger if exists organizations_updated_at on public.organizations;
create trigger organizations_updated_at before update on public.organizations for each row execute function public.set_updated_at();
drop trigger if exists cases_updated_at on public.cases;
create trigger cases_updated_at before update on public.cases for each row execute function public.set_updated_at();
drop trigger if exists tasks_updated_at on public.tasks;
create trigger tasks_updated_at before update on public.tasks for each row execute function public.set_updated_at();
drop trigger if exists documents_updated_at on public.documents;
create trigger documents_updated_at before update on public.documents for each row execute function public.set_updated_at();

create or replace function public.is_org_member(org_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.organization_memberships m
    where m.organization_id = org_id and m.user_id = auth.uid() and m.status = 'active')
$$;

create or replace function public.has_org_role(org_id uuid, allowed_roles text[])
returns boolean language sql stable security definer set search_path = public, pg_temp as $
  select exists (select 1 from public.organization_memberships m
    where m.organization_id = org_id and m.user_id = auth.uid()
      and m.status = 'active' and m.role = any(allowed_roles))
$;

create or replace function public.user_is_org_member(target_org_id uuid, target_user_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $
  select exists (select 1 from public.organization_memberships m
    where m.organization_id = target_org_id and m.user_id = target_user_id and m.status = 'active')
$;

create or replace function public.create_organization(
  org_name text, org_country text, org_primary_industry text, org_enabled_industries text[]
) returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare new_org_id uuid;
begin
  if auth.uid() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  insert into public.profiles(id,email,full_name)
  select auth.uid(), coalesce(auth.jwt()->>'email',''), coalesce(auth.jwt()->'user_metadata'->>'full_name','')
  on conflict (id) do nothing;
  insert into public.organizations(name,legal_country,primary_industry,enabled_industries,created_by)
  values (trim(org_name),trim(org_country),org_primary_industry,org_enabled_industries,auth.uid())
  returning id into new_org_id;
  insert into public.organization_memberships(organization_id,user_id,role)
  values (new_org_id,auth.uid(),'admin');
  return new_org_id;
end $$;

create or replace function public.create_org_invitation(
  target_org_id uuid, target_email text, target_role text, raw_token text
) returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare invitation_id uuid;
begin
  if not public.has_org_role(target_org_id,array['admin','supervisor']) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if target_role not in ('supervisor','specialist','operator') then
    raise exception 'invalid invitation role' using errcode = '22023';
  end if;
  insert into public.organization_invitations(organization_id,email,role,token_hash,invited_by,expires_at)
  values (target_org_id,lower(trim(target_email)),target_role,encode(extensions.digest(raw_token,'sha256'),'hex'),auth.uid(),now()+interval '7 days')
  returning id into invitation_id;
  return invitation_id;
end $$;

create or replace function public.accept_org_invitation(raw_token text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare inv public.organization_invitations%rowtype; caller_email text;
begin
  if auth.uid() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  caller_email := lower(coalesce(auth.jwt()->>'email',''));
  select * into inv from public.organization_invitations
    where token_hash=encode(extensions.digest(raw_token,'sha256'),'hex')
      and status='pending' and expires_at > now() for update;
  if not found or inv.email <> caller_email then raise exception 'invitation invalid or expired' using errcode = '22023'; end if;
  insert into public.profiles(id,email,full_name)
  values(auth.uid(),caller_email,coalesce(auth.jwt()->'user_metadata'->>'full_name',''))
  on conflict(id) do update set email=excluded.email;
  insert into public.organization_memberships(organization_id,user_id,role)
  values(inv.organization_id,auth.uid(),inv.role)
  on conflict(organization_id,user_id) do update set role=excluded.role,status='active';
  update public.organization_invitations set status='accepted',accepted_by=auth.uid(),accepted_at=now() where id=inv.id;
  return inv.organization_id;
end $$;

create or replace function public.write_audit_event(
  target_org_id uuid, event_action text, target_entity_type text, target_entity_id uuid,
  target_request_id text, target_metadata jsonb
) returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare event_id uuid;
begin
  if auth.uid() is null or not public.is_org_member(target_org_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  insert into public.audit_events(organization_id,actor_user_id,action,entity_type,entity_id,request_id,metadata)
  values(target_org_id,auth.uid(),event_action,target_entity_type,target_entity_id,target_request_id,coalesce(target_metadata,'{}'::jsonb))
  returning id into event_id;
  return event_id;
end $$;


create or replace function public.register_document_upload(
  target_org_id uuid, target_document_id uuid, target_case_id uuid, target_industry text,
  target_file_name text, target_media_type text, target_byte_size bigint, target_checksum text,
  target_storage_key text, target_version_id uuid
) returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare resulting_id uuid;
begin
  if auth.uid() is null or not public.has_org_role(target_org_id,array['admin','supervisor','specialist']) then
    raise exception 'forbidden' using errcode='42501';
  end if;
  if target_byte_size < 1 or target_byte_size > 20971520 or
     char_length(target_file_name) not between 1 and 255 or
     target_checksum !~ '^[a-f0-9]{64}
  if target_case_id is not null and not exists (
    select 1 from public.cases c where c.id=target_case_id and c.organization_id=target_org_id
  ) then raise exception 'case not found' using errcode='22023'; end if;
  if not exists (select 1 from public.organizations o where o.id=target_org_id and target_industry=any(o.enabled_industries)) then
    raise exception 'industry disabled' using errcode='22023';
  end if;
  insert into public.documents(id,organization_id,case_id,industry,file_name,media_type,byte_size,checksum_sha256,storage_key,uploaded_by)
  values(target_document_id,target_org_id,target_case_id,target_industry,target_file_name,target_media_type,target_byte_size,target_checksum,target_storage_key,auth.uid())
  returning id into resulting_id;
  insert into public.document_versions(id,organization_id,document_id,version_number,storage_key,file_name,media_type,byte_size,checksum_sha256,uploaded_by)
  values(target_version_id,target_org_id,resulting_id,1,target_storage_key,target_file_name,target_media_type,target_byte_size,target_checksum,auth.uid());
  return resulting_id;
end $$;

create or replace function public.register_document_version(
  target_org_id uuid, target_document_id uuid, target_version_id uuid, target_file_name text,
  target_media_type text, target_byte_size bigint, target_checksum text, target_storage_key text
) returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare next_version integer;
begin
  if auth.uid() is null or not public.has_org_role(target_org_id,array['admin','supervisor','specialist']) then
    raise exception 'forbidden' using errcode='42501';
  end if;
  if target_byte_size < 1 or target_byte_size > 20971520 or
     char_length(target_file_name) not between 1 and 255 or
     target_checksum !~ '^[a-f0-9]{64}
  update public.documents set current_version=current_version+1,storage_key=target_storage_key,
    file_name=target_file_name,media_type=target_media_type,byte_size=target_byte_size,
    checksum_sha256=target_checksum,scan_status='pending'
  where id=target_document_id and organization_id=target_org_id
  returning current_version into next_version;
  if next_version is null then raise exception 'document not found' using errcode='22023'; end if;
  insert into public.document_versions(id,organization_id,document_id,version_number,storage_key,file_name,media_type,byte_size,checksum_sha256,uploaded_by)
  values(target_version_id,target_org_id,target_document_id,next_version,target_storage_key,target_file_name,target_media_type,target_byte_size,target_checksum,auth.uid());
  return next_version;
end $$;

create or replace function public.prevent_last_active_admin()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $
begin
  if old.status='active' and old.role='admin' and (new.status<>'active' or new.role<>'admin')
     and not exists(select 1 from public.organization_memberships m
       where m.organization_id=old.organization_id and m.user_id<>old.user_id and m.status='active' and m.role='admin') then
    raise exception 'organization must retain an active admin' using errcode='23514';
  end if;
  return new;
end $;
create trigger membership_keep_admin before update on public.organization_memberships
for each row execute function public.prevent_last_active_admin();

create or replace function public.capture_core_audit_event()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare row_data jsonb; target_org uuid; target_id uuid; actor uuid;
begin
  row_data := case when TG_OP='DELETE' then to_jsonb(OLD) else to_jsonb(NEW) end;
  target_org := nullif(row_data->>'organization_id','')::uuid;
  if TG_TABLE_NAME='organizations' then target_org := (row_data->>'id')::uuid; end if;
  if target_org is null then return case when TG_OP='DELETE' then OLD else NEW end; end if;
  target_id := nullif(row_data->>'id','')::uuid;
  actor := auth.uid();
  insert into public.audit_events(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_org,actor,lower(TG_OP),TG_TABLE_NAME,target_id,jsonb_build_object('source','database-trigger'));
  return case when TG_OP='DELETE' then OLD else NEW end;
end $$;

create or replace function public.notify_core_assignment()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare target_user uuid; target_org uuid; notice_title text; notice_body text; item_id uuid;
begin
  if TG_TABLE_NAME='tasks' then
    target_user := NEW.assigned_user_id;
    notice_title := 'Task assigned'; notice_body := NEW.title;
  else
    target_user := NEW.assigned_reviewer_id;
    notice_title := 'Review requested'; notice_body := NEW.summary;
  end if;
  if target_user is null or target_user=auth.uid() then return NEW; end if;
  target_org := NEW.organization_id;
  item_id := NEW.id;
  insert into public.notifications(organization_id,user_id,kind,title,body,resource_type,resource_id)
  values(target_org,target_user,case when TG_TABLE_NAME='tasks' then 'task_assigned' else 'review_requested' end,
    notice_title,left(notice_body,1000),case when TG_TABLE_NAME='tasks' then 'task' else 'human_review' end,item_id);
  return NEW;
end $$;

create trigger organizations_audit after insert or update or delete on public.organizations for each row execute function public.capture_core_audit_event();
create trigger memberships_audit after insert or update or delete on public.organization_memberships for each row execute function public.capture_core_audit_event();
create trigger invitations_audit after insert or update or delete on public.organization_invitations for each row execute function public.capture_core_audit_event();
create trigger cases_audit after insert or update or delete on public.cases for each row execute function public.capture_core_audit_event();
create trigger tasks_audit after insert or update or delete on public.tasks for each row execute function public.capture_core_audit_event();
create trigger documents_audit after insert or update or delete on public.documents for each row execute function public.capture_core_audit_event();
create trigger document_versions_audit after insert or update or delete on public.document_versions for each row execute function public.capture_core_audit_event();
create trigger reviews_audit after insert or update or delete on public.human_reviews for each row execute function public.capture_core_audit_event();
create trigger tasks_notify after insert or update of assigned_user_id on public.tasks for each row execute function public.notify_core_assignment();
create trigger reviews_notify after insert or update of assigned_reviewer_id on public.human_reviews for each row execute function public.notify_core_assignment();

drop trigger if exists invitations_notify on public.organization_invitations;
create or replace function public.notify_invitation()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare target_user uuid;
begin
  select id into target_user from public.profiles where lower(email)=lower(NEW.email) limit 1;
  if target_user is not null then
    insert into public.notifications(organization_id,user_id,kind,title,body,resource_type,resource_id)
    values(NEW.organization_id,target_user,'organization_invitation','Organization invitation',
      'You have been invited to join an organization.','invitation',NEW.id);
  end if;
  return NEW;
end $$;
create trigger invitations_notify after insert on public.organization_invitations for each row execute function public.notify_invitation();

revoke all on function public.write_audit_event(uuid,text,text,uuid,text,jsonb) from public,anon,authenticated;
revoke all on function public.register_document_upload(uuid,uuid,uuid,text,text,text,bigint,text,text,uuid) from public,anon,authenticated;
revoke all on function public.register_document_version(uuid,uuid,uuid,text,text,bigint,text,text) from public,anon,authenticated;
grant execute on function public.register_document_upload(uuid,uuid,uuid,text,text,text,bigint,text,text,uuid) to authenticated;
grant execute on function public.register_document_version(uuid,uuid,uuid,text,text,bigint,text,text) to authenticated;
create or replace function public.update_assigned_task_status(target_org_id uuid,target_task_id uuid,target_status text)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $
declare changed integer;
begin
  if target_status not in ('todo','in_progress','blocked','completed') then raise exception 'invalid status' using errcode='22023'; end if;
  update public.tasks set status=target_status
  where id=target_task_id and organization_id=target_org_id
    and public.is_org_member(target_org_id)
    and (assigned_user_id=auth.uid() or public.has_org_role(target_org_id,array['admin','supervisor','specialist']));
  get diagnostics changed = row_count;
  if changed=0 then raise exception 'task unavailable' using errcode='42501'; end if;
  return true;
end $;
revoke all on function public.update_assigned_task_status(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.update_assigned_task_status(uuid,uuid,text) to authenticated;


alter table public.profiles enable row level security;
alter table public.organizations enable row level security;
alter table public.organization_memberships enable row level security;
alter table public.organization_invitations enable row level security;
alter table public.cases enable row level security;
alter table public.tasks enable row level security;
alter table public.documents enable row level security;
alter table public.document_versions enable row level security;
alter table public.human_reviews enable row level security;
alter table public.audit_events enable row level security;
alter table public.notifications enable row level security;

create policy profiles_select_self on public.profiles for select to authenticated using (id=auth.uid());
create policy profiles_select_org_colleagues on public.profiles for select to authenticated using (
  exists (select 1 from public.organization_memberships peer
    where peer.user_id=profiles.id and peer.status='active' and public.is_org_member(peer.organization_id))
);
create policy profiles_insert_self on public.profiles for insert to authenticated with check (id=auth.uid());
create policy profiles_update_self on public.profiles for update to authenticated using (id=auth.uid()) with check (id=auth.uid());

create policy organizations_select_member on public.organizations for select to authenticated using (public.is_org_member(id));
create policy organizations_update_admin on public.organizations for update to authenticated using (public.has_org_role(id,array['admin'])) with check (public.has_org_role(id,array['admin']));
create policy memberships_select_org on public.organization_memberships for select to authenticated using (public.is_org_member(organization_id));
create policy memberships_update_admin on public.organization_memberships for update to authenticated using (public.has_org_role(organization_id,array['admin'])) with check (public.has_org_role(organization_id,array['admin']));
create policy invitations_select_admin on public.organization_invitations for select to authenticated using (public.has_org_role(organization_id,array['admin','supervisor']));
create policy invitations_insert_admin on public.organization_invitations for insert to authenticated with check (public.has_org_role(organization_id,array['admin','supervisor']) and invited_by=auth.uid());
create policy invitations_update_admin on public.organization_invitations for update to authenticated using (public.has_org_role(organization_id,array['admin','supervisor'])) with check (public.has_org_role(organization_id,array['admin','supervisor']));

create policy cases_select_member on public.cases for select to authenticated using (public.is_org_member(organization_id));
create policy cases_insert_member on public.cases for insert to authenticated with check (public.has_org_role(organization_id,array['admin','supervisor','specialist']) and created_by=auth.uid() and (assigned_user_id is null or public.user_is_org_member(organization_id,assigned_user_id)));
create policy cases_update_authorized on public.cases for update to authenticated using (
  public.has_org_role(organization_id,array['admin','supervisor','specialist'])
) with check (public.has_org_role(organization_id,array['admin','supervisor','specialist']) and (assigned_user_id is null or public.user_is_org_member(organization_id,assigned_user_id)));
create policy tasks_select_member on public.tasks for select to authenticated using (public.is_org_member(organization_id));
create policy tasks_insert_member on public.tasks for insert to authenticated with check (public.has_org_role(organization_id,array['admin','supervisor','specialist']) and created_by=auth.uid() and (assigned_user_id is null or public.user_is_org_member(organization_id,assigned_user_id)));
create policy tasks_update_authorized on public.tasks for update to authenticated using (
  public.has_org_role(organization_id,array['admin','supervisor','specialist'])
) with check (public.has_org_role(organization_id,array['admin','supervisor','specialist']) and (assigned_user_id is null or public.user_is_org_member(organization_id,assigned_user_id)));

create policy documents_select_member on public.documents for select to authenticated using (public.is_org_member(organization_id));
create policy documents_insert_authorized on public.documents for insert to authenticated with check (
  public.is_org_member(organization_id) and uploaded_by=auth.uid()
  and public.has_org_role(organization_id,array['admin','supervisor','specialist'])
);
create policy documents_update_authorized on public.documents for update to authenticated using (
  public.has_org_role(organization_id,array['admin','supervisor','specialist'])
) with check (public.is_org_member(organization_id));
create policy document_versions_select_member on public.document_versions for select to authenticated using (public.is_org_member(organization_id));
create policy document_versions_insert_authorized on public.document_versions for insert to authenticated with check (
  public.is_org_member(organization_id) and uploaded_by=auth.uid()
  and public.has_org_role(organization_id,array['admin','supervisor','specialist'])
);

create policy human_reviews_select_member on public.human_reviews for select to authenticated using (public.is_org_member(organization_id));
create policy human_reviews_insert_member on public.human_reviews for insert to authenticated with check (
  public.has_org_role(organization_id,array['admin','supervisor','specialist']) and requested_by=auth.uid()
  and (assigned_reviewer_id is null or public.user_is_org_member(organization_id,assigned_reviewer_id))
);
create policy human_reviews_update_reviewer on public.human_reviews for update to authenticated using (
  public.has_org_role(organization_id,array['admin','supervisor'])
  or (assigned_reviewer_id=auth.uid() and public.has_org_role(organization_id,array['specialist']))
) with check (public.is_org_member(organization_id) and reviewed_by=auth.uid() and status <> 'pending'
  and (assigned_reviewer_id is null or public.user_is_org_member(organization_id,assigned_reviewer_id)));

create policy audit_select_leads on public.audit_events for select to authenticated using (public.has_org_role(organization_id,array['admin','supervisor']));
create policy notifications_select_self on public.notifications for select to authenticated using (user_id=auth.uid() and public.is_org_member(organization_id));
create policy notifications_update_self on public.notifications for update to authenticated using (user_id=auth.uid()) with check (user_id=auth.uid() and public.is_org_member(organization_id));

grant usage on schema public to authenticated;
grant select,insert on public.profiles to authenticated;
grant update(full_name,title) on public.profiles to authenticated;
grant select on public.organizations,public.organization_memberships,public.organization_invitations to authenticated;
grant update(name,legal_country,primary_industry,enabled_industries,settings) on public.organizations to authenticated;
grant update(role,status) on public.organization_memberships to authenticated;
grant insert on public.organization_invitations to authenticated;
grant update(status) on public.organization_invitations to authenticated;
grant select,insert on public.cases,public.tasks to authenticated;
grant update(title,industry,workflow_type,status,priority,assigned_user_id,due_at,jurisdiction,counterparty_name,summary) on public.cases to authenticated;
grant update(case_id,title,description,status,priority,assigned_user_id,due_at,requires_human_approval) on public.tasks to authenticated;
grant select on public.documents,public.document_versions to authenticated;
grant select,insert on public.human_reviews to authenticated;
grant update(status,decision_rationale,corrected_resolution,reviewed_by,reviewed_at) on public.human_reviews to authenticated;
grant select on public.audit_events to authenticated;
grant select on public.notifications to authenticated;
grant update(read_at) on public.notifications to authenticated;
revoke insert,update,delete on public.audit_events from authenticated;
revoke delete on all tables in schema public from anon,authenticated;

revoke all on function public.create_organization(text,text,text,text[]) from public;
revoke all on function public.create_org_invitation(uuid,text,text,text) from public;
revoke all on function public.accept_org_invitation(text) from public;
revoke all on function public.write_audit_event(uuid,text,text,uuid,text,jsonb) from public;
grant execute on function public.create_organization(text,text,text,text[]) to authenticated;
grant execute on function public.create_org_invitation(uuid,text,text,text) to authenticated;
grant execute on function public.accept_org_invitation(text) to authenticated;

revoke all on function public.is_org_member(uuid),public.has_org_role(uuid,text[]),public.user_is_org_member(uuid,uuid) from public,anon,authenticated;
grant execute on function public.is_org_member(uuid),public.has_org_role(uuid,text[]),public.user_is_org_member(uuid,uuid) to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('expertos-documents','expertos-documents',false,20971520,
  array['application/pdf','image/png','image/jpeg','text/plain','text/csv','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
on conflict (id) do update set public=false,file_size_limit=20971520;

create policy expertos_storage_read on storage.objects for select to authenticated
using (bucket_id='expertos-documents' and public.is_org_member((storage.foldername(name))[1]::uuid));
create policy expertos_storage_insert on storage.objects for insert to authenticated
with check (bucket_id='expertos-documents'
  and public.is_org_member((storage.foldername(name))[1]::uuid)
  and public.has_org_role((storage.foldername(name))[1]::uuid,array['admin','supervisor','specialist']));
create policy expertos_storage_update on storage.objects for update to authenticated
using (bucket_id='expertos-documents'
  and public.has_org_role((storage.foldername(name))[1]::uuid,array['admin','supervisor','specialist']))
with check (bucket_id='expertos-documents'
  and public.is_org_member((storage.foldername(name))[1]::uuid));
create policy expertos_storage_delete on storage.objects for delete to authenticated
using (bucket_id='expertos-documents'
  and public.has_org_role((storage.foldername(name))[1]::uuid,array['admin']));

commit;
 or
     target_storage_key not like target_org_id::text || '/' || target_document_id::text || '/%' or
     target_media_type not in ('application/pdf','image/png','image/jpeg','text/plain','text/csv',
       'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') then
    raise exception 'file rejected' using errcode='22023';
  end if;
  if target_case_id is not null and not exists (
    select 1 from public.cases c where c.id=target_case_id and c.organization_id=target_org_id
  ) then raise exception 'case not found' using errcode='22023'; end if;
  if not exists (select 1 from public.organizations o where o.id=target_org_id and target_industry=any(o.enabled_industries)) then
    raise exception 'industry disabled' using errcode='22023';
  end if;
  insert into public.documents(id,organization_id,case_id,industry,file_name,media_type,byte_size,checksum_sha256,storage_key,uploaded_by)
  values(target_document_id,target_org_id,target_case_id,target_industry,target_file_name,target_media_type,target_byte_size,target_checksum,target_storage_key,auth.uid())
  returning id into resulting_id;
  insert into public.document_versions(id,organization_id,document_id,version_number,storage_key,file_name,media_type,byte_size,checksum_sha256,uploaded_by)
  values(target_version_id,target_org_id,resulting_id,1,target_storage_key,target_file_name,target_media_type,target_byte_size,target_checksum,auth.uid());
  return resulting_id;
end $$;

create or replace function public.register_document_version(
  target_org_id uuid, target_document_id uuid, target_version_id uuid, target_file_name text,
  target_media_type text, target_byte_size bigint, target_checksum text, target_storage_key text
) returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare next_version integer;
begin
  if auth.uid() is null or not public.has_org_role(target_org_id,array['admin','supervisor','specialist']) then
    raise exception 'forbidden' using errcode='42501';
  end if;
  if target_byte_size < 1 or target_byte_size > 20971520 or
     target_media_type not in ('application/pdf','image/png','image/jpeg','text/plain','text/csv',
       'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') then
    raise exception 'file rejected' using errcode='22023';
  end if;
  update public.documents set current_version=current_version+1,storage_key=target_storage_key,
    file_name=target_file_name,media_type=target_media_type,byte_size=target_byte_size,
    checksum_sha256=target_checksum,scan_status='pending'
  where id=target_document_id and organization_id=target_org_id
  returning current_version into next_version;
  if next_version is null then raise exception 'document not found' using errcode='22023'; end if;
  insert into public.document_versions(id,organization_id,document_id,version_number,storage_key,file_name,media_type,byte_size,checksum_sha256,uploaded_by)
  values(target_version_id,target_org_id,target_document_id,next_version,target_storage_key,target_file_name,target_media_type,target_byte_size,target_checksum,auth.uid());
  return next_version;
end $$;

create or replace function public.prevent_last_active_admin()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $
begin
  if old.status='active' and old.role='admin' and (new.status<>'active' or new.role<>'admin')
     and not exists(select 1 from public.organization_memberships m
       where m.organization_id=old.organization_id and m.user_id<>old.user_id and m.status='active' and m.role='admin') then
    raise exception 'organization must retain an active admin' using errcode='23514';
  end if;
  return new;
end $;
create trigger membership_keep_admin before update on public.organization_memberships
for each row execute function public.prevent_last_active_admin();

create or replace function public.capture_core_audit_event()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare row_data jsonb; target_org uuid; target_id uuid; actor uuid;
begin
  row_data := case when TG_OP='DELETE' then to_jsonb(OLD) else to_jsonb(NEW) end;
  target_org := nullif(row_data->>'organization_id','')::uuid;
  if TG_TABLE_NAME='organizations' then target_org := (row_data->>'id')::uuid; end if;
  if target_org is null then return case when TG_OP='DELETE' then OLD else NEW end; end if;
  target_id := nullif(row_data->>'id','')::uuid;
  actor := auth.uid();
  insert into public.audit_events(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_org,actor,lower(TG_OP),TG_TABLE_NAME,target_id,jsonb_build_object('source','database-trigger'));
  return case when TG_OP='DELETE' then OLD else NEW end;
end $$;

create or replace function public.notify_core_assignment()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare target_user uuid; target_org uuid; notice_title text; notice_body text; item_id uuid;
begin
  if TG_TABLE_NAME='tasks' then
    target_user := NEW.assigned_user_id;
    notice_title := 'Task assigned'; notice_body := NEW.title;
  else
    target_user := NEW.assigned_reviewer_id;
    notice_title := 'Review requested'; notice_body := NEW.summary;
  end if;
  if target_user is null or target_user=auth.uid() then return NEW; end if;
  target_org := NEW.organization_id;
  item_id := NEW.id;
  insert into public.notifications(organization_id,user_id,kind,title,body,resource_type,resource_id)
  values(target_org,target_user,case when TG_TABLE_NAME='tasks' then 'task_assigned' else 'review_requested' end,
    notice_title,left(notice_body,1000),case when TG_TABLE_NAME='tasks' then 'task' else 'human_review' end,item_id);
  return NEW;
end $$;

create trigger organizations_audit after insert or update or delete on public.organizations for each row execute function public.capture_core_audit_event();
create trigger memberships_audit after insert or update or delete on public.organization_memberships for each row execute function public.capture_core_audit_event();
create trigger invitations_audit after insert or update or delete on public.organization_invitations for each row execute function public.capture_core_audit_event();
create trigger cases_audit after insert or update or delete on public.cases for each row execute function public.capture_core_audit_event();
create trigger tasks_audit after insert or update or delete on public.tasks for each row execute function public.capture_core_audit_event();
create trigger documents_audit after insert or update or delete on public.documents for each row execute function public.capture_core_audit_event();
create trigger document_versions_audit after insert or update or delete on public.document_versions for each row execute function public.capture_core_audit_event();
create trigger reviews_audit after insert or update or delete on public.human_reviews for each row execute function public.capture_core_audit_event();
create trigger tasks_notify after insert or update of assigned_user_id on public.tasks for each row execute function public.notify_core_assignment();
create trigger reviews_notify after insert or update of assigned_reviewer_id on public.human_reviews for each row execute function public.notify_core_assignment();

drop trigger if exists invitations_notify on public.organization_invitations;
create or replace function public.notify_invitation()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare target_user uuid;
begin
  select id into target_user from public.profiles where lower(email)=lower(NEW.email) limit 1;
  if target_user is not null then
    insert into public.notifications(organization_id,user_id,kind,title,body,resource_type,resource_id)
    values(NEW.organization_id,target_user,'organization_invitation','Organization invitation',
      'You have been invited to join an organization.','invitation',NEW.id);
  end if;
  return NEW;
end $$;
create trigger invitations_notify after insert on public.organization_invitations for each row execute function public.notify_invitation();

revoke all on function public.write_audit_event(uuid,text,text,uuid,text,jsonb) from public,anon,authenticated;
revoke all on function public.register_document_upload(uuid,uuid,uuid,text,text,text,bigint,text,text,uuid) from public,anon,authenticated;
revoke all on function public.register_document_version(uuid,uuid,uuid,text,text,bigint,text,text) from public,anon,authenticated;
grant execute on function public.register_document_upload(uuid,uuid,uuid,text,text,text,bigint,text,text,uuid) to authenticated;
grant execute on function public.register_document_version(uuid,uuid,uuid,text,text,bigint,text,text) to authenticated;
create or replace function public.update_assigned_task_status(target_org_id uuid,target_task_id uuid,target_status text)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $
declare changed integer;
begin
  if target_status not in ('todo','in_progress','blocked','completed') then raise exception 'invalid status' using errcode='22023'; end if;
  update public.tasks set status=target_status
  where id=target_task_id and organization_id=target_org_id
    and public.is_org_member(target_org_id)
    and (assigned_user_id=auth.uid() or public.has_org_role(target_org_id,array['admin','supervisor','specialist']));
  get diagnostics changed = row_count;
  if changed=0 then raise exception 'task unavailable' using errcode='42501'; end if;
  return true;
end $;
revoke all on function public.update_assigned_task_status(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.update_assigned_task_status(uuid,uuid,text) to authenticated;


alter table public.profiles enable row level security;
alter table public.organizations enable row level security;
alter table public.organization_memberships enable row level security;
alter table public.organization_invitations enable row level security;
alter table public.cases enable row level security;
alter table public.tasks enable row level security;
alter table public.documents enable row level security;
alter table public.document_versions enable row level security;
alter table public.human_reviews enable row level security;
alter table public.audit_events enable row level security;
alter table public.notifications enable row level security;

create policy profiles_select_self on public.profiles for select to authenticated using (id=auth.uid());
create policy profiles_select_org_colleagues on public.profiles for select to authenticated using (
  exists (select 1 from public.organization_memberships peer
    where peer.user_id=profiles.id and peer.status='active' and public.is_org_member(peer.organization_id))
);
create policy profiles_insert_self on public.profiles for insert to authenticated with check (id=auth.uid());
create policy profiles_update_self on public.profiles for update to authenticated using (id=auth.uid()) with check (id=auth.uid());

create policy organizations_select_member on public.organizations for select to authenticated using (public.is_org_member(id));
create policy organizations_update_admin on public.organizations for update to authenticated using (public.has_org_role(id,array['admin'])) with check (public.has_org_role(id,array['admin']));
create policy memberships_select_org on public.organization_memberships for select to authenticated using (public.is_org_member(organization_id));
create policy memberships_update_admin on public.organization_memberships for update to authenticated using (public.has_org_role(organization_id,array['admin'])) with check (public.has_org_role(organization_id,array['admin']));
create policy invitations_select_admin on public.organization_invitations for select to authenticated using (public.has_org_role(organization_id,array['admin','supervisor']));
create policy invitations_insert_admin on public.organization_invitations for insert to authenticated with check (public.has_org_role(organization_id,array['admin','supervisor']) and invited_by=auth.uid());
create policy invitations_update_admin on public.organization_invitations for update to authenticated using (public.has_org_role(organization_id,array['admin','supervisor'])) with check (public.has_org_role(organization_id,array['admin','supervisor']));

create policy cases_select_member on public.cases for select to authenticated using (public.is_org_member(organization_id));
create policy cases_insert_member on public.cases for insert to authenticated with check (public.has_org_role(organization_id,array['admin','supervisor','specialist']) and created_by=auth.uid() and (assigned_user_id is null or public.user_is_org_member(organization_id,assigned_user_id)));
create policy cases_update_authorized on public.cases for update to authenticated using (
  public.has_org_role(organization_id,array['admin','supervisor','specialist'])
) with check (public.has_org_role(organization_id,array['admin','supervisor','specialist']) and (assigned_user_id is null or public.user_is_org_member(organization_id,assigned_user_id)));
create policy tasks_select_member on public.tasks for select to authenticated using (public.is_org_member(organization_id));
create policy tasks_insert_member on public.tasks for insert to authenticated with check (public.has_org_role(organization_id,array['admin','supervisor','specialist']) and created_by=auth.uid() and (assigned_user_id is null or public.user_is_org_member(organization_id,assigned_user_id)));
create policy tasks_update_authorized on public.tasks for update to authenticated using (
  public.has_org_role(organization_id,array['admin','supervisor','specialist'])
) with check (public.has_org_role(organization_id,array['admin','supervisor','specialist']) and (assigned_user_id is null or public.user_is_org_member(organization_id,assigned_user_id)));

create policy documents_select_member on public.documents for select to authenticated using (public.is_org_member(organization_id));
create policy documents_insert_authorized on public.documents for insert to authenticated with check (
  public.is_org_member(organization_id) and uploaded_by=auth.uid()
  and public.has_org_role(organization_id,array['admin','supervisor','specialist'])
);
create policy documents_update_authorized on public.documents for update to authenticated using (
  public.has_org_role(organization_id,array['admin','supervisor','specialist'])
) with check (public.is_org_member(organization_id));
create policy document_versions_select_member on public.document_versions for select to authenticated using (public.is_org_member(organization_id));
create policy document_versions_insert_authorized on public.document_versions for insert to authenticated with check (
  public.is_org_member(organization_id) and uploaded_by=auth.uid()
  and public.has_org_role(organization_id,array['admin','supervisor','specialist'])
);

create policy human_reviews_select_member on public.human_reviews for select to authenticated using (public.is_org_member(organization_id));
create policy human_reviews_insert_member on public.human_reviews for insert to authenticated with check (
  public.has_org_role(organization_id,array['admin','supervisor','specialist']) and requested_by=auth.uid()
  and (assigned_reviewer_id is null or public.user_is_org_member(organization_id,assigned_reviewer_id))
);
create policy human_reviews_update_reviewer on public.human_reviews for update to authenticated using (
  public.has_org_role(organization_id,array['admin','supervisor'])
  or (assigned_reviewer_id=auth.uid() and public.has_org_role(organization_id,array['specialist']))
) with check (public.is_org_member(organization_id) and reviewed_by=auth.uid() and status <> 'pending'
  and (assigned_reviewer_id is null or public.user_is_org_member(organization_id,assigned_reviewer_id)));

create policy audit_select_leads on public.audit_events for select to authenticated using (public.has_org_role(organization_id,array['admin','supervisor']));
create policy notifications_select_self on public.notifications for select to authenticated using (user_id=auth.uid() and public.is_org_member(organization_id));
create policy notifications_update_self on public.notifications for update to authenticated using (user_id=auth.uid()) with check (user_id=auth.uid() and public.is_org_member(organization_id));

grant usage on schema public to authenticated;
grant select,insert on public.profiles to authenticated;
grant update(full_name,title) on public.profiles to authenticated;
grant select on public.organizations,public.organization_memberships,public.organization_invitations to authenticated;
grant update(name,legal_country,primary_industry,enabled_industries,settings) on public.organizations to authenticated;
grant update(role,status) on public.organization_memberships to authenticated;
grant insert on public.organization_invitations to authenticated;
grant update(status) on public.organization_invitations to authenticated;
grant select,insert on public.cases,public.tasks to authenticated;
grant update(title,industry,workflow_type,status,priority,assigned_user_id,due_at,jurisdiction,counterparty_name,summary) on public.cases to authenticated;
grant update(case_id,title,description,status,priority,assigned_user_id,due_at,requires_human_approval) on public.tasks to authenticated;
grant select on public.documents,public.document_versions to authenticated;
grant select,insert on public.human_reviews to authenticated;
grant update(status,decision_rationale,corrected_resolution,reviewed_by,reviewed_at) on public.human_reviews to authenticated;
grant select on public.audit_events to authenticated;
grant select on public.notifications to authenticated;
grant update(read_at) on public.notifications to authenticated;
revoke insert,update,delete on public.audit_events from authenticated;
revoke delete on all tables in schema public from anon,authenticated;

revoke all on function public.create_organization(text,text,text,text[]) from public;
revoke all on function public.create_org_invitation(uuid,text,text,text) from public;
revoke all on function public.accept_org_invitation(text) from public;
revoke all on function public.write_audit_event(uuid,text,text,uuid,text,jsonb) from public;
grant execute on function public.create_organization(text,text,text,text[]) to authenticated;
grant execute on function public.create_org_invitation(uuid,text,text,text) to authenticated;
grant execute on function public.accept_org_invitation(text) to authenticated;

revoke all on function public.is_org_member(uuid),public.has_org_role(uuid,text[]),public.user_is_org_member(uuid,uuid) from public,anon,authenticated;
grant execute on function public.is_org_member(uuid),public.has_org_role(uuid,text[]),public.user_is_org_member(uuid,uuid) to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('expertos-documents','expertos-documents',false,20971520,
  array['application/pdf','image/png','image/jpeg','text/plain','text/csv','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
on conflict (id) do update set public=false,file_size_limit=20971520;

create policy expertos_storage_read on storage.objects for select to authenticated
using (bucket_id='expertos-documents' and public.is_org_member((storage.foldername(name))[1]::uuid));
create policy expertos_storage_insert on storage.objects for insert to authenticated
with check (bucket_id='expertos-documents'
  and public.is_org_member((storage.foldername(name))[1]::uuid)
  and public.has_org_role((storage.foldername(name))[1]::uuid,array['admin','supervisor','specialist']));
create policy expertos_storage_update on storage.objects for update to authenticated
using (bucket_id='expertos-documents'
  and public.has_org_role((storage.foldername(name))[1]::uuid,array['admin','supervisor','specialist']))
with check (bucket_id='expertos-documents'
  and public.is_org_member((storage.foldername(name))[1]::uuid));
create policy expertos_storage_delete on storage.objects for delete to authenticated
using (bucket_id='expertos-documents'
  and public.has_org_role((storage.foldername(name))[1]::uuid,array['admin']));

commit;
 or
     target_storage_key not like target_org_id::text || '/' || target_document_id::text || '/%' or
     target_media_type not in ('application/pdf','image/png','image/jpeg','text/plain','text/csv',
       'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') then
    raise exception 'file rejected' using errcode='22023';
  end if;
  update public.documents set current_version=current_version+1,storage_key=target_storage_key,
    file_name=target_file_name,media_type=target_media_type,byte_size=target_byte_size,
    checksum_sha256=target_checksum,scan_status='pending'
  where id=target_document_id and organization_id=target_org_id
  returning current_version into next_version;
  if next_version is null then raise exception 'document not found' using errcode='22023'; end if;
  insert into public.document_versions(id,organization_id,document_id,version_number,storage_key,file_name,media_type,byte_size,checksum_sha256,uploaded_by)
  values(target_version_id,target_org_id,target_document_id,next_version,target_storage_key,target_file_name,target_media_type,target_byte_size,target_checksum,auth.uid());
  return next_version;
end $$;

create or replace function public.prevent_last_active_admin()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $
begin
  if old.status='active' and old.role='admin' and (new.status<>'active' or new.role<>'admin')
     and not exists(select 1 from public.organization_memberships m
       where m.organization_id=old.organization_id and m.user_id<>old.user_id and m.status='active' and m.role='admin') then
    raise exception 'organization must retain an active admin' using errcode='23514';
  end if;
  return new;
end $;
create trigger membership_keep_admin before update on public.organization_memberships
for each row execute function public.prevent_last_active_admin();

create or replace function public.capture_core_audit_event()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare row_data jsonb; target_org uuid; target_id uuid; actor uuid;
begin
  row_data := case when TG_OP='DELETE' then to_jsonb(OLD) else to_jsonb(NEW) end;
  target_org := nullif(row_data->>'organization_id','')::uuid;
  if TG_TABLE_NAME='organizations' then target_org := (row_data->>'id')::uuid; end if;
  if target_org is null then return case when TG_OP='DELETE' then OLD else NEW end; end if;
  target_id := nullif(row_data->>'id','')::uuid;
  actor := auth.uid();
  insert into public.audit_events(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_org,actor,lower(TG_OP),TG_TABLE_NAME,target_id,jsonb_build_object('source','database-trigger'));
  return case when TG_OP='DELETE' then OLD else NEW end;
end $$;

create or replace function public.notify_core_assignment()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare target_user uuid; target_org uuid; notice_title text; notice_body text; item_id uuid;
begin
  if TG_TABLE_NAME='tasks' then
    target_user := NEW.assigned_user_id;
    notice_title := 'Task assigned'; notice_body := NEW.title;
  else
    target_user := NEW.assigned_reviewer_id;
    notice_title := 'Review requested'; notice_body := NEW.summary;
  end if;
  if target_user is null or target_user=auth.uid() then return NEW; end if;
  target_org := NEW.organization_id;
  item_id := NEW.id;
  insert into public.notifications(organization_id,user_id,kind,title,body,resource_type,resource_id)
  values(target_org,target_user,case when TG_TABLE_NAME='tasks' then 'task_assigned' else 'review_requested' end,
    notice_title,left(notice_body,1000),case when TG_TABLE_NAME='tasks' then 'task' else 'human_review' end,item_id);
  return NEW;
end $$;

create trigger organizations_audit after insert or update or delete on public.organizations for each row execute function public.capture_core_audit_event();
create trigger memberships_audit after insert or update or delete on public.organization_memberships for each row execute function public.capture_core_audit_event();
create trigger invitations_audit after insert or update or delete on public.organization_invitations for each row execute function public.capture_core_audit_event();
create trigger cases_audit after insert or update or delete on public.cases for each row execute function public.capture_core_audit_event();
create trigger tasks_audit after insert or update or delete on public.tasks for each row execute function public.capture_core_audit_event();
create trigger documents_audit after insert or update or delete on public.documents for each row execute function public.capture_core_audit_event();
create trigger document_versions_audit after insert or update or delete on public.document_versions for each row execute function public.capture_core_audit_event();
create trigger reviews_audit after insert or update or delete on public.human_reviews for each row execute function public.capture_core_audit_event();
create trigger tasks_notify after insert or update of assigned_user_id on public.tasks for each row execute function public.notify_core_assignment();
create trigger reviews_notify after insert or update of assigned_reviewer_id on public.human_reviews for each row execute function public.notify_core_assignment();

drop trigger if exists invitations_notify on public.organization_invitations;
create or replace function public.notify_invitation()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare target_user uuid;
begin
  select id into target_user from public.profiles where lower(email)=lower(NEW.email) limit 1;
  if target_user is not null then
    insert into public.notifications(organization_id,user_id,kind,title,body,resource_type,resource_id)
    values(NEW.organization_id,target_user,'organization_invitation','Organization invitation',
      'You have been invited to join an organization.','invitation',NEW.id);
  end if;
  return NEW;
end $$;
create trigger invitations_notify after insert on public.organization_invitations for each row execute function public.notify_invitation();

revoke all on function public.write_audit_event(uuid,text,text,uuid,text,jsonb) from public,anon,authenticated;
revoke all on function public.register_document_upload(uuid,uuid,uuid,text,text,text,bigint,text,text,uuid) from public,anon,authenticated;
revoke all on function public.register_document_version(uuid,uuid,uuid,text,text,bigint,text,text) from public,anon,authenticated;
grant execute on function public.register_document_upload(uuid,uuid,uuid,text,text,text,bigint,text,text,uuid) to authenticated;
grant execute on function public.register_document_version(uuid,uuid,uuid,text,text,bigint,text,text) to authenticated;
create or replace function public.update_assigned_task_status(target_org_id uuid,target_task_id uuid,target_status text)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $
declare changed integer;
begin
  if target_status not in ('todo','in_progress','blocked','completed') then raise exception 'invalid status' using errcode='22023'; end if;
  update public.tasks set status=target_status
  where id=target_task_id and organization_id=target_org_id
    and public.is_org_member(target_org_id)
    and (assigned_user_id=auth.uid() or public.has_org_role(target_org_id,array['admin','supervisor','specialist']));
  get diagnostics changed = row_count;
  if changed=0 then raise exception 'task unavailable' using errcode='42501'; end if;
  return true;
end $;
revoke all on function public.update_assigned_task_status(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.update_assigned_task_status(uuid,uuid,text) to authenticated;


alter table public.profiles enable row level security;
alter table public.organizations enable row level security;
alter table public.organization_memberships enable row level security;
alter table public.organization_invitations enable row level security;
alter table public.cases enable row level security;
alter table public.tasks enable row level security;
alter table public.documents enable row level security;
alter table public.document_versions enable row level security;
alter table public.human_reviews enable row level security;
alter table public.audit_events enable row level security;
alter table public.notifications enable row level security;

create policy profiles_select_self on public.profiles for select to authenticated using (id=auth.uid());
create policy profiles_select_org_colleagues on public.profiles for select to authenticated using (
  exists (select 1 from public.organization_memberships peer
    where peer.user_id=profiles.id and peer.status='active' and public.is_org_member(peer.organization_id))
);
create policy profiles_insert_self on public.profiles for insert to authenticated with check (id=auth.uid());
create policy profiles_update_self on public.profiles for update to authenticated using (id=auth.uid()) with check (id=auth.uid());

create policy organizations_select_member on public.organizations for select to authenticated using (public.is_org_member(id));
create policy organizations_update_admin on public.organizations for update to authenticated using (public.has_org_role(id,array['admin'])) with check (public.has_org_role(id,array['admin']));
create policy memberships_select_org on public.organization_memberships for select to authenticated using (public.is_org_member(organization_id));
create policy memberships_update_admin on public.organization_memberships for update to authenticated using (public.has_org_role(organization_id,array['admin'])) with check (public.has_org_role(organization_id,array['admin']));
create policy invitations_select_admin on public.organization_invitations for select to authenticated using (public.has_org_role(organization_id,array['admin','supervisor']));
create policy invitations_insert_admin on public.organization_invitations for insert to authenticated with check (public.has_org_role(organization_id,array['admin','supervisor']) and invited_by=auth.uid());
create policy invitations_update_admin on public.organization_invitations for update to authenticated using (public.has_org_role(organization_id,array['admin','supervisor'])) with check (public.has_org_role(organization_id,array['admin','supervisor']));

create policy cases_select_member on public.cases for select to authenticated using (public.is_org_member(organization_id));
create policy cases_insert_member on public.cases for insert to authenticated with check (public.has_org_role(organization_id,array['admin','supervisor','specialist']) and created_by=auth.uid() and (assigned_user_id is null or public.user_is_org_member(organization_id,assigned_user_id)));
create policy cases_update_authorized on public.cases for update to authenticated using (
  public.has_org_role(organization_id,array['admin','supervisor','specialist'])
) with check (public.has_org_role(organization_id,array['admin','supervisor','specialist']) and (assigned_user_id is null or public.user_is_org_member(organization_id,assigned_user_id)));
create policy tasks_select_member on public.tasks for select to authenticated using (public.is_org_member(organization_id));
create policy tasks_insert_member on public.tasks for insert to authenticated with check (public.has_org_role(organization_id,array['admin','supervisor','specialist']) and created_by=auth.uid() and (assigned_user_id is null or public.user_is_org_member(organization_id,assigned_user_id)));
create policy tasks_update_authorized on public.tasks for update to authenticated using (
  public.has_org_role(organization_id,array['admin','supervisor','specialist'])
) with check (public.has_org_role(organization_id,array['admin','supervisor','specialist']) and (assigned_user_id is null or public.user_is_org_member(organization_id,assigned_user_id)));

create policy documents_select_member on public.documents for select to authenticated using (public.is_org_member(organization_id));
create policy documents_insert_authorized on public.documents for insert to authenticated with check (
  public.is_org_member(organization_id) and uploaded_by=auth.uid()
  and public.has_org_role(organization_id,array['admin','supervisor','specialist'])
);
create policy documents_update_authorized on public.documents for update to authenticated using (
  public.has_org_role(organization_id,array['admin','supervisor','specialist'])
) with check (public.is_org_member(organization_id));
create policy document_versions_select_member on public.document_versions for select to authenticated using (public.is_org_member(organization_id));
create policy document_versions_insert_authorized on public.document_versions for insert to authenticated with check (
  public.is_org_member(organization_id) and uploaded_by=auth.uid()
  and public.has_org_role(organization_id,array['admin','supervisor','specialist'])
);

create policy human_reviews_select_member on public.human_reviews for select to authenticated using (public.is_org_member(organization_id));
create policy human_reviews_insert_member on public.human_reviews for insert to authenticated with check (
  public.has_org_role(organization_id,array['admin','supervisor','specialist']) and requested_by=auth.uid()
  and (assigned_reviewer_id is null or public.user_is_org_member(organization_id,assigned_reviewer_id))
);
create policy human_reviews_update_reviewer on public.human_reviews for update to authenticated using (
  public.has_org_role(organization_id,array['admin','supervisor'])
  or (assigned_reviewer_id=auth.uid() and public.has_org_role(organization_id,array['specialist']))
) with check (public.is_org_member(organization_id) and reviewed_by=auth.uid() and status <> 'pending'
  and (assigned_reviewer_id is null or public.user_is_org_member(organization_id,assigned_reviewer_id)));

create policy audit_select_leads on public.audit_events for select to authenticated using (public.has_org_role(organization_id,array['admin','supervisor']));
create policy notifications_select_self on public.notifications for select to authenticated using (user_id=auth.uid() and public.is_org_member(organization_id));
create policy notifications_update_self on public.notifications for update to authenticated using (user_id=auth.uid()) with check (user_id=auth.uid() and public.is_org_member(organization_id));

grant usage on schema public to authenticated;
grant select,insert on public.profiles to authenticated;
grant update(full_name,title) on public.profiles to authenticated;
grant select on public.organizations,public.organization_memberships,public.organization_invitations to authenticated;
grant update(name,legal_country,primary_industry,enabled_industries,settings) on public.organizations to authenticated;
grant update(role,status) on public.organization_memberships to authenticated;
grant insert on public.organization_invitations to authenticated;
grant update(status) on public.organization_invitations to authenticated;
grant select,insert on public.cases,public.tasks to authenticated;
grant update(title,industry,workflow_type,status,priority,assigned_user_id,due_at,jurisdiction,counterparty_name,summary) on public.cases to authenticated;
grant update(case_id,title,description,status,priority,assigned_user_id,due_at,requires_human_approval) on public.tasks to authenticated;
grant select on public.documents,public.document_versions to authenticated;
grant select,insert on public.human_reviews to authenticated;
grant update(status,decision_rationale,corrected_resolution,reviewed_by,reviewed_at) on public.human_reviews to authenticated;
grant select on public.audit_events to authenticated;
grant select on public.notifications to authenticated;
grant update(read_at) on public.notifications to authenticated;
revoke insert,update,delete on public.audit_events from authenticated;
revoke delete on all tables in schema public from anon,authenticated;

revoke all on function public.create_organization(text,text,text,text[]) from public;
revoke all on function public.create_org_invitation(uuid,text,text,text) from public;
revoke all on function public.accept_org_invitation(text) from public;
revoke all on function public.write_audit_event(uuid,text,text,uuid,text,jsonb) from public;
grant execute on function public.create_organization(text,text,text,text[]) to authenticated;
grant execute on function public.create_org_invitation(uuid,text,text,text) to authenticated;
grant execute on function public.accept_org_invitation(text) to authenticated;

revoke all on function public.is_org_member(uuid),public.has_org_role(uuid,text[]),public.user_is_org_member(uuid,uuid) from public,anon,authenticated;
grant execute on function public.is_org_member(uuid),public.has_org_role(uuid,text[]),public.user_is_org_member(uuid,uuid) to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('expertos-documents','expertos-documents',false,20971520,
  array['application/pdf','image/png','image/jpeg','text/plain','text/csv','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
on conflict (id) do update set public=false,file_size_limit=20971520;

create policy expertos_storage_read on storage.objects for select to authenticated
using (bucket_id='expertos-documents' and public.is_org_member((storage.foldername(name))[1]::uuid));
create policy expertos_storage_insert on storage.objects for insert to authenticated
with check (bucket_id='expertos-documents'
  and public.is_org_member((storage.foldername(name))[1]::uuid)
  and public.has_org_role((storage.foldername(name))[1]::uuid,array['admin','supervisor','specialist']));
create policy expertos_storage_update on storage.objects for update to authenticated
using (bucket_id='expertos-documents'
  and public.has_org_role((storage.foldername(name))[1]::uuid,array['admin','supervisor','specialist']))
with check (bucket_id='expertos-documents'
  and public.is_org_member((storage.foldername(name))[1]::uuid));
create policy expertos_storage_delete on storage.objects for delete to authenticated
using (bucket_id='expertos-documents'
  and public.has_org_role((storage.foldername(name))[1]::uuid,array['admin']));

commit;
 or
     target_storage_key not like target_org_id::text || '/' || target_document_id::text || '/%' or
     target_media_type not in ('application/pdf','image/png','image/jpeg','text/plain','text/csv',
       'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') then
    raise exception 'file rejected' using errcode='22023';
  end if;
  if target_case_id is not null and not exists (
    select 1 from public.cases c where c.id=target_case_id and c.organization_id=target_org_id
  ) then raise exception 'case not found' using errcode='22023'; end if;
  if not exists (select 1 from public.organizations o where o.id=target_org_id and target_industry=any(o.enabled_industries)) then
    raise exception 'industry disabled' using errcode='22023';
  end if;
  insert into public.documents(id,organization_id,case_id,industry,file_name,media_type,byte_size,checksum_sha256,storage_key,uploaded_by)
  values(target_document_id,target_org_id,target_case_id,target_industry,target_file_name,target_media_type,target_byte_size,target_checksum,target_storage_key,auth.uid())
  returning id into resulting_id;
  insert into public.document_versions(id,organization_id,document_id,version_number,storage_key,file_name,media_type,byte_size,checksum_sha256,uploaded_by)
  values(target_version_id,target_org_id,resulting_id,1,target_storage_key,target_file_name,target_media_type,target_byte_size,target_checksum,auth.uid());
  return resulting_id;
end $$;

create or replace function public.register_document_version(
  target_org_id uuid, target_document_id uuid, target_version_id uuid, target_file_name text,
  target_media_type text, target_byte_size bigint, target_checksum text, target_storage_key text
) returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare next_version integer;
begin
  if auth.uid() is null or not public.has_org_role(target_org_id,array['admin','supervisor','specialist']) then
    raise exception 'forbidden' using errcode='42501';
  end if;
  if target_byte_size < 1 or target_byte_size > 20971520 or
     target_media_type not in ('application/pdf','image/png','image/jpeg','text/plain','text/csv',
       'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') then
    raise exception 'file rejected' using errcode='22023';
  end if;
  update public.documents set current_version=current_version+1,storage_key=target_storage_key,
    file_name=target_file_name,media_type=target_media_type,byte_size=target_byte_size,
    checksum_sha256=target_checksum,scan_status='pending'
  where id=target_document_id and organization_id=target_org_id
  returning current_version into next_version;
  if next_version is null then raise exception 'document not found' using errcode='22023'; end if;
  insert into public.document_versions(id,organization_id,document_id,version_number,storage_key,file_name,media_type,byte_size,checksum_sha256,uploaded_by)
  values(target_version_id,target_org_id,target_document_id,next_version,target_storage_key,target_file_name,target_media_type,target_byte_size,target_checksum,auth.uid());
  return next_version;
end $$;

create or replace function public.prevent_last_active_admin()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $
begin
  if old.status='active' and old.role='admin' and (new.status<>'active' or new.role<>'admin')
     and not exists(select 1 from public.organization_memberships m
       where m.organization_id=old.organization_id and m.user_id<>old.user_id and m.status='active' and m.role='admin') then
    raise exception 'organization must retain an active admin' using errcode='23514';
  end if;
  return new;
end $;
create trigger membership_keep_admin before update on public.organization_memberships
for each row execute function public.prevent_last_active_admin();

create or replace function public.capture_core_audit_event()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare row_data jsonb; target_org uuid; target_id uuid; actor uuid;
begin
  row_data := case when TG_OP='DELETE' then to_jsonb(OLD) else to_jsonb(NEW) end;
  target_org := nullif(row_data->>'organization_id','')::uuid;
  if TG_TABLE_NAME='organizations' then target_org := (row_data->>'id')::uuid; end if;
  if target_org is null then return case when TG_OP='DELETE' then OLD else NEW end; end if;
  target_id := nullif(row_data->>'id','')::uuid;
  actor := auth.uid();
  insert into public.audit_events(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_org,actor,lower(TG_OP),TG_TABLE_NAME,target_id,jsonb_build_object('source','database-trigger'));
  return case when TG_OP='DELETE' then OLD else NEW end;
end $$;

create or replace function public.notify_core_assignment()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare target_user uuid; target_org uuid; notice_title text; notice_body text; item_id uuid;
begin
  if TG_TABLE_NAME='tasks' then
    target_user := NEW.assigned_user_id;
    notice_title := 'Task assigned'; notice_body := NEW.title;
  else
    target_user := NEW.assigned_reviewer_id;
    notice_title := 'Review requested'; notice_body := NEW.summary;
  end if;
  if target_user is null or target_user=auth.uid() then return NEW; end if;
  target_org := NEW.organization_id;
  item_id := NEW.id;
  insert into public.notifications(organization_id,user_id,kind,title,body,resource_type,resource_id)
  values(target_org,target_user,case when TG_TABLE_NAME='tasks' then 'task_assigned' else 'review_requested' end,
    notice_title,left(notice_body,1000),case when TG_TABLE_NAME='tasks' then 'task' else 'human_review' end,item_id);
  return NEW;
end $$;

create trigger organizations_audit after insert or update or delete on public.organizations for each row execute function public.capture_core_audit_event();
create trigger memberships_audit after insert or update or delete on public.organization_memberships for each row execute function public.capture_core_audit_event();
create trigger invitations_audit after insert or update or delete on public.organization_invitations for each row execute function public.capture_core_audit_event();
create trigger cases_audit after insert or update or delete on public.cases for each row execute function public.capture_core_audit_event();
create trigger tasks_audit after insert or update or delete on public.tasks for each row execute function public.capture_core_audit_event();
create trigger documents_audit after insert or update or delete on public.documents for each row execute function public.capture_core_audit_event();
create trigger document_versions_audit after insert or update or delete on public.document_versions for each row execute function public.capture_core_audit_event();
create trigger reviews_audit after insert or update or delete on public.human_reviews for each row execute function public.capture_core_audit_event();
create trigger tasks_notify after insert or update of assigned_user_id on public.tasks for each row execute function public.notify_core_assignment();
create trigger reviews_notify after insert or update of assigned_reviewer_id on public.human_reviews for each row execute function public.notify_core_assignment();

drop trigger if exists invitations_notify on public.organization_invitations;
create or replace function public.notify_invitation()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare target_user uuid;
begin
  select id into target_user from public.profiles where lower(email)=lower(NEW.email) limit 1;
  if target_user is not null then
    insert into public.notifications(organization_id,user_id,kind,title,body,resource_type,resource_id)
    values(NEW.organization_id,target_user,'organization_invitation','Organization invitation',
      'You have been invited to join an organization.','invitation',NEW.id);
  end if;
  return NEW;
end $$;
create trigger invitations_notify after insert on public.organization_invitations for each row execute function public.notify_invitation();

revoke all on function public.write_audit_event(uuid,text,text,uuid,text,jsonb) from public,anon,authenticated;
revoke all on function public.register_document_upload(uuid,uuid,uuid,text,text,text,bigint,text,text,uuid) from public,anon,authenticated;
revoke all on function public.register_document_version(uuid,uuid,uuid,text,text,bigint,text,text) from public,anon,authenticated;
grant execute on function public.register_document_upload(uuid,uuid,uuid,text,text,text,bigint,text,text,uuid) to authenticated;
grant execute on function public.register_document_version(uuid,uuid,uuid,text,text,bigint,text,text) to authenticated;
create or replace function public.update_assigned_task_status(target_org_id uuid,target_task_id uuid,target_status text)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $
declare changed integer;
begin
  if target_status not in ('todo','in_progress','blocked','completed') then raise exception 'invalid status' using errcode='22023'; end if;
  update public.tasks set status=target_status
  where id=target_task_id and organization_id=target_org_id
    and public.is_org_member(target_org_id)
    and (assigned_user_id=auth.uid() or public.has_org_role(target_org_id,array['admin','supervisor','specialist']));
  get diagnostics changed = row_count;
  if changed=0 then raise exception 'task unavailable' using errcode='42501'; end if;
  return true;
end $;
revoke all on function public.update_assigned_task_status(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.update_assigned_task_status(uuid,uuid,text) to authenticated;


alter table public.profiles enable row level security;
alter table public.organizations enable row level security;
alter table public.organization_memberships enable row level security;
alter table public.organization_invitations enable row level security;
alter table public.cases enable row level security;
alter table public.tasks enable row level security;
alter table public.documents enable row level security;
alter table public.document_versions enable row level security;
alter table public.human_reviews enable row level security;
alter table public.audit_events enable row level security;
alter table public.notifications enable row level security;

create policy profiles_select_self on public.profiles for select to authenticated using (id=auth.uid());
create policy profiles_select_org_colleagues on public.profiles for select to authenticated using (
  exists (select 1 from public.organization_memberships peer
    where peer.user_id=profiles.id and peer.status='active' and public.is_org_member(peer.organization_id))
);
create policy profiles_insert_self on public.profiles for insert to authenticated with check (id=auth.uid());
create policy profiles_update_self on public.profiles for update to authenticated using (id=auth.uid()) with check (id=auth.uid());

create policy organizations_select_member on public.organizations for select to authenticated using (public.is_org_member(id));
create policy organizations_update_admin on public.organizations for update to authenticated using (public.has_org_role(id,array['admin'])) with check (public.has_org_role(id,array['admin']));
create policy memberships_select_org on public.organization_memberships for select to authenticated using (public.is_org_member(organization_id));
create policy memberships_update_admin on public.organization_memberships for update to authenticated using (public.has_org_role(organization_id,array['admin'])) with check (public.has_org_role(organization_id,array['admin']));
create policy invitations_select_admin on public.organization_invitations for select to authenticated using (public.has_org_role(organization_id,array['admin','supervisor']));
create policy invitations_insert_admin on public.organization_invitations for insert to authenticated with check (public.has_org_role(organization_id,array['admin','supervisor']) and invited_by=auth.uid());
create policy invitations_update_admin on public.organization_invitations for update to authenticated using (public.has_org_role(organization_id,array['admin','supervisor'])) with check (public.has_org_role(organization_id,array['admin','supervisor']));

create policy cases_select_member on public.cases for select to authenticated using (public.is_org_member(organization_id));
create policy cases_insert_member on public.cases for insert to authenticated with check (public.has_org_role(organization_id,array['admin','supervisor','specialist']) and created_by=auth.uid() and (assigned_user_id is null or public.user_is_org_member(organization_id,assigned_user_id)));
create policy cases_update_authorized on public.cases for update to authenticated using (
  public.has_org_role(organization_id,array['admin','supervisor','specialist'])
) with check (public.has_org_role(organization_id,array['admin','supervisor','specialist']) and (assigned_user_id is null or public.user_is_org_member(organization_id,assigned_user_id)));
create policy tasks_select_member on public.tasks for select to authenticated using (public.is_org_member(organization_id));
create policy tasks_insert_member on public.tasks for insert to authenticated with check (public.has_org_role(organization_id,array['admin','supervisor','specialist']) and created_by=auth.uid() and (assigned_user_id is null or public.user_is_org_member(organization_id,assigned_user_id)));
create policy tasks_update_authorized on public.tasks for update to authenticated using (
  public.has_org_role(organization_id,array['admin','supervisor','specialist'])
) with check (public.has_org_role(organization_id,array['admin','supervisor','specialist']) and (assigned_user_id is null or public.user_is_org_member(organization_id,assigned_user_id)));

create policy documents_select_member on public.documents for select to authenticated using (public.is_org_member(organization_id));
create policy documents_insert_authorized on public.documents for insert to authenticated with check (
  public.is_org_member(organization_id) and uploaded_by=auth.uid()
  and public.has_org_role(organization_id,array['admin','supervisor','specialist'])
);
create policy documents_update_authorized on public.documents for update to authenticated using (
  public.has_org_role(organization_id,array['admin','supervisor','specialist'])
) with check (public.is_org_member(organization_id));
create policy document_versions_select_member on public.document_versions for select to authenticated using (public.is_org_member(organization_id));
create policy document_versions_insert_authorized on public.document_versions for insert to authenticated with check (
  public.is_org_member(organization_id) and uploaded_by=auth.uid()
  and public.has_org_role(organization_id,array['admin','supervisor','specialist'])
);

create policy human_reviews_select_member on public.human_reviews for select to authenticated using (public.is_org_member(organization_id));
create policy human_reviews_insert_member on public.human_reviews for insert to authenticated with check (
  public.has_org_role(organization_id,array['admin','supervisor','specialist']) and requested_by=auth.uid()
  and (assigned_reviewer_id is null or public.user_is_org_member(organization_id,assigned_reviewer_id))
);
create policy human_reviews_update_reviewer on public.human_reviews for update to authenticated using (
  public.has_org_role(organization_id,array['admin','supervisor'])
  or (assigned_reviewer_id=auth.uid() and public.has_org_role(organization_id,array['specialist']))
) with check (public.is_org_member(organization_id) and reviewed_by=auth.uid() and status <> 'pending'
  and (assigned_reviewer_id is null or public.user_is_org_member(organization_id,assigned_reviewer_id)));

create policy audit_select_leads on public.audit_events for select to authenticated using (public.has_org_role(organization_id,array['admin','supervisor']));
create policy notifications_select_self on public.notifications for select to authenticated using (user_id=auth.uid() and public.is_org_member(organization_id));
create policy notifications_update_self on public.notifications for update to authenticated using (user_id=auth.uid()) with check (user_id=auth.uid() and public.is_org_member(organization_id));

grant usage on schema public to authenticated;
grant select,insert on public.profiles to authenticated;
grant update(full_name,title) on public.profiles to authenticated;
grant select on public.organizations,public.organization_memberships,public.organization_invitations to authenticated;
grant update(name,legal_country,primary_industry,enabled_industries,settings) on public.organizations to authenticated;
grant update(role,status) on public.organization_memberships to authenticated;
grant insert on public.organization_invitations to authenticated;
grant update(status) on public.organization_invitations to authenticated;
grant select,insert on public.cases,public.tasks to authenticated;
grant update(title,industry,workflow_type,status,priority,assigned_user_id,due_at,jurisdiction,counterparty_name,summary) on public.cases to authenticated;
grant update(case_id,title,description,status,priority,assigned_user_id,due_at,requires_human_approval) on public.tasks to authenticated;
grant select on public.documents,public.document_versions to authenticated;
grant select,insert on public.human_reviews to authenticated;
grant update(status,decision_rationale,corrected_resolution,reviewed_by,reviewed_at) on public.human_reviews to authenticated;
grant select on public.audit_events to authenticated;
grant select on public.notifications to authenticated;
grant update(read_at) on public.notifications to authenticated;
revoke insert,update,delete on public.audit_events from authenticated;
revoke delete on all tables in schema public from anon,authenticated;

revoke all on function public.create_organization(text,text,text,text[]) from public;
revoke all on function public.create_org_invitation(uuid,text,text,text) from public;
revoke all on function public.accept_org_invitation(text) from public;
revoke all on function public.write_audit_event(uuid,text,text,uuid,text,jsonb) from public;
grant execute on function public.create_organization(text,text,text,text[]) to authenticated;
grant execute on function public.create_org_invitation(uuid,text,text,text) to authenticated;
grant execute on function public.accept_org_invitation(text) to authenticated;

revoke all on function public.is_org_member(uuid),public.has_org_role(uuid,text[]),public.user_is_org_member(uuid,uuid) from public,anon,authenticated;
grant execute on function public.is_org_member(uuid),public.has_org_role(uuid,text[]),public.user_is_org_member(uuid,uuid) to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('expertos-documents','expertos-documents',false,20971520,
  array['application/pdf','image/png','image/jpeg','text/plain','text/csv','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
on conflict (id) do update set public=false,file_size_limit=20971520;

create policy expertos_storage_read on storage.objects for select to authenticated
using (bucket_id='expertos-documents' and public.is_org_member((storage.foldername(name))[1]::uuid));
create policy expertos_storage_insert on storage.objects for insert to authenticated
with check (bucket_id='expertos-documents'
  and public.is_org_member((storage.foldername(name))[1]::uuid)
  and public.has_org_role((storage.foldername(name))[1]::uuid,array['admin','supervisor','specialist']));
create policy expertos_storage_update on storage.objects for update to authenticated
using (bucket_id='expertos-documents'
  and public.has_org_role((storage.foldername(name))[1]::uuid,array['admin','supervisor','specialist']))
with check (bucket_id='expertos-documents'
  and public.is_org_member((storage.foldername(name))[1]::uuid));
create policy expertos_storage_delete on storage.objects for delete to authenticated
using (bucket_id='expertos-documents'
  and public.has_org_role((storage.foldername(name))[1]::uuid,array['admin']));

commit;
