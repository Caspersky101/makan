# Makan (مكان) — Egyptian real estate platform

> Brand: [`docs/BRAND.md`](docs/BRAND.md). Map-first property search for Egypt: sale, rent, and holiday/daily rentals.
> Architecture and plan: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Status

| Phase | State |
|---|---|
| 0. Foundation | ✅ Monorepo, full PostGIS schema (45 tables), migrations, reference data, demo data with production guard |
| 1. Map discovery | ✅ Map home, tabs, chips, filters, clustering, search this area, location search, compound outlines, map/list, listing details |
| 2. Accounts & publishing | ⏳ Next |
| 3–7 | Planned (see architecture doc) |

## Layout

```
apps/api            Fastify REST API (/v1), OpenAPI at /docs
apps/web            Next.js public site (Arabic RTL default, English)
packages/shared     Enums, filters, formatting, API types (web, api, future mobile)
packages/db         Drizzle schema + SQL migrations (PostgreSQL 16 + PostGIS)
packages/reference-data  REAL data: governorates, cities, districts, categories, amenities
packages/demo-data  SAMPLE data — development/staging only, never production
infra/              docker-compose for Postgres+PostGIS, Redis, MinIO
```

## Run locally

Requirements: Node 22+, pnpm 10, Docker (or a local PostgreSQL 16 with PostGIS 3).

```bash
pnpm install
cp .env.example .env
docker compose -f infra/docker-compose.yml up -d   # Postgres+PostGIS, Redis, MinIO
pnpm db:setup:dev      # migrate → mark DB "development" → reference data → demo listings
pnpm dev               # API on :4000, web on :3000
```

Open http://localhost:3000 (redirects to `/ar`). API docs: http://localhost:4000/docs.

**Google Maps:** without `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` the map runs in Google's development
mode (watermark, darker tiles). Add a browser key restricted to your domains and a Map ID
(`NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID`) for a normal map.

## Launch areas

Only launched areas are public (map, list, details, contact). Initially: New Cairo, Sheikh Zayed,
Maadi, Heliopolis, Nasr City, Zamalek — set once by the reference seed, then managed through
`locations.launched` (admin screen in phase 3). Search shows other areas as "coming soon".

## Data rules

- **Reference data** (`pnpm db:seed:reference`) is real and idempotent; it runs in every environment.
- **Demo data** (`pnpm db:seed:demo`) refuses to run unless the database is marked
  `development`, `staging` or `test` (`pnpm db:set-env <env>`). An unmarked database counts as
  production, and a production marker cannot be changed by script. Every demo row has
  `is_demo = true`; `pnpm db:purge:demo` removes them all. Demo compounds have invented names.
- Demo contact numbers use the unassigned `+2013…` prefix.

## Location privacy

Listings store a private `location` (the exact pin) and a public `display_location`. For
"approximate" listings the public point is a one-time random offset of 250–600 m, stored once.
No public endpoint selects `location`; `apps/api/test/api.test.ts` checks this.

## Tests

```bash
pnpm typecheck
pnpm test        # unit tests + API integration tests (uses TEST_DATABASE_URL, seeded automatically)
```

## Schema changes

Edit `packages/db/src/schema/*`, then `pnpm db:generate` (also fixes drizzle-kit's quoting of
PostGIS types) and `pnpm db:migrate`.

## Phase 2 — accounts & publishing (done)

- **Sign-in:** phone number + 6-digit SMS code (no passwords). In development the code is shown on screen
  (`AUTH_DEV_OTP=1`); production needs `AUTH_JWT_SECRET`, `AUTH_OTP_PEPPER` and an SMS provider.
- **Account types:** owner, broker, real-estate company, developer (companies get an organization, pending verification).
- **"حط وحدتك" wizard** (`/ar/add`): type → exact building pin (map moves under a fixed pin, launch areas only)
  → details → price & payment → photos → review & submit for review.
- **Location policy:** the public pin is always the exact building. The unit number is never public; the floor can be hidden.
- **"متوثقة من المكان":** granted when the phone's GPS (≤100 m accuracy) is within max(50 m, accuracy) of the pin.
- **Photos:** re-encoded to WebP with thumbnails; EXIF/GPS metadata is removed. Stored on local disk in `.data/media`
  (S3-compatible storage plugs in behind the same interface).
- **My listings** (`/ar/account/listings`): drafts, in review, live, paused; pause/resume, sold/rented, withdraw, archive.
- Until the moderation dashboard (phase 3): `pnpm dev:approve [REF]` approves pending listings (refuses production).
