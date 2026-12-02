# EXPERTOS Integration Center

## Customer navigation

After signing in and selecting or creating an organization, customers can open **Integrations** from the top of the sidebar, the workspace overview shortcut, or **Settings → Connected applications**. Connections are organization-scoped and can be authorized or disconnected by an organization administrator.

The catalog includes Gmail, Google Drive, Google Calendar, Shopify, Slack, Microsoft Outlook, Dropbox, accounting providers, shipping/logistics providers, and other enterprise systems. Cards report exact adapter readiness. A provider without an installed and configured adapter is shown as unavailable and cannot be marked connected.

## Live adapter status

The implemented provider adapters are Gmail, Google Drive, and Google Calendar. They use server-side Google OAuth, verify the authorized account, and can preview up to five Gmail headers, Drive file metadata, or upcoming Calendar event metadata. They do not fetch message bodies, download Drive file contents, or persist those previews. Drive uses the restricted `drive.metadata.readonly` scope; Drive OAuth verification and an independent security assessment may be required. Calendar uses `calendar.events.readonly` and may require OAuth app verification. Users should understand that disconnecting one Google service revokes the shared Google grant, so EXPERTOS clears that same Google account's other Google service connections too. Access is not considered live until the Google OAuth application is configured, required verification is complete, and a real customer authorization succeeds.

Google Drive, Google Calendar, Shopify, Slack, Microsoft Outlook, Dropbox, accounting, and logistics are catalog-only at this phase. They have no provider adapter registered, so the UI deliberately disables Connect for those cards. Do not describe those cards as connected or operational.

## Platform setup for Gmail

An EXPERTOS operator configures the Google OAuth client once in the hosting provider's server-side secret manager. Customers do not add client secrets to source code or browser settings. EXPERTOS keeps the marketplace Connect actions disabled until OAuth credentials are configured and the operator sets `GOOGLE_OAUTH_PRODUCTION_APPROVED=true` after required Google verification/security assessment is complete. Required values and callback setup are in [Gmail connection setup](./GMAIL.md). Never expose provider client secrets or access/refresh tokens as `VITE_*` variables.

Google classifies `gmail.metadata` as a restricted scope. Follow Google's current [Gmail scope requirements](https://developers.google.com/workspace/gmail/api/auth/scopes) and [OAuth web-server flow](https://developers.google.com/identity/protocols/oauth2/web-server), including consent-screen verification and any required security assessment.

## Why integrations were hard to find

The Integrations marketplace component and tab were already in the source, but workspace navigation only rendered after sign-in and organization setup. The Integrations item was near the end of a long sidebar, there was no overview or Settings shortcut, and the page showed mostly generic plug icons. Also, only Gmail had an adapter, and the Connect path returned a server configuration error when Google credentials were absent. The recent Integration Center work promotes navigation, adds overview and Settings links, improves provider identity/status/management UI, and makes provider readiness visible. It does not make catalog-only providers operational.
