import { MEDIA_WIDTHS } from '@/lib/media';

export const dynamic = 'force-dynamic';

// Serves a picture from Supabase Storage, shrunk to the width asked for (?w=), as WebP.
// The answer is kept for a year by browsers and by Vercel's CDN: file names never change (every upload gets a new
// name), so a picture is fetched from Supabase about once per CDN region instead of on every page view.
const BUCKETS = new Set(['menu', 'site']);
const YEAR = 'public, max-age=31536000, s-maxage=31536000, immutable';
const notFound = () => new Response('Not found', { status: 404, headers: { 'Cache-Control': 'public, max-age=300, s-maxage=3600' } });

export async function GET(req, { params }) {
  const parts = (await params).path || [];
  const [bucket, ...rest] = parts;
  const file = rest.join('/');
  // Only our two buckets, only ordinary file names (no "..", no odd characters), only pictures.
  if (!BUCKETS.has(bucket) || !file || file.length > 200 || !/^[A-Za-z0-9._\-/]+$/.test(file) || file.includes('..') || !/\.(jpe?g|png|webp|avif)$/i.test(file)) return notFound();
  const want = Number(new URL(req.url).searchParams.get('w')) || 960;
  const width = MEDIA_WIDTHS.includes(want) ? want : 960;

  const base = String(process.env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/+$/, '');
  let r;
  try { r = await fetch(`${base}/storage/v1/object/public/${bucket}/${file}`, { cache: 'no-store', signal: AbortSignal.timeout(15000) }); } catch { r = null; }
  if (!r || r.status === 404 || r.status === 400) return notFound();
  if (!r.ok) return new Response('Try again', { status: 502, headers: { 'Cache-Control': 'no-store' } });
  const input = Buffer.from(await r.arrayBuffer());

  try {
    const sharp = (await import('sharp')).default;
    const out = await sharp(input, { limitInputPixels: 60_000_000 }).rotate()
      .resize({ width, withoutEnlargement: true })
      .webp({ quality: width <= 320 ? 70 : 76, effort: 4 })
      .toBuffer();
    return new Response(out, { headers: { 'Content-Type': 'image/webp', 'Cache-Control': YEAR, 'Content-Length': String(out.length) } });
  } catch {
    // Could not shrink it: send the original, still cached.
    return new Response(input, { headers: { 'Content-Type': r.headers.get('content-type') || 'application/octet-stream', 'Cache-Control': YEAR } });
  }
}
