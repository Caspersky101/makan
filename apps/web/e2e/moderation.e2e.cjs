/**
 * Browser walk-through of the moderation loop (Phase 3), against a running dev stack:
 *   reporter reports a live listing → moderator requests changes on a pending listing and
 *   dismisses the report → owner sees the notification in "My listings".
 *
 *   pnpm --filter @makan/web e2e      (needs the web on :3000, the API, and DATABASE_URL)
 *
 * Uses fresh phone numbers each run and the API's development sign-in codes.
 */
const { chromium } = require('playwright');
const { WEB, sqlq, phone, e164, ok, check, signIn, shot } = require('./helpers.cjs');

(async () => {
  const browser = await chromium.launch();
  try {
    const [ownerP, modP, repP] = [phone(), phone(), phone()];

    // Owner signs in, and a demo pending listing is handed to them.
    const owner = await signIn(browser, ownerP, 'مالك تجريبي', '/ar/account/listings');
    const pending = sqlq(`
      WITH pick AS (SELECT id FROM listings WHERE status = 'pending_review' ORDER BY submitted_at NULLS LAST LIMIT 1)
      UPDATE listings l SET owner_user_id = u.id, submitted_at = now()
      FROM users u, pick WHERE l.id = pick.id AND u.phone = '${e164(ownerP)}' RETURNING l.ref_code || '|' || l.id`);
    const [pendingRef, pendingId] = pending.split('|');
    check(!!pendingId, `owner signed in and owns pending listing ${pendingRef}`);

    // Reporter reports a live listing.
    // A live listing that is publicly visible (in an open area), owned by someone else.
    const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';
    const pub = await (await fetch(`${API}/v1/listings?limit=30`)).json();
    const live = pub.items[Math.floor(Math.random() * pub.items.length)].ref;
    const rep = await signIn(browser, repP, 'مبلّغ تجريبي', `/ar/listing/${live}`);
    globalThis.lastPage = rep;
    await rep.getByRole('button', { name: 'بلّغ عن الإعلان' }).click();
    await rep.getByRole('radio', { name: 'المعلن سمسار مش مالك' }).click();
    await rep.locator('[role="dialog"] textarea').fill('بيقول إنه سمسار في المكالمة');
    await shot(rep, '1-report-dialog');
    await rep.getByRole('button', { name: 'ابعت البلاغ' }).click();
    await rep.getByText('شكرًا، البلاغ وصل').waitFor();
    ok(`reporter reported ${live}`);
    await rep.getByRole('button', { name: 'بلّغ عن الإعلان' }).click();
    await rep.getByRole('radio', { name: 'الإعلان وهمي' }).click();
    await rep.getByRole('button', { name: 'ابعت البلاغ' }).click();
    await rep.getByText('إنت بلّغت عن الإعلان ده قبل كده').waitFor();
    ok('a second report on the same listing is refused');

    // Moderator: plain users are kept out, then the role is granted.
    const mod = await signIn(browser, modP, 'مشرف تجريبي', '/ar/admin');
    await mod.goto(`${WEB}/ar/admin`);
    await mod.getByText('الصفحة دي للمشرفين بس.').waitFor();
    ok('admin console refuses a normal user');
    sqlq(`UPDATE users SET role = 'moderator' WHERE phone = '${e164(modP)}'`);
    await mod.reload();
    await mod.getByText('مستني مراجعة').waitFor();
    await shot(mod, '2-admin-dashboard');
    ok('moderator sees the dashboard');

    await mod.goto(`${WEB}/ar/admin?tab=review&listing=${pendingId}`);
    await mod.getByRole('button', { name: 'اطلب تعديل' }).click();
    await mod.getByRole('button', { name: /الدبوس مش على المبنى الصحيح/ }).click();
    await mod.getByRole('textbox', { name: 'ملاحظة للمالك (اختياري)' }).fill('حرّك الدبوس على العمارة نفسها');
    await shot(mod, '3-review-decision');
    await mod.getByRole('button', { name: /ابعت القرار/ }).click();
    for (let i = 0; i < 20 && sqlq(`SELECT status FROM listings WHERE id = '${pendingId}'`) !== 'changes_requested'; i++) await mod.waitForTimeout(250);
    check(sqlq(`SELECT status FROM listings WHERE id = '${pendingId}'`) === 'changes_requested', 'moderator requested changes');

    await mod.goto(`${WEB}/ar/admin?tab=reports`);
    const reportRow = mod.locator('li, article, tr').filter({ hasText: live }).first();
    await reportRow.waitFor();
    await reportRow.getByRole('button', { name: 'مفيش مشكلة' }).click();
    for (let i = 0; i < 20 && sqlq(`SELECT r.status FROM reports r JOIN listings l ON l.id = r.listing_id WHERE l.ref_code = '${live}' ORDER BY r.created_at DESC LIMIT 1`) !== 'dismissed'; i++) await mod.waitForTimeout(250);
    check(sqlq(`SELECT r.status FROM reports r JOIN listings l ON l.id = r.listing_id WHERE l.ref_code = '${live}' ORDER BY r.created_at DESC LIMIT 1`) === 'dismissed', 'moderator dismissed the report');

    // Owner sees the decision.
    await owner.goto(`${WEB}/ar/account/listings`);
    await owner.getByText('إعلانك محتاج تعديل').waitFor();
    await owner.getByText('حرّك الدبوس على العمارة نفسها').first().waitFor();
    check(await owner.locator('button[aria-label="حسابي"] span').first().textContent() === '1', 'owner gets the notification with the reason and a badge');
    await shot(owner, '4-owner-notification');
    await owner.getByRole('button', { name: 'اعتبرها كلها مقروءة' }).first().click();
    for (let i = 0; i < 20 && sqlq(`SELECT count(*) FROM notifications n JOIN users u ON u.id = n.user_id WHERE u.phone = '${e164(ownerP)}' AND read_at IS NULL`) !== '0'; i++) await owner.waitForTimeout(250);
    check(sqlq(`SELECT count(*) FROM notifications n JOIN users u ON u.id = n.user_id WHERE u.phone = '${e164(ownerP)}' AND read_at IS NULL`) === '0', 'owner marked it read');

    console.log('\nAll moderation steps passed.');
  } finally {
    await browser.close();
  }
})().catch(async (e) => { console.error(e.message ?? e); process.exit(1); });
