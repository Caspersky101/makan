import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { createDb } from '@makan/db';
import type { AuthTokens, ContactFeedbackState, ListResponse, ListingDetails, MyListingDraft, NotificationItem } from '@makan/shared';
import { buildApp } from '../src/app';
import { devAuthConfig } from '../src/lib/auth';
import { computeSignals } from '../src/lib/moderation';

const { db, client } = createDb(process.env.TEST_DATABASE_URL, { max: 4 });
let app: Awaited<ReturnType<typeof buildApp>>;
beforeAll(async () => { app = await buildApp({ db, auth: devAuthConfig(), rateLimits: false }); });
afterAll(async () => { await app.close(); await client.end(); });

let seq = Math.floor(Math.random() * 9_000_000);
const newPhone = () => `0158${String(1_000_000 + (seq++ % 8_999_999)).padStart(7, '0')}`;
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
  return { token: res.body.accessToken, id: res.body.user.id, phone: res.body.user.phone };
}

const NEW_CAIRO_PIN = { lat: 30.0081, lng: 31.4902 };
const status = async (id: string) => ((await db.execute(sql`SELECT status FROM listings WHERE id = ${id}`)) as unknown as Array<{ status: string }>)[0]!.status;

/** Hand a live demo listing in an open area to `ownerId`. */
async function liveListing(ownerId: string) {
  const pub = await call<ListResponse>('GET', '/v1/listings?purpose=rent&pageSize=50');
  const mine = new Set(((await db.execute(sql`SELECT ref_code FROM listings WHERE NOT is_demo`)) as unknown as Array<{ ref_code: string }>).map((r) => r.ref_code));
  const pool = pub.body.items.filter((c) => !mine.has(c.ref));
  const ref = pool[Math.floor(Math.random() * pool.length)]!.ref;
  const rows = (await db.execute(sql`
    UPDATE listings SET owner_user_id = ${ownerId}, status = 'active' WHERE ref_code = ${ref} RETURNING id`)) as unknown as Array<{ id: string }>;
  await db.execute(sql`DELETE FROM contact_feedback WHERE listing_id = ${rows[0]!.id}`);
  return { id: rows[0]!.id, ref };
}

describe('contact numbers', () => {
  it('are the account\'s own number', async () => {
    const owner = await user();
    const d = await call<MyListingDraft>('POST', '/v1/me/listings', { token: owner.token, body: { purpose: 'rent', categorySlug: 'apartment', ...NEW_CAIRO_PIN } });
    expect(d.body.contactPhone).toBe(owner.phone);
    const other = await call('PATCH', `/v1/me/listings/${d.body.id}`, { token: owner.token, body: { contactPhone: '01099887766' } });
    expect(other.status).toBe(422);
    expect(other.body.error).toBe('contact_must_be_account_phone');
    expect((await call('PATCH', `/v1/me/listings/${d.body.id}`, { token: owner.token, body: { contactWhatsapp: '01099887766' } })).status).toBe(422);
    expect((await call('PATCH', `/v1/me/listings/${d.body.id}`, { token: owner.token, body: { contactPhone: owner.phone, contactWhatsapp: null } })).status).toBe(200);
  });
});

describe('what people who contacted say', () => {
  it('only counts people who really contacted, and shows "confirmed owner" after two', async () => {
    const owner = await user();
    const l = await liveListing(owner.id);
    const [a, b, c] = await Promise.all([user(), user(), user()]);
    expect((await call<ContactFeedbackState>('GET', `/v1/me/contact-feedback/${l.ref}`, { token: a.token })).body).toEqual({ eligible: false, verdict: null });
    expect((await call('PUT', `/v1/me/contact-feedback/${l.ref}`, { token: a.token, body: { verdict: 'broker' } })).status).toBe(403);
    expect((await call('PUT', `/v1/me/contact-feedback/${l.ref}`, { body: { verdict: 'owner' } })).status).toBe(401);
    // The owner cannot vouch for themselves.
    await call('POST', `/v1/listings/${l.ref}/contact`, { token: owner.token, body: { channel: 'call' } });
    expect((await call('PUT', `/v1/me/contact-feedback/${l.ref}`, { token: owner.token, body: { verdict: 'owner' } })).status).toBe(403);

    for (const p of [a, b, c]) await call('POST', `/v1/listings/${l.ref}/contact`, { token: p.token, body: { channel: 'whatsapp' } });
    expect((await call<ContactFeedbackState>('GET', `/v1/me/contact-feedback/${l.ref}`, { token: a.token })).body).toEqual({ eligible: true, verdict: null });
    expect((await call('PUT', `/v1/me/contact-feedback/${l.ref}`, { token: a.token, body: { verdict: 'owner' } })).status).toBe(200);
    await app.cache.clear();
    expect((await call<ListingDetails>('GET', `/v1/listings/${l.ref}`)).body.confirmedOwnerBy).toBe(0); // one is not enough
    await call('PUT', `/v1/me/contact-feedback/${l.ref}`, { token: b.token, body: { verdict: 'owner' } });
    await app.cache.clear();
    expect((await call<ListingDetails>('GET', `/v1/listings/${l.ref}`)).body.confirmedOwnerBy).toBe(2);
    expect((await computeSignals(db, [l.id])).get(l.id)!.map((s) => s.code)).toContain('contacts_confirm_owner');

    // One "broker" hides the confirmation, files a report and flags it for moderators.
    const r = await call('PUT', `/v1/me/contact-feedback/${l.ref}`, { token: c.token, body: { verdict: 'broker' } });
    expect(r.body).toMatchObject({ verdict: 'broker', sentToReview: false });
    await app.cache.clear();
    expect((await call<ListingDetails>('GET', `/v1/listings/${l.ref}`)).body.confirmedOwnerBy).toBe(0);
    const reports = (await db.execute(sql`SELECT count(*)::int AS n FROM reports WHERE listing_id = ${l.id} AND reporter_id = ${c.id} AND reason = 'broker'`)) as unknown as Array<{ n: number }>;
    expect(reports[0]!.n).toBe(1);
    const sig = (await computeSignals(db, [l.id])).get(l.id)!;
    expect(sig.find((s) => s.code === 'contacts_say_broker')).toMatchObject({ level: 'high', detail: { count: 1, confirmedOwner: 2 } });
    // Changing one's answer replaces it (no double counting).
    await call('PUT', `/v1/me/contact-feedback/${l.ref}`, { token: c.token, body: { verdict: 'no_answer' } });
    expect((await call<ContactFeedbackState>('GET', `/v1/me/contact-feedback/${l.ref}`, { token: c.token })).body.verdict).toBe('no_answer');
  });

  it(`sends a live listing back to review when ${3} people who contacted say "broker"`, async () => {
    const owner = await user();
    const l = await liveListing(owner.id);
    const people = await Promise.all([user(), user(), user()]);
    let last: any;
    for (const p of people) {
      await call('POST', `/v1/listings/${l.ref}/contact`, { token: p.token, body: { channel: 'call' } });
      last = (await call('PUT', `/v1/me/contact-feedback/${l.ref}`, { token: p.token, body: { verdict: 'broker' } })).body;
    }
    expect(last.sentToReview).toBe(true);
    expect(await status(l.id)).toBe('pending_review');
    const n = await call<{ items: NotificationItem[] }>('GET', '/v1/me/notifications', { token: owner.token });
    expect(n.body.items.find((i) => i.type === 'listing_broker_review')?.payload).toMatchObject({ ref: l.ref });
    expect((await call('GET', `/v1/listings/${l.ref}`)).status).toBe(404);
  });
});

describe('broker wording', () => {
  it('is flagged for moderators, while "no brokers" is not', async () => {
    const owner = await user();
    const l = await liveListing(owner.id);
    await db.execute(sql`UPDATE listings SET description = 'متوفر لدينا وحدات أخرى، عمولة المكتب 2.5%' WHERE id = ${l.id}`);
    expect((await computeSignals(db, [l.id])).get(l.id)!.find((s) => s.code === 'broker_wording')?.detail).toMatchObject({ kinds: expect.arrayContaining(['we_have', 'commission']) });
    await db.execute(sql`UPDATE listings SET description = 'من المالك مباشرة بدون عمولة، ممنوع السماسرة' WHERE id = ${l.id}`);
    expect((await computeSignals(db, [l.id])).get(l.id)!.map((s) => s.code)).not.toContain('broker_wording');
  });
});

describe('marking an account as a broker', () => {
  it('takes its listings down, blocks publishing, and can be undone', async () => {
    const [mod, owner, someone] = await Promise.all([user(), user(), user()]);
    await db.execute(sql`UPDATE users SET role = 'moderator' WHERE id = ${mod.id}`);
    const l = await liveListing(owner.id);
    const body = { broker: true, reason: 'نفس الصور على إعلانات حسابات تانية وطلب عمولة' };
    expect((await call('POST', `/v1/admin/users/${owner.id}/broker`, { token: someone.token, body })).status).toBe(403);
    const r = await call('POST', `/v1/admin/users/${owner.id}/broker`, { token: mod.token, body });
    expect(r.status).toBe(200);
    expect(r.body.archivedListings).toBeGreaterThanOrEqual(1);
    expect(await status(l.id)).toBe('archived');
    const n = await call<{ items: NotificationItem[] }>('GET', '/v1/me/notifications', { token: owner.token });
    expect(n.body.items.map((i) => i.type)).toContain('account_marked_broker');

    // No way back on their own: not by switching the account type, not by publishing.
    expect((await call('PATCH', '/v1/me', { token: owner.token, body: { accountType: 'owner' } })).status).toBe(403);
    const d = await call<MyListingDraft>('POST', '/v1/me/listings', { token: owner.token, body: { purpose: 'rent', categorySlug: 'apartment', ...NEW_CAIRO_PIN } });
    await call('PATCH', `/v1/me/listings/${d.body.id}`, { token: owner.token, body: { areaM2: 120, bedrooms: 2, bathrooms: 1, floor: 2, furnishing: 'furnished', price: 30_000, description: 'شقة مفروشة بالكامل قريبة من الخدمات والمواصلات والجامعة', buildingNo: '7', streetName: 'شارع النرجس' } });
    await call('POST', `/v1/me/listings/${d.body.id}/verify-location`, { token: owner.token, body: { ...NEW_CAIRO_PIN, accuracy: 10 } });
    await db.execute(sql`INSERT INTO listing_media (id, listing_id, storage_key, status) SELECT gen_random_uuid(), ${d.body.id}, 'x/' || g || '.webp', 'ready' FROM generate_series(1, 3) g`);
    const sub = await call('POST', `/v1/me/listings/${d.body.id}/submit`, { token: owner.token, body: { ownerDeclaration: true } });
    expect(sub.status).toBe(403);
    expect(sub.body.error).toBe('brokers_not_open_yet');
    // Browsing still works.
    expect((await call('GET', '/v1/me/favorites', { token: owner.token })).status).toBe(200);

    const undo = await call('POST', `/v1/admin/users/${owner.id}/broker`, { token: mod.token, body: { broker: false, reason: 'اتضح إنه المالك' } });
    expect(undo.body).toMatchObject({ broker: false });
    expect((await call('POST', `/v1/me/listings/${d.body.id}/submit`, { token: owner.token, body: { ownerDeclaration: true } })).status).toBe(200);
  });
});
