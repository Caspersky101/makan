import { sql } from 'drizzle-orm';
import type { Db } from '@makan/db';
import type { MeResponse, PublicAccountType } from '@makan/shared';

const toPublicType = (t: string, orgType: string | null): PublicAccountType | null => {
  if (orgType === 'agency' || t === 'agency_member') return 'agency';
  if (orgType === 'developer' || t === 'developer_member') return 'developer';
  if (t === 'owner' || t === 'broker') return t;
  return null;
};

export async function loadMe(db: Db, userId: string): Promise<MeResponse | null> {
  const rows = (await db.execute(sql`
    SELECT u.id, u.phone, u.name, u.email, u.account_type, u.onboarded_at, u.role, u.locale, u.status,
      o.id AS org_id, o.type AS org_type, o.name_ar AS org_name, o.verification_status AS org_vs
    FROM users u
    LEFT JOIN LATERAL (
      SELECT o.* FROM organization_members m JOIN organizations o ON o.id = m.organization_id
      WHERE m.user_id = u.id AND o.deleted_at IS NULL ORDER BY (m.role = 'owner') DESC, m.created_at LIMIT 1
    ) o ON true
    WHERE u.id = ${userId} AND u.deleted_at IS NULL`)) as unknown as Record<string, any>[];
  const r = rows[0];
  if (!r || r.status !== 'active') return null;
  return {
    id: r.id, phone: r.phone, name: r.name, email: r.email, role: r.role, locale: r.locale,
    accountType: r.onboarded_at ? toPublicType(r.account_type, r.org_type) : null,
    onboarded: !!r.onboarded_at,
    organization: r.org_id ? { id: r.org_id, type: r.org_type, name: r.org_name, verificationStatus: r.org_vs } : null,
  };
}
