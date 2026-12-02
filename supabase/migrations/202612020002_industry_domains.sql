-- EXPERTOS industry domain extension
-- Apply after 202612020001_shared_core.sql.
begin;

create table public.approved_knowledge_sources (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  industry text not null check (industry in ('trade','claims','medical','finance')),
  jurisdiction text not null check (char_length(trim(jurisdiction)) between 2 and 120),
  title text not null check (char_length(trim(title)) between 2 and 200),
  source_reference text not null check (char_length(trim(source_reference)) between 2 and 500),
  content text not null check (char_length(trim(content)) between 1 and 30000),
  version integer not null default 1 check (version > 0),
  status text not null default 'pending' check (status in ('pending','approved','retired')),
  created_by uuid not null references auth.users(id),
  approved_by uuid references auth.users(id),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id,id),
  check ((status='approved') = (approved_by is not null and approved_at is not null))
);
create index approved_knowledge_lookup on public.approved_knowledge_sources(organization_id,industry,jurisdiction,status);

create table public.trade_shipments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  case_id uuid not null,
  jurisdiction text not null check (char_length(trim(jurisdiction)) between 2 and 120),
  shipment_reference text not null default '',
  purchase_order_number text not null default '',
  invoice_number text not null default '',
  incoterms text not null default '',
  currency text not null default '',
  required_documents text[] not null default array['Purchase Order','Commercial Invoice','Packing List'],
  document_checklist jsonb not null default '[]'::jsonb,
  exceptions jsonb not null default '[]'::jsonb,
  workflow_stage text not null default 'intake' check (workflow_stage in ('intake','document_collection','comparison','exception_review','ready_for_human_review','closed')),
  notes text not null default '',
  updated_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organization_id,case_id) references public.cases(organization_id,id) on delete cascade,
  unique (organization_id,case_id),
  check (required_documents <@ array['Purchase Order','Commercial Invoice','Packing List','Shipping Instruction','Bill of Lading','Certificate of Origin']::text[])
);

create table public.insurance_claim_workflows (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  case_id uuid not null,
  jurisdiction text not null check (char_length(trim(jurisdiction)) between 2 and 120),
  claim_number text not null default '',
  policy_reference text not null default '',
  reported_loss_date date,
  reported_amount numeric(18,2) check (reported_amount is null or reported_amount >= 0),
  currency text not null default '',
  claim_summary text not null default '',
  missing_evidence text[] not null default '{}',
  policy_references jsonb not null default '[]'::jsonb,
  workflow_stage text not null default 'intake' check (workflow_stage in ('intake','evidence_collection','specialist_review','decision_pending','closed')),
  human_review_required boolean not null default true check (human_review_required),
  updated_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organization_id,case_id) references public.cases(organization_id,id) on delete cascade,
  unique (organization_id,case_id)
);

create table public.medical_billing_workflows (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  case_id uuid not null,
  jurisdiction text not null check (char_length(trim(jurisdiction)) between 2 and 120),
  patient_reference_token text not null default '',
  service_period_start date,
  service_period_end date,
  payer_name text not null default '',
  claim_control_number text not null default '',
  billed_amount numeric(18,2) check (billed_amount is null or billed_amount >= 0),
  paid_amount numeric(18,2) check (paid_amount is null or paid_amount >= 0),
  currency text not null default '',
  denial_codes text[] not null default '{}',
  missing_billing_evidence text[] not null default '{}',
  coding_suggestions jsonb not null default '[]'::jsonb,
  workflow_stage text not null default 'intake' check (workflow_stage in ('intake','completeness_check','eligibility_support','denial_analysis','qualified_review','appeal_preparation','closed')),
  human_review_required boolean not null default true check (human_review_required),
  updated_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organization_id,case_id) references public.cases(organization_id,id) on delete cascade,
  unique (organization_id,case_id),
  check (service_period_end is null or service_period_start is null or service_period_end >= service_period_start)
);

create table public.finance_workpapers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  case_id uuid not null,
  jurisdiction text not null check (char_length(trim(jurisdiction)) between 2 and 120),
  tax_period text not null default '',
  base_currency text not null default '',
  invoice_count integer not null default 0 check (invoice_count >= 0),
  receipt_count integer not null default 0 check (receipt_count >= 0),
  transaction_categories jsonb not null default '[]'::jsonb,
  reconciliation_status text not null default 'not_started' check (reconciliation_status in ('not_started','in_progress','balanced','variance_found','professional_review')),
  tax_research_sources jsonb not null default '[]'::jsonb,
  report_summary text not null default '',
  workflow_stage text not null default 'intake' check (workflow_stage in ('intake','extraction','categorization','reconciliation','tax_research','professional_review','closed')),
  human_review_required boolean not null default true check (human_review_required),
  updated_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organization_id,case_id) references public.cases(organization_id,id) on delete cascade,
  unique (organization_id,case_id)
);

create table public.industry_ai_runs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  case_id uuid not null,
  industry text not null check (industry in ('trade','claims','medical','finance')),
  task_type text not null,
  jurisdiction text not null,
  source_document_ids uuid[] not null default '{}',
  knowledge_source_ids uuid[] not null default '{}',
  model_name text not null,
  contract_version text not null,
  output jsonb not null,
  status text not null check (status in ('needs_information','ready_for_review','escalated','cannot_determine')),
  human_review_required boolean not null default true check (human_review_required),
  actor_user_id uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  foreign key (organization_id,case_id) references public.cases(organization_id,id) on delete cascade
);
create index industry_ai_runs_case_history on public.industry_ai_runs(organization_id,case_id,created_at desc);

create or replace function public.industry_ai_run_review()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare review_summary text;
begin
  review_summary := left(coalesce(new.output->>'summary','Industry AI analysis requires review.'),3000);
  insert into public.human_reviews(organization_id,case_id,requested_by,status,summary,proposed_resolution,evidence)
  values(new.organization_id,new.case_id,new.actor_user_id,'pending',review_summary,
    coalesce(new.output->>'escalation_reason','Review the evidence-linked analysis and deterministic exceptions.'),
    jsonb_build_array(jsonb_build_object('type','industry_ai_run','run_id',new.id,'industry',new.industry)));
  insert into public.tasks(organization_id,case_id,title,description,status,priority,requires_human_approval,created_by)
  values(new.organization_id,new.case_id,left('Review '||new.industry||' analysis',240),
    'Review AI suggestions, evidence references, and deterministic exceptions before advancing this case.',
    'todo','high',true,new.actor_user_id);
  return new;
end $$;
create trigger industry_ai_run_requires_review after insert on public.industry_ai_runs
for each row execute function public.industry_ai_run_review();

create trigger approved_knowledge_updated_at before update on public.approved_knowledge_sources
for each row execute function public.set_updated_at();
create trigger trade_shipments_updated_at before update on public.trade_shipments
for each row execute function public.set_updated_at();
create trigger insurance_claim_workflows_updated_at before update on public.insurance_claim_workflows
for each row execute function public.set_updated_at();
create trigger medical_billing_workflows_updated_at before update on public.medical_billing_workflows
for each row execute function public.set_updated_at();
create trigger finance_workpapers_updated_at before update on public.finance_workpapers
for each row execute function public.set_updated_at();

create trigger approved_knowledge_audit after insert or update or delete on public.approved_knowledge_sources
for each row execute function public.capture_core_audit_event();
create trigger trade_shipments_audit after insert or update or delete on public.trade_shipments
for each row execute function public.capture_core_audit_event();
create trigger insurance_claim_workflows_audit after insert or update or delete on public.insurance_claim_workflows
for each row execute function public.capture_core_audit_event();
create trigger medical_billing_workflows_audit after insert or update or delete on public.medical_billing_workflows
for each row execute function public.capture_core_audit_event();
create trigger finance_workpapers_audit after insert or update or delete on public.finance_workpapers
for each row execute function public.capture_core_audit_event();
create trigger industry_ai_runs_audit after insert on public.industry_ai_runs
for each row execute function public.capture_core_audit_event();

alter table public.approved_knowledge_sources enable row level security;
alter table public.trade_shipments enable row level security;
alter table public.insurance_claim_workflows enable row level security;
alter table public.medical_billing_workflows enable row level security;
alter table public.finance_workpapers enable row level security;
alter table public.industry_ai_runs enable row level security;

create policy approved_knowledge_member_read on public.approved_knowledge_sources for select to authenticated using (
  public.is_org_member(organization_id) and
  (status='approved' or public.has_org_role(organization_id,array['admin','supervisor']))
);
create policy approved_knowledge_lead_insert on public.approved_knowledge_sources for insert to authenticated with check (
  public.has_org_role(organization_id,array['admin','supervisor']) and created_by=auth.uid()
);
create policy approved_knowledge_lead_update on public.approved_knowledge_sources for update to authenticated
using (public.has_org_role(organization_id,array['admin','supervisor']))
with check (public.has_org_role(organization_id,array['admin','supervisor']) and
  (status<>'approved' or (approved_by=auth.uid() and approved_at is not null)));

create policy trade_shipments_member_read on public.trade_shipments for select to authenticated using (public.is_org_member(organization_id));
create policy trade_shipments_staff_write on public.trade_shipments for all to authenticated
using (public.has_org_role(organization_id,array['admin','supervisor','specialist']))
with check (public.has_org_role(organization_id,array['admin','supervisor','specialist']) and updated_by=auth.uid());
create policy insurance_claims_member_read on public.insurance_claim_workflows for select to authenticated using (public.is_org_member(organization_id));
create policy insurance_claims_staff_write on public.insurance_claim_workflows for all to authenticated
using (public.has_org_role(organization_id,array['admin','supervisor','specialist']))
with check (public.has_org_role(organization_id,array['admin','supervisor','specialist']) and updated_by=auth.uid());
create policy medical_billing_member_read on public.medical_billing_workflows for select to authenticated using (public.is_org_member(organization_id));
create policy medical_billing_staff_write on public.medical_billing_workflows for all to authenticated
using (public.has_org_role(organization_id,array['admin','supervisor','specialist']))
with check (public.has_org_role(organization_id,array['admin','supervisor','specialist']) and updated_by=auth.uid());
create policy finance_workpapers_member_read on public.finance_workpapers for select to authenticated using (public.is_org_member(organization_id));
create policy finance_workpapers_staff_write on public.finance_workpapers for all to authenticated
using (public.has_org_role(organization_id,array['admin','supervisor','specialist']))
with check (public.has_org_role(organization_id,array['admin','supervisor','specialist']) and updated_by=auth.uid());
create policy industry_ai_runs_member_read on public.industry_ai_runs for select to authenticated using (public.is_org_member(organization_id));
create policy industry_ai_runs_staff_insert on public.industry_ai_runs for insert to authenticated with check (
  public.has_org_role(organization_id,array['admin','supervisor','specialist']) and actor_user_id=auth.uid()
);
grant select,insert,update on public.approved_knowledge_sources to authenticated;
grant select,insert,update,delete on public.trade_shipments,public.insurance_claim_workflows,public.medical_billing_workflows,public.finance_workpapers to authenticated;
grant select,insert on public.industry_ai_runs to authenticated;
revoke update,delete on public.industry_ai_runs from authenticated;

-- Health-data processing stays disabled unless a trusted database operator records verification.
create table public.healthcare_privacy_verifications (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  controls_reference text not null check (char_length(trim(controls_reference)) between 8 and 500),
  verified_by uuid not null references auth.users(id),
  verified_at timestamptz not null default now(),
  expires_at timestamptz
);
alter table public.healthcare_privacy_verifications enable row level security;
revoke all on public.healthcare_privacy_verifications from public,anon,authenticated;

create or replace function public.healthcare_privacy_is_verified(target_org_id uuid)
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select exists(select 1 from public.healthcare_privacy_verifications v
   where v.organization_id=target_org_id and (v.expires_at is null or v.expires_at>now()))
$$;
revoke all on function public.healthcare_privacy_is_verified(uuid) from public,anon,authenticated;
grant execute on function public.healthcare_privacy_is_verified(uuid) to authenticated;

create or replace function public.industry_case_access(target_org_id uuid,target_case_id uuid)
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select exists(select 1 from public.cases c where c.organization_id=target_org_id and c.id=target_case_id
   and (c.industry<>'medical' or public.healthcare_privacy_is_verified(target_org_id)))
$$;
revoke all on function public.industry_case_access(uuid,uuid) from public,anon,authenticated;
grant execute on function public.industry_case_access(uuid,uuid) to authenticated;

create or replace function public.guard_medical_document_insert()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if new.industry='medical' and not public.healthcare_privacy_is_verified(new.organization_id) then
  raise exception 'healthcare privacy verification required' using errcode='42501';
 end if;
 return new;
end $$;
create trigger documents_healthcare_privacy_gate before insert or update on public.documents
for each row execute function public.guard_medical_document_insert();

create or replace function public.guard_medical_document_version()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare document_industry text;
begin
 select industry into document_industry from public.documents
 where organization_id=new.organization_id and id=new.document_id;
 if document_industry='medical' and not public.healthcare_privacy_is_verified(new.organization_id) then
  raise exception 'healthcare privacy verification required' using errcode='42501';
 end if;
 return new;
end $$;
create trigger document_versions_healthcare_privacy_gate before insert on public.document_versions
for each row execute function public.guard_medical_document_version();

create or replace function public.guard_medical_workflow()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if not public.healthcare_privacy_is_verified(new.organization_id) then
  raise exception 'healthcare privacy verification required' using errcode='42501';
 end if;
 return new;
end $$;
create trigger medical_workflows_healthcare_privacy_gate before insert or update on public.medical_billing_workflows
for each row execute function public.guard_medical_workflow();

create or replace function public.can_access_document_storage(target_storage_key text)
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select exists(
  select 1 from public.document_versions v
  join public.documents d on d.organization_id=v.organization_id and d.id=v.document_id
  where v.storage_key=target_storage_key and d.scan_status='clean'
    and public.is_org_member(v.organization_id)
    and (d.industry<>'medical' or public.healthcare_privacy_is_verified(v.organization_id))
 )
$$;
create or replace function public.can_upload_document_storage(target_storage_key text)
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select exists(
  select 1 from public.document_versions v
  join public.documents d on d.organization_id=v.organization_id and d.id=v.document_id
  where v.storage_key=target_storage_key and d.scan_status='pending'
    and public.is_org_member(v.organization_id)
    and public.has_org_role(v.organization_id,array['admin','supervisor','specialist'])
    and (d.industry<>'medical' or public.healthcare_privacy_is_verified(v.organization_id))
 )
$$;
revoke all on function public.can_access_document_storage(text),public.can_upload_document_storage(text) from public,anon;
grant execute on function public.can_access_document_storage(text),public.can_upload_document_storage(text) to authenticated;

drop policy if exists cases_select_member on public.cases;
create policy cases_select_member on public.cases for select to authenticated using (
 public.is_org_member(organization_id) and public.industry_case_access(organization_id,id)
);
drop policy if exists cases_insert_member on public.cases;
create policy cases_insert_member on public.cases for insert to authenticated with check (
 public.has_org_role(organization_id,array['admin','supervisor','specialist']) and created_by=auth.uid()
 and (assigned_user_id is null or public.user_is_org_member(organization_id,assigned_user_id))
 and (industry<>'medical' or public.healthcare_privacy_is_verified(organization_id))
);
drop policy if exists cases_update_authorized on public.cases;
create policy cases_update_authorized on public.cases for update to authenticated using (
 public.has_org_role(organization_id,array['admin','supervisor','specialist']) and public.industry_case_access(organization_id,id)
) with check (
 public.has_org_role(organization_id,array['admin','supervisor','specialist'])
 and (assigned_user_id is null or public.user_is_org_member(organization_id,assigned_user_id))
 and (industry<>'medical' or public.healthcare_privacy_is_verified(organization_id))
);

drop policy if exists tasks_select_member on public.tasks;
create policy tasks_select_member on public.tasks for select to authenticated using (
 public.is_org_member(organization_id) and (case_id is null or public.industry_case_access(organization_id,case_id))
);
drop policy if exists tasks_insert_member on public.tasks;
create policy tasks_insert_member on public.tasks for insert to authenticated with check (
 public.has_org_role(organization_id,array['admin','supervisor','specialist']) and created_by=auth.uid()
 and (assigned_user_id is null or public.user_is_org_member(organization_id,assigned_user_id))
 and (case_id is null or public.industry_case_access(organization_id,case_id))
);
drop policy if exists tasks_update_authorized on public.tasks;
create policy tasks_update_authorized on public.tasks for update to authenticated using (
 public.has_org_role(organization_id,array['admin','supervisor','specialist'])
 and (case_id is null or public.industry_case_access(organization_id,case_id))
) with check (
 public.has_org_role(organization_id,array['admin','supervisor','specialist'])
 and (assigned_user_id is null or public.user_is_org_member(organization_id,assigned_user_id))
 and (case_id is null or public.industry_case_access(organization_id,case_id))
);

drop policy if exists documents_select_member on public.documents;
create policy documents_select_member on public.documents for select to authenticated using (
 public.is_org_member(organization_id) and (industry<>'medical' or public.healthcare_privacy_is_verified(organization_id))
);
drop policy if exists documents_insert_authorized on public.documents;
create policy documents_insert_authorized on public.documents for insert to authenticated with check (
 public.is_org_member(organization_id) and uploaded_by=auth.uid()
 and public.has_org_role(organization_id,array['admin','supervisor','specialist'])
 and (industry<>'medical' or public.healthcare_privacy_is_verified(organization_id))
);
drop policy if exists documents_update_authorized on public.documents;
create policy documents_update_authorized on public.documents for update to authenticated using (
 public.has_org_role(organization_id,array['admin','supervisor','specialist'])
 and (industry<>'medical' or public.healthcare_privacy_is_verified(organization_id))
) with check (
 public.is_org_member(organization_id) and (industry<>'medical' or public.healthcare_privacy_is_verified(organization_id))
);

drop policy if exists document_versions_select_member on public.document_versions;
create policy document_versions_select_member on public.document_versions for select to authenticated using (
 public.is_org_member(organization_id) and exists(
  select 1 from public.documents d where d.organization_id=document_versions.organization_id and d.id=document_versions.document_id
   and (d.industry<>'medical' or public.healthcare_privacy_is_verified(organization_id))
 )
);
drop policy if exists document_versions_insert_authorized on public.document_versions;
create policy document_versions_insert_authorized on public.document_versions for insert to authenticated with check (
 public.is_org_member(organization_id) and uploaded_by=auth.uid()
 and public.has_org_role(organization_id,array['admin','supervisor','specialist'])
 and exists(select 1 from public.documents d where d.organization_id=document_versions.organization_id
   and d.id=document_versions.document_id and (d.industry<>'medical' or public.healthcare_privacy_is_verified(organization_id)))
);

drop policy if exists medical_billing_member_read on public.medical_billing_workflows;
create policy medical_billing_member_read on public.medical_billing_workflows for select to authenticated
using (public.is_org_member(organization_id) and public.healthcare_privacy_is_verified(organization_id));
drop policy if exists medical_billing_staff_write on public.medical_billing_workflows;
create policy medical_billing_staff_write on public.medical_billing_workflows for all to authenticated
using (public.has_org_role(organization_id,array['admin','supervisor','specialist']) and public.healthcare_privacy_is_verified(organization_id))
with check (public.has_org_role(organization_id,array['admin','supervisor','specialist'])
 and updated_by=auth.uid() and public.healthcare_privacy_is_verified(organization_id));

drop policy if exists human_reviews_select_member on public.human_reviews;
create policy human_reviews_select_member on public.human_reviews for select to authenticated using (
 public.is_org_member(organization_id) and (case_id is null or public.industry_case_access(organization_id,case_id))
);
drop policy if exists human_reviews_insert_member on public.human_reviews;
create policy human_reviews_insert_member on public.human_reviews for insert to authenticated with check (
 public.has_org_role(organization_id,array['admin','supervisor','specialist']) and requested_by=auth.uid()
 and (case_id is null or public.industry_case_access(organization_id,case_id))
 and (assigned_reviewer_id is null or public.user_is_org_member(organization_id,assigned_reviewer_id))
);
drop policy if exists human_reviews_update_reviewer on public.human_reviews;
create policy human_reviews_update_reviewer on public.human_reviews for update to authenticated using (
 (public.has_org_role(organization_id,array['admin','supervisor'])
   or (assigned_reviewer_id=auth.uid() and public.has_org_role(organization_id,array['specialist'])))
 and (case_id is null or public.industry_case_access(organization_id,case_id))
) with check (public.is_org_member(organization_id) and reviewed_by=auth.uid()
 and status<>'pending' and (case_id is null or public.industry_case_access(organization_id,case_id))
 and (assigned_reviewer_id is null or public.user_is_org_member(organization_id,assigned_reviewer_id)));

drop policy if exists industry_ai_runs_member_read on public.industry_ai_runs;
create policy industry_ai_runs_member_read on public.industry_ai_runs for select to authenticated using (
 public.is_org_member(organization_id) and public.industry_case_access(organization_id,case_id)
);
drop policy if exists industry_ai_runs_staff_insert on public.industry_ai_runs;
create policy industry_ai_runs_staff_insert on public.industry_ai_runs for insert to authenticated with check (
 public.has_org_role(organization_id,array['admin','supervisor','specialist']) and actor_user_id=auth.uid()
 and public.industry_case_access(organization_id,case_id)
);

drop policy if exists expertos_storage_insert on storage.objects;
create policy expertos_storage_insert on storage.objects for insert to authenticated with check (
 bucket_id='expertos-documents' and public.can_upload_document_storage(name)
);
drop policy if exists expertos_storage_update on storage.objects;
drop policy if exists expertos_storage_delete on storage.objects;

commit;
