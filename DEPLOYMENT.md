# Deployment

## Current state

The repository has a Vite frontend and Express server. `package.json` defines development, build, preview, and TypeScript check scripts. The server serves Vite middleware outside production and `dist/` in production. This does not yet establish a complete Cloud Run deployment.

## Target deployment

- Build a single container for the modular monolith and deploy to Google Cloud Run.
- Use managed PostgreSQL, Redis, and private Supabase Storage/Auth integrations.
- Inject secrets through a managed secret service and service identity; never bake secrets into images or frontend variables.
- Configure separate development, staging, and production projects with least-privilege identities.
- Add startup, liveness, and readiness checks; readiness must reflect required dependencies.
- Set request timeouts, concurrency, memory, and scaling limits based on load tests.
- Run Prisma migrations as a controlled release step with backup and rollback planning.
- Keep worker deployment separately scalable while sharing module contracts.
- Configure structured logs, metrics, traces, error alerts, cost controls, backup/restore, and retention.

## Required credentials and infrastructure

Production requires a Google Cloud project/service identity, database and Redis endpoints, Supabase project URL and server-side credentials, Gemini API key, and configured storage buckets. Provision them outside the repository. The exact environment variable contract must be validated and documented before deployment.

Do not deploy or accept customer data until the security and privacy gates in [SECURITY.md](SECURITY.md) are reviewed.
