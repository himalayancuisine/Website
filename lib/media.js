// Pictures stored in Supabase are shown through our own address, /media/..., instead of straight from Supabase.
// That address shrinks each picture to the size the page needs (as WebP) and Vercel's CDN keeps the result,
// so Supabase sends each picture about once instead of on every visit (Supabase's free plan allows 5 GB a month).
// Videos and pictures from other websites are left as they are.
const BASE = String(process.env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/+$/, '');
const PREFIX = `${BASE}/storage/v1/object/public/`;
export const MEDIA_WIDTHS = [160, 320, 480, 640, 960, 1280, 1600, 2000];
const IMAGE = /\.(jpe?g|png|webp|avif)$/i;

export function media(src, width = 960) {
  const s = String(src || '');
  if (!BASE || !s.startsWith(PREFIX)) return s || undefined;
  const path = s.slice(PREFIX.length).split('?')[0];
  if (!IMAGE.test(path)) return s; // videos and GIFs stay on Supabase
  const w = MEDIA_WIDTHS.find((x) => x >= width) || 2000;
  return `/media/${path}?w=${w}`;
}

// Same, as a full https address (for share previews and search engines).
export const mediaAbs = (src, width, site) => { const m = media(src, width); return m && m.startsWith('/') ? `${site}${m}` : m; };
