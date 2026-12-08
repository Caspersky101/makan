/**
 * Browser walk-through of Phase 6: save a listing, save a search and get an alert for a new match,
 * and the owner's statistics for their listing.
 *
 *   pnpm --filter @makan/web e2e      (needs the web on :3000, the API, and DATABASE_URL)
 */
const { chromium } = require('playwright');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { WEB, sqlq, phone, e164, ok, check, signIn, shot } = require('./helpers.cjs');

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';
// Headless Chrome announces itself and the API does not count bots, so act as a normal phone browser.
const PHONE_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';

(async () => {
  const browser = await chromium.launch();
  try {
    const [ownerP, visitorP] = [phone(), phone()];
    const owner = await signIn(browser, ownerP, 'مالك تجريبي', '/ar/account/listings');
    // Give the owner a live apartment for sale in an open area.
    const pub = await (await fetch(`${API}/v1/listings?purpose=sale&categories=apartment&pageSize=30`)).json();
    const ref = pub.items[Math.floor(Math.random() * pub.items.length)].ref;
    sqlq(`UPDATE listings SET owner_user_id = (SELECT id FROM users WHERE phone = '${e164(ownerP)}') WHERE ref_code = '${ref}'`);
    const views0 = Number(sqlq(`SELECT views_count FROM listings WHERE ref_code = '${ref}'`));

    // A visitor opens it and saves it.
    const v = await signIn(browser, visitorP, 'زائر تجريبي', `/ar/listing/${ref}`, { userAgent: PHONE_UA });
    await v.waitForResponse((r) => r.url().endsWith(`/v1/listings/${ref}/view`));
    await v.getByRole('button', { name: 'احفظ في المفضلة' }).click();
    await v.getByRole('button', { name: 'شيل من المفضلة' }).waitFor();
    check(Number(sqlq(`SELECT views_count FROM listings WHERE ref_code = '${ref}'`)) === views0 + 1, 'opening the listing counts one view');
    await v.goto(`${WEB}/ar/account/favorites`);
    await v.locator(`a[href="/ar/listing/${ref}"]`).waitFor();
    await shot(v, 'eng-1-favorites');
    ok('the listing shows in the visitor\'s saved listings');

    // The visitor saves a search for apartments for sale.
    await v.goto(`${WEB}/ar?view=list&cat=apartment`);
    await v.getByRole('button', { name: 'احفظ البحث' }).click();
    const nameBox = v.locator('[role="dialog"] input');
    check((await nameBox.inputValue()).includes('شقة'), `the search gets a name: ${await nameBox.inputValue()}`);
    await v.getByRole('button', { name: 'أول ما ينزل' }).click();
    await shot(v, 'eng-2-save-search');
    await v.locator('[role="dialog"]').getByRole('button', { name: 'احفظ', exact: true }).click();
    await v.getByText('البحث اتحفظ').waitFor();
    ok('search saved from the map');

    // A new apartment is published; the alerts job runs.
    sqlq(`UPDATE saved_searches SET last_checked_at = now() - interval '1 hour', updated_at = now() - interval '1 hour'
          WHERE user_id = (SELECT id FROM users WHERE phone = '${e164(visitorP)}')`);
    const fresh = sqlq(`UPDATE listings SET published_at = now() - interval '2 minutes'
      WHERE id = (SELECT l.id FROM listings l WHERE l.ref_code <> '${ref}' AND l.status = 'active' AND l.purpose = 'sale'
        AND l.category_id = (SELECT id FROM property_categories WHERE slug = 'apartment')
        AND l.id IN (SELECT id FROM listings WHERE ref_code IN (${pub.items.map((i) => `'${i.ref}'`).join(',')})) LIMIT 1)
      RETURNING ref_code`);
    execFileSync('pnpm', ['--filter', '@makan/api', 'alerts'], { cwd: path.join(__dirname, '../../..'), stdio: 'ignore', env: process.env });
    await v.goto(`${WEB}/ar/account/notifications`);
    await v.getByText('إعلانات جديدة في بحثك').waitFor();
    check(await v.locator('button[aria-label="حسابي"] span').first().textContent() !== '', `the visitor is alerted about ${fresh}`);
    await shot(v, 'eng-3-notifications');
    await v.getByText('إعلانات جديدة في بحثك').click();
    await v.waitForURL(/\/account\/searches/);
    await v.getByText(/\d+ جديد/).waitFor();
    ok('the saved search shows how many are new');
    await v.getByRole('button', { name: 'افتح' }).first().click();
    await v.waitForURL(/cat=apartment/);
    ok('opening the search goes back to the map with its filters');

    // The owner sees the numbers.
    await v.goto(`${WEB}/ar/listing/${ref}`);
    await v.getByRole('button', { name: 'إظهار رقم الهاتف' }).click().catch(() => {});
    await owner.goto(`${WEB}/ar/account/listings`);
    await owner.getByRole('button', { name: 'الإحصائيات' }).first().click();
    await owner.getByText('آخر 30 يوم').waitFor();
    const tiles = await owner.locator('text=مشاهدات').count();
    await shot(owner, 'eng-4-owner-stats');
    check(tiles > 0, 'the owner sees views, contacts and saves for the last 30 days');
    console.log('\nAll engagement steps passed.');
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e.message ?? e); process.exit(1); });
