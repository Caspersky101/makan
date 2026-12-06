/**
 * Seeds REAL reference data (locations, categories, amenities). Idempotent: safe to run
 * on every deploy, including production. Never seeds listings or users.
 */
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { createDb, schema } from '@makan/db';
import type { LocationLevel } from '@makan/shared';
import { AMENITIES, CATEGORIES, GOVERNORATES, INITIAL_LAUNCH_AREAS, type RefLocation } from './index';

const { db, client } = createDb(undefined, { max: 1 });
const label = (slug: string) => slug.replace(/[^a-z0-9]/gi, '_');

async function upsertLocation(loc: RefLocation, level: LocationLevel, parent: { id: string; path: string } | null, sort: number) {
  const path = parent ? `${parent.path}.${label(loc.slug)}` : label(loc.slug);
  const values = {
    parentId: parent?.id ?? null, level, nameAr: loc.nameAr, nameEn: loc.nameEn, slug: loc.slug,
    aliases: loc.aliases ?? [], path, center: { lat: loc.center[0], lng: loc.center[1] }, sort,
  };
  const existing = await db.query.locations.findFirst({
    where: and(eq(schema.locations.slug, loc.slug),
      parent ? eq(schema.locations.parentId, parent.id) : isNull(schema.locations.parentId)),
  });
  let id: string;
  if (existing) {
    await db.update(schema.locations).set(values).where(eq(schema.locations.id, existing.id));
    id = existing.id;
  } else {
    [{ id }] = (await db.insert(schema.locations).values(values).returning({ id: schema.locations.id })) as [{ id: string }];
  }
  let count = 1;
  const childLevel: LocationLevel = level === 'governorate' ? 'city' : 'district';
  for (const [i, child] of (loc.children ?? []).entries()) count += await upsertLocation(child, childLevel, { id, path }, i);
  return count;
}

let locCount = 0;
for (const [i, g] of GOVERNORATES.entries()) locCount += await upsertLocation(g, 'governorate', null, i);

for (const [i, c] of CATEGORIES.entries()) {
  const v = { group: c.group, slug: c.slug, nameAr: c.nameAr, nameEn: c.nameEn, icon: c.icon, allowedPurposes: c.purposes, fields: c.fields, sort: i };
  await db.insert(schema.propertyCategories).values(v).onConflictDoUpdate({ target: schema.propertyCategories.slug, set: v });
}
for (const [i, a] of AMENITIES.entries()) {
  const v = { ...a, sort: i };
  await db.insert(schema.amenities).values(v).onConflictDoUpdate({ target: schema.amenities.slug, set: v });
}
// One-time initial launch areas (admins manage them afterwards).
const flag = await db.query.systemMeta.findFirst({ where: eq(schema.systemMeta.key, 'launch_areas_initialized') });
if (!flag) {
  await db.update(schema.locations).set({ launched: true })
    .where(and(inArray(schema.locations.slug, [...INITIAL_LAUNCH_AREAS]), eq(schema.locations.isDemo, false)));
  await db.insert(schema.systemMeta).values({ key: 'launch_areas_initialized', value: new Date().toISOString() });
  console.log(`✓ launch areas opened: ${INITIAL_LAUNCH_AREAS.join(', ')}`);
}
const [{ n }] = (await db.execute(sql`select count(*)::int as n from locations`)) as unknown as [{ n: number }];
console.log(`✓ reference data: ${locCount} locations (${n} in table), ${CATEGORIES.length} categories, ${AMENITIES.length} amenities`);
await client.end();
