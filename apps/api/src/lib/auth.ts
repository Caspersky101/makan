import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { sql } from 'drizzle-orm';

export interface AuthConfig {
  /** HS256 key for access tokens (≥ 32 bytes). */
  jwtSecret: string;
  /** Pepper for OTP hashes. */
  otpPepper: string;
  /** Echo the OTP in the response (development and tests only, never production). */
  devOtp: boolean;
  /** Secure flag on the refresh cookie (true behind HTTPS). */
  cookieSecure: boolean;
  sms: SmsSender;
}

export interface SmsSender { send(phone: string, text: string): Promise<void> }

/** Development sender: prints the message. Replace with a real provider (e.g. Vodafone/Cequens) in production. */
export const consoleSms = (log: (msg: string) => void): SmsSender => ({
  async send(phone, text) { log(`[sms → ${phone}] ${text}`); },
});

export const ACCESS_TTL_S = 15 * 60;
export const REFRESH_TTL_DAYS = 60;
export const OTP_TTL_S = 5 * 60;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_RESEND_COOLDOWN_S = 45;
export const OTP_MAX_PER_WINDOW = 5; // per phone per hour
/** A rotated refresh token presented again within this window is a benign race (two tabs), not theft. */
export const REFRESH_REUSE_GRACE_S = 30;
export const REFRESH_COOKIE = 'makan_rt';

export const newOtp = () => String(randomInt(0, 1_000_000)).padStart(6, '0');
export const hashOtp = (cfg: AuthConfig, phone: string, code: string) =>
  createHmac('sha256', cfg.otpPepper).update(`${phone}:${code}`).digest('hex');
export const sameHash = (a: string, b: string) => {
  const x = Buffer.from(a, 'hex'); const y = Buffer.from(b, 'hex');
  return x.length === y.length && timingSafeEqual(x, y);
};

export const newRefreshToken = () => randomBytes(32).toString('base64url');
export const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');

const key = (cfg: AuthConfig) => new TextEncoder().encode(cfg.jwtSecret);

export async function signAccessToken(cfg: AuthConfig, user: { id: string; role: string }, sessionId: string) {
  const exp = Math.floor(Date.now() / 1000) + ACCESS_TTL_S;
  const token = await new SignJWT({ role: user.role, sid: sessionId })
    .setProtectedHeader({ alg: 'HS256' }).setSubject(user.id).setIssuedAt().setExpirationTime(exp)
    .setIssuer('makan').setAudience('makan-api').sign(key(cfg));
  return { token, expiresAt: new Date(exp * 1000).toISOString() };
}

export interface AuthUser { id: string; role: string; sessionId: string }

declare module 'fastify' {
  interface FastifyRequest { user?: AuthUser }
  interface FastifyInstance {
    auth: AuthConfig;
    /** preHandler: 401 unless a valid access token for an active user is present. */
    requireUser: (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}

export async function readAccessToken(cfg: AuthConfig, req: FastifyRequest): Promise<AuthUser | null> {
  const h = req.headers.authorization;
  if (!h?.startsWith('Bearer ')) return null;
  try {
    const { payload } = await jwtVerify(h.slice(7), key(cfg), { issuer: 'makan', audience: 'makan-api', algorithms: ['HS256'] });
    if (!payload.sub || typeof payload.sid !== 'string') return null;
    return { id: payload.sub, role: String(payload.role ?? 'user'), sessionId: payload.sid };
  } catch {
    return null;
  }
}

/** Development/test configuration. Production must provide real secrets (see server.ts). */
export function devAuthConfig(log: (m: string) => void = () => {}): AuthConfig {
  return { jwtSecret: 'dev-only-secret-dev-only-secret-dev-only', otpPepper: 'dev-pepper', devOtp: true, cookieSecure: false, sms: consoleSms(log) };
}

/** preHandler that requires a valid access token for an active user and a live session. */
export function makeRequireUser(app: FastifyInstance) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    const u = await readAccessToken(app.auth, req);
    if (!u) return reply.code(401).send({ error: 'unauthorized' });
    // Checked on every request so that a ban or a logout takes effect at once.
    const rows = (await app.db.execute(sql`
      SELECT us.role FROM users us JOIN auth_sessions s ON s.user_id = us.id
      WHERE us.id = ${u.id} AND us.status = 'active' AND us.deleted_at IS NULL
        AND s.id = ${u.sessionId} AND s.revoked_at IS NULL AND s.expires_at > now()`)) as unknown as Array<{ role: string }>;
    if (!rows.length) return reply.code(401).send({ error: 'unauthorized' });
    // The role is read from the database, not the token, so a revoked role stops working at once.
    req.user = { ...u, role: rows[0]!.role };
  };
}

export const STAFF_ROLES = ['moderator', 'admin', 'super_admin'] as const;
export const ADMIN_ROLES = ['admin', 'super_admin'] as const;
export const isStaff = (role?: string) => (STAFF_ROLES as readonly string[]).includes(role ?? '');
export const isAdmin = (role?: string) => (ADMIN_ROLES as readonly string[]).includes(role ?? '');

/** preHandler (after requireUser): 403 unless the user holds one of the roles. */
export const requireRole = (roles: readonly string[]) => async (req: FastifyRequest, reply: FastifyReply) => {
  if (!req.user || !roles.includes(req.user.role)) return reply.code(403).send({ error: 'forbidden' });
};
