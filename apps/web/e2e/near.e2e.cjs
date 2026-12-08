/**
 * Browser walk-through of "standing in the street": near me from the phone's location, an alert
 * for a spot with nothing listed yet, and the owner's printed building sign with its QR code.
 *
 *   pnpm --filter @makan/web e2e      (needs the web on :3000, the API, and DATABASE_URL)
 */
const { chromium } = require('playwright');
const { WEB, sqlq, phone, e164, ok, check, signIn, shot } = require('./helpers.cjs');

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';
const PHONE_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
const PHONE = { userAgent: PHONE_UA, viewport: { width: 412, height: 900 }, permissions: ['geolocation'] };

(async () => {
  const browser = await chromium.launch();
  try {
    // A live rental; the visitor stands 60 m south of it.
    const pub = await (await fetch(`${API}/v1/listings?purpose=rent&pageSize=40`)).json();
    const target = pub.items[Math.floor(Math.random() * pub.items.length)];
    const here = { latitude: target.lat - 60 / 111_320, longitude: target.lng, accuracy: 12 };

    const visitorP = phone();
    const v = await signIn(browser, visitorP, 'زائر في الشارع', '/ar', { ...PHONE, geolocation: here });
    await v.goto(`${WEB}/ar?purpose=rent&view=list`);
    await v.getByRole('button', { name: 'حواليّا' }).first().click();
    await v.waitForURL((u) => u.searchParams.has('near') && u.searchParams.get('sort') === 'nearest');
    const card = v.locator(`main a[href$="/listing/${target.ref}"]`);
    await card.waitFor();
    const away = await card.locator('text=/على بعد \\d+ م/').textContent();
    check(/على بعد (50|60|70) م/.test(away), `the unit next door is listed with its distance: "${away}"`);
    const dists = await v.locator('main a[href*="/listing/"]').evaluateAll((as) =>
      as.map((a) => Number((a.textContent.match(/على بعد ([\d.]+) (م|كم)/) ?? [])[1] ?? NaN) * ((a.textContent.match(/على بعد [\d.]+ (م|كم)/) ?? [])[1] === 'كم' ? 1000 : 1)));
    check(dists.every((d, i) => i === 0 || d >= dists[i - 1]), `nearest first (${dists.slice(0, 5).join(', ')} m …)`);
    await shot(v, 'near-1-list');

    // A smaller circle, then a bigger one.
    await v.locator('select[aria-label="حواليّا"]').selectOption('300');
    await v.waitForURL((u) => (u.searchParams.get('near') ?? '').endsWith(',300'));
    ok('the radius can be changed (300 m)');

    // Somewhere with nothing listed yet: ask to be alerted.
    await v.context().setGeolocation({ latitude: 29.95, longitude: 30.62, accuracy: 20 });
    await v.getByRole('button', { name: 'إلغاء حواليّا' }).click();
    await v.getByRole('button', { name: 'حواليّا' }).first().click();
    await v.getByText('مفيش وحدات معروضة هنا دلوقتي').waitFor();
    await v.getByRole('button', { name: 'نبّهني أول ما ينزل حاجة هنا' }).click();
    const name = await v.locator('[role="dialog"] input').inputValue();
    check(name.includes('حوالين'), `the alert is named after the spot: "${name}"`);
    check(await v.locator('[role="dialog"]').getByRole('button', { name: 'أول ما ينزل', exact: true }).getAttribute('aria-pressed') === 'true', 'it alerts as soon as something is listed');
    await shot(v, 'near-2-alert');
    await v.locator('[role="dialog"]').getByRole('button', { name: 'احفظ', exact: true }).click();
    await v.getByText('البحث اتحفظ').waitFor();
    const saved = sqlq(`SELECT filters->>'nearLat' || ',' || (filters->>'nearRadius') FROM saved_searches
      WHERE user_id = (SELECT id FROM users WHERE phone = '${e164(visitorP)}') ORDER BY created_at DESC LIMIT 1`);
    check(saved.startsWith('29.95') && saved.endsWith(',500'), `the saved search keeps the circle (${saved})`);

    // The owner prints a sign for the building.
    const ownerP = phone();
    const o = await signIn(browser, ownerP, 'مالك العمارة', '/ar/account/listings', { viewport: { width: 1280, height: 1000 } });
    sqlq(`UPDATE listings SET owner_user_id = (SELECT id FROM users WHERE phone = '${e164(ownerP)}') WHERE ref_code = '${target.ref}'`);
    await o.reload();
    await o.getByRole('link', { name: 'ملصق للعمارة' }).click();
    await o.waitForURL(/\/sign$/);
    await o.locator('.sign-sheet svg path').first().waitFor();
    const sheet = await o.locator('.sign-sheet').textContent();
    check(sheet.includes('للإيجار') && sheet.includes(`/s/${target.ref}`), 'the sign says "for rent" and carries the short link');
    check(!/\+?20?1\d{9}/.test(sheet.replace(/\s/g, '')), 'no phone number is printed on the sign');
    await o.locator('.sign-wrap').screenshot({ path: process.env.E2E_SHOTS ? `${process.env.E2E_SHOTS}/near-3-sign.png` : undefined }).catch(() => {});

    // Someone passing by scans it.
    const scans0 = Number(sqlq(`SELECT coalesce(sum(sign_scans), 0) FROM listing_daily_stats s JOIN listings l ON l.id = s.listing_id WHERE l.ref_code = '${target.ref}'`));
    const passer = await (await browser.newContext({ ...PHONE, locale: 'ar-EG' })).newPage();
    const counted = passer.waitForResponse((r) => r.url().endsWith(`/v1/listings/${target.ref}/view`));
    await passer.goto(`${WEB}/s/${target.ref}`);
    await counted;
    check(new URL(passer.url()).pathname === `/ar/listing/${target.ref}` && !passer.url().includes('src='), 'the code opens the listing (and the marker is dropped from the address)');
    const scans1 = Number(sqlq(`SELECT coalesce(sum(sign_scans), 0) FROM listing_daily_stats s JOIN listings l ON l.id = s.listing_id WHERE l.ref_code = '${target.ref}'`));
    check(scans1 === scans0 + 1, 'the scan is counted');

    await o.goto(`${WEB}/ar/account/listings`);
    await o.getByRole('button', { name: 'الإحصائيات' }).first().click();
    await o.getByText(/من الملصق \d+/).waitFor();
    await shot(o, 'near-4-owner-stats');
    ok('the owner sees how many came from the sign');
    console.log('\nAll near-me and sign steps passed.');
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
