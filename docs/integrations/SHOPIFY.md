# Shopify connection setup

## What the connector does

Shopify appears in the EXPERTOS Integrations Center as a real OAuth connection, not an API-key form. An organization administrator enters the canonical store URL (for example, `acme.myshopify.com`), reviews the requested read-only scopes, and is sent to Shopify to approve them.

After a successful callback, EXPERTOS verifies Shopify's signed callback query, verifies the selected store by calling Shopify's Admin GraphQL API, and stores expiring offline access/refresh tokens encrypted with the server credential key. Tokens are never returned to the browser.

The connector's **Preview store data** operation fetches up to 10 store fields, products, recent orders and inventory items. When an administrator explicitly selects **read_customers**, it also fetches customer IDs, created dates and state only; names, email, phone and address are not requested or stored. Previews are not persisted in EXPERTOS. Orders use Shopify's normal recent-order window; access to orders older than 60 days requires Shopify approval for `read_all_orders`, which this connector does not request.

Shopify app uninstall is the provider-side action that revokes the offline token. EXPERTOS's Disconnect removes encrypted credentials and marks the connection locally disconnected, but Shopify has no general API endpoint for an installed app to revoke its own offline token. The merchant must uninstall EXPERTOS from the Shopify store admin. A signed `app/uninstalled` webhook confirms this and changes the connection to revoked. EXPERTOS never reports local credential deletion as remote token revocation.

## Shopify Partner / Dev Dashboard

1. Create a Shopify app in the Dev Dashboard/Partner Dashboard. For customer-owned stores, configure the distribution model appropriate for your rollout (custom distribution for selected stores or public distribution for broad merchant self-install). Complete Shopify app review and protected customer-data approval before asking stores for customer access.
2. Configure the app's application URL as the deployed EXPERTOS origin and enable OAuth authorization-code installation.
3. Add this exact allowed redirection URL, replacing the host with the public HTTPS EXPERTOS API host:

   `https://<EXPERTOS_API_HOST>/api/v1/integrations/oauth/callback/shopify`

   It must exactly match the callback EXPERTOS builds from `INTEGRATIONS_OAUTH_REDIRECT_URI`.
4. Set the API access scopes in the app version to:
   - Required read-only: `read_products`, `read_orders`, `read_inventory`, `read_locations`.
   - Optional: `read_customers` (only requested when an organization administrator checks the customer-record option).
5. If the business needs orders older than Shopify's default 60-day window, request Shopify approval for `read_all_orders` and implement an explicit approval-controlled scope change before enabling it. It is intentionally not requested by this connector.
6. Add the `app/uninstalled` webhook topic with this HTTPS delivery URL:

   `https://<EXPERTOS_API_HOST>/api/v1/integrations/shopify/webhooks/app-uninstalled`

7. For public/App Store distribution, register the mandatory privacy topics `customers/data_request`, `customers/redact`, and `shop/redact` at this URL:

   `https://<EXPERTOS_API_HOST>/api/v1/integrations/shopify/webhooks/privacy`

   These handlers verify Shopify HMAC and delivery IDs. Customer previews are not persisted; `customers/redact` removes matching normalized customer records if any exist, and `shop/redact` erases organization-scoped Shopify records and credentials.

   Use the app's webhook signing secret (the client secret). The endpoint verifies `X-Shopify-Hmac-Sha256`, delivery ID, and shop domain, then removes credentials for matching organization connections. Preserve the raw request body in the server's JSON middleware for HMAC verification.
8. Confirm all four webhook subscriptions are active and test signed delivery with a development store before public rollout.

## EXPERTOS server secrets

Set these in the hosting provider's server-side secret manager. Do not use `VITE_*` names and do not expose them in the browser.

- `SHOPIFY_CLIENT_ID`: Shopify app client ID.
- `SHOPIFY_CLIENT_SECRET`: Shopify app client secret and OAuth/webhook HMAC key.
- `SHOPIFY_API_VERSION`: stable Admin GraphQL API version. Default is `2026-10`; use a currently supported stable version and upgrade on Shopify's release cadence.
- `INTEGRATIONS_OAUTH_REDIRECT_URI`: callback base, e.g. `https://<EXPERTOS_API_HOST>/api/v1/integrations/oauth/callback`. The server adds `/shopify`.
- `EXPERTOS_APP_URL`: browser app origin used by the secure OAuth popup.
- `INTEGRATION_OAUTH_STATE_SECRET`: random secret of at least 32 characters.
- `INTEGRATION_CREDENTIALS_KEY`: base64 encoding of exactly 32 random bytes (AES-256-GCM key).
- Existing Supabase server settings: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`.

Do not copy real credentials into source control. Rotate any secret that has been exposed.

## Tenant boundaries, status, disconnect

Connections and encrypted credentials are keyed to the EXPERTOS organization. Only an organization administrator can connect or disconnect. Resource preview requires both active organization membership and the same EXPERTOS user who authorized the store. A global active-store uniqueness constraint prevents two organizations from authorizing the same Shopify store under the same Shopify app; Shopify permits only one current expiring offline token per app/store, so a second authorization would otherwise retire the first tenant's refresh token.

An API `401` or scope denial is surfaced as an authorization/permission error; administrators must review scopes and reconnect. Customer access requires both `read_customers` in the app configuration and explicit merchant consent, plus Shopify protected customer-data access where Shopify requires it.

## Current limitations

- Shopify's GraphQL Admin API operations are read-only previews; product/order/inventory data is not imported into EXPERTOS case records.
- No write operations, order changes, fulfillment, refunds, payment actions, or customer mutations are implemented.
- Background synchronization, Shopify data webhooks, and retry queues are not enabled.
- Disconnect removes EXPERTOS's local encrypted credentials; store-side revocation requires merchant uninstall and webhook confirmation.
- This repository change does not create the Shopify app, complete Shopify review, configure live secrets, deploy the webhook URL, or prove a live merchant authorization. Those require operator/provider access.

## Official Shopify references

- [Standalone app authorization-code flow](https://shopify.dev/docs/apps/build/authentication-authorization/authenticate-standalone-app)
- [Shopify access tokens and expiring offline token refresh](https://shopify.dev/docs/apps/build/authentication-authorization/access-tokens)
- [Admin API access scopes and protected data](https://shopify.dev/docs/api/usage/access-scopes)
- [GraphQL Admin API reference](https://shopify.dev/docs/api/admin-graphql/latest)
- [Shopify API versioning](https://shopify.dev/docs/api/usage/versioning)
- [Webhook HMAC verification and delivery IDs](https://shopify.dev/docs/apps/build/webhooks/verify-deliveries)
- [Shopify webhook topics](https://shopify.dev/docs/api/webhooks/latest)
