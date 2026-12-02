# Google Gmail connection

Gmail can be connected from **EXPERTOS → Integrations → Productivity → Gmail**. An organization admin selects **Connect**, reviews Google's permission screen, and authorizes the mailbox. Google returns to EXPERTOS in a popup; the marketplace refreshes its connection status without signing the user out. The server verifies the Google account and encrypts OAuth credentials before reporting the connection.

## Required server configuration

Set these values in the EXPERTOS server environment:

- `GOOGLE_OAUTH_CLIENT_ID`
- `GOOGLE_OAUTH_CLIENT_SECRET`
- `GOOGLE_OAUTH_PRODUCTION_APPROVED=true` only after Google OAuth/restricted-scope verification and the required security assessment are complete
- `INTEGRATIONS_OAUTH_REDIRECT_URI` to the base callback path `https://<your-app-host>/api/v1/integrations/oauth/callback` (the server adds `/gmail`, `/google-drive`, or `/google-calendar` for each authorization)
- `EXPERTOS_APP_URL` to the application origin used to return the popup result
- `INTEGRATION_OAUTH_STATE_SECRET` (at least 32 characters)
- `INTEGRATION_CREDENTIALS_KEY` (32 random bytes encoded as base64)

Add each exact callback URI you intend to use to the Google Cloud OAuth web client, including scheme, host, path, and any configured port. Configure the Google OAuth consent screen and publish the app as required for your audience. The public app must complete Google OAuth/restricted-scope verification, and server-mediated restricted-scope use requires the independent security assessment. The marketplace correctly remains disabled until the Google app has the required approval. Google Workspace administrators may also need to approve the app.

## Access and data handling

The adapter requests `openid`, `email`, and `https://www.googleapis.com/auth/gmail.metadata`. It reads mailbox profile metadata and message headers (From, Subject, Date) only. It does not fetch email bodies or attachments. The **Preview recent email headers** action is available to the user who authorized the mailbox, returns at most five headers, and does not save email content in EXPERTOS. The current adapter does not run a background Gmail sync or ingest messages into cases.

OAuth tokens remain on the server encrypted with AES-256-GCM. EXPERTOS checks the connection with Google, refreshes tokens server-side, and asks Google to revoke authorization when an admin disconnects. A successful local disconnect is only shown after Google confirms revocation.

## Provider requirements and limitations

Review Google's current [Gmail API scope classifications](https://developers.google.com/workspace/gmail/api/auth/scopes), [OAuth web-server flow](https://developers.google.com/identity/protocols/oauth2/web-server), [Gmail message list](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/list), and [message get](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/get) documentation before production launch. Scope review, verification, security assessment, Workspace policy, quotas, and available Gmail features depend on Google's requirements and the customer account.

Google credentials and documented production approval are external prerequisites. Without them, the marketplace shows **Setup/approval required** and disables Connect; it does not mark Gmail as live. Other listed integrations remain catalog entries until a provider-specific adapter and customer credentials are available.
