import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { createDb } from '@makan/db';
import type { AuthTokens, ListResponse, ListingStats, NotificationItem, SavedSearch } from '@makan/shared';
import { buildApp } from '../src/app';
import { devAuthConfig } from '../src/lib/auth';
import { runSavedSearchAlerts } from '../src/lib/alerts';

const { db, client } = createDb(process.env.TEST_DATABASE_URL, { max: 4 });
let app: Awaited<ReturnType<typeof buildApp>>;
beforeAll(async () => { app = await buildApp({ db, auth: devAuthConfig(), rateLimits: false }); });
afterAll(async () => { await app.close(); await client.end(); });

let seq = Math.floor(Math.random() * 9_000_000);
const newPhone = () => `0157${String(1_000_000 + (seq++ % 8_999_999)).padStart(7, '0')}`;
const BROWSER = 'Mozilla/5.0 (Linux; Android 14) Chrome/130 Mobile';

async function call<T = any>(method: string, url: string, o: { token?: string; body?: unknown; ua?: string; ip?: string } = {}) {
  const res = await app.inject({
    method: method as 'GET', url, payload: o.body as object | undefined, remoteAddress: o.ip ?? '10.0.0.1',
    headers: { 'user-agent': o.ua ?? BROWSER, ...(o.token ? { authorization: `Bearer ${o.token}` } : {}) },
  });
  return { status: res.statusCode, body: (res.body ? res.json() : undefined) as T };
}
async function user() {
  const phone = newPhone();
  const req = await call<{ devCode: string }>('POST', '/v1/auth/otp/request', { body: { phone } });
  const res = await call<AuthTokens>('POST', '/v1/auth/otp/verify', { body: { phone, code: req.body.devCode, platform: 'android' } });
  await call('PATCH', '/v1/me', { token: res.body.accessToken, body: { name: 'مستخدم تجريبي' } });
  return { token: res.body.accessToken, id: res.body.user.id };
}


/** Metres between two points (same formula as the web cards). */
const dist = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 6_371_000 * 2 * Math.asin(Math.sqrt(h));
};

let here: { lat: number; lng: number; ref: string; id: string };
let owner: Awaited<ReturnType<typeof user>>;
let visitor: Awaited<ReturnType<typeof user>>;

beforeAll(async () => {
  [owner, visitor] = await Promise.all([user(), user()]);
  // Stand next to a live listing: 40 m north of its pin.
  const pub = await call<ListResponse>('GET', '/v1/listings?purpose=rent&pageSize=50');
  const c = pub.body.items[Math.floor(Math.random() * pub.body.items.length)]!;
  const rows = (await db.execute(sql`UPDATE listings SET owner_user_id = ${owner.id} WHERE ref_code = ${c.ref} RETURNING id`)) as unknown as Array<{ id: string }>;
  here = { lat: c.lat + 40 / 111_320, lng: c.lng, ref: c.ref, id: rows[0]!.id };
});

describe('near me', () => {
  it('finds listings inside the circle only, nearest first', async () => {
    const r = await call<ListResponse>('GET', `/v1/listings?purpose=rent&nearLat=${here.lat}&nearLng=${here.lng}&nearRadius=1000&sort=nearest&pageSize=50`);
    expect(r.status).toBe(200);
    expect(r.body.items[0]!.ref).toBe(here.ref);
    const d = r.body.items.map((c) => dist(here, c));
    expect(Math.max(...d)).toBeLessThanOrEqual(1001);
    expect(d).toEqual([...d].sort((a, b) => a - b));
    // A smaller circle holds a subset; the map honours the same circle.
    const small = await call<ListResponse>('GET', `/v1/listings?purpose=rent&nearLat=${here.lat}&nearLng=${here.lng}&nearRadius=100&pageSize=50`);
    expect(small.body.total).toBeGreaterThanOrEqual(1);
    expect(small.body.total).toBeLessThanOrEqual(r.body.total);
    const box = `${here.lng - 0.05},${here.lat - 0.05},${here.lng + 0.05},${here.lat + 0.05}`;
    const map = await call<{ total: number }>('GET', `/v1/map/listings?purpose=rent&nearLat=${here.lat}&nearLng=${here.lng}&nearRadius=100&bbox=${box}&zoom=16`);
    expect(map.body.total).toBe(small.body.total);
  });

  it('is empty far from any listing, and rejects bad circles', async () => {
    const far = await call<ListResponse>('GET', '/v1/listings?purpose=rent&nearLat=24.09&nearLng=32.9&nearRadius=500');
    expect(far.body.total).toBe(0);
    expect((await call('GET', `/v1/listings?purpose=rent&nearLat=${here.lat}&nearLng=${here.lng}&nearRadius=50`)).status).toBe(400);
    expect((await call('GET', '/v1/listings?purpose=rent&nearLat=48.85&nearLng=2.35&nearRadius=500')).status).toBe(400);
    // "Nearest" without a point falls back to the usual order.
    expect((await call('GET', '/v1/listings?purpose=rent&sort=nearest')).status).toBe(200);
  });

  it('alerts a saved "near me" search only about listings inside its circle', async () => {
    const filters = { purpose: 'rent', nearLat: here.lat, nearLng: here.lng, nearRadius: 300 };
    const s = await call<SavedSearch>('POST', '/v1/me/saved-searches', { token: visitor.token, body: { name: 'حوالين الشارع', filters, notify: 'instant' } });
    expect(s.status).toBe(201);
    expect(s.body.filters).toMatchObject(filters);
    await db.execute(sql`UPDATE saved_searches SET last_checked_at = now() - interval '1 hour' WHERE id = ${s.body.id}`);
    await db.execute(sql`UPDATE saved_searches SET last_checked_at = now() WHERE id <> ${s.body.id}`);
    // One new listing at the spot, one far away (same purpose): only the first is announced.
    const far = (await db.execute(sql`
      SELECT ref_code FROM listings WHERE purpose = 'rent' AND status = 'active'
        AND NOT ST_DWithin(display_location, ST_SetSRID(ST_MakePoint(${here.lng}, ${here.lat}), 4326)::geography, 5000) LIMIT 1`)) as unknown as Array<{ ref_code: string }>;
    await db.execute(sql`UPDATE listings SET published_at = now() - interval '5 minutes' WHERE ref_code IN (${here.ref}, ${far[0]!.ref_code})`);
    await runSavedSearchAlerts(db);
    const n = await call<{ items: NotificationItem[] }>('GET', '/v1/me/notifications', { token: visitor.token });
    const alert = n.body.items.find((i) => i.type === 'saved_search_matches' && i.payload.searchId === s.body.id);
    expect(alert?.payload.refs).toContain(here.ref);
    expect(alert?.payload.refs).not.toContain(far[0]!.ref_code);
  });
});

describe('building sign', () => {
  it('counts a scan once a day per person, as a view too, and shows it to the owner', async () => {
    const scan = (o: Parameters<typeof call>[2] = {}) => call<{ counted: boolean }>('POST', `/v1/listings/${here.ref}/view`, { body: { source: 'sign' }, ...o });
    const before = await call<ListingStats>('GET', `/v1/me/listings/${here.id}/stats?days=7`, { token: owner.token });
    expect((await scan({ ip: '10.2.0.1' })).body.counted).toBe(true);
    expect((await scan({ ip: '10.2.0.1' })).body.counted).toBe(false);
    expect((await scan({ ip: '10.2.0.2' })).body.counted).toBe(true);
    expect((await scan({ token: owner.token })).body.counted).toBe(false);
    // Someone who saw the listing earlier today and then scans the sign: one scan, no second view.
    await call('POST', `/v1/listings/${here.ref}/view`, { ip: '10.2.0.3' });
    expect((await scan({ ip: '10.2.0.3' })).body.counted).toBe(false);
    expect((await call('POST', `/v1/listings/${here.ref}/view`, { body: { source: 'poster' } })).status).toBe(400);

    const after = await call<ListingStats>('GET', `/v1/me/listings/${here.id}/stats?days=7`, { token: owner.token });
    expect(after.body.totals.signScans - before.body.totals.signScans).toBe(3);
    expect(after.body.allTime.signScans - before.body.allTime.signScans).toBe(3);
    expect(after.body.days.at(-1)!.signScans).toBeGreaterThanOrEqual(3);
    expect(after.body.totals.views - before.body.totals.views).toBe(3);
  });
});
