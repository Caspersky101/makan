import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { sql } from 'drizzle-orm';
import { createDb } from '@makan/db';
import type { AdminStats, AuthTokens, MeResponse, MyListingDraft, MyListingSummary, NotificationItem } from '@makan/shared';
import { buildApp } from '../src/app';
import { devAuthConfig } from '../src/lib/auth';
import { localDiskStorage } from '../src/lib/storage';
import { dHash } from '../src/lib/images';
import { expireListings } from '../src/lib/moderation';

const { db, client } = createDb(process.env.TEST_DATABASE_URL, { max: 4 });
let app: Awaited<ReturnType<typeof buildApp>>;
let mediaDir: string;

beforeAll(async () => {
  mediaDir = await mkdtemp(join(tmpdir(), 'makan-media-'));
  app = await buildApp({ db, auth: devAuthConfig(), storage: localDiskStorage(mediaDir), rateLimits: false });
});
afterAll(async () => {
  await app.close();
  await client.end();
  await rm(mediaDir, { recursive: true, force: true });
});

let seq = Math.floor(Math.random() * 9_000_000);
const newPhone = () => `0156${String(1_000_000 + (seq++ % 8_999_999)).padStart(7, '0')}`;

async function call<T = any>(method: string, url: string, opts: { token?: string; body?: unknown } = {}) {
  const res = await app.inject({
    method: method as 'GET', url, payload: opts.body as object | undefined,
    headers: opts.token ? { authorization: `Bearer ${opts.token}` } : {},
  });
  return { status: res.statusCode, body: (res.body ? res.json() : undefined) as T };
}

async function user(role?: 'moderator' | 'admin' | 'super_admin') {
  const phone = newPhone();
  const req = await call<{ devCode: string }>('POST', '/v1/auth/otp/request', { body: { phone } });
  const res = await call<AuthTokens>('POST', '/v1/auth/otp/verify', { body: { phone, code: req.body.devCode, platform: 'android' } });
  const token = res.body.accessToken;
  await call<MeResponse>('PATCH', '/v1/me', { token, body: { name: role ? `مشرف ${role}` : 'مالك تجريبي' } });
  if (role) await db.execute(sql`UPDATE users SET role = ${role} WHERE id = ${res.body.user.id}`);
  return { token, id: res.body.user.id, phone: res.body.user.phone };
}

/** A photo with real detail (seeded noise), so every seed gives a different perceptual hash. */
const noisePhoto = (seed: number, w = 1200, h = 900) => {
  const small = Buffer.alloc(32 * 24 * 3);
  let a = seed >>> 0; // mulberry32
  for (let i = 0; i < small.length; i++) {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    small[i] = ((t ^ (t >>> 14)) >>> 0) & 0xff;
  }
  return sharp(small, { raw: { width: 32, height: 24, channels: 3 } }).resize(w, h, { kernel: 'cubic' }).jpeg({ quality: 90 }).toBuffer();
};

async function upload(token: string, listingId: string, buf: Buffer) {
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(buf)], { type: 'image/jpeg' }), 'photo.jpg');
  const res = await app.inject({ method: 'POST', url: `/v1/me/listings/${listingId}/media`, payload: form, headers: { authorization: `Bearer ${token}` } });
  expect(res.statusCode).toBe(201);
}

const NEW_CAIRO_PIN = { lat: 30.0081, lng: 31.4902 };
let photoSeed = Math.floor(Math.random() * 1e6);

/** A complete listing sent for review. Pass `photos` to reuse specific pictures. */
async function submitted(token: string, opts: { description?: string; photos?: Buffer[] } = {}) {
  const d = (await call<MyListingDraft>('POST', '/v1/me/listings', { token, body: { purpose: 'sale', categorySlug: 'apartment', ...NEW_CAIRO_PIN } })).body;
  await call('PATCH', `/v1/me/listings/${d.id}`, {
    token, body: {
      areaM2: 150, bedrooms: 3, bathrooms: 2, floor: 2, finishing: 'fully_finished', price: 6_500_000, paymentMethod: 'cash',
      completionStatus: 'ready', description: opts.description ?? 'شقة واسعة بحري في عمارة هادئة قريبة من الخدمات والمدارس والمواصلات.',
      buildingNo: '14', streetName: 'شارع التسعين',
    },
  });
  await call('POST', `/v1/me/listings/${d.id}/verify-location`, { token, body: { ...NEW_CAIRO_PIN, accuracy: 10 } });
  for (const p of opts.photos ?? [await noisePhoto(photoSeed++), await noisePhoto(photoSeed++), await noisePhoto(photoSeed++)]) await upload(token, d.id, p);
  const r = await call<MyListingDraft>('POST', `/v1/me/listings/${d.id}/submit`, { token, body: { ownerDeclaration: true } });
  expect(r.status).toBe(200);
  return r.body;
}

describe('perceptual hash', () => {
  it('matches the same photo after resizing and recompression, not a different one', async () => {
    const a = await noisePhoto(1);
    const hash = (b: Buffer) => dHash(sharp(b));
    const same = await sharp(a).resize(700).jpeg({ quality: 55 }).toBuffer();
    const dist = (x: string, y: string) => (BigInt(`0x${x}`) ^ BigInt(`0x${y}`)).toString(2).replace(/0/g, '').length;
    const [ha, hs, hb] = await Promise.all([hash(a), hash(same), hash(await noisePhoto(2))]);
    expect(dist(ha!, hs!)).toBeLessThanOrEqual(6);
    expect(dist(ha!, hb!)).toBeGreaterThan(12);
    // Flat images carry no identity.
    expect(await dHash(sharp({ create: { width: 800, height: 600, channels: 3, background: '#ffffff' } }))).toBeNull();
  });
});

describe('access', () => {
  it('admin endpoints need a staff role, read live from the database', async () => {
    expect((await call('GET', '/v1/admin/stats')).status).toBe(401);
    const u = await user();
    expect((await call('GET', '/v1/admin/stats', { token: u.token })).status).toBe(403);
    // Granted: the same token works at once. Revoked: it stops working at once.
    await db.execute(sql`UPDATE users SET role = 'moderator' WHERE id = ${u.id}`);
    expect((await call<AdminStats>('GET', '/v1/admin/stats', { token: u.token })).status).toBe(200);
    await db.execute(sql`UPDATE users SET role = 'user' WHERE id = ${u.id}`);
    expect((await call('GET', '/v1/admin/stats', { token: u.token })).status).toBe(403);
  });

  it('moderators cannot ban users, change roles or open areas', async () => {
    const mod = await user('moderator');
    const owner = await user();
    expect((await call('POST', `/v1/admin/users/${owner.id}/status`, { token: mod.token, body: { status: 'banned', reason: 'test' } })).status).toBe(403);
    expect((await call('POST', `/v1/admin/users/${owner.id}/role`, { token: mod.token, body: { role: 'moderator' } })).status).toBe(403);
    const areas = await call<Array<{ id: string }>>('GET', '/v1/admin/areas', { token: mod.token });
    expect(areas.status).toBe(200);
    expect((await call('PATCH', `/v1/admin/areas/${areas.body[0]!.id}`, { token: mod.token, body: { launched: true } })).status).toBe(403);
  });
});

describe('review', () => {
  let mod: Awaited<ReturnType<typeof user>>;
  let owner: Awaited<ReturnType<typeof user>>;
  let listing: MyListingDraft;

  beforeAll(async () => {
    mod = await user('moderator');
    owner = await user();
    listing = await submitted(owner.token, { description: 'شقة للبيع للتواصل واتساب 01012345678 أو زوروا موقعنا www.example-homes.com بسرعة' });
  });

  it('the queue shows pending listings, oldest first, with risk signals', async () => {
    const q = await call<{ items: any[] }>('GET', `/v1/admin/listings?q=${listing.ref}`, { token: mod.token });
    expect(q.status).toBe(200);
    const item = q.body.items.find((i) => i.id === listing.id);
    expect(item).toMatchObject({ ref: listing.ref, status: 'pending_review', owner: { id: owner.id } });
    expect(item.signals.map((s: any) => s.code)).toEqual(expect.arrayContaining(['contact_in_text', 'new_account']));
    expect(item.verifiedOnSite).toBe(true); // required before submitting
    expect(item.signals[0].level).toBe('high');
    const all = await call<{ items: any[] }>('GET', '/v1/admin/listings?limit=100', { token: mod.token });
    const times = all.body.items.map((i) => i.submittedAt);
    expect([...times].sort()).toEqual(times);
  });

  it('detail shows private fields to staff: exact pin, owner phone, history', async () => {
    const d = await call<any>('GET', `/v1/admin/listings/${listing.id}`, { token: mod.token });
    expect(d.status).toBe(200);
    expect(d.body.location.lat).toBeCloseTo(NEW_CAIRO_PIN.lat, 6);
    expect(d.body.owner.phone).toBe(owner.phone);
    expect(d.body.media).toHaveLength(3);
    expect(d.body.history.map((h: any) => h.to)).toEqual(['pending_review', 'draft']);
  });

  it('asking for changes tells the owner why and lets them fix and resubmit', async () => {
    expect((await call('POST', `/v1/admin/listings/${listing.id}/review`, { token: mod.token, body: { action: 'reject', reasons: [] } })).status).toBe(400);
    const r = await call('POST', `/v1/admin/listings/${listing.id}/review`, {
      token: mod.token, body: { action: 'request_changes', reasons: ['contact_in_text'], note: 'امسح الرقم واللينك من الوصف' },
    });
    expect(r.body).toEqual({ id: listing.id, status: 'changes_requested' });

    const mine = await call<MyListingSummary[]>('GET', '/v1/me/listings', { token: owner.token });
    const s = mine.body.find((x) => x.id === listing.id)!;
    expect(s.status).toBe('changes_requested');
    expect(s.reviewNote).toContain('فيه أرقام تليفون');
    expect(s.reviewNote).toContain('امسح الرقم');

    const n = await call<{ unread: number; items: NotificationItem[] }>('GET', '/v1/me/notifications', { token: owner.token });
    expect(n.body.unread).toBe(1);
    expect(n.body.items[0]).toMatchObject({ type: 'listing_changes_requested', payload: { ref: listing.ref, reasons: ['contact_in_text'] } });
    await call('POST', '/v1/me/notifications/read', { token: owner.token, body: {} });
    expect((await call<{ unread: number }>('GET', '/v1/me/notifications', { token: owner.token })).body.unread).toBe(0);

    await call('PATCH', `/v1/me/listings/${listing.id}`, { token: owner.token, body: { description: 'شقة للبيع واسعة بحري في عمارة هادئة، تشطيب كامل وقريبة من كل الخدمات.' } });
    expect((await call('POST', `/v1/me/listings/${listing.id}/submit`, { token: owner.token, body: { ownerDeclaration: true } })).status).toBe(200);
    const q = await call<{ items: any[] }>('GET', `/v1/admin/listings?q=${listing.ref}`, { token: mod.token });
    expect(q.body.items[0].signals.map((x: any) => x.code)).not.toContain('contact_in_text');
  });

  it('approval publishes for 90 days and is recorded; a second decision on the same state is refused', async () => {
    const r = await call('POST', `/v1/admin/listings/${listing.id}/review`, { token: mod.token, body: { action: 'approve' } });
    expect(r.body.status).toBe('active');
    expect((await call('GET', `/v1/listings/${listing.ref}`)).status).toBe(200);
    const [l] = (await db.execute(sql`SELECT extract(day FROM expires_at - now())::int AS days, published_at FROM listings WHERE id = ${listing.id}`)) as unknown as any[];
    expect(l.days).toBeGreaterThanOrEqual(89);
    expect(l.published_at).toBeTruthy();
    expect((await call('POST', `/v1/admin/listings/${listing.id}/review`, { token: mod.token, body: { action: 'approve' } })).status).toBe(409);

    const d = await call<any>('GET', `/v1/admin/listings/${listing.id}`, { token: mod.token });
    expect(d.body.reviews.map((v: any) => v.action)).toEqual(['approve', 'request_changes']);
    const audit = (await db.execute(sql`SELECT action FROM audit_log WHERE entity_id = ${listing.id} ORDER BY created_at`)) as unknown as any[];
    expect(audit.map((a) => a.action)).toEqual(['listing.request_changes', 'listing.approve']);
  });

  it('staff cannot review their own listings', async () => {
    const own = await submitted(mod.token);
    const r = await call('POST', `/v1/admin/listings/${own.id}/review`, { token: mod.token, body: { action: 'approve' } });
    expect(r.status).toBe(403);
  });

  it('flags a photo already used on another owner\'s listing', async () => {
    const pics = [await noisePhoto(photoSeed++), await noisePhoto(photoSeed++), await noisePhoto(photoSeed++)];
    const first = await submitted((await user()).token, { photos: pics });
    // Same first photo, recompressed and smaller, by someone else.
    const copied = await sharp(pics[0]).resize(1000).jpeg({ quality: 60 }).toBuffer();
    const second = await submitted((await user()).token, { photos: [copied, await noisePhoto(photoSeed++), await noisePhoto(photoSeed++)] });
    const d = await call<any>('GET', `/v1/admin/listings/${second.id}`, { token: mod.token });
    const sig = d.body.signals.find((s: any) => s.code === 'photo_used_elsewhere');
    expect(sig).toMatchObject({ level: 'high', detail: { refs: [first.ref] } });
  });

  it('flags a contact number that belongs to another account', async () => {
    const other = await user();
    const l = await submitted((await user()).token);
    await db.execute(sql`UPDATE listings SET contact_phone = ${other.phone} WHERE id = ${l.id}`);
    const d = await call<any>('GET', `/v1/admin/listings/${l.id}`, { token: mod.token });
    expect(d.body.signals.map((s: any) => s.code)).toContain('phone_on_other_accounts');
  });
});

describe('reports and take-down', () => {
  it('users report a live listing once; staff see it, take the listing down and close the report', async () => {
    const mod = await user('moderator');
    const owner = await user();
    const l = await submitted(owner.token);
    await call('POST', `/v1/admin/listings/${l.id}/review`, { token: mod.token, body: { action: 'approve' } });

    const reporter = await user();
    expect((await call('POST', `/v1/listings/${l.ref}/report`, { body: { reason: 'broker' } })).status).toBe(401);
    expect((await call('POST', `/v1/listings/${l.ref}/report`, { token: owner.token, body: { reason: 'broker' } })).status).toBe(403);
    expect((await call('POST', `/v1/listings/${l.ref}/report`, { token: reporter.token, body: { reason: 'broker', details: 'نفس الرقم على 10 إعلانات' } })).status).toBe(201);
    expect((await call('POST', `/v1/listings/${l.ref}/report`, { token: reporter.token, body: { reason: 'fake' } })).status).toBe(409);
    expect((await call('POST', `/v1/listings/${l.ref}/report`, { token: (await user()).token, body: { reason: 'scam' } })).status).toBe(201);

    const reports = await call<{ items: any[] }>('GET', '/v1/admin/reports', { token: mod.token });
    const mine = reports.body.items.filter((r) => r.listing.id === l.id);
    expect(mine).toHaveLength(2);
    expect(mine[0].openOnListing).toBe(2);
    const reported = await call<{ items: any[] }>('GET', '/v1/admin/listings?status=active&reported=true&limit=100', { token: mod.token });
    expect(reported.body.items.find((i) => i.id === l.id)?.signals.map((s: any) => s.code)).toContain('reported');

    const down = await call('POST', `/v1/admin/listings/${l.id}/review`, { token: mod.token, body: { action: 'reject', reasons: ['is_broker'] } });
    expect(down.body.status).toBe('rejected');
    expect((await call('GET', `/v1/listings/${l.ref}`)).status).toBe(404);

    const closed = await call('POST', `/v1/admin/reports/${mine[0].id}`, { token: mod.token, body: { action: 'resolve', allOnListing: true } });
    expect(closed.body).toEqual({ closed: 2, status: 'resolved' });
    expect((await call('POST', `/v1/admin/reports/${mine[1].id}`, { token: mod.token, body: { action: 'dismiss' } })).status).toBe(409);
  });
});

describe('users', () => {
  it('suspending signs the user out everywhere and pauses their live listings; reactivating lets them back in', async () => {
    const adm = await user('admin');
    const mod = await user('moderator');
    const owner = await user();
    const l = await submitted(owner.token);
    await call('POST', `/v1/admin/listings/${l.id}/review`, { token: mod.token, body: { action: 'approve' } });

    const found = await call<any[]>('GET', `/v1/admin/users?q=${owner.phone.slice(-8)}`, { token: mod.token });
    expect(found.body.map((u) => u.id)).toContain(owner.id);

    expect((await call('POST', `/v1/admin/users/${owner.id}/status`, { token: adm.token, body: { status: 'suspended', reason: 'سمسار' } })).body)
      .toEqual({ id: owner.id, status: 'suspended', pausedListings: 1 });
    expect((await call('GET', '/v1/me', { token: owner.token })).status).toBe(401);
    expect((await call('GET', `/v1/listings/${l.ref}`)).status).toBe(404);
    // Admins cannot act on other staff (only a super admin can).
    expect((await call('POST', `/v1/admin/users/${mod.id}/status`, { token: adm.token, body: { status: 'banned', reason: 'x x x' } })).status).toBe(403);

    await call('POST', `/v1/admin/users/${owner.id}/status`, { token: adm.token, body: { status: 'active', reason: 'appeal accepted' } });
    const again = await call<{ devCode: string }>('POST', '/v1/auth/otp/request', { body: { phone: owner.phone } });
    expect([200, 429]).toContain(again.status);
  });

  it('admins grant the moderator role; only a super admin grants admin', async () => {
    const adm = await user('admin');
    const u = await user();
    expect((await call('POST', `/v1/admin/users/${u.id}/role`, { token: adm.token, body: { role: 'moderator' } })).body.role).toBe('moderator');
    expect((await call('GET', '/v1/admin/stats', { token: u.token })).status).toBe(200);
    expect((await call('POST', `/v1/admin/users/${u.id}/role`, { token: adm.token, body: { role: 'admin' } })).status).toBe(403);
    const sup = await user('super_admin');
    expect((await call('POST', `/v1/admin/users/${u.id}/role`, { token: sup.token, body: { role: 'admin' } })).body.role).toBe('admin');
  });
});

describe('launch areas', () => {
  it('admins open and close areas; closing hides its listings', async () => {
    const adm = await user('admin');
    const areas = await call<any[]>('GET', '/v1/admin/areas', { token: adm.token });
    const dokki = areas.body.find((a) => a.nameEn === 'Dokki');
    expect(dokki).toMatchObject({ launched: false });
    const dokkiPin = { lat: 30.0384, lng: 31.2109 };
    const owner = await user();
    const before = await call('POST', '/v1/me/listings', { token: owner.token, body: { purpose: 'sale', categorySlug: 'apartment', ...dokkiPin } });
    expect(before.status).toBe(422);
    await call('PATCH', `/v1/admin/areas/${dokki.id}`, { token: adm.token, body: { launched: true } });
    try {
      expect((await call('POST', '/v1/me/listings', { token: owner.token, body: { purpose: 'sale', categorySlug: 'apartment', ...dokkiPin } })).status).toBe(201);
    } finally {
      await call('PATCH', `/v1/admin/areas/${dokki.id}`, { token: adm.token, body: { launched: false } });
    }
  });
});

describe('expiry', () => {
  it('expires listings past their date, tells the owner, and renewing sends them back to review', async () => {
    const mod = await user('moderator');
    const owner = await user();
    const l = await submitted(owner.token);
    await call('POST', `/v1/admin/listings/${l.id}/review`, { token: mod.token, body: { action: 'approve' } });
    await db.execute(sql`UPDATE listings SET expires_at = now() - interval '1 minute' WHERE id = ${l.id}`);
    expect(await expireListings(db)).toBeGreaterThanOrEqual(1);
    expect((await call('GET', `/v1/listings/${l.ref}`)).status).toBe(404);
    const n = await call<{ items: NotificationItem[] }>('GET', '/v1/me/notifications', { token: owner.token });
    expect(n.body.items[0]).toMatchObject({ type: 'listing_expired', payload: { ref: l.ref } });
    const r = await call('POST', `/v1/me/listings/${l.id}/status`, { token: owner.token, body: { action: 'renew' } });
    expect(r.body.status).toBe('pending_review');
  });
});
