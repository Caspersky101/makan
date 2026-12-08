import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { uuidv7 } from 'uuidv7';
import { egPhoneSchema, OPEN_ACCOUNT_TYPES, PLATFORMS, profileUpdateSchema, type AuthTokens } from '@makan/shared';
import {
  hashOtp, hashToken, newOtp, newRefreshToken, OTP_MAX_ATTEMPTS, OTP_MAX_PER_WINDOW, OTP_RESEND_COOLDOWN_S, OTP_TTL_S,
  REFRESH_COOKIE, REFRESH_REUSE_GRACE_S, REFRESH_TTL_DAYS, sameHash, signAccessToken,
} from '../lib/auth';
import { loadMe } from '../lib/me';

type Row = Record<string, any>;
/** A JSON body that may be absent (Fastify passes null). */
const optionalBody = <T extends z.ZodRawShape>(shape: T) => z.preprocess((v) => v ?? {}, z.object(shape));

const one = async (p: Promise<unknown>) => ((await p) as unknown as Row[])[0];

const slugify = (s: string) =>
  s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'org';

export const authRoutes: FastifyPluginAsyncZod = async (app) => {
  const cfg = app.auth;

  /** Issue an access token and a new refresh token for a session (new or rotated). */
  async function issue(req: FastifyRequest, reply: FastifyReply, userId: string, platform: string, deviceId: string | null, isNewUser: boolean): Promise<AuthTokens> {
    const me = (await loadMe(app.db, userId))!;
    const refresh = newRefreshToken();
    const sessionId = uuidv7();
    await app.db.execute(sql`
      INSERT INTO auth_sessions (id, user_id, refresh_token_hash, device_id, platform, user_agent, ip, expires_at)
      VALUES (${sessionId}, ${userId}, ${hashToken(refresh)}, ${deviceId}, ${platform}, ${req.headers['user-agent']?.slice(0, 300) ?? null}, ${req.ip},
        now() + make_interval(days => ${REFRESH_TTL_DAYS}))`);
    const access = await signAccessToken(cfg, { id: userId, role: me.role }, sessionId);
    const out: AuthTokens = { accessToken: access.token, accessTokenExpiresAt: access.expiresAt, user: me, isNewUser };
    if (platform === 'web') {
      reply.setCookie(REFRESH_COOKIE, refresh, {
        httpOnly: true, sameSite: 'lax', secure: cfg.cookieSecure, path: '/v1/auth', maxAge: REFRESH_TTL_DAYS * 86400,
      });
    } else out.refreshToken = refresh;
    return out;
  }

  app.post('/v1/auth/otp/request', {
    config: { rateLimit: { max: 10, timeWindow: '10 minutes' } },
    schema: {
      tags: ['auth'], summary: 'Send a one-time sign-in code by SMS',
      body: z.object({ phone: egPhoneSchema }),
    },
  }, async (req, reply) => {
    const { phone } = req.body;
    const recent = await one(app.db.execute(sql`
      SELECT count(*)::int AS n, max(created_at) AS last FROM auth_otp
      WHERE phone = ${phone} AND created_at > now() - interval '1 hour'`));
    if (recent!.n >= OTP_MAX_PER_WINDOW) return reply.code(429).send({ error: 'too_many_codes' });
    if (recent!.last) {
      const wait = OTP_RESEND_COOLDOWN_S - Math.floor((Date.now() - new Date(recent!.last).getTime()) / 1000);
      if (wait > 0) return reply.code(429).send({ error: 'resend_too_soon', retryAfter: wait });
    }
    const code = newOtp();
    // Only the newest code is valid.
    await app.db.execute(sql`UPDATE auth_otp SET consumed_at = now() WHERE phone = ${phone} AND consumed_at IS NULL`);
    await app.db.execute(sql`
      INSERT INTO auth_otp (id, phone, code_hash, expires_at)
      VALUES (${uuidv7()}, ${phone}, ${hashOtp(cfg, phone, code)}, now() + make_interval(secs => ${OTP_TTL_S}))`);
    await cfg.sms.send(phone, `كود الدخول لمكان: ${code}\nMakan code: ${code}`);
    return { sent: true, expiresIn: OTP_TTL_S, resendIn: OTP_RESEND_COOLDOWN_S, ...(cfg.devOtp ? { devCode: code } : {}) };
  });

  app.post('/v1/auth/otp/verify', {
    config: { rateLimit: { max: 30, timeWindow: '10 minutes' } },
    schema: {
      tags: ['auth'], summary: 'Verify the code; signs in (and signs up new numbers)',
      body: z.object({
        phone: egPhoneSchema, code: z.string().regex(/^\d{6}$/),
        platform: z.enum(PLATFORMS).default('web'), deviceId: z.string().max(100).optional(),
      }),
    },
  }, async (req, reply) => {
    const { phone, code, platform, deviceId } = req.body;
    const otp = await one(app.db.execute(sql`
      SELECT id, code_hash, attempts FROM auth_otp
      WHERE phone = ${phone} AND consumed_at IS NULL AND expires_at > now()
      ORDER BY created_at DESC LIMIT 1`));
    if (!otp) return reply.code(400).send({ error: 'code_expired' });
    if (otp.attempts >= OTP_MAX_ATTEMPTS) return reply.code(429).send({ error: 'too_many_attempts' });
    if (!sameHash(otp.code_hash, hashOtp(cfg, phone, code))) {
      await app.db.execute(sql`UPDATE auth_otp SET attempts = attempts + 1 WHERE id = ${otp.id}`);
      return reply.code(400).send({ error: 'wrong_code', attemptsLeft: OTP_MAX_ATTEMPTS - otp.attempts - 1 });
    }
    // Consume atomically so a code can't be used twice in parallel.
    const consumed = await one(app.db.execute(sql`UPDATE auth_otp SET consumed_at = now() WHERE id = ${otp.id} AND consumed_at IS NULL RETURNING id`));
    if (!consumed) return reply.code(400).send({ error: 'code_expired' });

    const existing = await one(app.db.execute(sql`SELECT id, status FROM users WHERE phone = ${phone} AND deleted_at IS NULL`));
    if (existing && existing.status !== 'active') return reply.code(403).send({ error: 'account_suspended' });
    let userId = existing?.id as string | undefined;
    if (!userId) {
      userId = uuidv7();
      await app.db.execute(sql`INSERT INTO users (id, phone, phone_verified_at) VALUES (${userId}, ${phone}, now())`);
    } else {
      await app.db.execute(sql`UPDATE users SET phone_verified_at = coalesce(phone_verified_at, now()) WHERE id = ${userId}`);
    }
    return issue(req, reply, userId, platform, deviceId ?? null, !existing);
  });

  app.post('/v1/auth/refresh', {
    config: { rateLimit: { max: 60, timeWindow: '10 minutes' } },
    schema: {
      tags: ['auth'], summary: 'Rotate the refresh token (cookie on web, body on mobile) and get a new access token',
      body: optionalBody({ refreshToken: z.string().max(200).optional() }),
    },
  }, async (req, reply) => {
    const token = req.body.refreshToken ?? req.cookies[REFRESH_COOKIE];
    if (!token) return reply.code(401).send({ error: 'no_session' });
    const s = await one(app.db.execute(sql`
      SELECT id, user_id, platform, device_id, revoked_at, expires_at < now() AS expired,
        rotated_at > now() - make_interval(secs => ${REFRESH_REUSE_GRACE_S}) AS recently_rotated
      FROM auth_sessions WHERE refresh_token_hash = ${hashToken(token)}`));
    if (!s || s.expired) return reply.code(401).send({ error: 'no_session' });
    if (s.revoked_at) {
      // A just-rotated token: another tab/request won the race. The client already holds the new one.
      if (s.recently_rotated) return reply.code(409).send({ error: 'already_rotated' });
      // Reuse of an old token means it leaked: end every session of this user.
      await app.db.execute(sql`UPDATE auth_sessions SET revoked_at = now() WHERE user_id = ${s.user_id} AND revoked_at IS NULL`);
      req.log.warn({ userId: s.user_id }, 'refresh token reuse detected; all sessions revoked');
      return reply.code(401).send({ error: 'no_session' });
    }
    const rotated = await one(app.db.execute(sql`UPDATE auth_sessions SET revoked_at = now(), rotated_at = now() WHERE id = ${s.id} AND revoked_at IS NULL RETURNING id`));
    if (!rotated) return reply.code(409).send({ error: 'already_rotated' });
    const user = await one(app.db.execute(sql`SELECT status FROM users WHERE id = ${s.user_id} AND deleted_at IS NULL`));
    if (!user || user.status !== 'active') return reply.code(401).send({ error: 'no_session' });
    return issue(req, reply, s.user_id, s.platform, s.device_id, false);
  });

  app.post('/v1/auth/logout', {
    schema: { tags: ['auth'], summary: 'End this session (or all sessions)', body: optionalBody({ refreshToken: z.string().max(200).optional(), all: z.boolean().default(false) }) },
  }, async (req, reply) => {
    const token = req.body.refreshToken ?? req.cookies[REFRESH_COOKIE];
    reply.clearCookie(REFRESH_COOKIE, { path: '/v1/auth' });
    if (!token) return { ok: true };
    const s = await one(app.db.execute(sql`UPDATE auth_sessions SET revoked_at = coalesce(revoked_at, now()) WHERE refresh_token_hash = ${hashToken(token)} RETURNING user_id`));
    if (s && req.body.all) await app.db.execute(sql`UPDATE auth_sessions SET revoked_at = now() WHERE user_id = ${s.user_id} AND revoked_at IS NULL`);
    return { ok: true };
  });

  app.get('/v1/me', {
    preHandler: app.requireUser,
    schema: { tags: ['account'], summary: 'The signed-in user', security: [{ bearer: [] }] },
  }, async (req, reply) => {
    const me = await loadMe(app.db, req.user!.id);
    return me ?? reply.code(401).send({ error: 'unauthorized' });
  });

  app.patch('/v1/me', {
    preHandler: app.requireUser,
    schema: { tags: ['account'], summary: 'Update profile; completes onboarding when name and account type are set', body: profileUpdateSchema, security: [{ bearer: [] }] },
  }, async (req, reply) => {
    const userId = req.user!.id;
    const b = req.body;
    const me = (await loadMe(app.db, userId))!;
    if (b.accountType && !OPEN_ACCOUNT_TYPES.includes(b.accountType)) {
      return reply.code(403).send({ error: 'account_type_not_available' }); // owners only at launch
    }
    // An account a moderator marked as a broker cannot switch itself back to owner.
    if (b.accountType && me.accountType === 'broker' && b.accountType !== 'broker') {
      return reply.code(403).send({ error: 'account_type_locked' });
    }
    // Owners-only launch: completing the profile makes you an owner.
    const nextType = b.accountType ?? me.accountType ?? (b.name ? 'owner' : null);
    const name = b.name ?? me.name;

    if (nextType && me.organization && nextType !== me.organization.type) {
      return reply.code(409).send({ error: 'account_type_locked' }); // belongs to an organization already
    }
    if ((nextType === 'agency' || nextType === 'developer') && !me.organization && !b.organizationName) {
      return reply.code(400).send({ error: 'organization_name_required' });
    }
    if (b.email) {
      const taken = await one(app.db.execute(sql`SELECT 1 FROM users WHERE email = ${b.email} AND id <> ${userId}`));
      if (taken) return reply.code(409).send({ error: 'email_taken' });
    }

    const dbType = nextType === 'agency' ? 'agency_member' : nextType === 'developer' ? 'developer_member' : nextType ?? 'individual';
    await app.db.transaction(async (tx) => {
      await tx.execute(sql`
        UPDATE users SET
          name = ${name},
          email = ${b.email === undefined ? sql`email` : b.email},
          locale = coalesce(${b.locale ?? null}, locale),
          account_type = ${dbType},
          onboarded_at = CASE WHEN onboarded_at IS NULL AND ${name.length >= 2} AND ${!!nextType} THEN now() ELSE onboarded_at END,
          updated_at = now()
        WHERE id = ${userId}`);
      if ((nextType === 'agency' || nextType === 'developer') && !me.organization && b.organizationName) {
        const orgId = uuidv7();
        const slug = `${slugify(b.organizationName)}-${orgId.slice(-6)}`;
        await tx.execute(sql`
          INSERT INTO organizations (id, type, name_ar, slug, phone, verification_status)
          VALUES (${orgId}, ${nextType}, ${b.organizationName}, ${slug}, ${me.phone}, 'unverified')`);
        await tx.execute(sql`INSERT INTO organization_members (organization_id, user_id, role) VALUES (${orgId}, ${userId}, 'owner')`);
      }
    });
    return loadMe(app.db, userId);
  });
};
