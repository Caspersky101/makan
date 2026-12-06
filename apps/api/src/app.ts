import Fastify, { type FastifyError } from 'fastify';
import cors from '@fastify/cors';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import { jsonSchemaTransform, serializerCompiler, validatorCompiler, type ZodTypeProvider } from 'fastify-type-provider-zod';
import type { Db } from '@makan/db';
import { memoryCache, type Cache } from './lib/cache';
import { mapRoutes, POINTS_THRESHOLD } from './routes/map';
import { listingRoutes } from './routes/listings';
import { locationRoutes } from './routes/locations';
import { catalogRoutes } from './routes/catalog';

declare module 'fastify' {
  interface FastifyInstance { db: Db; cache: Cache; mapPointsThreshold: number }
}

export async function buildApp(opts: { db: Db; cache?: Cache; logger?: boolean; corsOrigins?: string[]; mapPointsThreshold?: number }) {
  const app = Fastify({ logger: opts.logger ?? false, trustProxy: true }).withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.decorate('db', opts.db);
  app.decorate('cache', opts.cache ?? memoryCache());
  app.decorate('mapPointsThreshold', opts.mapPointsThreshold ?? POINTS_THRESHOLD);

  await app.register(cors, { origin: opts.corsOrigins ?? true });
  await app.register(swagger, {
    openapi: { info: { title: 'Makan API', version: '1.0.0', description: 'Public API for web and mobile clients.' } },
    transform: jsonSchemaTransform,
  });
  await app.register(swaggerUi, { routePrefix: '/docs' });

  app.setErrorHandler((err: FastifyError, _req, reply) => {
    if (err.validation) return reply.code(400).send({ error: 'invalid_request', details: err.validation });
    app.log.error(err);
    return reply.code(err.statusCode && err.statusCode < 500 ? err.statusCode : 500).send({ error: err.statusCode && err.statusCode < 500 ? err.message : 'internal_error' });
  });

  await app.register(catalogRoutes);
  await app.register(mapRoutes);
  await app.register(listingRoutes);
  await app.register(locationRoutes);
  return app;
}
