import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center p-6 text-center">
      <div>
        <p className="text-lg font-semibold">الإعلان غير موجود أو لم يعد متاحًا</p>
        <p className="mt-1 text-muted">This listing does not exist or is no longer available</p>
        <Link href="/ar" className="mt-6 inline-block rounded-full bg-brand-700 px-6 py-3 font-semibold text-white">العودة للخريطة</Link>
      </div>
    </main>
  );
}
