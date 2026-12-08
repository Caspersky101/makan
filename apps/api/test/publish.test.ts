import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { sql } from 'drizzle-orm';
import { createDb } from '@makan/db';
import type { AuthTokens, ListingDetails, MapResponse, MeResponse, MyListingDraft, MyListingSummary } from '@makan/shared';
import { buildApp } from '../src/app';
import { devAuthConfig } from '../src/lib/auth';
import { localDiskStorage } from '../src/lib/storage';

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

// Fresh phone numbers per run (the test DB keeps users between runs).
let seq = Math.floor(Math.random() * 9_000_000);
const newPhone = () => `0155${String(1_000_000 + (seq++ % 8_999_999)).padStart(7, '0')}`;

type Res<T> = { status: number; body: T; headers: Record<string, unknown>; cookies: Array<{ name: string; value: string }> };
async function call<T = any>(method: string, url: string, opts: { token?: string; body?: unknown; cookie?: string } = {}): Promise<Res<T>> {
  const res = await app.inject({
    method: method as 'GET', url, payload: opts.body as object | undefined,
    headers: { ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}), ...(opts.cookie ? { cookie: opts.cookie } : {}) },
  });
  return { status: res.statusCode, body: res.body ? res.json() : (undefined as T), headers: res.headers, cookies: res.cookies as Res<T>['cookies'] };
}

async function signIn(phone = newPhone(), platform: 'web' | 'android' = 'android') {
  const req = await call<{ devCode: string }>('POST', '/v1/auth/otp/request', { body: { phone } });
  expect(req.status).toBe(200);
  const res = await call<AuthTokens>('POST', '/v1/auth/otp/verify', { body: { phone, code: req.body.devCode, platform } });
  expect(res.status).toBe(200);
  return { phone, ...res };
}

async function onboarded(type: 'owner' | 'broker' = 'owner') {
  const s = await signIn();
  const me = await call<MeResponse>('PATCH', '/v1/me', { token: s.body.accessToken, body: { name: 'منى أحمد', accountType: type } });
  expect(me.body.onboarded).toBe(true);
  return s.body.accessToken;
}

const photo = (w = 1200, h = 900, withGps = false) => {
  let img = sharp({ create: { width: w, height: h, channels: 3, background: { r: 75, g: 59, b: 255 } } }).jpeg();
  if (withGps) img = img.withExif({ IFD0: { Make: 'TestPhone' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '30/1 0/1 26/1' } });
  return img.toBuffer();
};

async function upload(token: string, listingId: string, buf: Buffer) {
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(buf)], { type: 'image/jpeg' }), 'photo.jpg');
  const res = await app.inject({ method: 'POST', url: `/v1/me/listings/${listingId}/media`, payload: form, headers: { authorization: `Bearer ${token}` } });
  return { status: res.statusCode, body: res.json() };
}

// Fifth Settlement, New Cairo (launched) and Dokki, Giza (not launched yet).
const NEW_CAIRO_PIN = { lat: 30.0081, lng: 31.4902 };
const DOKKI_PIN = { lat: 30.0384, lng: 31.2109 };

describe('phone sign-in', () => {
  it('normalises the number, signs up new users and flags them as new', async () => {
    const phone = newPhone();
    const { body } = await signIn(` ${phone.slice(0, 4)}-${phone.slice(4)} `);
    expect(body.user.phone).toBe(`+20${phone.slice(1)}`);
    expect(body.isNewUser).toBe(true);
    expect(body.user.onboarded).toBe(false);
    expect(body.refreshToken).toBeTruthy(); // mobile gets it in the body
    await db.execute(sql`UPDATE auth_otp SET created_at = created_at - interval '2 minutes' WHERE phone = ${body.user.phone}`);
    const again = await signIn(phone);
    expect(again.body.isNewUser).toBe(false);
  });

  it('rejects numbers that are not Egyptian mobiles', async () => {
    expect((await call('POST', '/v1/auth/otp/request', { body: { phone: '0223456789' } })).status).toBe(400);
  });

  it('enforces the resend cooldown', async () => {
    const phone = newPhone();
    expect((await call('POST', '/v1/auth/otp/request', { body: { phone } })).status).toBe(200);
    const again = await call<{ error: string }>('POST', '/v1/auth/otp/request', { body: { phone } });
    expect(again.status).toBe(429);
    expect(again.body.error).toBe('resend_too_soon');
  });

  it('locks the code after 5 wrong attempts', async () => {
    const phone = newPhone();
    const { body } = await call<{ devCode: string }>('POST', '/v1/auth/otp/request', { body: { phone } });
    const wrong = body.devCode === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) expect((await call('POST', '/v1/auth/otp/verify', { body: { phone, code: wrong } })).status).toBe(400);
    expect((await call('POST', '/v1/auth/otp/verify', { body: { phone, code: body.devCode } })).status).toBe(429);
  });

  it('a code works only once', async () => {
    const phone = newPhone();
    const { body } = await call<{ devCode: string }>('POST', '/v1/auth/otp/request', { body: { phone } });
    expect((await call('POST', '/v1/auth/otp/verify', { body: { phone, code: body.devCode } })).status).toBe(200);
    expect((await call('POST', '/v1/auth/otp/verify', { body: { phone, code: body.devCode } })).status).toBe(400);
  });
});

describe('sessions', () => {
  it('web gets an httpOnly refresh cookie, never the token in the body', async () => {
    const s = await signIn(newPhone(), 'web');
    expect(s.body.refreshToken).toBeUndefined();
    const c = s.cookies.find((x) => x.name === 'makan_rt')!;
    expect(c).toBeTruthy();
    expect(String(s.headers['set-cookie'])).toMatch(/HttpOnly/i);
    const r = await call<AuthTokens>('POST', '/v1/auth/refresh', { cookie: `makan_rt=${c.value}` });
    expect(r.status).toBe(200);
    expect(r.body.accessToken).toBeTruthy();
  });

  it('rotates refresh tokens and revokes everything when an old one is replayed', async () => {
    const s = await signIn();
    const first = s.body.refreshToken!;
    const r1 = await call<AuthTokens>('POST', '/v1/auth/refresh', { body: { refreshToken: first } });
    expect(r1.status).toBe(200);
    // Immediate replay = benign race between two tabs.
    expect((await call('POST', '/v1/auth/refresh', { body: { refreshToken: first } })).status).toBe(409);
    // Replay after the grace period = theft: every session of the user ends.
    await db.execute(sql`UPDATE auth_sessions SET revoked_at = now() - interval '5 minutes', rotated_at = now() - interval '5 minutes' WHERE user_id = ${s.body.user.id} AND revoked_at IS NOT NULL`);
    expect((await call('POST', '/v1/auth/refresh', { body: { refreshToken: first } })).status).toBe(401);
    expect((await call('POST', '/v1/auth/refresh', { body: { refreshToken: r1.body.refreshToken } })).status).toBe(401);
    expect((await call('GET', '/v1/me', { token: r1.body.accessToken })).status).toBe(401);
  });

  it('logout ends the session immediately, access token included', async () => {
    const s = await signIn();
    expect((await call('GET', '/v1/me', { token: s.body.accessToken })).status).toBe(200);
    await call('POST', '/v1/auth/logout', { body: { refreshToken: s.body.refreshToken } });
    expect((await call('GET', '/v1/me', { token: s.body.accessToken })).status).toBe(401);
  });

  it('rejects missing and forged tokens', async () => {
    expect((await call('GET', '/v1/me')).status).toBe(401);
    expect((await call('GET', '/v1/me', { token: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.bad' })).status).toBe(401);
  });
});

describe('onboarding', () => {
  it('owners only at launch: brokers, agencies and developers cannot sign up', async () => {
    const t = (await signIn()).body.accessToken;
    for (const accountType of ['broker', 'agency', 'developer']) {
      const r = await call('PATCH', '/v1/me', { token: t, body: { name: 'كريم', accountType, organizationName: 'شركة' } });
      expect(r.status).toBe(403);
      expect(r.body.error).toBe('account_type_not_available');
    }
    // A name alone completes onboarding as an owner.
    const me = await call<MeResponse>('PATCH', '/v1/me', { token: t, body: { name: 'كريم' } });
    expect(me.body).toMatchObject({ onboarded: true, accountType: 'owner', organization: null });
  });

  it('cannot publish before onboarding', async () => {
    const s = await signIn();
    const r = await call('POST', '/v1/me/listings', { token: s.body.accessToken, body: { purpose: 'sale', categorySlug: 'apartment', ...NEW_CAIRO_PIN } });
    expect(r.status).toBe(403);
  });
});

describe('location resolve', () => {
  it('maps a pin to its area and launch status', async () => {
    const nc = await call('GET', `/v1/locations/resolve?lat=${NEW_CAIRO_PIN.lat}&lng=${NEW_CAIRO_PIN.lng}`);
    expect(nc.body.launched).toBe(true);
    expect(nc.body.city.nameEn).toBe('New Cairo');
    const dokki = await call('GET', `/v1/locations/resolve?lat=${DOKKI_PIN.lat}&lng=${DOKKI_PIN.lng}`);
    expect(dokki.body.launched).toBe(false);
    expect(dokki.body.district.nameEn).toBe('Dokki');
  });
});

describe('publishing a unit', () => {
  let token: string;
  let draft: MyListingDraft;

  beforeAll(async () => { token = await onboarded('owner'); });

  it('refuses pins outside the launch areas', async () => {
    const r = await call('POST', '/v1/me/listings', { token, body: { purpose: 'sale', categorySlug: 'apartment', ...DOKKI_PIN } });
    expect(r.status).toBe(422);
    expect(r.body.error).toBe('outside_launch_area');
  });

  it('refuses a category that does not fit the purpose', async () => {
    const r = await call('POST', '/v1/me/listings', { token, body: { purpose: 'sale', categorySlug: 'room', ...NEW_CAIRO_PIN } });
    expect(r.body.error).toBe('purpose_not_allowed');
  });

  it('creates a draft at the exact pin, with the right area and a list of what is missing', async () => {
    const r = await call<MyListingDraft>('POST', '/v1/me/listings', { token, body: { purpose: 'sale', categorySlug: 'apartment', ...NEW_CAIRO_PIN } });
    expect(r.status).toBe(201);
    draft = r.body;
    expect(draft.ref).toMatch(/^M-\d{6,}$/);
    expect(draft.status).toBe('draft');
    expect(draft.lat).toBeCloseTo(NEW_CAIRO_PIN.lat, 6);
    expect(draft.location.city?.nameEn).toBe('New Cairo');
    expect(draft.contactPhone).toMatch(/^\+201/);
    expect(draft.issues.map((i) => i.field)).toEqual(expect.arrayContaining(['areaM2', 'bedrooms', 'price', 'photos']));
  });

  it('is private to its owner', async () => {
    const other = await onboarded();
    expect((await call('GET', `/v1/me/listings/${draft.id}`, { token: other })).status).toBe(404);
    expect((await call('PATCH', `/v1/me/listings/${draft.id}`, { token: other, body: { price: 1 } })).status).toBe(404);
  });

  it('saves wizard steps', async () => {
    const r = await call<MyListingDraft>('PATCH', `/v1/me/listings/${draft.id}`, {
      token, body: {
        areaM2: 175, bedrooms: 3, bathrooms: 2, floor: 3, totalFloors: 7, showFloor: false, unitNo: '12', buildingNo: '14', streetName: 'شارع التسعين الجنوبي',
        finishing: 'fully_finished', description: 'شقة بحري على شارع هادئ، قريبة من الجامعة الأمريكية والخدمات، ريسبشن كبير.',
        price: 7_800_000, paymentMethod: 'installments', downPayment: 2_000_000, installmentYears: 5,
        completionStatus: 'under_construction', deliveryDate: '2027-06', amenities: ['elevator', 'parking', 'not-a-real-amenity'],
      },
    });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ areaM2: 175, bedrooms: 3, showFloor: false, unitNo: '12', price: 7_800_000, deliveryDate: '2027-06-01' });
    expect(r.body.amenities.sort()).toEqual(['elevator', 'parking']);
    expect(r.body.issues.map((i) => i.field)).toEqual(['photos', 'verifiedOnSite']);
  });

  it('moving the pin out of the launch areas is refused', async () => {
    const r = await call('PATCH', `/v1/me/listings/${draft.id}`, { token, body: DOKKI_PIN });
    expect(r.status).toBe(422);
  });

  it('cannot be submitted while incomplete', async () => {
    const r = await call('POST', `/v1/me/listings/${draft.id}/submit`, { token, body: { ownerDeclaration: true } });
    expect(r.status).toBe(422);
    expect(r.body.issues).toEqual([
      { field: 'photos', code: 'too_few', step: 'photos' },
      { field: 'verifiedOnSite', code: 'not_verified', step: 'contact' },
    ]);
  });

  it('uploads photos as WebP with a thumbnail and strips EXIF (incl. GPS)', async () => {
    const r = await upload(token, draft.id, await photo(2400, 1800, true));
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ width: 1600, height: 1200 });
    const files = await readdir(join(mediaDir, 'listings', draft.id));
    expect(files.sort()).toEqual([`${r.body.id}.webp`, `${r.body.id}_t.webp`]);
    const meta = await sharp(join(mediaDir, 'listings', draft.id, `${r.body.id}.webp`)).metadata();
    expect(meta.format).toBe('webp');
    expect(meta.exif).toBeUndefined();
    const served = await app.inject({ method: 'GET', url: `/media/listings/${draft.id}/${r.body.id}_t.webp` });
    expect(served.statusCode).toBe(200);
  });

  it('rejects non-images and tiny images', async () => {
    expect((await upload(token, draft.id, Buffer.from('not an image at all'))).status).toBe(415);
    expect((await upload(token, draft.id, await photo(200, 150))).status).toBe(415);
  });

  it('verifies on site only when the device is really at the building', async () => {
    const far = await call('POST', `/v1/me/listings/${draft.id}/verify-location`, { token, body: { lat: NEW_CAIRO_PIN.lat + 0.003, lng: NEW_CAIRO_PIN.lng, accuracy: 15 } });
    expect(far.body).toMatchObject({ verified: false, reason: 'too_far' });
    expect(far.body.distanceM).toBeGreaterThan(300);
    const fuzzy = await call('POST', `/v1/me/listings/${draft.id}/verify-location`, { token, body: { ...NEW_CAIRO_PIN, accuracy: 900 } });
    expect(fuzzy.body).toMatchObject({ verified: false, reason: 'low_accuracy' });
    const here = await call('POST', `/v1/me/listings/${draft.id}/verify-location`, { token, body: { lat: NEW_CAIRO_PIN.lat + 0.0002, lng: NEW_CAIRO_PIN.lng, accuracy: 12 } });
    expect(here.body.verified).toBe(true);
    expect(here.body.distanceM).toBeLessThanOrEqual(30);
  });

  it('moving the pin cancels the on-site check, so it has to be done again at the new building', async () => {
    const moved = await call<MyListingDraft>('PATCH', `/v1/me/listings/${draft.id}`, { token, body: { lat: NEW_CAIRO_PIN.lat + 0.001, lng: NEW_CAIRO_PIN.lng } });
    expect(moved.body.verifiedOnSite).toBeNull();
    expect(moved.body.issues.map((i) => i.field)).toContain('verifiedOnSite');
    await call('PATCH', `/v1/me/listings/${draft.id}`, { token, body: NEW_CAIRO_PIN });
    const again = await call('POST', `/v1/me/listings/${draft.id}/verify-location`, { token, body: { ...NEW_CAIRO_PIN, accuracy: 12 } });
    expect(again.body.verified).toBe(true);
  });

  it('submits for review, auto-titles, and records the status change', async () => {
    await upload(token, draft.id, await photo());
    await upload(token, draft.id, await photo());
    expect((await call('POST', `/v1/me/listings/${draft.id}/submit`, { token, body: {} })).status).toBe(400); // no owner declaration
    const r = await call<MyListingDraft>('POST', `/v1/me/listings/${draft.id}/submit`, { token, body: { ownerDeclaration: true } });
    expect(r.status).toBe(200);
    expect(r.body.status).toBe('pending_review');
    expect(r.body.editable).toBe(false);
    expect(r.body.titleAr).toBe('شقة 3 غرف للبيع في التجمع الخامس');
    expect(r.body.verifiedOnSite).not.toBeNull();
    const h = await db.execute(sql`SELECT to_status FROM listing_status_history WHERE listing_id = ${draft.id} ORDER BY created_at`);
    expect((h as unknown as Array<{ to_status: string }>).map((x) => x.to_status)).toEqual(['draft', 'pending_review']);
    expect((await call('PATCH', `/v1/me/listings/${draft.id}`, { token, body: { price: 1_000_000 } })).status).toBe(409);
  });

  it('stays off the public map until approved, then shows exact, verified and without hidden details', async () => {
    const pub = await call('GET', `/v1/listings/${draft.ref}`);
    expect(pub.status).toBe(404);

    // Approve (the moderation queue arrives in phase 3).
    await db.execute(sql`UPDATE listings SET status = 'active', published_at = now() WHERE id = ${draft.id}`);
    const d = await call<ListingDetails>('GET', `/v1/listings/${draft.ref}`);
    expect(d.status).toBe(200);
    expect(d.body.lat).toBeCloseTo(NEW_CAIRO_PIN.lat, 6);
    expect(d.body.precision).toBe('exact');
    expect(d.body.verifiedOnSite).toBe(true);
    expect(d.body.floor).toBeNull(); // owner hid it
    expect(d.body.coverUrl).toMatch(/_t\.webp$/);
    expect(JSON.stringify(d.body)).not.toContain('"unitNo"');

    const map = await call<MapResponse>('GET', `/v1/map/listings?bbox=31.48,30.00,31.50,30.02&zoom=17&purpose=sale`);
    const pt = map.body.items.find((i) => i.type === 'point' && i.ref === draft.ref);
    expect(pt).toMatchObject({ verified: true });
  });

  it('owner can pause, resume and mark as sold; the list shows every status', async () => {
    expect((await call('POST', `/v1/me/listings/${draft.id}/status`, { token, body: { action: 'pause' } })).body.status).toBe('paused');
    expect((await call('GET', `/v1/listings/${draft.ref}`)).status).toBe(404);
    expect((await call('POST', `/v1/me/listings/${draft.id}/status`, { token, body: { action: 'resume' } })).body.status).toBe('active');
    expect((await call('POST', `/v1/me/listings/${draft.id}/status`, { token, body: { action: 'mark_rented' } })).status).toBe(409);
    expect((await call('POST', `/v1/me/listings/${draft.id}/status`, { token, body: { action: 'mark_sold' } })).body.status).toBe('sold');
    const mine = await call<MyListingSummary[]>('GET', '/v1/me/listings', { token });
    expect(mine.body.find((x) => x.id === draft.id)).toMatchObject({ status: 'sold', photoCount: 3, verifiedOnSite: true });
  });

  it('an owner can have at most 3 live listings (more looks like a broker)', async () => {
    const t = await onboarded();
    const ready = async () => {
      const d = (await call<MyListingDraft>('POST', '/v1/me/listings', { token: t, body: { purpose: 'rent', categorySlug: 'apartment', ...NEW_CAIRO_PIN } })).body;
      await call('PATCH', `/v1/me/listings/${d.id}`, { token: t, body: { areaM2: 120, bedrooms: 2, bathrooms: 1, floor: 2, furnishing: 'furnished', price: 30_000, description: 'شقة مفروشة بالكامل قريبة من الخدمات والمواصلات والجامعة', buildingNo: '7', streetName: 'شارع النرجس' } });
      await call('POST', `/v1/me/listings/${d.id}/verify-location`, { token: t, body: { ...NEW_CAIRO_PIN, accuracy: 10 } });
      await db.execute(sql`INSERT INTO listing_media (id, listing_id, storage_key, status) SELECT gen_random_uuid(), ${d.id}, 'x/' || g || '.webp', 'ready' FROM generate_series(1, 3) g`);
      return d.id;
    };
    for (let i = 0; i < 3; i++) expect((await call('POST', `/v1/me/listings/${await ready()}/submit`, { token: t, body: { ownerDeclaration: true } })).status).toBe(200);
    const fourth = await call('POST', `/v1/me/listings/${await ready()}/submit`, { token: t, body: { ownerDeclaration: true } });
    expect(fourth.status).toBe(409);
    expect(fourth.body.error).toBe('listing_limit_reached');
  });

  it('drafts can be deleted, published listings cannot', async () => {
    const d = await call<MyListingDraft>('POST', '/v1/me/listings', { token, body: { purpose: 'rent', categorySlug: 'office', ...NEW_CAIRO_PIN } });
    expect(d.body.pricePeriod).toBe('monthly');
    expect((await call('DELETE', `/v1/me/listings/${d.body.id}`, { token })).status).toBe(200);
    expect((await call('GET', `/v1/me/listings/${d.body.id}`, { token })).status).toBe(404);
    expect((await call('DELETE', `/v1/me/listings/${draft.id}`, { token })).status).toBe(409);
  });
});
