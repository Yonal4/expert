# Google Gmail, Drive & Calendar Integrations

Gmail, Google Drive, and Google Calendar can be connected from **EXPERTOS → Integrations → Productivity**. An organization administrator selects **Connect**, reviews Google's consent screen, and authorizes read-only metadata access. Google redirects back to EXPERTOS in a popup window; the server validates the signed HMAC state + single-use nonce, verifies the Google account email, encrypts OAuth access and refresh tokens with AES-256-GCM, and updates the organization's connection status.

## Required server environment variables

Set these values in AI Studio Secrets (or `.env` locally / your hosting secret manager in production):

- `GOOGLE_OAUTH_CLIENT_ID` — Web application OAuth 2.0 Client ID from Google Cloud Console
- `GOOGLE_OAUTH_CLIENT_SECRET` — Web application OAuth 2.0 Client Secret from Google Cloud Console
- `GOOGLE_OAUTH_PRODUCTION_APPROVED=false` — **Keep `false`** in AI Studio Preview and local testing (and keep `false` in production until Google restricted-scope verification and independent security assessment are complete)
- `INTEGRATION_OAUTH_STATE_SECRET` — At least 32 characters (`openssl rand -hex 32`)
- `INTEGRATION_CREDENTIALS_KEY` — Exactly 32 random bytes base64-encoded (`openssl rand -base64 32`)
- `INTEGRATIONS_OAUTH_REDIRECT_URI` & `EXPERTOS_APP_URL` — Leave unset in Google AI Studio Preview (EXPERTOS automatically resolves them from `APP_URL`, overriding stale `localhost` values), or set explicitly to `https://<your-host>/api/v1/integrations/oauth/callback` and `https://<your-host>` for standalone deployments

> **Environment safety gate:** When `NODE_ENV !== 'production'`, EXPERTOS permits real Google OAuth testing with `GOOGLE_OAUTH_PRODUCTION_APPROVED=false` **only** when running inside an authenticated Google AI Studio Preview (`https://ais-dev-*.run.app` / `https://ais-pre-*.run.app` matching `APP_URL`) or on local `localhost` / `127.0.0.1`. In `NODE_ENV=production` or on any custom public domain, Google OAuth remains strictly blocked unless `GOOGLE_OAUTH_PRODUCTION_APPROVED=true`.

## Google Cloud Console OAuth setup (Google AI Studio Preview)

1. Open [Google Cloud Console → APIs & Services](https://console.cloud.google.com/apis/dashboard) and select your project.
2. Under **APIs & Services → Library**, enable:
   - **Gmail API**
   - **Google Drive API**
   - **Google Calendar API**
3. Under **APIs & Services → OAuth consent screen**:
   - Keep Publishing status in **Testing** mode.
   - Add your Google account under **Test users**.
4. Under **APIs & Services → Credentials → OAuth client ID (Web application)**:
   - **Authorized JavaScript origins:**
     - `https://ais-dev-zrqfk2tzii5tt5dnmgfvzj-1001128377323.asia-east1.run.app` (and `https://ais-pre-zrqfk2tzii5tt5dnmgfvzj-1001128377323.asia-east1.run.app` if testing a shared snapshot)
   - **Authorized redirect URIs** (add the exact callback URLs shown in each card's *Setup requirements & permissions* panel):
     - `https://ais-dev-zrqfk2tzii5tt5dnmgfvzj-1001128377323.asia-east1.run.app/api/v1/integrations/oauth/callback/gmail`
     - `https://ais-dev-zrqfk2tzii5tt5dnmgfvzj-1001128377323.asia-east1.run.app/api/v1/integrations/oauth/callback/google-drive`
     - `https://ais-dev-zrqfk2tzii5tt5dnmgfvzj-1001128377323.asia-east1.run.app/api/v1/integrations/oauth/callback/google-calendar`

## AI Studio Preview runtime behavior & hosting limitations

- **How Preview OAuth works:** Google OAuth redirects the user's browser popup (not a server-to-server call) back to the Preview backend URL (`APP_URL`). Because the user is signed into Google AI Studio in the same browser session, AI Studio's auth bridge passes the callback through to Express (`/api/v1/integrations/oauth/callback/:providerId`), which validates the signed state, exchanges the code server-side, encrypts tokens with AES-256-GCM, and notifies the Preview iframe via `postMessage` (or popup-close reload).
- **Minimum hosting required for external customers / production:** The `ais-dev-*.run.app` Preview container requires an authenticated AI Studio user session on its proxy (`applet-auth-bridge`), can sleep/reset, and persists prototype data locally in JSON (`data/expertos-db.json`). For external customer tenants, multi-user access, durable encrypted credentials, and server-to-server webhooks, deploy to **Cloud Run** (public HTTPS service URL) + managed **PostgreSQL / Supabase** + **Secret Manager**, and complete Google OAuth verification before setting `GOOGLE_OAUTH_PRODUCTION_APPROVED=true`.

## Access and data handling

- **Gmail:** `openid`, `email`, `https://www.googleapis.com/auth/gmail.metadata` (headers only: `From`, `Subject`, `Date`; no email bodies or attachments).
- **Google Drive:** `openid`, `email`, `https://www.googleapis.com/auth/drive.metadata.readonly` (file metadata only; never downloads file contents).
- **Google Calendar:** `openid`, `email`, `https://www.googleapis.com/auth/calendar.events.readonly` (upcoming primary calendar event metadata only).
- OAuth tokens remain strictly server-side, encrypted at rest with AES-256-GCM (`INTEGRATION_CREDENTIALS_KEY`), refreshed server-side, and isolated by `orgId` and authorizing user.
