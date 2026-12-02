begin;

alter table public.documents
  add column if not exists scanned_at timestamptz,
  add column if not exists extracted_text text,
  add column if not exists extraction_status text not null default 'pending',
  add column if not exists extraction_page_count integer;
alter table public.documents
  add constraint documents_extraction_status_check
  check(extraction_status in ('pending','complete','failed'));
alter table public.documents
  add constraint documents_extracted_text_size_check
  check(extracted_text is null or octet_length(extracted_text)<=400000);
alter table public.documents
  add constraint documents_extraction_page_count_check
  check(extraction_page_count is null or extraction_page_count between 1 and 10000);
create index if not exists documents_scan_queue on public.documents(scan_status,created_at) where scan_status='pending';

create or replace function public.reset_document_extraction_on_new_version()
returns trigger language plpgsql set search_path=public,pg_temp as $$
begin
 if new.current_version<>old.current_version or new.checksum_sha256<>old.checksum_sha256 then
  new.scan_status:='pending';new.scanned_at:=null;new.extracted_text:=null;
  new.extraction_status:='pending';new.extraction_page_count:=null;
 end if;
 return new;
end $$;
create trigger documents_reset_extraction_before_version
before update on public.documents
for each row execute function public.reset_document_extraction_on_new_version();

create or replace function public.advance_case_when_tasks_complete()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if new.case_id is null then return new; end if;
 if tg_op='INSERT' then
  update public.cases set status='in_review' where organization_id=new.organization_id and id=new.case_id and status='awaiting_approval';
  return new;
 end if;
 if new.status='completed' and old.status is distinct from new.status and not exists(
  select 1 from public.tasks t where t.organization_id=new.organization_id and t.case_id=new.case_id and t.status<>'completed'
 ) then
  update public.cases set status='awaiting_approval'
   where organization_id=new.organization_id and id=new.case_id and status='in_review';
 elsif old.status='completed' and new.status<>'completed' then
  update public.cases set status='in_review'
   where organization_id=new.organization_id and id=new.case_id and status='awaiting_approval';
 end if;
 return new;
end $$;
drop trigger if exists tasks_advance_case_progress on public.tasks;
create trigger tasks_advance_case_progress after insert or update on public.tasks
for each row execute function public.advance_case_when_tasks_complete();

commit;
