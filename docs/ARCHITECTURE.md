# Makan: Egyptian Real Estate Platform, Architecture & Plan

> "Makan" (مكان) is a working codename. The final brand name, logo and colours are still to be decided.
> Status: **approved** (separate API service, "Makan" codename, separate admin app).
> Phases 0 and 1 are built. Notes on what differs from the plan so far:
> - The map cache is in-memory behind a `Cache` interface; the Redis version comes in phase 2 with the worker.
> - `apps/admin` and `apps/worker` are not scaffolded yet (phases 2–3). The approximate-location offset is a
>   shared helper (`packages/db/src/maintenance.ts`) the worker will reuse.
> - Reference location centres are approximate; official boundaries come from the HDX import (phase 3).

---

## 0. Key decisions at a glance

| Decision | Choice | Why |
|---|---|---|
| Web framework | **Next.js (App Router) + TypeScript** | As you asked. Server rendering gives search engines readable listing and location pages. |
| Backend API | **Separate API service (Fastify + TypeScript), versioned REST `/v1` with OpenAPI** | **One change from "Next.js only".** The Android and iOS apps need a stable, versioned API that does not depend on the website. Next.js is the web client and calls the same API the mobile apps will. |
| Database | **PostgreSQL 16 + PostGIS** | PostGIS handles map viewport queries, clustering, compound boundaries, point-in-polygon tests and the approximate-location offset. |
| ORM / migrations | **Drizzle ORM** + SQL migrations | Its geometry types and raw SQL support suit PostGIS. Prisma has no native geometry support. |
| Cache / jobs | **Redis + BullMQ** | Image processing, listing expiry, notifications, rate limiting and map-query caching. |
| Media | **S3-compatible storage** (Cloudflare R2 or AWS S3) with direct uploads via signed URLs and resized copies made by a background worker | Phones upload photos straight to storage, never through the API servers. |
| Auth | **Phone number + OTP** (SMS and WhatsApp), with email as optional. Short-lived JWT access tokens plus rotating refresh tokens | Phone login is the norm in Egypt, and tokens work for both web and mobile. |
| Maps | **Google Maps JavaScript API** (Advanced Markers, Places API (New), boundary styling), and later the native Android/iOS Maps SDKs | As you asked. |
| Payments (later phase) | **Paymob** and/or **Fawry** | The main Egyptian payment gateways (cards, wallets, Fawry cash). |
| Repository layout | **Monorepo (pnpm + Turborepo)** | The validation rules, types and constants are shared by the web app, admin, API and future mobile apps. |
| Mobile (later phase) | **React Native (Expo)** reusing `packages/shared` | Same language and validation code. Native map SDK loads are free (see §5). |

---

## 1. System architecture

```
                         ┌────────────────────────────┐
   Browsers ───────────▶ │  apps/web  (Next.js, SSR)  │──┐
                         └────────────────────────────┘  │
                         ┌────────────────────────────┐  │      HTTPS /v1 (OpenAPI)
   Admins  ────────────▶ │  apps/admin (Next.js)      │──┼──────────────────────────┐
                         └────────────────────────────┘  │                          ▼
   Android / iOS ────────────────────────────────────────┘          ┌──────────────────────────┐
   (phase 7, Expo)                                                   │  apps/api  (Fastify)     │
                                                                     │  auth · listings · map   │
                                                                     │  locations · media · admin│
                                                                     │  moderation · payments    │
                                                                     └───┬─────────┬─────────┬───┘
                                                                         │         │         │
                                                           ┌─────────────▼┐  ┌─────▼────┐  ┌─▼──────────────┐
                                                           │ PostgreSQL   │  │  Redis   │  │ Object storage │
                                                           │ + PostGIS    │  │ (cache,  │  │ (R2 / S3)      │
                                                           └──────────────┘  │  queues) │  └────────────────┘
                                                                             └────┬─────┘
                                                                       ┌──────────▼─────────┐
                                                                       │ apps/worker        │
                                                                       │ images, expiry,    │
                                                                       │ alerts, push, SMS  │
                                                                       └────────────────────┘
External: Google Maps Platform · SMS/WhatsApp OTP provider · Paymob/Fawry · FCM/APNs push
```

### Monorepo layout
```
makan/
  apps/
    web/        Next.js public site (Arabic RTL by default, English second)
    admin/      Next.js admin dashboard (separate app, separate domain, role-guarded)
    api/        Fastify REST API, /v1, OpenAPI spec generated from Zod schemas
    worker/     BullMQ job processors
  packages/
    shared/     Zod schemas, enums, types, price/area formatting (used by web, admin, api and mobile)
    db/         Drizzle schema, migrations, query helpers (PostGIS)
    reference-data/  Governorates, cities, districts, categories, amenities (REAL data, shipped to prod)
    demo-data/  Sample listings, sample users, sample compounds (NEVER shipped to prod, see §1.4)
    ui/         Shared React components and design tokens
    config/     tsconfig, eslint, prettier
  infra/        docker-compose (dev), Dockerfiles, CI
  docs/
```

### 1.1 How the map works (the core feature)
- **Endpoint:** `GET /v1/map/listings?bbox=…&zoom=…&purpose=sale&category=apartment&…filters`
- **Zoomed out (below about zoom 13):** the server clusters listings itself in PostGIS, grouping them into grid cells sized to the zoom level, and returns `{ clusters: [{lat, lng, count, minPrice}] }`. This keeps responses small even with 500k listings.
- **Zoomed in:** the server returns individual points (id, display position, price, category, promotion flag). The browser shows them as **price markers** and merges overlapping ones with `@googlemaps/markerclusterer`.
- **Search this area:** when the user stops moving the map, a "ابحث في هذه المنطقة" (search this area) button appears. Pressing it re-runs the query for the visible area. The URL keeps the map state (`?lat&lng&z&purpose&category&filters`), so a search can be shared and the back button works.
- **Caching:** results are cached in Redis by rounded area, zoom and filters for 30–60 seconds. Publishing or changing a listing clears the cache for that spot.
- **Map ↔ list:** both views read the same filter state and the same API. The map instance **stays loaded** while the user switches views or moves around the site. Each new map load is billed, so this saves money (see §5).
- **Location search:** our own `locations` table is searched first (governorates, cities, districts, compounds, in Arabic and English, typo-tolerant with `pg_trgm`). Google Places Autocomplete is only a fallback for streets and landmarks. This reduces Google costs and returns our own location IDs.
- **Compound boundaries:** these are drawn from our own data (`locations.boundary`) as map polygons, shown when zoomed in or when a compound is selected. Google does not provide compound outlines.

### 1.2 Location design and Google's terms
- A user places a pin on the map when publishing. **We store the coordinates they chose.** That is the user's own data, so we may keep it.
- We decide governorate, city, district and compound with **our own point-in-polygon lookup in PostGIS**, not by permanently storing Google geocoding results. Google's terms limit how long geocoding and Places results may be stored (`place_id` may be kept). Reverse geocoding is only used to suggest a street name, which the user confirms or edits.
- Google map data may only be shown on a Google map. We follow this.

### 1.3 Exact vs approximate location
- Every listing has a private `location` (the exact pin) and a public `display_location`.
- **Approximate:** when the listing is saved, the worker moves the point by a random 250–600 m within the same district or compound, and stores the result **once**. Re-randomising on every request would let someone average many responses and find the real spot.
- The public API **never** returns the exact location of an approximate listing, in any endpoint, including the owner's sharing links. The map shows a soft circle instead of a pin.
- Admins and the owner can see the exact location.

### 1.4 Keeping sample data out of production
- **Reference data** is real data and does go to production: governorates, cities, districts, categories, amenities, and later compounds.
- **Demo data** (sample listings, users, projects) lives only in `packages/demo-data` and is loaded by `pnpm db:seed:demo`.
- Three safeguards:
  1. Every database has a `system_meta` row with `environment = 'production' | 'staging' | 'development'`. The demo seeder **refuses to run** unless it reads `development` or `staging`.
  2. Every demo record has `is_demo = true` and an id range that a single command removes cleanly (`pnpm db:purge:demo`).
  3. CI does not include `packages/demo-data` in the production API or worker images.

---

## 2. Database schema (PostgreSQL + PostGIS)

Conventions:
- IDs are `uuid` (v7, sortable by time). Each listing also has a short public code, e.g. `MK-48213`.
- Timestamps are `timestamptz`. Most tables have `created_at`, `updated_at` and `deleted_at` for soft deletes.
- Prices are `bigint` in **whole EGP**.
- Geometry uses `geography(Point/MultiPolygon, 4326)`.

### 2.1 Identity & accounts
```sql
users(id, phone UNIQUE, phone_verified_at, email UNIQUE NULL, name, avatar_key,
      account_type ENUM('individual','owner','broker','agency_member','developer_member'),
      role ENUM('user','moderator','admin','super_admin') DEFAULT 'user',
      status ENUM('active','suspended','banned'), locale, is_demo, …)

organizations(id, type ENUM('agency','developer'), name_ar, name_en, slug UNIQUE,
      logo_key, cover_key, description, commercial_register_no, tax_card_no,
      phone, whatsapp, website, hq_location geography(Point),
      verification_status ENUM('unverified','pending','verified','rejected'), verified_at, is_demo)

organization_members(organization_id, user_id, role ENUM('owner','admin','agent'), PRIMARY KEY(…))
broker_profiles(user_id PK, license_no NULL, years_experience, service_areas uuid[] → locations, bio)
verification_requests(id, subject_type ENUM('user','organization'), subject_id,
      documents jsonb, status, reviewer_id, decided_at, notes)

auth_otp(id, phone, code_hash, purpose, attempts, expires_at, consumed_at)
auth_sessions(id, user_id, refresh_token_hash, device_id, platform ENUM('web','android','ios'),
      user_agent, ip, expires_at, revoked_at)
devices(id, user_id, platform, push_token, last_seen_at)            -- mobile push
```

### 2.2 Locations (one hierarchy table + compound details)
```sql
locations(id, parent_id → locations NULL,
      level ENUM('governorate','city','district','compound','sub_area'),
      name_ar, name_en, slug, aliases text[],           -- e.g. 'التجمع', 'التجمع الخامس', 'Fifth Settlement'
      path ltree,                                        -- fast "everything inside New Cairo"
      center geography(Point), boundary geography(MultiPolygon) NULL,
      boundary_source ENUM('osm','hdx','admin_drawn','developer'), boundary_verified bool,
      listing_count_cache int, sort, is_active)
  INDEX GIST(boundary), GIST(center), GIN(name_ar gin_trgm_ops), GIN(path)

compound_details(location_id PK → locations, developer_org_id → organizations NULL,
      is_gated bool, amenities jsonb, area_feddan numeric, launch_year, website)
```
- A compound can sit under a district **or** directly under a city, since many New Cairo and Sheikh Zayed compounds have no district.
- Street and building number are stored on the listing, not in the hierarchy (§2.4).

### 2.3 Categories (all property groups) & dynamic attributes
```sql
property_categories(id, group ENUM('residential','commercial','administrative','medical','land','hospitality'),
      slug, name_ar, name_en, icon, allowed_purposes purpose[], sort, is_active)

category_attributes(id, category_id, key, label_ar, label_en,
      type ENUM('int','decimal','bool','enum','multi_enum','text','date'),
      options jsonb, required bool, filterable bool, sort)
```
Initial categories (reference data):
- **Residential:** شقة apartment, دوبلكس duplex, بنتهاوس penthouse, فيلا مستقلة standalone villa, تاون هاوس townhouse, توين هاوس twin house, شاليه chalet, استوديو studio, روف roof, غرفة room, عمارة/مبنى سكني residential building
- **Commercial:** محل shop, معرض showroom, مطعم/كافيه restaurant/café, مخزن warehouse, مصنع factory
- **Administrative:** مكتب إداري office, مقر إداري admin HQ, مبنى إداري office building, مساحة عمل مشتركة coworking
- **Medical:** عيادة clinic, صيدلية pharmacy, مركز طبي medical centre, معمل تحاليل lab, مستشفى hospital
- **Land:** أرض سكنية residential land, أرض تجارية commercial land, أرض زراعية agricultural land, أرض صناعية industrial land
- **Hospitality** (mainly daily rentals): شاليه/فيلا مصيفية holiday chalet/villa, غرفة فندقية hotel room

### 2.4 Listings
```sql
listings(
  id, ref_code UNIQUE, is_demo bool,
  owner_user_id → users, organization_id → organizations NULL, project_id → projects NULL,
  purpose ENUM('sale','rent','daily'),
  category_id → property_categories,
  status ENUM('draft','pending_review','changes_requested','active','rejected',
              'paused','expired','sold','rented','archived'),
  title_ar, title_en NULL, description,

  -- price
  price_egp bigint, price_period ENUM('total','monthly','yearly','daily','weekly') ,
  price_negotiable bool, price_per_m2 bigint GENERATED,

  -- Egyptian specs
  payment_method ENUM('cash','installments','cash_or_installments'),
  down_payment_egp bigint NULL, down_payment_pct numeric(5,2) NULL,
  installment_years numeric(4,1) NULL, monthly_installment_egp bigint NULL,
  completion_status ENUM('ready','under_construction','off_plan'),
  delivery_date date NULL,                    -- month precision
  sale_source ENUM('resale','developer'),
  finishing ENUM('core_shell','semi_finished','fully_finished','super_lux','ultra_super_lux','furnished_hotel'),
                                              -- على الطوب / نصف تشطيب / تشطيب كامل / سوبر لوكس / ألترا سوبر لوكس
  furnishing ENUM('unfurnished','semi_furnished','furnished'),
  maintenance_fee_egp bigint NULL, club_membership_included bool NULL,
  legal_status ENUM('registered','contract_only','under_registration') NULL,   -- مسجل شهر عقاري
  utilities jsonb,                            -- {natural_gas, electricity_meter, water_meter, landline}

  -- dimensions
  area_m2 numeric, land_area_m2 NULL, garden_m2 NULL, roof_m2 NULL,
  bedrooms smallint NULL, bathrooms smallint NULL, floor smallint NULL, total_floors NULL,
  view ENUM('garden','sea','lake','street','pool','landscape','main_street') NULL,
  attributes jsonb,                           -- category-specific, validated against category_attributes

  -- location
  governorate_id, city_id, district_id NULL, compound_id NULL,   -- copied from the hierarchy for fast filters
  street_name NULL, building_no NULL, unit_no NULL (private),
  location geography(Point) NOT NULL,         -- PRIVATE exact pin
  display_location geography(Point) NOT NULL, -- PUBLIC
  location_precision ENUM('exact','approximate'),

  -- contact & stats
  contact_phone, contact_whatsapp, allow_chat bool,
  views_count, leads_count, favorites_count,
  published_at, expires_at, last_bumped_at,
  rank_score numeric                          -- used to sort list results (freshness + promotion + quality)
)
INDEXES:
  GIST(display_location) WHERE status='active'
  (purpose, category_id, price_egp) WHERE status='active'
  (compound_id), (city_id), (district_id), (owner_user_id), (organization_id)
  GIN(attributes)
```
```sql
listing_media(id, listing_id, kind ENUM('photo','video','floor_plan','tour_360'),
      storage_key, width, height, blurhash, sort, status ENUM('processing','ready','rejected'))
amenities(id, slug, name_ar, name_en, group, icon)      listing_amenities(listing_id, amenity_id)
listing_status_history(id, listing_id, from_status, to_status, actor_id, reason, created_at)
```
Daily and holiday rentals (built in phase 7, tables ready from the start):
```sql
daily_rental_details(listing_id PK, max_guests, min_nights, check_in_time, check_out_time,
      house_rules, weekend_price_egp NULL, cleaning_fee_egp NULL)
listing_availability(id, listing_id, date_range daterange, status ENUM('available','blocked','booked'),
      price_override_egp NULL)  EXCLUDE USING gist (listing_id WITH =, date_range WITH &&)
```

### 2.5 Developer projects
```sql
projects(id, developer_org_id, compound_id → locations NULL, name_ar, name_en, slug,
      description, location geography(Point), boundary geography(MultiPolygon) NULL,
      status ENUM('upcoming','launching','under_construction','delivering','delivered'),
      delivery_from date, delivery_to date, min_price_egp, max_price_egp, is_demo, …)
project_unit_types(id, project_id, category_id, bedrooms, area_from, area_to, price_from_egp)
payment_plans(id, project_id NULL, listing_id NULL, down_payment_pct, years,
      frequency ENUM('monthly','quarterly','semi_annual','annual'), notes)
project_media(…same shape as listing_media…)
```

### 2.6 Moderation & admin
```sql
listing_reviews(id, listing_id, reviewer_id, action ENUM('approve','reject','request_changes'),
      reason_codes text[], notes, created_at)
reports(id, listing_id, reporter_id NULL, reason ENUM('fake','wrong_price','sold','duplicate','scam','other'),
      details, status ENUM('open','resolved','dismissed'), handled_by, handled_at)
moderation_rules(id, kind, config jsonb, is_active)       -- e.g. auto-flag a price below 30% of the area average
audit_log(id, actor_id, action, entity_type, entity_id, before jsonb, after jsonb, ip, created_at)
system_meta(key PK, value)                                -- environment = production|staging|development
```

### 2.7 Monetisation (tables created now, features turned on in phase 5)
```sql
products(id, code, kind ENUM('featured','promoted_marker','top_of_list','bump','subscription'),
      name_ar, name_en, duration_days, price_egp, quota jsonb, is_active)
orders(id, user_id, organization_id NULL, total_egp, status ENUM('pending','paid','failed','refunded','cancelled'))
order_items(id, order_id, product_id, listing_id NULL, qty, unit_price_egp)
payments(id, order_id, provider ENUM('paymob','fawry','manual'), provider_ref, amount_egp,
      status, raw jsonb, created_at)
promotions(id, listing_id, kind, starts_at, ends_at, status ENUM('scheduled','active','expired','cancelled'),
      order_item_id NULL, granted_by_admin_id NULL)
  INDEX (listing_id) WHERE status='active'
subscriptions(id, organization_id NULL, user_id NULL, product_id, starts_at, ends_at, listing_quota, used)
```
The map endpoint joins active `promotions`, so promoted markers can be styled differently (colour, badge, drawn on top) without any change to the endpoint.

### 2.8 Engagement
```sql
favorites(user_id, listing_id, created_at)
saved_searches(id, user_id, name, filters jsonb, area geography(Polygon) NULL,
      notify ENUM('off','instant','daily'), last_notified_at)
leads(id, listing_id, user_id NULL, channel ENUM('call','whatsapp','chat','form'), created_at)
conversations(id, listing_id, buyer_id, seller_id)   messages(id, conversation_id, sender_id, body, read_at)
notifications(id, user_id, type, payload jsonb, read_at)
listing_daily_stats(listing_id, day, views, leads, favorites)
```

---

## 3. Main application screens

### Public web (`apps/web`), Arabic RTL by default, English available
1. **Map home**
   - Tabs: للبيع (sale) / للإيجار (rent) / مصيفي ويومي (holiday and daily)
   - Category chips
   - Search box with our own locations plus Places fallback
   - Price markers and clusters, "search this area", compound outlines
   - Filters sheet
   - Map ↔ list toggle
   - Preview card on marker tap
2. **List view:** same filters, sorting (newest, price, price per m², featured first), listing cards, paging.
3. **Filters panel:** price range, area, bedrooms and bathrooms, finishing, furnishing, payment method, down-payment ceiling, installment years, ready vs under construction, delivery year, resale vs developer, amenities, and category-specific attributes.
4. **Listing details:**
   - Photo gallery, key facts, Egyptian specs block, payment plan, amenities
   - Static map that becomes interactive on tap
   - Contact via call, WhatsApp or chat
   - Report, share, favorite
   - Similar listings
5. **Projects list:** with its own map view.
6. **Project details:** unit types, payment plans, delivery, the developer, and the project's available listings.
7. **Developer and agency profiles:** verified badge and their listings.
8. **Browse by location:** governorate → city → district → compound pages with listing counts. Each has its own search-friendly URL, e.g. `/ar/للبيع/شقق/القاهرة/التجمع-الخامس`.
9. **Auth:** phone → OTP → choose account type (owner, broker, company, developer).
10. **Add-listing wizard:**
    1. Purpose and category
    2. **Location:** search or drag the pin on a Google map, auto-detect the compound and district, choose exact or approximate
    3. Details (fields change by category)
    4. Price and payment (cash, installments, down payment, years)
    5. Photos and video
    6. Contact
    7. Review and submit for approval

    Drafts save automatically at each step.
11. **My account:** my listings (status, edit, pause, mark sold, renew), statistics, leads, favorites, saved searches, notifications, profile.
12. **Organisation dashboard:** team members, all company listings, quotas (and later, the developer's projects).
13. **Promote listing / checkout** (phase 5).

### Admin (`apps/admin`)
1. Overview: KPIs, queue size, new listings, reports
2. **Moderation queue:**
   - Side-by-side review, exact location visible, photo checks, duplicate detection
   - Approve, reject (with a reason code) or request changes
3. All listings (search, bulk actions, edit, change status)
4. Users (suspend, ban, change role)
5. Organisations and verification requests
6. **Locations and boundaries editor** (draw or import compound polygons, aliases, hierarchy)
7. Categories and attributes
8. Projects
9. Reports and abuse
10. Promotions, products and payments (phase 5)
11. Audit log
12. Settings: moderation rules, listing lifetime, admin team

---

## 4. Development phases

| Phase | Scope | Result |
|---|---|---|
| **0. Foundation** | Monorepo, Docker dev stack (Postgres+PostGIS, Redis, MinIO for S3), CI, full DB schema and migrations, reference data (governorates, cities, main districts, categories, amenities), demo-data package and safeguards, API skeleton with OpenAPI, shared Zod schemas, Arabic RTL and English, design tokens and brand placeholder | Running stack, `pnpm dev`, empty but complete database |
| **1. Map discovery ← first milestone** | Map home, tabs, chips, filters, server clustering + client marker clustering, price markers, search this area, location search, compound outlines (Cairo/Giza/North Coast samples), map ↔ list, listing preview and basic details page, URL state, demo data (~1,500 realistic listings) | Interactive map in the browser using demo data |
| **2. Accounts & publishing** | Phone OTP auth, account types, organisations, add-listing wizard with map pin and exact/approximate choice, media upload pipeline, my-listings dashboard, listing lifecycle and expiry | Real users can submit listings |
| **3. Admin & moderation** | Admin app, moderation queue, users, organisations and verification, locations and boundary editor, categories, reports, audit log | Listings go live only after approval |
| **4. Projects & profiles** | Developer projects, payment plans, developer and agency profiles, browse-by-location pages, search-engine work (sitemaps, structured data) | Full browsing experience |
| **5. Monetisation** | Products, Paymob/Fawry checkout, featured listings, promoted markers, bumps, company subscriptions and quotas | Revenue |
| **6. Engagement** | Favorites, saved searches with alerts, leads tracking, in-app chat, notifications, listing statistics | Users come back |
| **7. Holiday rentals & mobile** | Availability calendar and pricing for daily rentals; Expo Android and iOS apps on the same API | Mobile apps launched |

---

## 5. Google Maps Platform: requirements & cost estimate

### APIs to enable
| API | Used for | Phase |
|---|---|---|
| Maps JavaScript API (+ a **Map ID** for Advanced Markers and cloud styling) | Main map, add-listing pin picker, admin map | 1 |
| Places API (New): Autocomplete + Place Details (Essentials fields only) | Fallback search for streets and landmarks | 1 |
| Geocoding API (reverse) | Suggest a street name when the pin is placed | 2 |
| Maps Static API | Small map preview on listing pages | 1 |
| Maps SDK for Android / iOS | Mobile apps | 7 |

**What you need to set up (when we get there):**
- A Google Cloud project with billing enabled
- One browser API key restricted to our domains
- One server key restricted by IP
- A Map ID
- Budget alerts and daily quota caps

I'll ask for the keys through a secure form. Please don't paste them into chat.

### Pricing basis
Since March 2025, Google gives each API a **monthly free allowance** instead of the old $200 credit. Rates fall as volume rises. The figures below come from Google's pricing pages, but they change, so **check them on the live pricing page before budgeting**:
- **Dynamic Maps (JavaScript):**
  - 10,000 loads/month free
  - then **$7.00 per 1,000**, falling in tiers ($5.60 → $4.20 → $2.10) to $0.53 at very high volume
  - A charge applies **each time a map is loaded**, not each time the user pans or zooms.
- **Places Autocomplete:**
  - 10,000/month free
  - then $2.83 per 1,000
  - Autocomplete requests that end in a Place Details call in the same session are not charged separately. The Place Details call is billed instead.
- **Place Details (Essentials), Geocoding, Static Maps:**
  - About 10,000/month free each
  - then roughly $5, $5 and $2 per 1,000
  - *These three figures are from my own knowledge and were not confirmed in this research. Please verify.*
- **Native mobile Maps SDKs:** map loads are **free**. This is one reason to move heavy map users to the apps later.
- **Subscription plans** with fixed monthly prices are offered, e.g. Essentials at about $275/month for 100k combined calls. Worth comparing once traffic is known.

### Estimated monthly cost (web only)
Assumptions:
- About 1.5 map loads per session
- Listing pages use the static map
- 20% of sessions use the Google search fallback (most searches hit our own location index)

| Stage | Sessions / month | Map loads | Est. Maps cost | Places + Geocoding + Static | **Total / month** |
|---|---|---|---|---|---|
| Launch / beta | 30,000 | ~45,000 | ~$245 | ~$0 (within free allowances) | **≈ $250** |
| Growth | 300,000 | ~450,000 | ~$2,600 | ~$400 | **≈ $3,000** |
| Scale | 1,000,000 | ~1.5M | ~$6,000 | ~$1,000 | **≈ $7,000** |

### Cost controls built into the design
- One map instance that stays loaded across views. Switching between map and list, or opening and closing filters, never reloads the map.
- Listing pages show a static map that only becomes interactive on tap.
- Our own location index answers most searches. Google Places is a fallback with session tokens, results limited to Egypt (`includedRegionCodes: ['eg']`), and debouncing.
- Reverse geocoding is called once per listing draft, not on every pin drag.
- Restricted keys, per-API quota caps, and budget alerts at 50%, 90% and 100%.

### Compound boundary data
Google does not provide compound polygons. Sources, in order:
1. **OpenStreetMap:** many Egyptian compounds are mapped. ODbL licence: credit must be shown on the map, and if we publish the boundary data itself it must stay under the same open licence.
2. **Admin-drawn polygons** in our boundaries editor.
3. **Developer-supplied** site plans later.

Governorate and city outlines come from the OCHA/HDX Egypt administrative boundaries dataset.

---

## 6. Other notes
- **Data protection:** Egypt's Personal Data Protection Law (No. 151 of 2020) applies. The design includes consent records, the ability to export and delete a user's data, and private-by-default fields (phone number shown on reveal and logged as a lead, unit number never public). A legal review is recommended before launch.
- **Hosting:** Docker images that run on any cloud. Pick a region close to Egypt (e.g. AWS `me-central-1`, or Frankfurt/Milan).
- **Observability:** structured logs, OpenTelemetry, Sentry, uptime checks.
- **Testing:** unit tests (Vitest), API tests against a real PostGIS test database, Playwright end-to-end tests for the map, the add-listing wizard and moderation.
