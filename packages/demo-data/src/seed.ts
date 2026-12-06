/**
 * Seeds SAMPLE data into a development / staging database.
 * Refuses to run against production (see assertNonProduction). All rows have is_demo = true
 * and can be removed with `pnpm db:purge:demo`.
 *
 * Deterministic: the same SEED always produces the same data.
 */
import { sql } from 'drizzle-orm';
import { assertNonProduction, createDb, refreshLocationCounts, schema } from '@makan/db';
import { DEFAULT_PRICE_PERIOD, type FinishingLevel, type Purpose } from '@makan/shared';
import {
  CATEGORY_MIX, CATEGORY_PROFILE, DEMO_AGENCIES, DEMO_COMPOUNDS, DEMO_DEVELOPERS, FIRST_NAMES, LAST_NAMES,
  PURPOSE_MIX, ZONES, type Zone,
} from './zones';
import { purgeDemo } from './purge-lib';

const TARGET_LISTINGS = Number(process.env.DEMO_LISTINGS ?? 1800);
const SEED = Number(process.env.DEMO_SEED ?? 20261206);

// ---------- deterministic randomness ----------
function mulberry32(a: number) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(SEED);
const between = (a: number, b: number) => a + rand() * (b - a);
const int = (a: number, b: number) => Math.floor(between(a, b + 1));
const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(rand() * arr.length)]!;
const chance = (p: number) => rand() < p;
function weighted<K extends string>(w: Record<K, number>): K {
  const entries = Object.entries(w) as [K, number][];
  let r = rand() * entries.reduce((s, [, v]) => s + v, 0);
  for (const [k, v] of entries) if ((r -= v) <= 0) return k;
  return entries[0]![0];
}
const gauss = () => { let u = 0, v = 0; while (!u) u = rand(); while (!v) v = rand(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const roundTo = (n: number, step: number) => Math.max(step, Math.round(n / step) * step);
const metersToDeg = (lat: number, dx: number, dy: number) => ({ dLat: dy / 111_320, dLng: dx / (111_320 * Math.cos((lat * Math.PI) / 180)) });
const fakePhone = () => `+2013${String(int(0, 99_999_999)).padStart(8, '0')}`; // 013 is not an Egyptian mobile prefix

/** Irregular polygon around a centre (GeoJSON, closed ring). */
function blobPolygon(lat: number, lng: number, radius: number, stretch: [number, number] = [1, 1]) {
  const ring: [number, number][] = [];
  const n = 10;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 2 * Math.PI;
    const r = radius * between(0.75, 1.15);
    const { dLat, dLng } = metersToDeg(lat, Math.cos(a) * r * stretch[0], Math.sin(a) * r * stretch[1]);
    ring.push([lng + dLng, lat + dLat]);
  }
  ring.push(ring[0]!);
  return { type: 'Polygon', coordinates: [ring] };
}
function pointInRing(lng: number, lat: number, ring: [number, number][]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!, [xj, yj] = ring[j]!;
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// ---------- main ----------
const { db, client } = createDb(undefined, { max: 4 });
const env = await assertNonProduction(db, 'seed demo data');
console.log(`Database environment: ${env}. Seeding demo data (seed ${SEED}, ~${TARGET_LISTINGS} listings)…`);

await purgeDemo(db); // re-seeding replaces previous demo data

// Reference lookups
const allLocs = await db.execute(sql`
  SELECT id, parent_id, level, slug, name_ar, name_en, path::text AS path,
         ST_Y(center::geometry) AS lat, ST_X(center::geometry) AS lng
  FROM locations WHERE is_demo = false`) as unknown as Array<{
  id: string; parent_id: string | null; level: string; slug: string; name_ar: string; name_en: string; path: string; lat: number; lng: number;
}>;
const locById = new Map(allLocs.map((l) => [l.id, l]));
const locBySlug = new Map(allLocs.map((l) => [l.slug, l]));
const chain = (id: string) => { const out = []; let cur = locById.get(id); while (cur) { out.unshift(cur); cur = cur.parent_id ? locById.get(cur.parent_id) : undefined; } return out; };

const cats = await db.select().from(schema.propertyCategories);
const catBySlug = new Map(cats.map((c) => [c.slug, c]));
const amenityRows = await db.select().from(schema.amenities);
const amenityBySlug = new Map(amenityRows.map((a) => [a.slug, a.id]));

// ---- organisations & users ----
const orgRows = [
  ...DEMO_AGENCIES.map((o) => ({ ...o, type: 'agency' as const })),
  ...DEMO_DEVELOPERS.map((o) => ({ ...o, type: 'developer' as const })),
].map((o) => ({ ...o, phone: fakePhone(), verificationStatus: 'verified' as const, verifiedAt: new Date(), isDemo: true }));
const orgs = await db.insert(schema.organizations).values(orgRows).returning();
const agencies = orgs.filter((o) => o.type === 'agency');
const developers = orgs.filter((o) => o.type === 'developer');

const personName = () => `${pick(FIRST_NAMES)} ${pick(LAST_NAMES)}`;
const mkUsers = (n: number, accountType: 'owner' | 'broker' | 'agency_member' | 'developer_member') =>
  Array.from({ length: n }, () => ({ phone: fakePhone(), phoneVerifiedAt: new Date(), name: personName(), accountType, isDemo: true }));
const owners = await db.insert(schema.users).values(mkUsers(90, 'owner')).returning();
const brokers = await db.insert(schema.users).values(mkUsers(30, 'broker')).returning();
const agents = await db.insert(schema.users).values(mkUsers(12, 'agency_member')).returning();
const devStaff = await db.insert(schema.users).values(mkUsers(4, 'developer_member')).returning();
await db.insert(schema.brokerProfiles).values(brokers.map((b) => ({ userId: b.id, yearsExperience: int(1, 20), verificationStatus: chance(0.6) ? 'verified' as const : 'unverified' as const })));
await db.insert(schema.organizationMembers).values([
  ...agents.map((u, i) => ({ organizationId: agencies[i % agencies.length]!.id, userId: u.id, role: (i < agencies.length ? 'owner' : 'agent') as 'owner' | 'agent' })),
  ...devStaff.map((u, i) => ({ organizationId: developers[i]!.id, userId: u.id, role: 'owner' as const })),
]);
await db.insert(schema.users).values({ phone: '+201300000000', name: 'مشرف تجريبي', accountType: 'individual', role: 'admin', isDemo: true, phoneVerifiedAt: new Date() });

// ---- demo compounds ----
type Compound = { id: string; parentSlug: string; ring: [number, number][]; developerIdx: number; share: number };
const compounds: Compound[] = [];
for (const c of DEMO_COMPOUNDS) {
  const parent = locBySlug.get(c.parent);
  if (!parent) throw new Error(`Reference location ${c.parent} missing — run db:seed:reference first`);
  const poly = blobPolygon(c.center[0], c.center[1], c.radius, c.stretch);
  const [row] = await db.insert(schema.locations).values({
    parentId: parent.id, level: 'compound', nameAr: c.nameAr, nameEn: c.nameEn, slug: c.slug,
    path: `${parent.path}.${c.slug.replace(/-/g, '_')}`, center: { lat: c.center[0], lng: c.center[1] },
    boundary: poly, boundarySource: 'demo', isDemo: true,
  }).returning({ id: schema.locations.id });
  await db.insert(schema.compoundDetails).values({ locationId: row!.id, developerOrgId: developers[c.developer]!.id, isGated: true, launchYear: int(2016, 2024), amenities: ['pool', 'gym', 'clubhouse', 'security'] });
  compounds.push({ id: row!.id, parentSlug: c.parent, ring: poly.coordinates[0] as [number, number][], developerIdx: c.developer, share: c.share });
  locById.set(row!.id, { id: row!.id, parent_id: parent.id, level: 'compound', slug: c.slug, name_ar: c.nameAr, name_en: c.nameEn, path: '', lat: c.center[0], lng: c.center[1] });
}

// ---- listings ----
const totalWeight = ZONES.reduce((s, z) => s + z.weight, 0);
const now = Date.now();
const DAY = 86_400_000;
let refSeq = 100_000;
const listingRows: (typeof schema.listings.$inferInsert)[] = [];
const amenityLinks: Array<{ idx: number; slugs: string[] }> = [];

function placeInZone(zone: Zone, center: { lat: number; lng: number }) {
  const lat0 = center.lat + (zone.inland?.[0] ?? 0), lng0 = center.lng + (zone.inland?.[1] ?? 0);
  const { dLat, dLng } = metersToDeg(lat0, gauss() * zone.spread * 0.5, gauss() * zone.spread * 0.5);
  return { lat: lat0 + dLat, lng: lng0 + dLng };
}
function placeInCompound(c: Compound) {
  const lngs = c.ring.map((p) => p[0]), lats = c.ring.map((p) => p[1]);
  for (let i = 0; i < 50; i++) {
    const lng = between(Math.min(...lngs), Math.max(...lngs)), lat = between(Math.min(...lats), Math.max(...lats));
    if (pointInRing(lng, lat, c.ring)) return { lat, lng };
  }
  return { lat: lats[0]!, lng: lngs[0]! };
}

const purposeAr = { sale: 'للبيع', rent: 'للإيجار', daily: 'للإيجار اليومي' } as const;
const purposeEn = { sale: 'for sale', rent: 'for rent', daily: 'for daily rent' } as const;

for (const zone of ZONES) {
  const zoneLoc = locBySlug.get(zone.slug);
  if (!zoneLoc) throw new Error(`Reference location ${zone.slug} missing`);
  const n = Math.round((zone.weight / totalWeight) * TARGET_LISTINGS);
  const zoneCompounds = compounds.filter((c) => c.parentSlug === zone.slug);

  for (let i = 0; i < n; i++) {
    // where
    const compound = zoneCompounds.find((c) => chance(c.share));
    const pin = compound ? placeInCompound(compound) : placeInZone(zone, zoneLoc);
    const locChain = chain(compound?.id ?? zoneLoc.id);
    const gov = locChain.find((l) => l.level === 'governorate')!;
    const city = locChain.find((l) => l.level === 'city')!;
    const district = locChain.find((l) => l.level === 'district');

    // what
    let catSlug = weighted(CATEGORY_MIX[zone.kind]);
    const cat = catBySlug.get(catSlug)!;
    const prof = CATEGORY_PROFILE[catSlug]!;
    let purpose = weighted(PURPOSE_MIX[zone.kind]) as Purpose;
    if (!cat.allowedPurposes.includes(purpose)) purpose = cat.allowedPurposes.includes('sale') ? 'sale' : cat.allowedPurposes[0]!;
    if (purpose === 'daily' && !prof.nightly) purpose = 'rent';
    const fields = cat.fields as Record<string, boolean>;

    const area = roundTo(between(...prof.area), 5);
    const ppm = between(...zone.ppm) * prof.ppmX * (compound ? 1.12 : 1);
    const salePrice = area * ppm;
    let price: number;
    if (purpose === 'sale') price = roundTo(salePrice, salePrice > 5e6 ? 50_000 : 10_000);
    else if (purpose === 'rent') price = roundTo(salePrice * between(0.005, 0.0075), 500);
    else price = roundTo(between(...prof.nightly!), 100);

    // who
    const isNewBuild = (zone.kind === 'new_city' || zone.kind === 'coast') && purpose === 'sale' && fields.installments && chance(compound ? 0.55 : 0.3);
    const fromDeveloper = isNewBuild && compound && chance(0.7);
    let ownerUserId: string, organizationId: string | null = null, adv: 'owner' | 'broker' | 'agency' | 'developer';
    if (fromDeveloper) {
      adv = 'developer'; organizationId = developers[compound!.developerIdx]!.id; ownerUserId = devStaff[compound!.developerIdx]!.id;
    } else {
      adv = weighted({ owner: 40, broker: 35, agency: 25 });
      if (adv === 'owner') ownerUserId = pick(owners).id;
      else if (adv === 'broker') ownerUserId = pick(brokers).id;
      else { const a = int(0, agents.length - 1); ownerUserId = agents[a]!.id; organizationId = agencies[a % agencies.length]!.id; }
    }

    // Egyptian specs
    const completion = isNewBuild ? (chance(0.6) ? 'under_construction' : 'off_plan') : 'ready';
    const delivery = completion === 'ready' ? null : `${int(2027, 2030)}-${String(pick([3, 6, 9, 12])).padStart(2, '0')}-01`;
    let finishing: FinishingLevel | null = null;
    if (fields.finishing) {
      finishing = completion !== 'ready'
        ? weighted({ core_shell: 30, semi_finished: 35, fully_finished: 35 })
        : weighted({ semi_finished: 8, fully_finished: 35, super_lux: 37, ultra_super_lux: 20 });
      if (purpose !== 'sale') finishing = weighted({ fully_finished: 30, super_lux: 45, ultra_super_lux: 25 });
    }
    let paymentMethod: 'cash' | 'installments' | 'cash_or_installments' | null = null;
    let downPaymentPct: number | null = null, installmentYears: number | null = null;
    if (purpose === 'sale') {
      if (fromDeveloper || (isNewBuild && chance(0.8))) { paymentMethod = 'installments'; downPaymentPct = pick([5, 10, 10, 15, 20]); installmentYears = pick([5, 6, 7, 8, 10]); }
      else if (fields.installments && chance(0.3)) { paymentMethod = 'cash_or_installments'; downPaymentPct = pick([30, 40, 50]); installmentYears = pick([2, 3, 4]); }
      else paymentMethod = 'cash';
    }
    const downPaymentEgp = downPaymentPct ? roundTo((price * downPaymentPct) / 100, 10_000) : null;
    const monthlyInstallmentEgp = downPaymentEgp && installmentYears ? roundTo((price - downPaymentEgp) / (installmentYears * 12), 100) : null;
    const furnishing = fields.furnishing
      ? purpose === 'daily' ? 'furnished' : purpose === 'rent' ? weighted({ furnished: 45, semi_furnished: 20, unfurnished: 35 }) : weighted({ unfurnished: 80, semi_furnished: 10, furnished: 10 })
      : null;

    const bedrooms = fields.bedrooms ? (catSlug === 'studio' ? 0 : Math.min(6, Math.max(1, Math.round(area / (catSlug === 'apartment' || catSlug === 'chalet' ? 55 : 80))))) : null;
    const bathrooms = fields.bathrooms ? Math.max(1, Math.min(6, Math.ceil((bedrooms ?? area / 80) / 1.4))) : null;
    // Location policy: every pin is the exact building. Many owners confirm it on site.
    const verifiedOnSite = adv === 'owner' ? chance(0.6) : adv === 'developer' ? false : chance(0.3);

    const where = locChain.at(-1)!;
    const bedAr = bedrooms ? ` ${bedrooms} غرف` : '';
    const bedEn = bedrooms ? ` ${bedrooms}-bedroom` : '';
    const titleAr = `${cat.nameAr} ${purposeAr[purpose]}${bedAr} في ${where.name_ar}`;
    const titleEn = `${bedEn ? bedEn.trim() + ' ' : ''}${cat.nameEn.toLowerCase()} ${purposeEn[purpose]} in ${where.name_en}`.replace(/^./, (c) => c.toUpperCase());
    const descParts = [
      `${cat.nameAr} بمساحة ${area} م² في ${locChain.slice(1).map((l) => l.name_ar).reverse().join('، ')}.`,
      finishing ? `التشطيب: ${({ core_shell: 'على الطوب', semi_finished: 'نصف تشطيب', fully_finished: 'تشطيب كامل', super_lux: 'سوبر لوكس', ultra_super_lux: 'ألترا سوبر لوكس', furnished_hotel: 'فندقي' })[finishing]}.` : '',
      paymentMethod === 'installments' ? `مقدم ${downPaymentPct}% وتقسيط على ${installmentYears} سنوات.` : '',
      completion !== 'ready' ? `الاستلام ${delivery!.slice(0, 7)}.` : 'استلام فوري.',
      '(إعلان تجريبي لأغراض الاختبار)',
    ];

    const publishedAt = new Date(now - int(0, 90) * DAY - int(0, 86_000) * 1000);
    const status = i % 60 === 7 ? 'pending_review' : 'active';
    listingRows.push({
      refCode: `D-${++refSeq}`, isDemo: true, ownerUserId, organizationId, purpose, categoryId: cat.id, status,
      titleAr, titleEn, description: descParts.filter(Boolean).join(' '),
      priceEgp: price, pricePeriod: DEFAULT_PRICE_PERIOD[purpose], priceNegotiable: chance(0.35),
      paymentMethod, downPaymentEgp, downPaymentPct, installmentYears, monthlyInstallmentEgp,
      completionStatus: fields.installments || fields.finishing ? completion : null, deliveryDate: delivery,
      saleSource: purpose === 'sale' ? (fromDeveloper ? 'developer' : 'resale') : null,
      finishing, furnishing, maintenanceFeeEgp: compound && purpose === 'sale' ? roundTo(price * 0.08, 1000) : null,
      legalStatus: purpose === 'sale' ? weighted({ registered: 30, contract_only: 55, under_registration: 15 }) : null,
      utilities: { natural_gas: chance(0.7), electricity_meter: true, water_meter: chance(0.9) },
      areaM2: area, landAreaM2: fields.landArea && !catSlug.endsWith('land') ? roundTo(area * between(1.3, 2.2), 10) : null,
      gardenM2: fields.garden && chance(0.6) ? roundTo(between(40, 300), 5) : null,
      bedrooms, bathrooms, floor: fields.floor ? int(0, 12) : null, totalFloors: fields.floor ? int(5, 14) : null,
      view: chance(0.5) ? (zone.kind === 'coast' ? weighted({ sea: 50, pool: 25, garden: 15, lake: 10 }) : weighted({ garden: 30, street: 30, main_street: 15, landscape: 15, pool: 10 })) : null,
      governorateId: gov.id, cityId: city.id, districtId: district?.id ?? null, compoundId: compound?.id ?? null,
      streetName: compound ? null : chance(0.5) ? `شارع ${pick(['التسعين', 'النصر', 'الجامعة', 'الثورة', 'البحر', 'النيل', 'الهرم', 'مكرم عبيد', 'عباس العقاد', 'جمال عبد الناصر'])}` : null,
      location: pin, displayLocation: pin, locationPrecision: 'exact',
      locationVerifiedAt: verifiedOnSite ? publishedAt : null,
      locationVerifyDistanceM: verifiedOnSite ? int(3, 40) : null,
      locationVerifyAccuracyM: verifiedOnSite ? int(5, 30) : null,
      submittedAt: publishedAt,
      contactPhone: fakePhone(), contactWhatsapp: fakePhone(), allowChat: true,
      viewsCount: int(5, 1500), leadsCount: int(0, 40), favoritesCount: int(0, 60),
      publishedAt: status === 'active' ? publishedAt : null,
      expiresAt: status === 'active' ? new Date(publishedAt.getTime() + 90 * DAY) : null,
      rankScore: Number(between(0, 1).toFixed(4)),
    });
    const am: string[] = [];
    if (compound) am.push('security', 'pool', 'gym', 'clubhouse');
    if (fields.floor && chance(0.8)) am.push('elevator');
    if (chance(0.5)) am.push('parking');
    if (fields.bedrooms && chance(0.5)) am.push('balcony');
    if (chance(0.4)) am.push(pick(['central-ac', 'ac-units']));
    if (zone.kind === 'coast' && chance(0.6)) am.push('beach-access');
    if (purpose === 'daily') am.push('wifi', 'kitchen-appliances');
    amenityLinks.push({ idx: listingRows.length - 1, slugs: [...new Set(am)] });
  }
}

const inserted: { id: string }[] = [];
for (let i = 0; i < listingRows.length; i += 400) {
  inserted.push(...(await db.insert(schema.listings).values(listingRows.slice(i, i + 400)).returning({ id: schema.listings.id })));
}
const links = amenityLinks.flatMap(({ idx, slugs }) => slugs.map((s) => ({ listingId: inserted[idx]!.id, amenityId: amenityBySlug.get(s)! })).filter((l) => l.amenityId));
for (let i = 0; i < links.length; i += 2000) await db.insert(schema.listingAmenities).values(links.slice(i, i + 2000));

// ---- promotions (admin-granted so the featured / promoted-marker styles can be tested) ----
const admin = await db.query.users.findFirst({ where: (u, { eq }) => eq(u.phone, '+201300000000') });
const activeIds = inserted.filter((_, i) => listingRows[i]!.status === 'active').map((r) => r.id);
const promoted = activeIds.filter(() => chance(0.06));
if (promoted.length) {
  await db.insert(schema.promotions).values(promoted.map((listingId) => ({
    listingId, kind: chance(0.5) ? 'featured' as const : 'promoted_marker' as const,
    startsAt: new Date(now - 3 * DAY), endsAt: new Date(now + 27 * DAY), status: 'active' as const, grantedByAdminId: admin!.id,
  })));
}

await refreshLocationCounts(db);
const pending = listingRows.filter((r) => r.status === 'pending_review').length;
console.log(`✓ demo data: ${inserted.length} listings (${pending} pending review), ${compounds.length} compounds, ${orgs.length} organisations, ${owners.length + brokers.length + agents.length + devStaff.length + 1} users, ${promoted.length} promotions`);
await client.end();
