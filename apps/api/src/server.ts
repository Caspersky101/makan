import { createDb, getDbEnvironment } from '@makan/db';
import { buildApp } from './app';
import { consoleSms, devAuthConfig, type AuthConfig } from './lib/auth';
import { localDiskStorage } from './lib/storage';
import { expireListings } from './lib/moderation';
import { pruneViewMarks, runSavedSearchAlerts } from './lib/alerts';

const { db } = createDb();
const environment = await getDbEnvironment(db);
const production = environment === 'production' || process.env.NODE_ENV === 'production';

function authConfig(log: (m: string) => void): AuthConfig {
  if (!production) return { ...devAuthConfig(log), devOtp: process.env.AUTH_DEV_OTP !== '0' };
  const jwtSecret = process.env.AUTH_JWT_SECRET ?? '';
  const otpPepper = process.env.AUTH_OTP_PEPPER ?? '';
  if (jwtSecret.length < 32 || otpPepper.length < 16) throw new Error('AUTH_JWT_SECRET (≥32 chars) and AUTH_OTP_PEPPER (≥16) are required in production');
  // TODO(phase 2 launch): plug the SMS provider here. Never echo codes in production.
  return { jwtSecret, otpPepper, devOtp: false, cookieSecure: true, sms: consoleSms(log) };
}

const app = await buildApp({
  db,
  logger: true,
  corsOrigins: (process.env.API_CORS_ORIGINS ?? 'http://localhost:3000').split(',').map((s) => s.trim()),
  auth: authConfig((m) => console.log(m)),
  ...(process.env.MEDIA_DIR ? { storage: localDiskStorage(process.env.MEDIA_DIR) } : {}),
});
await app.listen({ port: Number(process.env.API_PORT ?? 4000), host: '0.0.0.0' });

// Background jobs. One API process runs them; with several replicas, move this to a scheduler.
if (process.env.JOBS !== '0') {
  const expire = async () => {
    try {
      const n = await expireListings(db);
      if (n) app.log.info({ expired: n }, 'expired listings');
    } catch (err) { app.log.error(err, 'expire job failed'); }
  };
  void expire();
  setInterval(expire, 60 * 60 * 1000).unref();

  // Saved-search alerts every 15 minutes ("instant" searches; "daily" ones once a day).
  const alerts = async () => {
    try {
      const n = await runSavedSearchAlerts(db);
      if (n) app.log.info({ alerts: n }, 'saved-search alerts');
      await pruneViewMarks(db);
    } catch (err) { app.log.error(err, 'alerts job failed'); }
  };
  void alerts();
  setInterval(alerts, 15 * 60 * 1000).unref();
}
