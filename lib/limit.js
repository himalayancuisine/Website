import 'server-only';
import { headers, cookies } from 'next/headers';
import { createHash, randomBytes } from 'crypto';
import { createAdminClient } from '@/lib/supabase/admin';
import { phoneKey } from '@/lib/format';

// Rate limits for the public forms and checkout, stored in Supabase (table rate_hits, function rate_check).
// Nothing personal is stored: device, network address, phone and email are kept only as one-way hashes for 2 days.
const salt = () => process.env.RATE_LIMIT_SALT || process.env.SUPABASE_SERVICE_ROLE_KEY || 'himalayan';
const hash = (v) => createHash('sha256').update(`${salt()}|${v}`).digest('base64url').slice(0, 24);

// Who is asking: a device id kept in a private cookie (the browser's JavaScript cannot read it) and the network address.
export async function requester() {
  const h = await headers();
  const ip = String(h.get('x-real-ip') || h.get('x-forwarded-for') || '').split(',')[0].trim();
  const jar = await cookies();
  let dev = jar.get('hdid')?.value;
  if (!dev || !/^[A-Za-z0-9_-]{20,64}$/.test(dev)) {
    dev = randomBytes(18).toString('base64url');
    try { jar.set('hdid', dev, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: 60 * 60 * 24 * 365 }); } catch {}
  }
  return { ip: ip ? hash(`ip:${ip}`) : null, dev: hash(`dev:${dev}`) };
}
export const idKeys = { phone: (p) => (phoneKey(p) ? hash(`ph:${phoneKey(p)}`) : null), email: (e) => (e ? hash(`em:${String(e).toLowerCase()}`) : null) };

// rules: [[name, value, max], ...] counted over the same window. Returns true when the request may go ahead.
// If the database part is not set up yet (or Supabase is down) real customers are never blocked.
export async function allow(scope, rules, windowSeconds) {
  const list = rules.filter((r) => r[1]);
  if (!list.length) return true;
  try {
    const { data, error } = await createAdminClient().rpc('rate_check', {
      p_keys: list.map(([n, v]) => `${scope}:${n}:${v}`), p_max: list.map((r) => r[2]), p_window: windowSeconds,
    });
    if (error) { console.error('[rate limit] not checked:', error.message); return true; }
    return data !== false;
  } catch (e) { console.error('[rate limit] not checked:', e?.message); return true; }
}
