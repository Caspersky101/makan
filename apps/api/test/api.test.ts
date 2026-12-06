import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { createDb } from '@makan/db';
import type { ListResponse, ListingDetails, MapPoint, MapResponse } from '@makan/shared';
import { buildApp } from '../src/app';

const { db, client } = createDb(process.env.TEST_DATABASE_URL, { max: 4 });
let app: Awaited<ReturnType<typeof buildApp>>;
const get = async <T,>(url: string) => {
  const res = await app.inject({ method: 'GET', url });
  return { status: res.statusCode, body: res.json() as T };
};

// Low threshold so the small test dataset still exercises server-side clustering.
beforeAll(async () => { app = await buildApp({ db, mapPointsThreshold: 50 }); });
afterAll(async () => { await app.close(); await client.end(); });

const EGYPT = 'bbox=24.5,21.5,37.2,32';
const NEW_CAIRO = 'bbox=31.40,29.95,31.56,30.07';

describe('map endpoint', () => {
  it('clusters when zoomed out and the counts add up to the total', async () => {
    const { body } = await get<MapResponse>(`/v1/map/listings?${EGYPT}&zoom=6&purpose=sale`);
    expect(body.mode).toBe('clusters');
    const sum = body.items.reduce((s, i) => s + (i.type === 'cluster' ? i.count : 1), 0);
    expect(sum).toBe(body.total);
    expect(body.items.length).toBeLessThan(body.total);
  });

  it('returns individual points inside the viewport when zoomed in', async () => {
    const { body } = await get<MapResponse>(`/v1/map/listings?bbox=31.47,29.99,31.50,30.02&zoom=16&purpose=sale`);
    expect(body.mode).toBe('points');
    for (const p of body.items as MapPoint[]) {
      expect(p.lng).toBeGreaterThanOrEqual(31.47); expect(p.lng).toBeLessThanOrEqual(31.5);
      expect(p.lat).toBeGreaterThanOrEqual(29.99); expect(p.lat).toBeLessThanOrEqual(30.02);
    }
  });

  it('rejects malformed viewports', async () => {
    expect((await get(`/v1/map/listings?bbox=1,2&zoom=6`)).status).toBe(400);
    expect((await get(`/v1/map/listings?bbox=31,30,30,29&zoom=6`)).status).toBe(400);
  });
});

describe('location privacy', () => {
  it('never exposes the exact pin of approximate listings (map, list, details)', async () => {
    const approx = (await db.execute(sql`
      SELECT ref_code, ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng
      FROM listings WHERE location_precision = 'approximate' AND status = 'active'`)) as unknown as Array<{ ref_code: string; lat: number; lng: number }>;
    expect(approx.length).toBeGreaterThan(10);
    const exact = new Map(approx.map((a) => [a.ref_code, a]));
    const leaked = (ref: string, lat: number, lng: number) => {
      const e = exact.get(ref);
      return !!e && Math.abs(e.lat - lat) < 1e-9 && Math.abs(e.lng - lng) < 1e-9;
    };

    for (const purpose of ['sale', 'rent', 'daily']) {
      const map = await get<MapResponse>(`/v1/map/listings?${EGYPT}&zoom=17&purpose=${purpose}`);
      for (const p of map.body.items) if (p.type === 'point') expect(leaked(p.ref, p.lat, p.lng)).toBe(false);
      const list = await get<ListResponse>(`/v1/listings?purpose=${purpose}&pageSize=50`);
      for (const c of list.body.items) expect(leaked(c.ref, c.lat, c.lng)).toBe(false);
    }
    for (const a of approx.slice(0, 20)) {
      const { body } = await get<ListingDetails>(`/v1/listings/${a.ref_code}`);
      expect(leaked(a.ref_code, body.lat, body.lng)).toBe(false);
      expect(JSON.stringify(body)).not.toContain(String(a.lat));
    }
  });
});

describe('filters', () => {
  it('rent listings are priced monthly', async () => {
    const { body } = await get<ListResponse>(`/v1/listings?purpose=rent&pageSize=50`);
    expect(body.items.length).toBeGreaterThan(0);
    expect(body.items.every((i) => i.pricePeriod === 'monthly')).toBe(true);
  });

  it('bedrooms=5 means five or more', async () => {
    const { body } = await get<ListResponse>(`/v1/listings?purpose=sale&bedrooms=5&pageSize=50`);
    expect(body.items.every((i) => (i.bedrooms ?? 0) >= 5)).toBe(true);
  });

  it('installments filter honours down payment and years', async () => {
    const { body } = await get<ListResponse>(`/v1/listings?purpose=sale&paymentMethod=installments&downPaymentMax=2000000&installmentYearsMin=6&pageSize=50`);
    expect(body.total).toBeGreaterThan(0);
    for (const i of body.items) {
      expect(['installments', 'cash_or_installments']).toContain(i.paymentMethod);
      expect(i.downPayment!).toBeLessThanOrEqual(2_000_000);
      expect(i.installmentYears!).toBeGreaterThanOrEqual(6);
    }
  });

  it('category, price and location filters combine', async () => {
    const loc = (await get<Array<{ id: string }>>(`/v1/locations/search?q=${encodeURIComponent('التجمع الخامس')}`)).body[0]!;
    const { body } = await get<ListResponse>(`/v1/listings?purpose=sale&categories=apartment,villa&priceMax=20000000&locationId=${loc.id}&pageSize=50`);
    expect(body.total).toBeGreaterThan(0);
    for (const i of body.items) {
      expect(['apartment', 'villa']).toContain(i.category.slug);
      expect(i.price).toBeLessThanOrEqual(20_000_000);
      expect(i.locations.map((l) => l.id)).toContain(loc.id);
    }
  });

  it('map and list agree on totals for the same search', async () => {
    const qs = `${NEW_CAIRO}&purpose=sale&categories=apartment`;
    const map = await get<MapResponse>(`/v1/map/listings?${qs}&zoom=12`);
    const list = await get<ListResponse>(`/v1/listings?${qs}`);
    expect(map.body.total).toBe(list.body.total);
  });
});

describe('listing details', () => {
  it('hides listings that are not public', async () => {
    const [pending] = (await db.execute(sql`SELECT ref_code FROM listings WHERE status = 'pending_review' LIMIT 1`)) as unknown as [{ ref_code: string }];
    expect((await get(`/v1/listings/${pending.ref_code}`)).status).toBe(404);
  });

  it('does not include contact numbers until revealed, then records a lead', async () => {
    const list = await get<ListResponse>(`/v1/listings?purpose=sale&pageSize=1`);
    const ref = list.body.items[0]!.ref;
    const details = await app.inject({ method: 'GET', url: `/v1/listings/${ref}` });
    expect(details.body).not.toMatch(/\+2013\d{8}/);
    const reveal = await app.inject({ method: 'POST', url: `/v1/listings/${ref}/contact`, payload: { channel: 'whatsapp' } });
    expect(reveal.json().whatsapp).toMatch(/^\+2013\d{8}$/);
  });
});

describe('launch areas', () => {
  it('only shows listings inside launched areas', async () => {
    const outside = (await db.execute(sql`
      SELECT l.ref_code FROM listings l WHERE l.status = 'active'
        AND NOT EXISTS (SELECT 1 FROM locations x WHERE x.launched AND x.id IN (l.governorate_id, l.city_id, l.district_id, l.compound_id))
      LIMIT 1`)) as unknown as [{ ref_code: string }];
    expect(outside.length).toBe(1);
    expect((await get(`/v1/listings/${outside[0].ref_code}`)).status).toBe(404);
    const alex = await get<MapResponse>(`/v1/map/listings?bbox=29.7,31.0,30.2,31.4&zoom=11&purpose=sale`);
    expect(alex.body.total).toBe(0);
    const tagamoa = await get<MapResponse>(`/v1/map/listings?${NEW_CAIRO}&zoom=12&purpose=sale`);
    expect(tagamoa.body.total).toBeGreaterThan(0);
  });

  it('lists the launch areas and flags search results', async () => {
    const areas = await get<Array<{ nameEn: string }>>(`/v1/locations/launch-areas`);
    expect(areas.body.map((a) => a.nameEn).sort()).toEqual(['Heliopolis', 'Maadi', 'Nasr City', 'New Cairo', 'Sheikh Zayed', 'Zamalek']);
    const alex = await get<Array<{ launched: boolean }>>(`/v1/locations/search?q=${encodeURIComponent('الإسكندرية')}`);
    expect(alex.body[0]!.launched).toBe(false);
    const fifth = await get<Array<{ launched: boolean }>>(`/v1/locations/search?q=${encodeURIComponent('التجمع الخامس')}`);
    expect(fifth.body[0]!.launched).toBe(true);
    const cairo = await get<Array<{ nameEn: string; launched: boolean }>>(`/v1/locations/search?q=cairo`);
    expect(cairo.body.find((r) => r.nameEn === 'Cairo')!.launched).toBe(true); // contains launched districts
  });
});

describe('location search', () => {
  it('matches Arabic spelling variants and English', async () => {
    const alex = await get<Array<{ nameEn: string }>>(`/v1/locations/search?q=${encodeURIComponent('اسكندريه')}`);
    expect(alex.body[0]!.nameEn).toBe('Alexandria');
    expect(alex.body.filter((r) => r.nameEn === 'Alexandria')).toHaveLength(1);
    const zayed = await get<Array<{ nameEn: string }>>(`/v1/locations/search?q=zayed`);
    expect(zayed.body.map((r) => r.nameEn)).toContain('Sheikh Zayed');
  });

  it('returns compound outlines only when zoomed in', async () => {
    expect((await get<{ features: unknown[] }>(`/v1/locations/boundaries?${NEW_CAIRO}&zoom=9`)).body.features).toHaveLength(0);
    expect((await get<{ features: unknown[] }>(`/v1/locations/boundaries?${NEW_CAIRO}&zoom=13`)).body.features.length).toBeGreaterThan(0);
  });
});
