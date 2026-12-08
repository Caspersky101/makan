/** Shared helpers for the browser walk-throughs. */
const { execFileSync } = require('node:child_process');
const path = require('node:path');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const DB = process.env.DATABASE_URL;
if (!DB) throw new Error('DATABASE_URL is not set');
const shots = process.env.E2E_SHOTS;
const sqlq = (q) => execFileSync('psql', [DB, '-Atqc', q], { encoding: 'utf8' }).trim();
const phone = () => `010${String(Math.floor(1e7 + Math.random() * 9e7))}`;
const e164 = (p) => `+20${p.slice(1)}`;
let step = 0;
const ok = (m) => console.log(`✓ ${++step}. ${m}`);
const check = (cond, m) => { if (!cond) throw new Error(`✗ ${m}`); ok(m); };

async function signIn(browser, p, name, next, ctxOpts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: 'ar-EG', ...ctxOpts });
  const page = await ctx.newPage();
  await page.goto(`${WEB}/ar/login?next=${encodeURIComponent(next)}`);
  const codeRes = page.waitForResponse((r) => r.url().includes('/v1/auth/otp/request'));
  await page.locator('input[inputmode="tel"]').fill(p);
  await page.locator('form button[type="submit"]').click();
  const codeBody = await (await codeRes).json();
  const devCode = codeBody.devCode;
  if (!devCode) throw new Error(`no dev code from /v1/auth/otp/request (rate limit? restart the API): ${JSON.stringify(codeBody)}`);
  await page.locator('input[autocomplete="one-time-code"]').fill(devCode);
  await page.locator('form button[type="submit"]').click().catch(() => {}); // may auto-submit
  const nameInput = page.locator('input[autocomplete="name"]');
  await Promise.race([page.waitForURL((u) => !u.pathname.includes('/login'), { timeout: 15000 }), nameInput.waitFor({ timeout: 15000 })]);
  if (await nameInput.isVisible().catch(() => false)) {
    await nameInput.fill(name);
    await page.locator('form button[type="submit"]').click();
    await page.waitForURL((u) => !u.pathname.includes('/login'), { timeout: 15000 });
  }
  return page;
}

const shot = async (page, name) => { if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`) }); };

module.exports = { WEB, sqlq, phone, e164, ok, check, signIn, shot };
