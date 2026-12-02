# Repository guidance

## Project

EXPERTOS is a React and TypeScript application with a Node.js and Express API. The current code is an early AI Studio generated application. Preserve the existing product screens and four industry domains while moving production capabilities into reviewed, incremental changes.

## Working rules

- Read the relevant route, service, shared types, and UI before changing a feature.
- Keep browser code free of provider keys, storage credentials, and other secrets.
- Validate every request at the server boundary. Keep authorization checks on the server.
- Derive tenant scope from the authenticated user's membership and verify it for every record access.
- Treat uploaded files, extracted text, and model output as untrusted.
- Keep deterministic rules in code; use AI for assistance, with evidence and human review for consequential decisions.
- Do not claim that a provider, control, or compliance requirement is operational unless it is implemented and verified.
- Keep synthetic fixtures out of customer data paths.
- Add focused automated tests for behavior changes and document external credentials and setup.

## Current baseline

The API currently uses Express and JSON-file persistence. The target platform described in the product brief calls for Fastify, PostgreSQL/Prisma, Supabase Auth and Storage, Redis/BullMQ, and Cloud Run. Treat adoption of those technologies as planned work, not existing behavior. See [ARCHITECTURE.md](ARCHITECTURE.md) and [SECURITY.md](SECURITY.md).
