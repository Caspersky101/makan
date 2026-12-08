/**
 * Browser walk-through of the publishing rules: a listing needs its building number and street,
 * and can only be sent for review from the property itself (device location at the pin).
 *
 *   pnpm --filter @makan/web e2e      (needs the web on :3000, the API, and DATABASE_URL)
 */
const { chromium } = require('playwright');
const { WEB, sqlq, phone, ok, check, signIn, shot } = require('./helpers.cjs');

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';
const PIN = { lat: 30.0081, lng: 31.4902 }; // New Cairo (a launch area)

(async () => {
  const browser = await chromium.launch();
  try {
    const p = phone();
    // A phone that is 400 m away from the building to begin with.
    const page = await signIn(browser, p, 'مالك تجريبي', '/ar/account/listings', {
      viewport: { width: 420, height: 900 }, geolocation: { latitude: PIN.lat + 0.0036, longitude: PIN.lng, accuracy: 15 }, permissions: ['geolocation'],
    });
    const auth = await page.waitForRequest((r) => r.url().startsWith(`${API}/v1/me`) && !!r.headers().authorization).then((r) => r.headers().authorization)
      .catch(async () => { await page.reload(); return (await page.waitForRequest((r) => r.url().startsWith(`${API}/v1/me`) && !!r.headers().authorization)).headers().authorization; });
    const call = async (method, url, body) => {
      const r = await fetch(`${API}${url}`, { method, headers: { authorization: auth, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
      return r.json();
    };

    // Everything filled in except the address, with three photos, never verified.
    const d = await call('POST', '/v1/me/listings', { purpose: 'sale', categorySlug: 'apartment', ...PIN });
    await call('PATCH', `/v1/me/listings/${d.id}`, {
      areaM2: 150, bedrooms: 3, bathrooms: 2, floor: 2, finishing: 'fully_finished', price: 6_500_000, paymentMethod: 'cash',
      completionStatus: 'ready', description: 'شقة واسعة بحري في عمارة هادئة قريبة من الخدمات والمدارس والمواصلات.', contactPhone: `+20${p.slice(1)}`,
    });
    sqlq(`INSERT INTO listing_media (id, listing_id, storage_key, status) SELECT gen_random_uuid(), '${d.id}', 'x/' || g || '.webp', 'ready' FROM generate_series(1, 3) g`);
    const got = await call('GET', `/v1/me/listings/${d.id}`);
    if (!got.issues) console.error(JSON.stringify({ d, got }).slice(0, 400));
    const fields = got.issues.map((i) => i.field).sort().join(',');
    check(fields === 'buildingNo,streetName,verifiedOnSite', `the draft is blocked on the address and the on-site check (${fields})`);

    await page.goto(`${WEB}/ar/add?id=${d.id}`);
    await page.getByRole('heading', { name: 'العنوان' }).waitFor();
    await shot(page, 'onsite-1-address');
    await page.getByLabel('رقم العقار').fill('14');
    await page.getByLabel('اسم الشارع').fill('شارع التسعين الجنوبي');
    await page.getByRole('button', { name: /المراجعة/ }).click();
    await page.getByRole('heading', { name: 'توثيق من المكان (مطلوب)' }).waitFor();
    await page.locator('input[type="checkbox"]').check();
    check(await page.getByRole('button', { name: 'ابعت للمراجعة' }).isDisabled(), 'the address is saved and submitting stays off until verified');

    await page.getByRole('button', { name: /وثّق/ }).click();
    await page.getByText(/إنت على بعد \d+ متر من الدبوس/).waitFor();
    await shot(page, 'onsite-2-too-far');
    ok('a phone 400 m away is refused');

    await page.context().setGeolocation({ latitude: PIN.lat + 0.0001, longitude: PIN.lng, accuracy: 12 });
    await page.getByRole('button', { name: /وثّق/ }).click();
    await page.getByText(/اتوثق ✓/).waitFor();
    await shot(page, 'onsite-3-verified');
    await page.getByRole('button', { name: 'ابعت للمراجعة' }).click();
    await page.getByText('وحدتك اتبعتت للمراجعة').waitFor();
    const row = sqlq(`SELECT status || '|' || building_no || '|' || street_name || '|' || (location_verified_at IS NOT NULL) FROM listings WHERE id = '${d.id}'`);
    check(row === 'pending_review|14|شارع التسعين الجنوبي|true', 'at the building it verifies and the listing goes to review with its address');
    console.log('\nAll on-site steps passed.');
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e.message ?? e); process.exit(1); });
