# Makan (مكان) — Egyptian real estate platform

> Brand: [`docs/BRAND.md`](docs/BRAND.md). Map-first property search for Egypt: sale, rent, and holiday/daily rentals.
> Architecture and plan: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Status

| Phase | State |
|---|---|
| 0. Foundation | ✅ Monorepo, full PostGIS schema (45 tables), migrations, reference data, demo data with production guard |
| 1. Map discovery | ✅ Map home, tabs, chips, filters, clustering, search this area, location search, compound outlines, map/list, listing details |
| 2. Accounts & publishing | ✅ Phone sign-in, owner accounts, add-listing wizard, photos, my listings |
| 3. Moderation & admin | ✅ Review queue with fraud signals, reports, users, areas, notifications, expiry |
| 4. Projects & profiles | ⏳ Area pages and search-engine basics done; developer projects and company profiles next |
| 6. Engagement | ⏳ Favourites, view counting, owner statistics, saved searches with alerts, near me, building signs done; in-app chat and SMS/push next |
| 5, 7 | Planned (see architecture doc) |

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
pnpm --filter @makan/web e2e   # browser walk-throughs: moderation, on-site check, area pages, engagement, near me, brokers
                               # (needs the dev stack running; sign-in allows 10 codes per 10 minutes, so restart
                               # the API between full runs)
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
- **On-site check (required):** a listing can only be sent for review from the property: the phone's GPS (≤100 m accuracy)
  must be within max(50 m, accuracy) of the pin. Moving the pin cancels the check. Owners can start on a computer and
  verify from their phone at the property ("إعلاناتي" → continue). Every live listing shows "متوثقة من المكان".
- **Address (required):** building (or villa/plot) number and street name. The public sees the street only; the review
  team sees both, plus the private unit number.
- **Photos:** re-encoded to WebP with thumbnails; EXIF/GPS metadata is removed. Stored on local disk in `.data/media`
  (S3-compatible storage plugs in behind the same interface).
- **My listings** (`/ar/account/listings`): drafts, in review, live, paused; pause/resume, sold/rented, withdraw, archive.
- `pnpm dev:approve [REF]` still approves pending listings from the command line in development (refuses production).

## Phase 3 — moderation & admin (done)

- **Staff roles:** `moderator` reviews listings and reports; `admin` also manages users and launch areas;
  `super_admin` can act on other staff. The first admin is made from the command line after signing in once:
  `pnpm admin:grant 01xxxxxxxxx admin`.
- **Admin console** (`/ar/admin`): dashboard, review queue, reports, users, areas. Keyboard: `A` approves,
  `J`/`K` move through the queue.
- **Review:** approve, request changes or reject with reasons from a fixed list plus an optional note; the owner
  sees them on the listing and as a notification. Live listings can be taken down the same way. Staff cannot
  review their own listings.
- **Signals** shown on each listing in the queue: phone number or link in the text, contact number used by other
  accounts, photo reused on another listing (perceptual hash), price per m² far from the area median, open
  reports, many listings in a short time, new account, location not verified on site.
- **Reports:** "بلّغ عن الإعلان" on every listing (signed-in users, one open report per listing, 10 an hour).
- **Users:** suspend or ban (signs them out and pauses their listings), give or remove staff roles. Every staff
  action is kept in the audit log.
- **Expiry:** listings expire after 90 days (hourly job in the API; `JOBS=0` turns it off, `pnpm jobs:expire`
  runs it once). Owners renew from "إعلاناتي", which sends the listing back for review.
- **Notifications:** review decisions and expiry appear in "إعلاناتي" with an unread badge on the account menu.
  SMS and push delivery come later.

## Phase 4 — area pages & search engines (in progress)

- **Area pages:** `/ar/for-sale/cairo/new-cairo`, `/ar/for-rent/…`, `/ar/daily-rent/…`, optionally ending in a
  property type (`…/new-cairo/apartment`). Each shows live counts per purpose, median price and price per m²,
  sub-areas, property types, median price by bedrooms and the latest listings, with paging. Only open areas
  (launched, or containing a launched area) have pages; others are 404.
- **Areas index:** `/ar/areas`.
- **Search engines:** `sitemap.xml` (home, areas, every area page per purpose, every live listing, with
  Arabic/English alternates), `robots.txt`, canonical links, and JSON-LD (`BreadcrumbList`, `ItemList`,
  `RealEstateListing`). `NEXT_PUBLIC_SITE_URL` sets the public origin; `robots.txt` blocks everything unless
  `NEXT_PUBLIC_SITE_INDEXABLE=1` (production only).
- API: `GET /v1/areas/page?path=&purpose=&category=` and `GET /v1/sitemap`.

## Phase 6 — engagement (in progress)

- **Favourites:** heart on every card and on the listing page; `/ar/account/favorites` lists them, and says how
  many saved listings are no longer live.
- **Views and contacts:** a listing page counts one view per visitor per day (signed-in user, or a hash of
  IP + browser). Bots and the owner are not counted. Calls/WhatsApp taps record who tapped, except the owner.
  Both feed `listing_stats_daily` (Cairo days).
- **Owner statistics:** "الإحصائيات" in My listings shows views, contacts and saves for the last 30 days, a
  daily views chart, all-time totals, and a comparison with similar listings (shown only when at least five of
  them have history).
- **Saved searches:** "احفظ البحث" on the map saves the current filters (up to 20 per account) with alerts on
  every new match, once a day, or off. `/ar/account/searches` shows how many listings are new since you last
  opened each search.
- **Alerts:** a job every 15 minutes (in the API; `JOBS=0` turns it off; `pnpm jobs:alerts` runs it once)
  sends an in-app notification for newly published matches. It also clears view marks older than two days.
  `/ar/account/notifications` lists all notifications.
- **Near me (حواليّا):** standing in a street, one tap uses the phone's location: the list shows what is
  listed within 500 m (300 m – 2 km), nearest first, with "60 m away" on each card, and the circle on the map.
  Where nothing is listed yet, "نبّهني أول ما ينزل حاجة هنا" saves that circle as a search with instant alerts.
  Filters: `nearLat`, `nearLng`, `nearRadius` (metres) and `sort=nearest`; the page URL carries `near=lat,lng,r`.
  Needs https (or localhost) for the browser to share the location.
- **Building sign:** "ملصق للعمارة" in My listings (published listings) prints an A4/A5 "للإيجار / للبيع" sign
  with a QR code to `/s/REF`, in Arabic with an English line, and never the owner's phone number. The short
  link opens the listing in the phone's language and counts a scan (once a day per person); owners see
  "من الملصق" in their statistics.
- API: `POST /v1/listings/:ref/view` (body `{ "source": "sign" }` for a scan), `/v1/me/favorites…`,
  `/v1/me/saved-searches…`, `GET /v1/me/listings/:id/stats`.

## Keeping brokers out (owners-only launch)

Already in place from earlier phases: at most 3 live listings per account, the on-site check, an owner
declaration on every submission, phone numbers or links in the text flagged, the same photo on another
account's listing flagged, the same contact number on several accounts flagged, and "broker" as a report reason.

- **Contact number = account number.** Listings show the number the owner signed in with (confirmed by SMS);
  another number (an office, a broker) is refused (`contact_must_be_account_phone`). WhatsApp is on or off for
  that same number.
- **Ask the people who called.** After revealing the number or opening WhatsApp, signed-in visitors are asked
  who answered: the owner, a broker (or someone asking for commission), or nobody. Only people who really
  contacted can answer, once per listing (they can change it); the owner is never told who answered.
  - "Broker" also files a broker report. When **3** different people say "broker", a live listing goes back to
    review and the owner is told why.
  - When **2** or more confirm the owner and nobody said "broker", the listing shows "N people who contacted
    confirmed it is the owner".
- **New signals in the review queue:** what callers said, broker wording in the text ("لدينا", "عمولة",
  "مكتب", "وحدات أخرى" — while "بدون عمولة / ممنوع السماسرة" is ignored), other publishing accounts on the
  same device (same address and same browser; the address alone is not used because mobile networks share
  addresses), and accounts marked as brokers.
- **Mark as broker** (moderators and admins, in Admin → Users): the account's live and pending listings are
  archived, its broker reports are closed, and it cannot publish (`brokers_not_open_yet`) or switch itself
  back to owner until broker packages open. It can still browse. Can be undone.
- API: `GET`/`PUT /v1/me/contact-feedback/:ref`, `POST /v1/admin/users/:id/broker`; listing details carry
  `confirmedOwnerBy`.
