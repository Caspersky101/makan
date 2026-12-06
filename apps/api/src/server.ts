import { createDb } from '@makan/db';
import { buildApp } from './app';

const { db } = createDb();
const app = await buildApp({
  db,
  logger: true,
  corsOrigins: (process.env.API_CORS_ORIGINS ?? 'http://localhost:3000').split(',').map((s) => s.trim()),
});
await app.listen({ port: Number(process.env.API_PORT ?? 4000), host: '0.0.0.0' });
