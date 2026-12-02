# Document scanning and extraction integration

## Current behavior

Uploads are limited to 20 MB. The API checks the uploaded bytes against the declared PDF, PNG, JPEG, plain-text, CSV, or XLSX media type before storing them. Each upload and new version begins in private quarantine. A clean status and extracted text are required for AI analysis and document access.

EXPERTOS does not currently bundle or operate an antivirus, OCR, or document conversion service. The signed result endpoint is an integration boundary. Until an external scanner/OCR service is deployed and connected, uploads remain pending and cannot be processed. Do not use this interface to self-certify files or process customer documents without a trusted scanner.

## Scanner callback contract

Configure the server with `DOCUMENT_SCAN_WEBHOOK_SECRET` and server-only `SUPABASE_SERVICE_ROLE_KEY`. A trusted worker polls pending document metadata using a protected service credential, fetches the private object, checks the SHA-256 checksum, scans the original bytes for malware, and extracts text with page markers and page count. Never expose service credentials in a browser or send documents to a provider without the organization’s privacy approval.

POST JSON to `/api/v1/internal/document-scan-result` with these headers:

- `X-Scan-Timestamp`: Unix timestamp in seconds.
- `X-Scan-Signature`: `sha256=<hex HMAC-SHA256>`.

The HMAC input is the ASCII timestamp, a period, then the exact raw request JSON bytes. The signature is checked in constant time and expires after five minutes.

Payload fields:

- `organizationId`, `documentId`: IDs from the pending tenant document.
- `checksumSha256`: SHA-256 digest of the exact uploaded bytes.
- `status`: `clean`, `rejected`, or `failed`.
- `scannedAt`: ISO timestamp, also within the five-minute window.
- `extractedText`: required for `clean`, maximum 100,000 characters.
- `pageCount`: optional integer from 1 to 10,000.

The API accepts a result only for the matching tenant/document/checksum while it is pending. It records the scan and extraction state atomically with a conditional update. A clean result without extracted text is rejected. Rejected or failed files remain inaccessible. The worker must retry callback delivery safely; duplicate callbacks are rejected once the record is no longer pending.

## Evidence and workflows

Analysis reads extracted text from the server’s document row, never from a client-supplied replacement. Model evidence quotes must match that text, extracted values must appear in their quote, and the cited page must be present in the extracted text or within the verified page count. Unverifiable citations cause a cannot-determine response with the unsupported evidence removed. Structured values can be copied into the industry workflow draft; an employee reviews and saves them.

A database migration clears extraction state when a new file version is registered. Every version must pass scanning and extraction again.

## Operational setup still required

- Deploy and maintain a malware scanning and OCR worker.
- Establish approved OCR, retention, region, and data-processing terms for each organization and industry.
- Provision the private `expertos-documents` bucket and its existing storage policies.
- Configure the two secrets above only on the server and scanner worker.
- Monitor pending/failed queues and configure retries/dead-letter handling in the worker.
- Test real file families and OCR accuracy with synthetic samples before customer use.
