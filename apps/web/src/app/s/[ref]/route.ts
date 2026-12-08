import { NextResponse, type NextRequest } from 'next/server';

/**
 * Short link printed on a building sign (QR code). Opens the listing in the phone's language
 * (Arabic unless the phone prefers English) and marks the visit as coming from the sign.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ ref: string }> }) {
  const { ref } = await params;
  const lang = (req.headers.get('accept-language') ?? '').toLowerCase();
  const locale = lang.startsWith('en') ? 'en' : 'ar';
  const code = ref.toUpperCase();
  const to = /^[A-Z]{1,3}-\d{3,10}$/.test(code) ? `/${locale}/listing/${code}?src=sign` : `/${locale}`;
  return NextResponse.redirect(new URL(to, req.url), 302);
}
