begin;
-- Shopify issues one current expiring offline-token chain per app/store. Prevent two
-- EXPERTOS organizations from retiring each other's refresh token for the same store.
create unique index if not exists integration_shopify_active_store_unique
 on public.integration_connections(lower(external_account_ref))
 where provider_id='shopify' and status in ('connected','degraded','reauthorization_required');

alter table public.integration_connections
 add constraint integration_shopify_store_domain_check
 check(provider_id<>'shopify' or external_account_ref is null or lower(external_account_ref) ~ '^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.myshopify\.com$');
commit;
