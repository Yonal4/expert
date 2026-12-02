begin;

alter table public.industry_ai_runs
  add column if not exists provider_name text not null default 'gemini',
  add column if not exists input_tokens integer not null default 0 check (input_tokens >= 0),
  add column if not exists output_tokens integer not null default 0 check (output_tokens >= 0),
  add column if not exists total_tokens integer not null default 0 check (total_tokens >= 0),
  add column if not exists latency_ms integer check (latency_ms is null or latency_ms >= 0);

comment on column public.industry_ai_runs.provider_name is 'Configured AI provider used for this run.';
comment on column public.industry_ai_runs.total_tokens is 'Provider-reported total tokens; zero when usage metadata was not returned.';
comment on column public.industry_ai_runs.latency_ms is 'End-to-end provider latency in milliseconds.';

commit;
