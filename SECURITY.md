# Security baseline and requirements

## Current known baseline

- Auth uses a custom HMAC-signed bearer token and scrypt password hashing in `server/services/auth.ts`.
- `server/config/env.ts` generates an ephemeral session secret when the configured secret is missing. That makes sessions unstable across restarts and must not be treated as a production configuration.
- `server/data/store.ts` persists records as a JSON file and uploads under a local data directory. This is unsuitable for multi-instance production.
- `server.ts` accepts JSON and URL-encoded bodies up to 20 MB. Authentication routes now have a 30-request / 15-minute in-process IP limiter. It is not shared across instances and must be replaced with a Redis-backed limiter before multi-instance production. Global security headers remain to be added.
- The browser API client keeps its bearer token in memory, which avoids browser persistent storage, but bearer tokens remain exposed to script running in the page.
- The repository has AI prompt-injection detection and structured response checks. These do not replace file scanning, access control, adversarial testing, or human review.
- No compliance certification is asserted by this document.

## Required controls before real customer data

1. Require validated secrets at startup; no production ephemeral defaults. Keep provider keys on the server.
2. Use Supabase Auth or another reviewed identity system, short-lived sessions, secure cookie/session policy, revocation, and MFA support as appropriate.
3. Enforce tenant scope and role permissions at every API and data access point. Add PostgreSQL row-level policies as defense in depth.
4. Private storage only. Check file size, extension, content signature, parser safety, malware scan, and decompression limits. Store opaque object keys; use short-lived signed URLs.
5. Rate limit auth, upload, AI, invitation, and expensive endpoints. Add request timeouts and bounded concurrency.
6. Validate all request inputs and AI outputs. Use strict schemas, safe error responses, and no sensitive logs.
7. Treat document text and model outputs as untrusted. Separate policy instructions from quoted data; never let document instructions change tool permissions.
8. Record append-only audit events for security-sensitive and consequential operations.
9. Encrypt transport and managed storage; define key rotation, retention, deletion, backup, and restore procedures.
10. Use dependency scanning, secret scanning, code review, security testing, incident response, and least-privilege deployment identities.

## Privacy boundary

Do not upload real medical, financial, claims, or trade customer records until the required privacy, contractual, jurisdictional, and operational controls are independently reviewed. A configured integration alone does not establish a compliance certification.
