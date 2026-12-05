import { timingSafeEqual } from 'crypto';
import { createAdminClient } from '@/lib/supabase/admin';
import { orderTicket, reservationTicket } from '@/lib/ticket';
import { todayISO } from '@/lib/format';
import { staffPrintWork } from '@/lib/staff';

export const dynamic = 'force-dynamic';

// The tablet app checks this every few seconds:
//   GET  -> tickets waiting to print, plus new orders / reservation requests to sound an alert for
//   POST {type, id} -> "printed", so the same ticket never prints twice (even with two tablets)
// The app proves itself with the printing key from Dashboard > Settings > Tablet printing (Authorization: Bearer <key>).
const NO_STORE = { 'Cache-Control': 'no-store' };
const json = (body, status = 200) => Response.json(body, { status, headers: NO_STORE });

async function authorised(req, db) {
  const given = String(req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (given.length < 24) return false;
  const { data, error } = await db.from('private_settings').select('print_key').eq('id', 1).maybeSingle();
  const key = String((!error && data?.print_key) || '');
  if (key.length < 24) return false;
  const a = Buffer.from(given), b = Buffer.from(key);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(req) {
  const db = createAdminClient();
  if (!(await authorised(req, db))) return json({ error: 'Wrong or missing printing key.' }, 401);

  const ITEMS = '*, order_items(name, option_label, spice, addons, note, qty, unit_price)';
  const since = new Date(Date.now() - 6 * 3600e3).toISOString();
  const [{ data: s }, ordersNew, ordersAgain, resNew, resAgain, newOrders, pending] = await Promise.all([
    db.from('settings').select('business_name').eq('id', 1).maybeSingle(),
    // Orders from the last 6 hours that have not printed yet (older ones never print by surprise) ...
    db.from('orders').select(ITEMS).is('printed_at', null).neq('status', 'cancelled').gte('created_at', since).order('created_at').limit(20),
    // ... and any order someone pressed "Print again" on.
    db.from('orders').select(ITEMS).eq('reprint', true).neq('status', 'cancelled').order('created_at').limit(20),
    // Reservations print once they are confirmed (for today or later), or again on request.
    db.from('reservations').select('*').is('printed_at', null).eq('status', 'confirmed').gte('res_date', todayISO()).order('created_at').limit(20),
    db.from('reservations').select('*').eq('reprint', true).order('created_at').limit(20),
    db.from('orders').select('id, order_number, customer_name, created_at').eq('status', 'new').gte('created_at', new Date(Date.now() - 12 * 3600e3).toISOString()).order('created_at'),
    db.from('reservations').select('id, ref, name, created_at').eq('status', 'pending').gte('created_at', new Date(Date.now() - 7 * 86400e3).toISOString()).order('created_at'),
  ]);
  for (const r of [ordersNew, ordersAgain, resNew, resAgain, newOrders, pending]) if (r.error) { console.error('[print]', r.error.message); return json({ error: 'Run supabase/update_v9.sql in Supabase first.' }, 503); }
  const uniq = (...lists) => [...new Map(lists.flat().map((x) => [x.id, x])).values()];
  const orders = { data: uniq(ordersNew.data || [], ordersAgain.data || []) }, reservations = { data: uniq(resNew.data || [], resAgain.data || []) };

  const biz = { business_name: s?.business_name || 'Himalayan Nepalese & Indian Cuisine' };
  // Staff timesheets: waiting ones are checked every time; whether a twice-monthly one is due only every 5 minutes.
  let staff = { jobs: [], alerts: [] };
  try { staff = await staffPrintWork(db, biz, { checkDue: new Date().getMinutes() % 5 === 0 }); } catch (e) { console.error('[print] timesheet', e?.message); }
  return json({
    now: new Date().toISOString(),
    jobs: [
      ...(orders.data || []).map((o) => ({ type: 'order', id: o.id, label: `Order #${o.order_number}`, blocks: orderTicket(o, biz) })),
      ...(reservations.data || []).map((r) => ({ type: 'reservation', id: r.id, label: `Reservation #${r.ref}`, blocks: reservationTicket(r, biz) })),
      ...staff.jobs,
    ],
    alerts: {
      orders: (newOrders.data || []).map((o) => ({ id: o.id, label: `Order #${o.order_number} - ${o.customer_name}` })),
      reservations: (pending.data || []).map((r) => ({ id: r.id, label: `Reservation request #${r.ref} - ${r.name}` })),
      staff: staff.alerts,
    },
  });
}

export async function POST(req) {
  const db = createAdminClient();
  if (!(await authorised(req, db))) return json({ error: 'Wrong or missing printing key.' }, 401);
  let body = {};
  try { body = await req.json(); } catch {}
  const TABLES = { order: 'orders', reservation: 'reservations', timesheet: 'timesheet_prints' };
  const table = Object.hasOwn(TABLES, String(body.type)) ? TABLES[body.type] : null;
  if (!table || !/^[0-9a-f-]{36}$/i.test(String(body.id || ''))) return json({ error: 'Bad request.' }, 400);
  // Marks it printed only if it was still waiting, so two tablets never both print it.
  const now = new Date().toISOString();
  const again = await db.from(table).update({ printed_at: now, reprint: false }).eq('id', body.id).eq('reprint', true).select('id');
  const first = again.data?.length ? again : await db.from(table).update({ printed_at: now }).eq('id', body.id).is('printed_at', null).select('id');
  if (again.error || first.error) return json({ error: 'Could not save.' }, 500);
  return json({ ok: true });
}
