import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { createDb } from '@makan/db';
import type { AuthTokens, FavoritesResponse, ListResponse, ListingStats, NotificationItem, SavedSearch } from '@makan/shared';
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
const counters = async (id: string) => ((await db.execute(sql`
  SELECT l.views_count AS v, l.leads_count AS l, l.favorites_count AS f,
    coalesce((SELECT views FROM listing_daily_stats WHERE listing_id = l.id AND day = (now() AT TIME ZONE 'Africa/Cairo')::date), 0) AS dv
  FROM listings l WHERE l.id = ${id}`)) as unknown as Array<{ v: number; l: number; f: number; dv: number }>)[0]!;

let owner: Awaited<ReturnType<typeof user>>;
let visitor: Awaited<ReturnType<typeof user>>;
let listing: { id: string; ref: string };

beforeAll(async () => {
  [owner, visitor] = await Promise.all([user(), user()]);
  // Hand a live demo listing in an open area to the test owner.
  const pub = await call<ListResponse>('GET', '/v1/listings?purpose=sale&pageSize=50');
  const ref = pub.body.items[Math.floor(Math.random() * pub.body.items.length)]!.ref;
  const rows = (await db.execute(sql`UPDATE listings SET owner_user_id = ${owner.id} WHERE ref_code = ${ref} RETURNING id`)) as unknown as Array<{ id: string }>;
  listing = { id: rows[0]!.id, ref };
});

describe('view counting', () => {
  it('counts a visitor once a day, and not bots or the owner', async () => {
    const before = await counters(listing.id);
    const view = (o: Parameters<typeof call>[2] = {}) => call<{ counted: boolean }>('POST', `/v1/listings/${listing.ref}/view`, o);
    expect((await view({ ip: '10.1.1.1' })).body.counted).toBe(true);
    expect((await view({ ip: '10.1.1.1' })).body.counted).toBe(false);
    expect((await view({ ip: '10.1.1.2' })).body.counted).toBe(true);
    expect((await view({ token: visitor.token })).body.counted).toBe(true);
    expect((await view({ token: visitor.token, ip: '10.9.9.9' })).body.counted).toBe(false); // same person
    expect((await view({ ua: 'Googlebot/2.1 (+http://www.google.com/bot.html)' })).body.counted).toBe(false);
    expect((await view({ token: owner.token })).body.counted).toBe(false);
    const after = await counters(listing.id);
    expect(after.v - before.v).toBe(3);
    expect(after.dv - before.dv).toBe(3);
    expect((await call('POST', '/v1/listings/D-999999999/view')).status).toBe(404);
  });
});

describe('favorites', () => {
  it('saves once, lists, and removes', async () => {
    const before = await counters(listing.id);
    expect((await call('PUT', `/v1/me/favorites/${listing.ref}`)).status).toBe(401);
    expect((await call('PUT', `/v1/me/favorites/${listing.ref}`, { token: visitor.token })).status).toBe(200);
    expect((await call('PUT', `/v1/me/favorites/${listing.ref}`, { token: visitor.token })).status).toBe(200);
    expect((await counters(listing.id)).f - before.f).toBe(1);
    expect((await call<string[]>('GET', '/v1/me/favorites/refs', { token: visitor.token })).body).toContain(listing.ref);
    const fav = await call<FavoritesResponse>('GET', '/v1/me/favorites', { token: visitor.token });
    expect(fav.body.items.map((c) => c.ref)).toContain(listing.ref);

    // A listing that goes off the market is counted as unavailable, not shown.
    await db.execute(sql`UPDATE listings SET status = 'paused' WHERE id = ${listing.id}`);
    const paused = await call<FavoritesResponse>('GET', '/v1/me/favorites', { token: visitor.token });
    expect(paused.body.items.map((c) => c.ref)).not.toContain(listing.ref);
    expect(paused.body.unavailable).toBe(1);
    await db.execute(sql`UPDATE listings SET status = 'active' WHERE id = ${listing.id}`);

    expect((await call('DELETE', `/v1/me/favorites/${listing.ref}`, { token: visitor.token })).status).toBe(200);
    expect((await call<string[]>('GET', '/v1/me/favorites/refs', { token: visitor.token })).body).not.toContain(listing.ref);
    expect((await counters(listing.id)).f).toBe(before.f);
    // Saved again for the stats below.
    await call('PUT', `/v1/me/favorites/${listing.ref}`, { token: visitor.token });
  });
});

describe('contacts and owner statistics', () => {
  it('records who asked for the number, but not the owner', async () => {
    const before = await counters(listing.id);
    await call('POST', `/v1/listings/${listing.ref}/contact`, { token: visitor.token, body: { channel: 'whatsapp' } });
    await call('POST', `/v1/listings/${listing.ref}/contact`, { body: { channel: 'call' } });
    await call('POST', `/v1/listings/${listing.ref}/contact`, { token: owner.token, body: { channel: 'call' } });
    expect((await counters(listing.id)).l - before.l).toBe(2);
    const who = (await db.execute(sql`SELECT user_id FROM leads WHERE listing_id = ${listing.id} AND channel = 'whatsapp' ORDER BY created_at DESC LIMIT 1`)) as unknown as Array<{ user_id: string }>;
    expect(who[0]!.user_id).toBe(visitor.id);
  });

  it('shows the owner a daily series and totals for the period', async () => {
    const r = await call<ListingStats>('GET', `/v1/me/listings/${listing.id}/stats?days=14`, { token: owner.token });
    expect(r.status).toBe(200);
    expect(r.body.days).toHaveLength(14);
    const today = r.body.days.at(-1)!;
    expect(today.views).toBeGreaterThanOrEqual(3);
    expect(today.leads).toBeGreaterThanOrEqual(2);
    expect(today.favorites).toBeGreaterThanOrEqual(1);
    expect(r.body.totals).toMatchObject({ calls: expect.any(Number), whatsapp: expect.any(Number) });
    expect(r.body.totals.calls + r.body.totals.whatsapp).toBe(r.body.totals.leads);
    expect((await call('GET', `/v1/me/listings/${listing.id}/stats`, { token: visitor.token })).status).toBe(404);
  });
});

describe('saved searches and alerts', () => {
  let saved: SavedSearch;

  it('saves a search with the same filters as the map and counts matches', async () => {
    const loc = (await db.execute(sql`SELECT city_id FROM listings WHERE id = ${listing.id}`)) as unknown as Array<{ city_id: string }>;
    const filters = { purpose: 'sale', locationId: loc[0]!.city_id };
    expect((await call('POST', '/v1/me/saved-searches', { token: visitor.token, body: { name: 'x', filters: { purpose: 'buy' } } })).status).toBe(400);
    const r = await call<SavedSearch>('POST', '/v1/me/saved-searches', { token: visitor.token, body: { name: 'شقق في المدينة', filters, notify: 'instant' } });
    expect(r.status).toBe(201);
    saved = r.body;
    const list = await call<ListResponse>('GET', `/v1/listings?purpose=sale&locationId=${filters.locationId}&pageSize=1`);
    expect(saved.total).toBe(list.body.total);
    expect(saved.newSince).toBe(0);
    expect((await call<SavedSearch[]>('GET', '/v1/me/saved-searches', { token: visitor.token })).body.map((s) => s.id)).toEqual([saved.id]);
    expect((await call('GET', '/v1/me/saved-searches', { token: owner.token })).body).toEqual([]);
  });

  it('alerts once about a newly published match', async () => {
    await db.execute(sql`UPDATE saved_searches SET last_checked_at = now() - interval '1 hour', updated_at = now() - interval '1 hour' WHERE id = ${saved.id}`);
    await db.execute(sql`UPDATE saved_searches SET last_checked_at = now() WHERE id <> ${saved.id}`);
    const fresh = (await db.execute(sql`
      UPDATE listings SET published_at = now() - interval '5 minutes'
      WHERE id = (SELECT id FROM listings WHERE city_id = ${saved.filters.locationId!} AND purpose = 'sale' AND status = 'active' AND owner_user_id <> ${visitor.id} AND id <> ${listing.id} LIMIT 1)
      RETURNING ref_code`)) as unknown as Array<{ ref_code: string }>;
    expect(await runSavedSearchAlerts(db)).toBeGreaterThanOrEqual(1);
    const n = await call<{ items: NotificationItem[] }>('GET', '/v1/me/notifications', { token: visitor.token });
    const alert = n.body.items.find((i) => i.type === 'saved_search_matches');
    expect(alert?.payload).toMatchObject({ searchId: saved.id, title: 'شقق في المدينة' });
    expect(alert?.payload.refs).toContain(fresh[0]!.ref_code);
    const list = await call<SavedSearch[]>('GET', '/v1/me/saved-searches', { token: visitor.token });
    expect(list.body[0]!.newSince).toBeGreaterThanOrEqual(1);

    // Nothing new since: no second alert. Marking as seen resets the count.
    await runSavedSearchAlerts(db);
    const again = await call<{ items: NotificationItem[] }>('GET', '/v1/me/notifications', { token: visitor.token });
    expect(again.body.items.filter((i) => i.type === 'saved_search_matches')).toHaveLength(1);
    const seen = await call<SavedSearch>('PATCH', `/v1/me/saved-searches/${saved.id}`, { token: visitor.token, body: { seen: true, notify: 'off' } });
    expect(seen.body).toMatchObject({ newSince: 0, notify: 'off' });
  });

  it('only the owner can change or delete a saved search', async () => {
    expect((await call('DELETE', `/v1/me/saved-searches/${saved.id}`, { token: owner.token })).status).toBe(404);
    expect((await call('DELETE', `/v1/me/saved-searches/${saved.id}`, { token: visitor.token })).status).toBe(204);
  });
});
