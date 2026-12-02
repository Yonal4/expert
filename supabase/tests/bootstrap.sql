create schema if not exists extensions;
create schema if not exists auth;
create schema if not exists storage;
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;

create table auth.users(
  id uuid primary key,
  email text not null unique
);
create or replace function auth.uid() returns uuid
language sql stable as $$
  select nullif(current_setting('request.jwt.claims',true)::jsonb->>'sub','')::uuid
$$;
create or replace function auth.jwt() returns jsonb
language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb
$$;
grant usage on schema auth to authenticated,anon;
grant execute on function auth.uid(),auth.jwt() to authenticated,anon;

create table storage.buckets(
  id text primary key,
  name text not null,
  public boolean not null default false,
  file_size_limit bigint,
  allowed_mime_types text[]
);
create table storage.objects(
  id uuid primary key default gen_random_uuid(),
  bucket_id text not null references storage.buckets(id),
  name text not null,
  unique(bucket_id,name)
);
create or replace function storage.foldername(path text) returns text[]
language sql immutable as $$
  select case when array_length(string_to_array(path,'/'),1)>1
    then (string_to_array(path,'/'))[1:array_length(string_to_array(path,'/'),1)-1]
    else array[]::text[] end
$$;
grant usage on schema storage to authenticated,anon;
grant select,insert,update,delete on storage.objects to authenticated,anon;
