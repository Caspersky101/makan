import type { NextConfig } from 'next';
import { config } from 'dotenv';
import { fileURLToPath } from 'node:url';

// Share the repo-root .env with the web app.
config({ path: fileURLToPath(new URL('../../.env', import.meta.url)), quiet: true });

const nextConfig: NextConfig = {
  transpilePackages: ['@makan/shared'],
  env: {
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000',
    NEXT_PUBLIC_GOOGLE_MAPS_API_KEY: process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ?? '',
    NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID: process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID || 'DEMO_MAP_ID',
  },
  async redirects() {
    return [{ source: '/', destination: '/ar', permanent: false }];
  },
};
export default nextConfig;
