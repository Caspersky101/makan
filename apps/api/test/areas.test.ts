import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb } from '@makan/db';
import type { AreaPageData, ListResponse, SitemapData } from '@makan/shared';
import { buildApp } from '../src/app';

const { db, client } = createDb(process.env.TEST_DATABASE_URL, { max: 4 });
let app: Awaited<ReturnType<typeof buildApp>>;
const get = async <T,>(url: string) => {
  const res = await app.inject({ method: 'GET', url });
  return { status: res.statusCode, body: res.json() as T };
};

beforeAll(async () => { app = await buildApp({ db }); });
afterAll(async () => { await app.close(); await client.end(); });

describe('area pages', () => {
  it('summarise an open area and agree with the listing search', async () => {
    const { status, body } = await get<AreaPageData>('/v1/areas/page?path=cairo/new-cairo&purpose=sale');
    expect(status).toBe(200);
    expect(body.breadcrumbs.map((b) => b.path)).toEqual(['cairo', 'cairo/new-cairo']);
    const list = await get<ListResponse>(`/v1/listings?purpose=sale&locationId=${body.id}&pageSize=1`);
    expect(body.stats.count).toBe(list.body.total);
    expect(body.counts.sale).toBe(body.stats.count);
    expect(body.categories.reduce((s, c) => s + c.count, 0)).toBe(body.stats.count);
    expect(body.stats.medianPrice).toBeGreaterThan(0);
    for (const c of body.children) {
      expect(c.path.startsWith('cairo/new-cairo/')).toBe(true);
      expect(c.count).toBeGreaterThan(0);
      expect(c.count).toBeLessThanOrEqual(body.stats.count);
    }
  });

  it('narrow to one category', async () => {
    const all = (await get<AreaPageData>('/v1/areas/page?path=cairo/new-cairo&purpose=sale')).body;
    const top = all.categories[0]!;
    const { body } = await get<AreaPageData>(`/v1/areas/page?path=cairo/new-cairo&purpose=sale&category=${top.slug}`);
    expect(body.category?.slug).toBe(top.slug);
    expect(body.stats.count).toBe(top.count);
  });

  it('a parent of an open area is open, closed and unknown areas are not', async () => {
    expect((await get('/v1/areas/page?path=cairo&purpose=sale')).status).toBe(200);
    expect((await get('/v1/areas/page?path=alexandria/alexandria-city&purpose=sale')).status).toBe(404);
    expect((await get('/v1/areas/page?path=cairo/no-such-place')).status).toBe(404);
    expect((await get('/v1/areas/page?path=cairo/new-cairo&category=no-such-type')).status).toBe(404);
    expect((await get('/v1/areas/page?path=Cairo;drop')).status).toBe(400);
  });
});

describe('sitemap data', () => {
  it('lists open areas per purpose and live listings only', async () => {
    const { body } = await get<SitemapData>('/v1/sitemap');
    expect(body.areas).toContainEqual(expect.objectContaining({ path: 'cairo/new-cairo', purpose: 'sale' }));
    expect(body.areas.some((a) => a.path.startsWith('alexandria'))).toBe(false);
    expect(body.listings.length).toBeGreaterThan(0);
    expect((await get(`/v1/listings/${body.listings[0]!.ref}`)).status).toBe(200);
  });
});
