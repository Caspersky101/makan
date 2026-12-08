import { fileURLToPath } from 'node:url';
import Fastify, { type FastifyError } from 'fastify';
import cors from '@fastify/cors';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import { jsonSchemaTransform, serializerCompiler, validatorCompiler, type ZodTypeProvider } from 'fastify-type-provider-zod';
import type { Db } from '@makan/db';
import { memoryCache, type Cache } from './lib/cache';
import { devAuthConfig, makeRequireUser, type AuthConfig } from './lib/auth';
import { localDiskStorage, type Storage } from './lib/storage';
import { MAX_UPLOAD_BYTES } from './lib/images';
import { mapRoutes, POINTS_THRESHOLD } from './routes/map';
import { listingRoutes } from './routes/listings';
import { locationRoutes } from './routes/locations';
import { areaRoutes } from './routes/areas';
import { engagementRoutes } from './routes/engagement';
import { catalogRoutes } from './routes/catalog';
import { authRoutes } from './routes/auth';
import { myListingRoutes } from './routes/my-listings';
import { adminRoutes } from './routes/admin';
import { notificationRoutes } from './routes/notifications';

declare module 'fastify' {
  interface FastifyInstance { db: Db; cache: Cache; mapPointsThreshold: number; storage: Storage }
}

export const DEFAULT_MEDIA_DIR = fileURLToPath(new URL('../../../.data/media', import.meta.url));

export interface AppOptions {
  db: Db;
  cache?: Cache;
  logger?: boolean;
  corsOrigins?: string[];
  mapPointsThreshold?: number;
  auth?: AuthConfig;
  storage?: Storage;
  /** Per-IP rate limits (on by default; tests may switch them off). */
  rateLimits?: boolean;
}

export async function buildApp(opts: AppOptions) {
  const app = Fastify({ logger: opts.logger ?? false, trustProxy: true }).withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.decorate('db', opts.db);
  app.decorate('cache', opts.cache ?? memoryCache());
  app.decorate('mapPointsThreshold', opts.mapPointsThreshold ?? POINTS_THRESHOLD);
  app.decorate('auth', opts.auth ?? devAuthConfig((m) => app.log.info(m)));
  const storage = opts.storage ?? localDiskStorage(DEFAULT_MEDIA_DIR);
  app.decorate('storage', storage);
  app.decorate('requireUser', makeRequireUser(app));

  // Credentials are needed for the httpOnly refresh cookie, so origins must be listed explicitly.
  await app.register(cors, { origin: opts.corsOrigins ?? true, credentials: true, methods: ['GET', 'HEAD', 'POST', 'PATCH', 'PUT', 'DELETE'] });
  await app.register(cookie);
  await app.register(multipart, { limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 5 } });
  await app.register(rateLimit, { global: false, enableDraftSpec: true, ...(opts.rateLimits === false ? { max: 1_000_000, allowList: () => true } : {}) });
  if (storage.localRoot) {
    await app.register(fastifyStatic, {
      root: storage.localRoot, prefix: '/media/', decorateReply: false, immutable: true, maxAge: '365d',
    });
  }
  await app.register(swagger, {
    openapi: {
      info: { title: 'Makan API', version: '1.0.0', description: 'API for the Makan web and mobile apps.' },
      components: { securitySchemes: { bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } } },
    },
    transform: jsonSchemaTransform,
  });
  await app.register(swaggerUi, { routePrefix: '/docs' });

  app.setErrorHandler((err: FastifyError, _req, reply) => {
    if (err.validation) return reply.code(400).send({ error: 'invalid_request', details: err.validation });
    if (err.statusCode === 429) return reply.code(429).send({ error: 'rate_limited' });
    if (err.code === 'FST_REQ_FILE_TOO_LARGE') return reply.code(413).send({ error: 'file_too_large' });
    if (err.statusCode && err.statusCode < 500) return reply.code(err.statusCode).send({ error: err.code ?? err.message });
    app.log.error(err);
    return reply.code(500).send({ error: 'internal_error' });
  });

  await app.register(catalogRoutes);
  await app.register(mapRoutes);
  await app.register(listingRoutes);
  await app.register(locationRoutes);
  await app.register(areaRoutes);
  await app.register(engagementRoutes);
  await app.register(authRoutes);
  await app.register(myListingRoutes);
  await app.register(notificationRoutes);
  await app.register(adminRoutes);
  return app;
}
