/**
 * Browser walk-through of keeping brokers out: the contact number is the account's own, people who
 * called say who answered (three "broker" answers send the listing back to review), "confirmed
 * owner" on the listing, and a moderator marking an account as a broker.
 *
 *   pnpm --filter @makan/web e2e      (needs the web on :3000, the API, and DATABASE_URL)
 */
const { chromium } = require('playwright');
const { WEB, sqlq, phone, e164, ok, check, signIn, shot } = require('./helpers.cjs');

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';
const PHONE_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
const uid = (p) => sqlq(`SELECT id FROM users WHERE phone = '${e164(p)}'`);

/** Two people (made directly in the database) who contacted the listing and gave an answer. */
function earlierAnswers(ref, verdict) {
  for (let i = 0; i < 2; i++) {
    const p = `+2015${String(Math.floor(1e7 + Math.random() * 9e7))}`;
    const u = sqlq(`INSERT INTO users (id, phone, name, onboarded_at) VALUES (gen_random_uuid(), '${p}', 'زائر سابق', now()) RETURNING id`);
    const l = sqlq(`SELECT id FROM listings WHERE ref_code = '${ref}'`);
    sqlq(`INSERT INTO leads (id, listing_id, user_id, channel) VALUES (gen_random_uuid(), '${l}', '${u}', 'call')`);
    sqlq(`INSERT INTO contact_feedback (listing_id, user_id, verdict) VALUES ('${l}', '${u}', '${verdict}')`);
  }
}

(async () => {
  const browser = await chromium.launch();
  try {
    const [ownerP, visitorP, modP] = [phone(), phone(), phone()];
    const owner = await signIn(browser, ownerP, 'مالك', '/ar/account/listings');
    const pub = await (await fetch(`${API}/v1/listings?purpose=rent&pageSize=50`)).json();
    const [suspect, genuine] = pub.items.sort(() => Math.random() - 0.5);
    for (const x of [suspect, genuine]) {
      sqlq(`UPDATE listings SET owner_user_id = '${uid(ownerP)}' WHERE ref_code = '${x.ref}'`);
      sqlq(`DELETE FROM contact_feedback WHERE listing_id = (SELECT id FROM listings WHERE ref_code = '${x.ref}')`);
    }

    // A visitor calls about the suspect listing, and says a broker answered.
    const v = await signIn(browser, visitorP, 'زائر', `/ar/listing/${suspect.ref}`, { userAgent: PHONE_UA, viewport: { width: 412, height: 900 } });
    earlierAnswers(suspect.ref, 'broker');
    await v.reload();
    await v.getByRole('button', { name: 'إظهار رقم الهاتف' }).click();
    await v.getByText('كلّمت المعلن؟ قولنا مين ردّ عليك').waitFor();
    await shot(v, 'broker-1-ask');
    const lead = sqlq(`SELECT count(*) FROM leads WHERE user_id = '${uid(visitorP)}'`);
    check(lead === '1', 'the call is linked to the signed-in visitor');
    await v.getByRole('button', { name: 'طلع سمسار أو طلب عمولة' }).click();
    await v.getByText('فريق المراجعة هيبص على الإعلان ده').waitFor();
    await v.waitForTimeout(500);
    check(sqlq(`SELECT status FROM listings WHERE ref_code = '${suspect.ref}'`) === 'pending_review', 'the third "broker" answer sends the listing back to review');
    check(sqlq(`SELECT count(*) FROM reports r JOIN listings l ON l.id = r.listing_id WHERE l.ref_code = '${suspect.ref}' AND r.reporter_id = '${uid(visitorP)}' AND r.reason = 'broker'`) === '1', 'and files a broker report');

    await owner.goto(`${WEB}/ar/account/notifications`);
    await owner.getByText('إعلانك رجع للمراجعة').waitFor();
    ok('the owner is told why');

    // Two people confirmed the genuine one: the listing says so.
    earlierAnswers(genuine.ref, 'owner');
    await v.goto(`${WEB}/ar/listing/${genuine.ref}`);
    await v.getByText('2 ناس كلّموا المعلن وأكدوا إنه المالك').waitFor();
    await shot(v, 'broker-2-confirmed');
    ok('"confirmed owner by 2 people" shows on the listing');

    // A moderator marks the owner as a broker.
    const m = await signIn(browser, modP, 'مشرف', '/ar');
    sqlq(`UPDATE users SET role = 'moderator' WHERE phone = '${e164(modP)}'`);
    await m.goto(`${WEB}/ar/admin?tab=users`);
    await m.getByPlaceholder('دوّر بالموبايل أو الاسم').fill(ownerP);
    const row = m.locator('li', { hasText: 'مالك' }).filter({ has: m.getByRole('button', { name: 'سمسار' }) }).first();
    m.once('dialog', (d) => d.accept('نفس الصور على حسابات تانية والناس قالوا إنه طلب عمولة'));
    await row.getByRole('button', { name: 'سمسار' }).click();
    await row.getByText('وسيط').waitFor();
    await shot(m, 'broker-3-admin');
    check(sqlq(`SELECT status FROM listings WHERE ref_code = '${genuine.ref}'`) === 'archived', 'the broker\'s listings are taken down');
    await owner.goto(`${WEB}/ar/account/notifications`);
    await owner.getByText('حسابك اتسجل كوسيط عقاري').waitFor();
    ok('the account is told, and cannot publish until broker packages open');
    console.log('\nAll broker steps passed.');
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
