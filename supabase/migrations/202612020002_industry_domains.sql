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

commit;
