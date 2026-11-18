import { createServerClient } from '@supabase/ssr';
import { NextResponse } from 'next/server';

const IDLE_LIMIT = 24 * 60 * 60 * 1000; // sign the dashboard out after one day without activity
const SEEN = 'adm_seen';                // when the signed-in person last did something (private cookie)

// Content Security Policy: the browser only runs scripts the server marked with this request's random nonce,
// and only talks to our own site and Supabase. Pictures and videos may come from any https address because
// the dashboard accepts pasted image links.
function csp(nonce) {
  const sb = String(process.env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/+$/, '');
  const dev = process.env.NODE_ENV === 'development';
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "media-src 'self' blob: https:",
    "font-src 'self' data:",
    `connect-src 'self'${sb ? ` ${sb} ${sb.replace(/^http/, 'ws')}` : ''}`,
    'frame-src https://www.google.com https://maps.google.com',
    "frame-ancestors 'self'",
    "form-action 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    ...(process.env.VERCEL ? ['upgrade-insecure-requests'] : []),
  ].join('; ');
}

export async function middleware(request) {
  if (request.nextUrl.pathname === '/Connect') return NextResponse.redirect(new URL('/connect', request.url)); // NFC cards are often typed with a capital C

  const nonce = btoa(crypto.randomUUID());
  const policy = csp(nonce);
  const reqHeaders = new Headers(request.headers);
  reqHeaders.set('x-nonce', nonce);
  reqHeaders.set('content-security-policy', policy); // Next.js reads the nonce from here and adds it to its own scripts
  const next = () => NextResponse.next({ request: { headers: reqHeaders } });

  let response = next();
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(list) {
          list.forEach(({ name, value }) => { request.cookies.set(name, value); });
          // Keep the forwarded request headers in step with the changed cookies.
          reqHeaders.set('cookie', request.cookies.getAll().map((c) => `${c.name}=${c.value}`).join('; '));
          response = next();
          list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    }
  );

  // A slow or failing login check must never break a page (share crawlers and search bots included).
  let user = null;
  try { ({ data: { user } } = await supabase.auth.getUser()); } catch {}

  if (user) {
    const now = Date.now();
    const last = Number(request.cookies.get(SEEN)?.value);
    if (last && now - last > IDLE_LIMIT) {
      // A day without activity: end this browser's session only (other devices stay signed in).
      try { await supabase.auth.signOut({ scope: 'local' }); } catch {}
      response.cookies.set(SEEN, '', { path: '/', maxAge: 0 });
      response.cookies.set('adm_out', '1', { path: '/', maxAge: 600, sameSite: 'lax' }); // the login page explains why
    } else {
      // Activity = opening a page, sending a form or a click in the dashboard (it calls /admin/ping).
      // The automatic refresh of the orders screen does not count, so an unattended screen still signs out.
      const active = !last || request.method === 'POST' || request.headers.get('sec-fetch-mode') === 'navigate';
      if (active) response.cookies.set(SEEN, String(now), { path: '/', httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 60 * 60 * 24 * 400 });
    }
  }

  response.headers.set('Content-Security-Policy', policy);
  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|opengraph-image|twitter-image|.*/opengraph-image|.*/twitter-image|sitemap.xml|robots.txt|blog/feed.xml|logo|icon|.*\\.(?:svg|png|jpg|jpeg|webp|ico|xml|txt|vcf)$).*)'],
};
