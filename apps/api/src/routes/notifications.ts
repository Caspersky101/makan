import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { NotificationItem } from '@makan/shared';

type Row = Record<string, any>;

/** In-app notifications (review decisions, expiry). Push and SMS delivery come later. */
export const notificationRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/v1/me/notifications', {
    preHandler: app.requireUser,
    schema: { tags: ['notifications'], summary: 'Latest notifications and the unread count', querystring: z.object({ limit: z.coerce.number().int().min(1).max(100).default(30) }) },
  }, async (req): Promise<{ unread: number; items: NotificationItem[] }> => {
    const uid = req.user!.id;
    const [rows, unread] = await Promise.all([
      app.db.execute(sql`SELECT id, type, payload, read_at, created_at FROM notifications WHERE user_id = ${uid} ORDER BY created_at DESC LIMIT ${req.query.limit}`),
      app.db.execute(sql`SELECT count(*)::int AS n FROM notifications WHERE user_id = ${uid} AND read_at IS NULL`),
    ]);
    return {
      unread: (unread as unknown as Row[])[0]!.n,
      items: (rows as unknown as Row[]).map((r) => ({
        id: r.id, type: r.type, payload: r.payload, read: !!r.read_at, createdAt: new Date(r.created_at).toISOString(),
      })),
    };
  });

  app.post('/v1/me/notifications/read', {
    preHandler: app.requireUser,
    schema: { tags: ['notifications'], summary: 'Mark some (ids) or all notifications as read', body: z.object({ ids: z.array(z.string().uuid()).max(100).optional() }) },
  }, async (req) => {
    const ids = req.body.ids;
    await app.db.execute(sql`
      UPDATE notifications SET read_at = now() WHERE user_id = ${req.user!.id} AND read_at IS NULL
      ${ids ? sql`AND id IN (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)})` : sql``}`);
    return { ok: true };
  });
};
