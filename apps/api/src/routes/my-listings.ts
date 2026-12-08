import { sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { uuidv7 } from 'uuidv7';
import {
  createDraftSchema, DEFAULT_PRICE_PERIOD, LIVE_LISTING_STATUSES, MAX_LIVE_LISTINGS_PER_OWNER, submitSchema, draftPatchSchema, MAX_PHOTOS, ON_SITE, publishIssues, verifyLocationSchema,
  type CategoryFields, type DraftPatch, type MyListingDraft, type MyListingSummary, type Purpose,
} from '@makan/shared';
import { resolveLocation } from '../lib/resolve-location';
import { mediaUrl } from '../lib/cards';
import { ImageError, MAX_UPLOAD_BYTES, processPhoto, thumbKey } from '../lib/images';

type Row = Record<string, any>;
const rowsOf = async (p: Promise<unknown>) => (await p) as unknown as Row[];
const one = async (p: Promise<unknown>) => (await rowsOf(p))[0];

/** Statuses in which the advertiser may edit content. Live listings are paused first (edits of live listings go through moderation in phase 3). */
export const EDITABLE = ['draft', 'changes_requested', 'rejected'] as const;
const isEditable = (s: string) => (EDITABLE as readonly string[]).includes(s);

const idParams = z.object({ id: z.string().uuid() });

/** Patch key → column. Keys not listed here are handled explicitly. */
const COLUMNS: Partial<Record<keyof DraftPatch, string>> = {
  titleAr: 'title_ar', description: 'description', price: 'price_egp', priceNegotiable: 'price_negotiable',
  paymentMethod: 'payment_method', downPayment: 'down_payment_egp', installmentYears: 'installment_years',
  monthlyInstallment: 'monthly_installment_egp', completionStatus: 'completion_status', saleSource: 'sale_source',
  finishing: 'finishing', furnishing: 'furnishing', maintenanceFee: 'maintenance_fee_egp', legalStatus: 'legal_status',
  areaM2: 'area_m2', landAreaM2: 'land_area_m2', gardenM2: 'garden_m2', bedrooms: 'bedrooms', bathrooms: 'bathrooms',
  floor: 'floor', totalFloors: 'total_floors', showFloor: 'show_floor', streetName: 'street_name', buildingNo: 'building_no',
  unitNo: 'unit_no', contactPhone: 'contact_phone', contactWhatsapp: 'contact_whatsapp', allowChat: 'allow_chat',
};

/** Fields a category does not use are cleared on submit so stale values never go live. */
const UNUSED: Array<[keyof CategoryFields, string[]]> = [
  ['bedrooms', ['bedrooms']], ['bathrooms', ['bathrooms']], ['floor', ['floor', 'total_floors']],
  ['finishing', ['finishing']], ['landArea', ['land_area_m2']], ['garden', ['garden_m2']],
];

function roomsAr(n: number) {
  if (n === 1) return 'غرفة واحدة';
  if (n === 2) return 'غرفتين';
  return n <= 10 ? `${n} غرف` : `${n} غرفة`;
}

export function autoTitle(d: { purpose: Purpose; categoryNameAr: string; bedrooms: number | null; areaNameAr: string }) {
  const purpose = d.purpose === 'sale' ? 'للبيع' : d.purpose === 'rent' ? 'للإيجار' : 'للإيجار اليومي';
  return [d.categoryNameAr, d.bedrooms ? roomsAr(d.bedrooms) : '', purpose, d.areaNameAr ? `في ${d.areaNameAr}` : ''].filter(Boolean).join(' ');
}

export const myListingRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('preHandler', app.requireUser);
  const storage = app.storage;

  async function owned(id: string, userId: string) {
    return one(app.db.execute(sql`
      SELECT l.id, l.status, l.purpose, l.owner_user_id FROM listings l
      WHERE l.id = ${id} AND l.owner_user_id = ${userId} AND l.deleted_at IS NULL`));
  }

  async function history(listingId: string, from: string | null, to: string, actorId: string, reason: string | null = null) {
    await app.db.execute(sql`
      INSERT INTO listing_status_history (id, listing_id, from_status, to_status, actor_id, reason)
      VALUES (${uuidv7()}, ${listingId}, ${from}, ${to}, ${actorId}, ${reason})`);
  }

  async function loadDraft(id: string, userId: string): Promise<MyListingDraft | null> {
    const r = await one(app.db.execute(sql`
      SELECT l.*, l.price_egp::float8 AS price, l.down_payment_egp::float8 AS down_payment,
        l.monthly_installment_egp::float8 AS monthly_installment, l.maintenance_fee_egp::float8 AS maintenance_fee,
        l.area_m2::float8 AS area, l.land_area_m2::float8 AS land_area, l.garden_m2::float8 AS garden,
        l.installment_years::float8 AS inst_years, l.delivery_date::text AS delivery,
        ST_Y(l.location::geometry) AS lat, ST_X(l.location::geometry) AS lng,
        c.slug AS cat_slug, c.name_ar AS cat_name_ar, c.name_en AS cat_name_en, c."group" AS cat_group,
        c.fields AS cat_fields, c.allowed_purposes::text[] AS cat_purposes,
        (SELECT h.reason FROM listing_status_history h WHERE h.listing_id = l.id AND h.to_status IN ('changes_requested', 'rejected')
          ORDER BY h.created_at DESC LIMIT 1) AS review_note
      FROM listings l JOIN property_categories c ON c.id = l.category_id
      WHERE l.id = ${id} AND l.owner_user_id = ${userId} AND l.deleted_at IS NULL`));
    if (!r) return null;
    const [location, media, amen] = await Promise.all([
      resolveLocation(app.db, r.lat, r.lng),
      rowsOf(app.db.execute(sql`SELECT id, storage_key, width, height FROM listing_media WHERE listing_id = ${id} AND status <> 'rejected' ORDER BY sort, created_at`)),
      rowsOf(app.db.execute(sql`SELECT a.slug FROM listing_amenities la JOIN amenities a ON a.id = la.amenity_id WHERE la.listing_id = ${id} ORDER BY a.sort`)),
    ]);
    const { ids: _ids, ...loc } = location;
    const draft: Omit<MyListingDraft, 'issues'> = {
      id: r.id, ref: r.ref_code, status: r.status, purpose: r.purpose,
      categorySlug: r.cat_slug, category: { slug: r.cat_slug, nameAr: r.cat_name_ar, nameEn: r.cat_name_en, group: r.cat_group },
      categoryFields: r.cat_fields ?? {}, categoryAllowedPurposes: r.cat_purposes,
      lat: r.lat, lng: r.lng, location: loc, launched: loc.launched,
      titleAr: r.title_ar, description: r.description, price: r.price, priceNegotiable: r.price_negotiable,
      pricePeriod: r.price_period, paymentMethod: r.payment_method, downPayment: r.down_payment,
      installmentYears: r.inst_years, monthlyInstallment: r.monthly_installment, completionStatus: r.completion_status,
      deliveryDate: r.delivery, saleSource: r.sale_source, finishing: r.finishing, furnishing: r.furnishing,
      maintenanceFee: r.maintenance_fee, legalStatus: r.legal_status, areaM2: r.area, landAreaM2: r.land_area,
      gardenM2: r.garden, bedrooms: r.bedrooms, bathrooms: r.bathrooms, floor: r.floor, totalFloors: r.total_floors,
      showFloor: r.show_floor, streetName: r.street_name, buildingNo: r.building_no, unitNo: r.unit_no,
      amenities: amen.map((a) => a.slug), contactPhone: r.contact_phone, contactWhatsapp: r.contact_whatsapp,
      allowChat: r.allow_chat, photoCount: media.length,
      media: media.map((m) => ({ id: m.id, url: mediaUrl(m.storage_key), thumbUrl: mediaUrl(thumbKey(m.storage_key)), width: m.width, height: m.height })),
      verifiedOnSite: r.location_verified_at ? { at: new Date(r.location_verified_at).toISOString(), distanceM: r.location_verify_distance_m } : null,
      editable: isEditable(r.status), reviewNote: r.review_note,
    };
    return { ...draft, issues: publishIssues(draft) };
  }

  async function categoryFor(slug: string, purpose: Purpose) {
    const c = await one(app.db.execute(sql`SELECT id, allowed_purposes::text[] AS purposes FROM property_categories WHERE slug = ${slug} AND is_active`));
    if (!c) return { error: 'unknown_category' as const };
    if (!c.purposes.includes(purpose)) return { error: 'purpose_not_allowed' as const };
    return { id: c.id as string };
  }

  /* -------------------------------------------------------------- list */
  app.get('/v1/me/listings', {
    schema: { tags: ['my listings'], summary: "The signed-in user's listings, every status", querystring: z.object({ locale: z.enum(['ar', 'en']).default('ar') }) },
  }, async (req): Promise<MyListingSummary[]> => {
    const rows = await rowsOf(app.db.execute(sql`
      SELECT l.id, l.ref_code, l.status, l.purpose, l.title_ar, l.price_egp::float8 AS price, l.price_period,
        c.slug AS cat_slug, c.name_ar AS cat_name_ar, c.name_en AS cat_name_en, c."group" AS cat_group,
        coalesce(cp.name_ar, d.name_ar, ci.name_ar) AS area_ar, coalesce(cp.name_en, d.name_en, ci.name_en) AS area_en,
        (SELECT m.storage_key FROM listing_media m WHERE m.listing_id = l.id AND m.status = 'ready' ORDER BY m.sort, m.created_at LIMIT 1) AS cover_key,
        (SELECT count(*)::int FROM listing_media m WHERE m.listing_id = l.id AND m.status = 'ready') AS photo_count,
        l.location_verified_at IS NOT NULL AS verified, l.views_count, l.leads_count, l.updated_at, l.submitted_at, l.published_at,
        (SELECT h.reason FROM listing_status_history h WHERE h.listing_id = l.id AND h.to_status IN ('changes_requested', 'rejected')
          ORDER BY h.created_at DESC LIMIT 1) AS review_note
      FROM listings l JOIN property_categories c ON c.id = l.category_id
      LEFT JOIN locations cp ON cp.id = l.compound_id LEFT JOIN locations d ON d.id = l.district_id LEFT JOIN locations ci ON ci.id = l.city_id
      WHERE l.owner_user_id = ${req.user!.id} AND l.deleted_at IS NULL
      ORDER BY l.updated_at DESC LIMIT 300`));
    const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);
    return rows.map((r) => ({
      id: r.id, ref: r.ref_code, status: r.status, purpose: r.purpose, title: r.title_ar, price: r.price, pricePeriod: r.price_period,
      category: { slug: r.cat_slug, nameAr: r.cat_name_ar, nameEn: r.cat_name_en, group: r.cat_group },
      areaAr: r.area_ar ?? '', areaEn: r.area_en ?? '',
      coverUrl: r.cover_key ? mediaUrl(thumbKey(r.cover_key)) : null, photoCount: r.photo_count, verifiedOnSite: r.verified,
      viewsCount: r.views_count, leadsCount: r.leads_count, updatedAt: iso(r.updated_at)!, submittedAt: iso(r.submitted_at),
      publishedAt: iso(r.published_at), reviewNote: r.review_note,
    }));
  });

  /* ------------------------------------------------------------ create */
  app.post('/v1/me/listings', {
    schema: { tags: ['my listings'], summary: 'Start a listing: purpose, category and the exact building pin', body: createDraftSchema },
  }, async (req, reply) => {
    const userId = req.user!.id;
    const { purpose, categorySlug, lat, lng } = req.body;
    const user = await one(app.db.execute(sql`SELECT onboarded_at, phone FROM users WHERE id = ${userId}`));
    if (!user?.onboarded_at) return reply.code(403).send({ error: 'onboarding_required' });
    const cat = await categoryFor(categorySlug, purpose);
    if ('error' in cat) return reply.code(400).send({ error: cat.error });
    const loc = await resolveLocation(app.db, lat, lng);
    if (!loc.launched || !loc.ids.city) return reply.code(422).send({ error: 'outside_launch_area', location: { ...loc, ids: undefined } });

    const drafts = await one(app.db.execute(sql`SELECT count(*)::int AS n FROM listings WHERE owner_user_id = ${userId} AND status = 'draft' AND deleted_at IS NULL`));
    if (drafts!.n >= 20) return reply.code(429).send({ error: 'too_many_drafts' });

    const org = await one(app.db.execute(sql`SELECT organization_id FROM organization_members WHERE user_id = ${userId} ORDER BY created_at LIMIT 1`));
    const id = uuidv7();
    const point = sql`ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography`;
    await app.db.execute(sql`
      INSERT INTO listings (id, ref_code, owner_user_id, organization_id, purpose, category_id, status, price_period,
        governorate_id, city_id, district_id, compound_id, location, display_location, location_precision,
        contact_phone, contact_whatsapp)
      VALUES (${id}, 'M-' || nextval('listing_ref_seq'), ${userId}, ${org?.organization_id ?? null}, ${purpose}, ${cat.id}, 'draft',
        ${DEFAULT_PRICE_PERIOD[purpose]}, ${loc.ids.governorate}, ${loc.ids.city}, ${loc.ids.district}, ${loc.ids.compound},
        ${point}, ${point}, 'exact', ${user.phone}, ${user.phone})`);
    await history(id, null, 'draft', userId);
    return reply.code(201).send(await loadDraft(id, userId));
  });

  /* --------------------------------------------------------------- read */
  app.get('/v1/me/listings/:id', {
    schema: { tags: ['my listings'], summary: 'A listing with all private fields, for editing', params: idParams },
  }, async (req, reply) => (await loadDraft(req.params.id, req.user!.id)) ?? reply.code(404).send({ error: 'not_found' }));

  /* ------------------------------------------------------------- update */
  app.patch('/v1/me/listings/:id', {
    schema: { tags: ['my listings'], summary: 'Save wizard progress (partial update)', params: idParams, body: draftPatchSchema },
  }, async (req, reply) => {
    const userId = req.user!.id;
    const l = await owned(req.params.id, userId);
    if (!l) return reply.code(404).send({ error: 'not_found' });
    if (!isEditable(l.status)) return reply.code(409).send({ error: 'not_editable', status: l.status });
    const b = req.body;
    const set: SQL[] = [];

    // Contact numbers are the account's own number (verified by SMS), so the person who answers is
    // the one who signed up as the owner — not an office number added to an owner's listing.
    if (b.contactPhone != null || b.contactWhatsapp != null) {
      const me = await one(app.db.execute(sql`SELECT phone FROM users WHERE id = ${userId}`));
      if ((b.contactPhone != null && b.contactPhone !== me!.phone) || (b.contactWhatsapp != null && b.contactWhatsapp !== me!.phone)) {
        return reply.code(422).send({ error: 'contact_must_be_account_phone' });
      }
    }

    const purpose: Purpose = b.purpose ?? l.purpose;
    if (b.purpose || b.categorySlug) {
      const slug = b.categorySlug ?? (await one(app.db.execute(sql`SELECT c.slug FROM listings l JOIN property_categories c ON c.id = l.category_id WHERE l.id = ${l.id}`)))!.slug;
      const cat = await categoryFor(slug, purpose);
      if ('error' in cat) return reply.code(400).send({ error: cat.error });
      set.push(sql`category_id = ${cat.id}`, sql`purpose = ${purpose}`, sql`price_period = ${DEFAULT_PRICE_PERIOD[purpose]}`);
    }
    if (b.lat != null || b.lng != null) {
      if (b.lat == null || b.lng == null) return reply.code(400).send({ error: 'lat_and_lng_required' });
      const loc = await resolveLocation(app.db, b.lat, b.lng);
      if (!loc.launched || !loc.ids.city) return reply.code(422).send({ error: 'outside_launch_area', location: { ...loc, ids: undefined } });
      const point = sql`ST_SetSRID(ST_MakePoint(${b.lng}, ${b.lat}), 4326)::geography`;
      set.push(
        sql`location = ${point}`, sql`display_location = ${point}`,
        sql`governorate_id = ${loc.ids.governorate}`, sql`city_id = ${loc.ids.city}`,
        sql`district_id = ${loc.ids.district}`, sql`compound_id = ${loc.ids.compound}`,
        // A moved pin needs a new on-site check.
        sql`location_verified_at = NULL`, sql`location_verify_distance_m = NULL`, sql`location_verify_accuracy_m = NULL`,
      );
    }
    for (const [k, col] of Object.entries(COLUMNS) as Array<[keyof DraftPatch, string]>) {
      if (b[k] === undefined) continue;
      set.push(sql`${sql.identifier(col)} = ${b[k] as any}`);
    }
    if (b.deliveryDate !== undefined) set.push(sql`delivery_date = ${b.deliveryDate ? (b.deliveryDate.length === 7 ? `${b.deliveryDate}-01` : b.deliveryDate) : null}::date`);

    await app.db.transaction(async (tx) => {
      if (set.length) await tx.execute(sql`UPDATE listings SET ${sql.join(set, sql`, `)}, updated_at = now() WHERE id = ${l.id}`);
      if (b.amenities) {
        await tx.execute(sql`DELETE FROM listing_amenities WHERE listing_id = ${l.id}`);
        if (b.amenities.length) {
          await tx.execute(sql`
            INSERT INTO listing_amenities (listing_id, amenity_id)
            SELECT ${l.id}, id FROM amenities WHERE slug IN (${sql.join(b.amenities.map((s) => sql`${s}`), sql`, `)})`);
        }
      }
    });
    return loadDraft(l.id, userId);
  });

  /* ------------------------------------------------- on-site verification */
  app.post('/v1/me/listings/:id/verify-location', {
    config: { rateLimit: { max: 20, timeWindow: '10 minutes' } },
    schema: {
      tags: ['my listings'], params: idParams, body: verifyLocationSchema,
      summary: '"Verified on site": compare the device position to the pin',
      description: `Verified when the device is within max(${ON_SITE.minRadiusM} m, accuracy) of the pin and accuracy ≤ ${ON_SITE.maxAccuracyM} m. On web this is a soft signal; the mobile apps add device attestation.`,
    },
  }, async (req, reply) => {
    const userId = req.user!.id;
    const l = await owned(req.params.id, userId);
    if (!l) return reply.code(404).send({ error: 'not_found' });
    const { lat, lng, accuracy } = req.body;
    const r = await one(app.db.execute(sql`
      SELECT round(ST_Distance(location, ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography))::int AS d
      FROM listings WHERE id = ${l.id}`));
    const distanceM = r!.d as number;
    const verified = accuracy <= ON_SITE.maxAccuracyM && distanceM <= Math.max(ON_SITE.minRadiusM, accuracy);
    if (verified) {
      await app.db.execute(sql`
        UPDATE listings SET location_verified_at = now(), location_verify_distance_m = ${distanceM},
          location_verify_accuracy_m = ${Math.round(accuracy)}, updated_at = now()
        WHERE id = ${l.id}`);
    }
    return {
      verified, distanceM, accuracyM: Math.round(accuracy),
      reason: verified ? null : accuracy > ON_SITE.maxAccuracyM ? 'low_accuracy' : 'too_far',
    };
  });

  /* ------------------------------------------------------------- photos */
  app.post('/v1/me/listings/:id/media', {
    config: { rateLimit: { max: 120, timeWindow: '10 minutes' } },
    schema: { tags: ['my listings'], summary: 'Upload one photo (multipart field "file"). EXIF/GPS is stripped.', params: idParams, consumes: ['multipart/form-data'] },
  }, async (req, reply) => {
    const userId = req.user!.id;
    const l = await owned(req.params.id, userId);
    if (!l) return reply.code(404).send({ error: 'not_found' });
    if (!isEditable(l.status)) return reply.code(409).send({ error: 'not_editable', status: l.status });
    const count = await one(app.db.execute(sql`SELECT count(*)::int AS n, coalesce(max(sort), -1)::int AS last FROM listing_media WHERE listing_id = ${l.id} AND status <> 'rejected'`));
    if (count!.n >= MAX_PHOTOS) return reply.code(409).send({ error: 'too_many_photos', max: MAX_PHOTOS });

    const file = await req.file({ limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } });
    if (!file) return reply.code(400).send({ error: 'file_required' });
    const buf = await file.toBuffer().catch(() => null);
    if (!buf || file.file.truncated) return reply.code(413).send({ error: 'file_too_large', maxBytes: MAX_UPLOAD_BYTES });

    let img: Awaited<ReturnType<typeof processPhoto>>;
    try {
      img = await processPhoto(buf);
    } catch (e) {
      if (e instanceof ImageError) return reply.code(415).send({ error: e.message });
      throw e;
    }
    const mediaId = uuidv7();
    const key = `listings/${l.id}/${mediaId}.webp`;
    await storage.put(key, img.full, 'image/webp');
    await storage.put(thumbKey(key), img.thumb, 'image/webp');
    await app.db.execute(sql`
      INSERT INTO listing_media (id, listing_id, kind, storage_key, width, height, phash, sort, status)
      VALUES (${mediaId}, ${l.id}, 'photo', ${key}, ${img.width}, ${img.height}, ${img.phash}, ${count!.last + 1}, 'ready')`);
    await app.db.execute(sql`UPDATE listings SET updated_at = now() WHERE id = ${l.id}`);
    return reply.code(201).send({ id: mediaId, url: mediaUrl(key), thumbUrl: mediaUrl(thumbKey(key)), width: img.width, height: img.height });
  });

  app.delete('/v1/me/listings/:id/media/:mediaId', {
    schema: { tags: ['my listings'], summary: 'Remove a photo', params: z.object({ id: z.string().uuid(), mediaId: z.string().uuid() }) },
  }, async (req, reply) => {
    const l = await owned(req.params.id, req.user!.id);
    if (!l) return reply.code(404).send({ error: 'not_found' });
    if (!isEditable(l.status)) return reply.code(409).send({ error: 'not_editable', status: l.status });
    const m = await one(app.db.execute(sql`DELETE FROM listing_media WHERE id = ${req.params.mediaId} AND listing_id = ${l.id} RETURNING storage_key`));
    if (!m) return reply.code(404).send({ error: 'not_found' });
    await storage.remove([m.storage_key, thumbKey(m.storage_key)]);
    return { ok: true };
  });

  app.put('/v1/me/listings/:id/media/order', {
    schema: { tags: ['my listings'], summary: 'Reorder photos (the first one is the cover)', params: idParams, body: z.object({ ids: z.array(z.string().uuid()).min(1).max(MAX_PHOTOS) }) },
  }, async (req, reply) => {
    const l = await owned(req.params.id, req.user!.id);
    if (!l) return reply.code(404).send({ error: 'not_found' });
    if (!isEditable(l.status)) return reply.code(409).send({ error: 'not_editable', status: l.status });
    await app.db.transaction(async (tx) => {
      for (const [i, mid] of req.body.ids.entries()) {
        await tx.execute(sql`UPDATE listing_media SET sort = ${i} WHERE id = ${mid} AND listing_id = ${l.id}`);
      }
    });
    return { ok: true };
  });

  /* ------------------------------------------------------------- submit */
  app.post('/v1/me/listings/:id/submit', {
    schema: {
      tags: ['my listings'], params: idParams, body: submitSchema,
      summary: 'Send for review (owner declaration required). 422 with the list of issues when something is missing.',
    },
  }, async (req, reply) => {
    const userId = req.user!.id;
    const d = await loadDraft(req.params.id, userId);
    if (!d) return reply.code(404).send({ error: 'not_found' });
    if (!d.editable) return reply.code(409).send({ error: 'not_editable', status: d.status });
    if (d.issues.length) return reply.code(422).send({ error: 'incomplete', issues: d.issues });
    const me = (await one(app.db.execute(sql`SELECT phone, account_type FROM users WHERE id = ${userId}`)))!;
    if (me.account_type === 'broker') return reply.code(403).send({ error: 'brokers_not_open_yet' });
    const live = await one(app.db.execute(sql`
      SELECT count(*)::int AS n FROM listings WHERE owner_user_id = ${userId} AND id <> ${d.id} AND deleted_at IS NULL
        AND status::text IN (${sql.join(LIVE_LISTING_STATUSES.map((x) => sql`${x}`), sql`, `)})`));
    if (live!.n >= MAX_LIVE_LISTINGS_PER_OWNER) return reply.code(409).send({ error: 'listing_limit_reached', max: MAX_LIVE_LISTINGS_PER_OWNER });

    const f = d.categoryFields;
    const clear = UNUSED.filter(([k]) => !f[k]).flatMap(([, cols]) => cols).map((c) => sql`${sql.identifier(c)} = NULL`);
    if (d.purpose !== 'sale') clear.push(sql`payment_method = NULL`, sql`down_payment_egp = NULL`, sql`installment_years = NULL`, sql`monthly_installment_egp = NULL`, sql`completion_status = NULL`, sql`delivery_date = NULL`, sql`sale_source = NULL`);
    else if (d.paymentMethod === 'cash') clear.push(sql`down_payment_egp = NULL`, sql`installment_years = NULL`, sql`monthly_installment_egp = NULL`);
    if (d.completionStatus === 'ready') clear.push(sql`delivery_date = NULL`);

    const area = d.location.compound ?? d.location.district ?? d.location.city;
    const title = d.titleAr.trim() || autoTitle({ purpose: d.purpose, categoryNameAr: d.category.nameAr, bedrooms: f.bedrooms ? d.bedrooms : null, areaNameAr: area?.nameAr ?? '' });
    const pct = d.downPayment && d.price ? Math.round((d.downPayment / d.price) * 10000) / 100 : null;

    await app.db.transaction(async (tx) => {
      await tx.execute(sql`
        UPDATE listings SET ${clear.length ? sql`${sql.join(clear, sql`, `)},` : sql``}
          title_ar = ${title}, down_payment_pct = ${pct}, status = 'pending_review', submitted_at = now(), updated_at = now(),
          contact_phone = ${me.phone}, contact_whatsapp = CASE WHEN contact_whatsapp IS NULL THEN NULL ELSE ${me.phone} END
        WHERE id = ${d.id}`);
      await tx.execute(sql`
        INSERT INTO listing_status_history (id, listing_id, from_status, to_status, actor_id, reason)
        VALUES (${uuidv7()}, ${d.id}, ${d.status}, 'pending_review', ${userId}, 'owner declaration accepted')`);
    });
    return loadDraft(d.id, userId);
  });

  /* ------------------------------------------------------ status changes */
  const TRANSITIONS: Record<string, { from: string[]; to: string; purpose?: Purpose[] }> = {
    pause: { from: ['active'], to: 'paused' },
    resume: { from: ['paused'], to: 'active' },
    mark_sold: { from: ['active', 'paused'], to: 'sold', purpose: ['sale'] },
    mark_rented: { from: ['active', 'paused'], to: 'rented', purpose: ['rent', 'daily'] },
    withdraw: { from: ['pending_review'], to: 'draft' },
    edit: { from: ['paused', 'expired'], to: 'draft' },
    /** Expired listings go back through review (prices and availability change). */
    renew: { from: ['expired'], to: 'pending_review' },
    archive: { from: ['draft', 'pending_review', 'changes_requested', 'active', 'rejected', 'paused', 'expired', 'sold', 'rented'], to: 'archived' },
  };

  app.post('/v1/me/listings/:id/status', {
    schema: {
      tags: ['my listings'], params: idParams, body: z.object({ action: z.enum(Object.keys(TRANSITIONS) as [string, ...string[]]) }),
      summary: 'pause · resume · mark_sold · mark_rented · withdraw (back to draft) · edit (paused/expired → draft) · renew (expired → review) · archive',
    },
  }, async (req, reply) => {
    const userId = req.user!.id;
    const l = await owned(req.params.id, userId);
    if (!l) return reply.code(404).send({ error: 'not_found' });
    const t = TRANSITIONS[req.body.action]!;
    if (!t.from.includes(l.status) || (t.purpose && !t.purpose.includes(l.purpose))) {
      return reply.code(409).send({ error: 'invalid_transition', status: l.status });
    }
    if (t.to === 'active' || t.to === 'pending_review') {
      const me = await one(app.db.execute(sql`SELECT account_type FROM users WHERE id = ${userId}`));
      if (me!.account_type === 'broker') return reply.code(403).send({ error: 'brokers_not_open_yet' });
    }
    if (t.to === 'pending_review') {
      const live = await one(app.db.execute(sql`
        SELECT count(*)::int AS n FROM listings WHERE owner_user_id = ${userId} AND id <> ${l.id} AND deleted_at IS NULL
          AND status::text IN (${sql.join(LIVE_LISTING_STATUSES.map((x) => sql`${x}`), sql`, `)})`));
      if (live!.n >= MAX_LIVE_LISTINGS_PER_OWNER) return reply.code(409).send({ error: 'listing_limit_reached', max: MAX_LIVE_LISTINGS_PER_OWNER });
    }
    const ok = await one(app.db.execute(sql`
      UPDATE listings SET status = ${t.to}, updated_at = now() ${t.to === 'pending_review' ? sql`, submitted_at = now()` : sql``}
      WHERE id = ${l.id} AND status = ${l.status} RETURNING id`));
    if (!ok) return reply.code(409).send({ error: 'invalid_transition' });
    await history(l.id, l.status, t.to, userId);
    return { id: l.id, status: t.to };
  });

  app.delete('/v1/me/listings/:id', {
    schema: { tags: ['my listings'], summary: 'Delete a draft (published listings are archived instead)', params: idParams },
  }, async (req, reply) => {
    const l = await owned(req.params.id, req.user!.id);
    if (!l) return reply.code(404).send({ error: 'not_found' });
    if (l.status !== 'draft') return reply.code(409).send({ error: 'only_drafts_can_be_deleted' });
    const media = await rowsOf(app.db.execute(sql`DELETE FROM listing_media WHERE listing_id = ${l.id} RETURNING storage_key`));
    await app.db.execute(sql`UPDATE listings SET deleted_at = now() WHERE id = ${l.id}`);
    await storage.remove(media.flatMap((m) => [m.storage_key, thumbKey(m.storage_key)]));
    return { ok: true };
  });
};
