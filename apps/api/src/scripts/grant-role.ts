/**
 * Give a user a staff role from the command line (the first admin has no one to grant it).
 * The user must have signed in once. Works on any environment; it is the bootstrap for production too.
 *
 *   pnpm admin:grant 01001234567 admin
 *   pnpm admin:grant 01001234567 moderator
 *   pnpm admin:grant 01001234567 user        # remove the role
 */
import { sql } from 'drizzle-orm';
import { createDb } from '@makan/db';
import { normalizeEgPhone, USER_ROLES } from '@makan/shared';

const [phoneArg, role = 'moderator'] = process.argv.slice(2);
const phone = normalizeEgPhone(phoneArg ?? '');
if (!phone || !(USER_ROLES as readonly string[]).includes(role)) {
  console.error(`usage: pnpm admin:grant <phone> [${USER_ROLES.join('|')}]`);
  process.exit(1);
}
const { db, client } = createDb();
try {
  const rows = (await db.execute(sql`
    UPDATE users SET role = ${role}, updated_at = now() WHERE phone = ${phone} AND deleted_at IS NULL
    RETURNING id, name`)) as unknown as Array<{ id: string; name: string }>;
  if (!rows.length) { console.error(`no user with phone ${phone}: sign in once first`); process.exitCode = 1; }
  else {
    await db.execute(sql`
      INSERT INTO audit_log (id, action, entity_type, entity_id, after) VALUES (gen_random_uuid(), 'user.role.cli', 'user', ${rows[0]!.id}, ${JSON.stringify({ role })}::jsonb)`);
    console.log(`✓ ${rows[0]!.name || phone} is now ${role}`);
  }
} finally {
  await client.end();
}
