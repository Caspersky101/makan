/**
 * Area pages and search-engine basics: every area URL in the sitemap opens, pages carry a
 * canonical link, Arabic/English alternates and valid structured data, closed areas 404.
 *
 *   pnpm --filter @makan/web e2e      (needs the web on :3000 and the API)
 */
const { chromium } = require('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
let n = 0;
const check = (cond, m) => { if (!cond) throw new Error(`✗ ${m}`); console.log(`✓ ${++n}. ${m}`); };

(async () => {
  const xml = await (await fetch(`${WEB}/sitemap.xml`)).text();
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].replace(/^https?:\/\/[^/]+/, WEB));
  const areas = locs.filter((u) => /\/(for-sale|for-rent|daily-rent)\//.test(u));
  check(areas.length > 0 && locs.some((u) => u.includes('/listing/')), `sitemap lists ${areas.length} area pages and the live listings`);
  const codes = await Promise.all(areas.map((u) => fetch(u).then((r) => r.status)));
  check(codes.every((c) => c === 200), 'every area page in the sitemap opens');

  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const ldOf = async () => (await page.locator('script[type="application/ld+json"]').allTextContents()).map((t) => JSON.parse(t));

    await page.goto(`${WEB}/ar/for-sale/cairo/new-cairo`);
    const h1 = await page.locator('h1').textContent();
    check(h1.includes('للبيع') && h1.includes('القاهرة الجديدة'), `area heading: ${h1}`);
    check((await page.locator('link[rel="canonical"]').getAttribute('href')).endsWith('/ar/for-sale/cairo/new-cairo'), 'canonical link');
    check(await page.locator('link[rel="alternate"][hreflang="en"]').count() === 1, 'English alternate');
    const types = (await ldOf()).flatMap((x) => x['@graph'].map((g) => g['@type']));
    check(types.includes('BreadcrumbList') && types.includes('ItemList'), 'breadcrumb and item list structured data');

    // A sub-area and a property type from the page itself.
    await page.locator('section', { hasText: 'مناطق جوّه' }).locator('a').first().click();
    await page.waitForURL(/\/for-sale\/cairo\/new-cairo\/[a-z0-9-]+$/);
    await page.locator('section', { hasText: 'نوع العقار' }).locator('a').first().click();
    await page.waitForURL(/\/for-sale\/cairo\/new-cairo\/[a-z0-9-]+\/[a-z0-9-]+$/);
    check(await page.locator('a[href*="/listing/"]').count() > 0, `sub-area and type pages link to listings (${new URL(page.url()).pathname})`);

    await page.locator('a[href*="/listing/"]').first().click();
    await page.waitForURL(/\/listing\//);
    const listing = (await ldOf())[0]['@graph'].find((g) => g['@type'] === 'RealEstateListing');
    check(listing && listing.offers.priceCurrency === 'EGP' && listing.contentLocation.geo.latitude, 'listing page has RealEstateListing data with price and location');
    check(await page.locator('nav[aria-label="breadcrumb"] a[href*="/for-"], nav[aria-label="breadcrumb"] a[href*="/daily-rent/"]').count() > 0, 'listing breadcrumb links back to area pages');

    for (const u of ['/ar/for-sale/alexandria', '/ar/for-sale/cairo/nowhere', '/ar/buy/cairo']) {
      check((await page.goto(`${WEB}${u}`)).status() === 404, `${u} is not found`);
    }
    const robots = await (await fetch(`${WEB}/robots.txt`)).text();
    check(/Disallow: \//.test(robots), 'robots.txt keeps non-production sites out of search engines');
    console.log('\nAll SEO steps passed.');
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e.message ?? e); process.exit(1); });
