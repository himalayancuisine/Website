'use server';
import { run } from '@/lib/action';
import { requireAdmin } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { allow, requester } from '@/lib/limit';
import { digits, todayISO, dayKey, addDays } from '@/lib/format';
import { validPin, pinHash, clockTime, periodOf, prevPeriod, periodLabel, range, hoursOf, hm, fmtHours, STALE_HOURS, getRule, paid, centralISO } from '@/lib/staff';

const isTime = (v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || ''));
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
const MAX_SHIFT_H = 20;

async function who(fd) {
  await requireAdmin();
  const r = await requester();
  if (!(await allow('punch', [['dev', r.dev, 40], ['ip', r.ip, 80]], 900))) throw new Error('Too many tries. Please wait 15 minutes.');
  const pin = digits(fd.get('pin'));
  if (!validPin(pin)) throw new Error('Enter your PIN.');
  const db = createAdminClient();
  const s = await db.from('staff').select('id, name').eq('pin_hash', pinHash(pin)).eq('active', true).maybeSingle();
  if (s.error) throw new Error('Punch is not set up yet. Ask your manager.');
  if (!s.data) throw new Error('That PIN is not right. Please try again.');
  return { db, id: s.data.id, name: s.data.name, first: s.data.name.split(' ')[0] };
}

async function current(db, id) {
  const open = await db.from('time_punches').select('id, clock_in').eq('staff_id', id).is('clock_out', null)
    .gte('clock_in', new Date(Date.now() - STALE_HOURS * 3600e3).toISOString()).order('clock_in', { ascending: false }).limit(1);
  if (open.error) throw new Error('Could not reach the clock. Please try again.');
  return open.data?.[0];
}

export async function punch(a, b) {
  return run(a, b, async (fd) => {
    const { db, id, first } = await who(fd);
    const dir = fd.get('dir') === 'out' ? 'out' : 'in';
    const cur = await current(db, id);
    const now = new Date().toISOString();
    if (dir === 'in') {
      if (cur) throw new Error(`${first}, you are already clocked in since ${clockTime(cur.clock_in)}.`);
      if ((await db.from('time_punches').insert({ staff_id: id, clock_in: now })).error) throw new Error('Could not save. Please try again.');
      return { ok: true, message: `Hi ${first}! You clocked in at ${clockTime(now)}.` };
    }
    if (!cur) throw new Error(`${first}, you are not clocked in. Clock in first, or add the time in My hours.`);
    if ((await db.from('time_punches').update({ clock_out: now }).eq('id', cur.id).is('clock_out', null)).error) throw new Error('Could not save. Please try again.');
    const rule = await getRule(db);
    const { from, to } = range(periodOf(todayISO()));
    const mine = await db.from('time_punches').select('clock_in, clock_out').eq('staff_id', id).gte('clock_in', from).lt('clock_in', to).limit(500);
    const total = (mine.data || []).reduce((n, p) => n + hoursOf(paid(p, rule)), 0);
    const today = hoursOf(paid({ clock_in: cur.clock_in, clock_out: now }, rule));
    return { ok: true, message: `Bye ${first}! You clocked out at ${clockTime(now)}. Today: ${hm(today)} hours. This pay period: ${hm(total)} hours.` };
  });
}

async function hours(db, id, name) {
  const rule = await getRule(db);
  const cur = periodOf(todayISO());
  const periods = [];
  for (const p of [cur, prevPeriod(cur)]) {
    const { from, to } = range(p);
    const r = await db.from('time_punches').select('id, clock_in, clock_out').eq('staff_id', id).gte('clock_in', from).lt('clock_in', to).order('clock_in').limit(500);
    if (r.error) throw new Error('Could not load your hours.');
    const stale = Date.now() - STALE_HOURS * 3600e3;
    const shifts = r.data.map((x) => {
      const pd = paid(x, rule);
      const h = hoursOf(pd);
      return { id: x.id, day: dayKey(x.clock_in), in: clockTime(pd.clock_in), out: pd.clock_out ? clockTime(pd.clock_out) : '', hours: x.clock_out ? fmtHours(h) : '', missing: !x.clock_out && Date.parse(x.clock_in) < stale, working: !x.clock_out && Date.parse(x.clock_in) >= stale, h };
    });
    periods.push({ label: periodLabel(p), start: p.start, end: p.end, shifts, total: fmtHours(shifts.reduce((n, s) => n + s.h, 0)) });
  }
  return { name, periods, earliest: prevPeriod(cur).start, today: todayISO() };
}

export async function myHours(a, b) {
  return run(a, b, async (fd) => {
    const { db, id, name } = await who(fd);
    return { ok: true, me: await hours(db, id, name) };
  });
}

export async function addClockOut(a, b) {
  return run(a, b, async (fd) => {
    const { db, id, name } = await who(fd);
    const pid = String(fd.get('id') || ''), tout = String(fd.get('out') || '');
    if (!isTime(tout)) throw new Error('Enter the time you left.');
    const r = await db.from('time_punches').select('id, clock_in, clock_out').eq('id', pid).eq('staff_id', id).maybeSingle();
    if (r.error || !r.data || r.data.clock_out) throw new Error('That shift already has a clock-out.');
    const day = dayKey(r.data.clock_in);
    let out = centralISO(day, tout);
    if (Date.parse(out) <= Date.parse(r.data.clock_in)) out = centralISO(addDays(day, 1), tout);
    const h = (Date.parse(out) - Date.parse(r.data.clock_in)) / 3600e3;
    if (h > MAX_SHIFT_H) throw new Error('That makes the shift longer than 20 hours. Check the time.');
    if (Date.parse(out) > Date.now()) throw new Error('That time has not happened yet. Use Clock out when you leave.');
    if ((await db.from('time_punches').update({ clock_out: out, edited: true }).eq('id', pid).is('clock_out', null)).error) throw new Error('Could not save. Please try again.');
    return { ok: true, message: 'Saved.', me: await hours(db, id, name) };
  });
}

export async function addShift(a, b) {
  return run(a, b, async (fd) => {
    const { db, id, name } = await who(fd);
    const date = String(fd.get('date') || ''), tin = String(fd.get('in') || ''), tout = String(fd.get('out') || '');
    const earliest = prevPeriod(periodOf(todayISO())).start;
    if (!isDate(date) || date < earliest || date > todayISO()) throw new Error('Pick a day in this pay period or the one before.');
    if (!isTime(tin) || !isTime(tout)) throw new Error('Enter the time you started and the time you left.');
    const cin = centralISO(date, tin);
    let cout = centralISO(date, tout);
    if (Date.parse(cout) <= Date.parse(cin)) cout = centralISO(addDays(date, 1), tout);
    const h = (Date.parse(cout) - Date.parse(cin)) / 3600e3;
    if (h > MAX_SHIFT_H) throw new Error('That shift is longer than 20 hours. Check the times.');
    if (Date.parse(cout) > Date.now()) throw new Error('That time has not happened yet.');
    const near = await db.from('time_punches').select('clock_in, clock_out').eq('staff_id', id)
      .gte('clock_in', new Date(Date.parse(cin) - 24 * 3600e3).toISOString()).lt('clock_in', cout).limit(50);
    if (near.error) throw new Error('Could not save. Please try again.');
    const clash = near.data.some((x) => Date.parse(x.clock_in) < Date.parse(cout) && Date.parse(x.clock_out || new Date(Date.parse(x.clock_in) + STALE_HOURS * 3600e3).toISOString()) > Date.parse(cin));
    if (clash) throw new Error('You already have a shift at that time. If it has no clock-out, add the clock-out instead.');
    if ((await db.from('time_punches').insert({ staff_id: id, clock_in: cin, clock_out: cout, edited: true })).error) throw new Error('Could not save. Please try again.');
    return { ok: true, message: 'Shift added.', me: await hours(db, id, name) };
  });
}
