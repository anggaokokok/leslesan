# Les Lesan

Platform kursus olahraga & musik (multi-tenant SaaS): program/kelas, murid,
sesi latihan, penilaian, dan kenaikan level berbasis policy.

**Repo:** https://github.com/anggaokokok/leslesan

## Stack

| Layer      | Tech                                   |
| ---------- | -------------------------------------- |
| Framework  | Next.js 15 (App Router, Server Actions) |
| UI         | React 19, Tailwind CSS                 |
| Database   | PostgreSQL + Prisma ORM                |
| Auth       | Signed HMAC cookie session (`AUTH_SECRET`) |
| Validation | Zod (write-action schemas)             |
| Tests      | Vitest (+ Testcontainers-free Postgres) |

## Environment variables

Copy `.env.example` to `.env` and fill in:

| Variable         | Required | Purpose                                              |
| ---------------- | -------- | ---------------------------------------------------- |
| `DATABASE_URL`   | yes      | PostgreSQL connection string for Prisma              |
| `AUTH_SECRET`    | yes      | HMAC secret for the session cookie (min 16 chars)    |
| `SEED_PASSWORD`  | dev only | Password for `npm run seed:auth` (or first CLI arg)  |
| `NODE_ENV`       | set by Next | `production` blocks seeding (guard in seed script) |

Generate a secret with `openssl rand -base64 48`.

## Setup

```bash
npm ci
npx prisma generate
npm run db:migrate        # local: creates/updates schema (dev)
# production / CI:
npm run db:migrate:deploy
```

### Seed (DEV only)

```bash
SEED_PASSWORD=your-dev-password npm run seed:auth
```

Creates a demo tenant + `owner@les.test` + `admin@les.test`.

> **Never seed in production.** The script throws when `NODE_ENV=production`.
> Do not seed smoke/test accounts against a production database.

## Develop / run

```bash
npm run dev               # http://localhost:3000

npm run build && npm start   # production build + serve
```

## Verify

```bash
npx tsc --noEmit          # typecheck
npm test                  # Vitest (needs DATABASE_URL pointing at a migrated DB)
npm run build             # production build
npm run e2e               # Playwright E2E
```

E2E membutuhkan Postgres yang sudah ter-migrasi dan Playwright Chromium
(`npx playwright install --with-deps chromium`).

## Health

`GET /api/health` → `{ "status": "ok" }` when the database answers
`SELECT 1` within 2s; otherwise `503 { "status": "error" }` with no
internal details. The route is public (no session cookie required).

## Notes

- **Login rate limit** is an in-memory sliding window (5 attempts/minute/email)
  and is **single-instance only** — it does not span multiple replicas. A shared
  store (e.g. Redis) is intentionally out of scope for now.
- **Seed guard:** `scripts/seed-auth.ts` refuses to run when `NODE_ENV=production`.
- CI memiliki dua job di `.github/workflows/ci.yml`: `ci`
  (typecheck → lint → test → build, dengan service Postgres 16) dan `e2e`
  (build + Playwright, Postgres terpisah). Laporan Playwright diunggah dari
  `output/playwright/` saat job `e2e` gagal.
