import 'server-only';
import { createHmac } from 'crypto';
import { TZ, addDays, dayKey, todayISO } from '@/lib/format';

// Staff clock: PINs, pay periods (1st-15th and 16th-end of month), timesheets and their printout.

// ---- PINs: only a one-way code is stored, made with a server secret, so the database never holds the PIN.
const secret = () => process.env.STAFF_PIN_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || 'himalayan';
export const validPin = (p) => /^\d{4,6}$/.test(String(p || ''));
export const pinHash = (pin) => createHmac('sha256', secret()).update(`staff-pin:${pin}`).digest('base64url');

// ---- Restaurant time (Central). centralISO('2026-12-15', '22:00') -> the exact moment, daylight saving included.
function offsetAt(ms) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - ms;
}
export function centralISO(date, time = '00:00') {
  const [y, m, d] = String(date).split('-').map(Number);
  const [hh, mm] = String(time).split(':').map(Number);
  const local = Date.UTC(y, m - 1, d, hh, mm);
  let t = local;
  for (let i = 0; i < 3; i++) t = local - offsetAt(t);
  return new Date(t).toISOString();
}
export const hhmm = (d) => new Date(d).toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export const clockTime = (d) => new Date(d).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
const short = (d) => clockTime(d).replace(':00 ', ' ').replace(' AM', 'a').replace(' PM', 'p').replace(/ /g, ''); // 11:58a
// Paid time: clock-in rounds down and clock-out rounds up to the set minutes, and a clock-in within the
// grace minutes after a quarter hour counts from that quarter hour. The exact punches stay in the database.
export const DEFAULT_RULE = { round: 5, grace: 5 };
export async function getRule(db) {
  const { data, error } = await db.from('private_settings').select('round_minutes, grace_minutes').eq('id', 1).maybeSingle();
  if (error || !data) return DEFAULT_RULE;
  return { round: Number(data.round_minutes ?? DEFAULT_RULE.round) || 0, grace: Number(data.grace_minutes ?? DEFAULT_RULE.grace) || 0 };
}
const MIN = 60e3;
export function paidIn(iso, rule = DEFAULT_RULE) {
  const t = Date.parse(iso);
  const q = Math.floor(t / (15 * MIN)) * 15 * MIN;
  if (rule.grace > 0 && t - q <= rule.grace * MIN) return new Date(q).toISOString();
  return rule.round > 0 ? new Date(Math.floor(t / (rule.round * MIN)) * rule.round * MIN).toISOString() : iso;
}
export function paidOut(iso, rule = DEFAULT_RULE) {
  if (!iso) return iso;
  const t = Date.parse(iso);
  return rule.round > 0 ? new Date(Math.ceil(t / (rule.round * MIN)) * rule.round * MIN).toISOString() : iso;
}
export const paid = (p, rule) => ({ ...p, clock_in: paidIn(p.clock_in, rule), clock_out: paidOut(p.clock_out, rule) });
export const hoursOf = (p) => (p.clock_out ? Math.max(0, Date.parse(p.clock_out) - Date.parse(p.clock_in)) / 3600e3 : 0);
export const fmtHours = (h) => (Math.round(h * 100) / 100).toFixed(2);
export const hm = (h) => { const m = Math.round(h * 60); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };

// ---- Pay periods
export const PRINT_TIME = '22:00';    // the timesheet prints at 10 PM on the 15th and on the last day of the month ...
export const GRACE_DAYS = 2;          // ... or, if punches are missing, 2 days later with blanks to fill in by hand
export const STALE_HOURS = 16;        // a shift still open after this long means someone forgot to clock out
const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
export function periodOf(iso) {
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  const mm = String(m).padStart(2, '0');
  return d <= 15 ? { start: `${y}-${mm}-01`, end: `${y}-${mm}-15` } : { start: `${y}-${mm}-16`, end: `${y}-${mm}-${lastDay(y, m)}` };
}
export const prevPeriod = (p) => periodOf(addDays(p.start, -1));
export const nextPeriod = (p) => periodOf(addDays(p.end, 1));
export const printAt = (p) => centralISO(p.end, PRINT_TIME);
export const forceAt = (p) => centralISO(addDays(p.end, GRACE_DAYS), PRINT_TIME);
const md = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
export const periodLabel = (p) => `${md(p.start)} - ${md(p.end)}, ${p.end.slice(0, 4)}`;
export const range = (p) => ({ from: centralISO(p.start), to: centralISO(addDays(p.end, 1)) });

// Everyone's shifts in a pay period, grouped by person, with totals. Missing = no clock-out yet.
export async function loadSheet(db, p) {
  const { from, to } = range(p);
  const [staff, punches, rule] = await Promise.all([
    db.from('staff').select('id, name, active').order('name'),
    db.from('time_punches').select('id, staff_id, clock_in, clock_out, edited').gte('clock_in', from).lt('clock_in', to).order('clock_in').limit(5000),
    getRule(db),
  ]);
  if (staff.error || punches.error) return { error: (staff.error || punches.error).message };
  const people = (staff.data || []).map((s) => ({ ...s, shifts: [], total: 0, missing: 0 }));
  const byId = new Map(people.map((x) => [x.id, x]));
  for (const pu of punches.data || []) {
    const who = byId.get(pu.staff_id);
    if (!who) continue;
    const pd = paid(pu, rule);
    const hours = hoursOf(pd);
    // raw_* = the exact punches (for editing); clock_in / clock_out = paid times (shown and totalled).
    who.shifts.push({ ...pd, raw_in: pu.clock_in, raw_out: pu.clock_out, day: dayKey(pu.clock_in), hours });
    who.total += hours;
    if (!pu.clock_out) who.missing += 1;
  }
  const list = people.filter((x) => x.active || x.shifts.length);
  return { people: list, missing: list.reduce((n, x) => n + x.missing, 0), total: list.reduce((n, x) => n + x.total, 0) };
}

// ---- Printout (blocks for the tablet app, same format as lib/ticket.js)
const dayLabel = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'numeric', day: 'numeric' }).replace(',', '');
export function timesheetTicket(sheet, p, biz) {
  const now = new Date().toLocaleString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const blocks = [
    { t: 'banner', text: 'TIMESHEET' },
    { t: 'center', text: biz.business_name, size: 'sm' },
    { t: 'center', text: periodLabel(p), size: 'md', bold: true },
  ];
  blocks.push({ t: 'rule', heavy: true });
  for (const x of sheet.people) {
    blocks.push({ t: 'text', text: x.name, size: 'lg', bold: true });
    if (!x.shifts.length) blocks.push({ t: 'text', text: 'No hours this period', size: 'sm' });
    for (const s of x.shifts) {
      blocks.push(s.clock_out
        ? { t: 'row', left: `${dayLabel(s.day)}  ${short(s.clock_in)} - ${short(s.clock_out)}`, right: fmtHours(s.hours), size: 'sm' }
        : { t: 'row', left: `${dayLabel(s.day)}  ${short(s.clock_in)} - ______`, right: 'MISSING', size: 'sm', bold: true });
    }
    blocks.push({ t: 'row', left: 'Total', right: `${fmtHours(x.total)} h`, size: 'md', bold: true });
    blocks.push({ t: 'rule' });
  }
  blocks.push({ t: 'row', left: 'All staff', right: `${fmtHours(sheet.total)} h`, size: 'md', bold: true });
  blocks.push({ t: 'space', h: 6 }, { t: 'center', text: `Printed ${now}`, size: 'sm' });
  return blocks;
}

// ---- Called by the tablet's regular check (app/api/print). Creates the twice-monthly timesheet when it is due,
// and returns timesheets waiting to print plus a warning when missing punches are holding one back.
async function openCount(db, p) {
  const { from, to } = range(p);
  const r = await db.from('time_punches').select('id', { count: 'exact', head: true }).is('clock_out', null).gte('clock_in', from).lt('clock_in', to);
  return r.error ? null : r.count || 0;
}
export async function staffPrintWork(db, biz, { checkDue = true } = {}) {
  const out = { jobs: [], alerts: [] };
  if (checkDue) {
    const first = await db.from('staff').select('created_at').order('created_at').limit(1);
    if (first.error || !first.data?.length) return out; // not set up yet, or no staff
    const since = dayKey(first.data[0].created_at);
    const now = Date.now();
    const cur = periodOf(todayISO());
    for (const p of [prevPeriod(cur), cur]) {
      if (p.end < since || now < Date.parse(printAt(p))) continue;
      const has = await db.from('timesheet_prints').select('id').eq('period_start', p.start).eq('auto', true).limit(1);
      if (has.error || has.data?.length) continue;
      const open = await openCount(db, p);
      if (open === null) continue;
      const forced = open > 0;
      if (!forced || now >= Date.parse(forceAt(p))) {
        // Only one automatic timesheet per period: a second tablet doing the same at the same moment is refused by the database.
        await db.from('timesheet_prints').insert({ period_start: p.start, period_end: p.end, auto: true, forced });
      } else {
        out.alerts.push({ id: `punch-${p.start}-${todayISO()}`, label: `Timesheet ${periodLabel(p)} is waiting: ${open} missing punch${open === 1 ? '' : 'es'}. Fix in Dashboard > Staff.` });
      }
    }
  }
  const waiting = await db.from('timesheet_prints').select('*').is('printed_at', null)
    .gte('created_at', new Date(Date.now() - 30 * 86400e3).toISOString()).order('created_at').limit(5);
  for (const t of waiting.data || []) {
    const p = { start: t.period_start, end: t.period_end };
    const sheet = await loadSheet(db, p);
    if (sheet.error) continue;
    out.jobs.push({ type: 'timesheet', id: t.id, label: `Timesheet ${periodLabel(p)}`, blocks: timesheetTicket(sheet, p, biz) });
  }
  return out;
}

// ---- Clock screen lock: when switched on in Dashboard > Staff, only approved devices (a private cookie) can punch.
export const DEVICE_COOKIE = 'hclock';
export async function clockDeviceOk(db) {
  const { cookies } = await import('next/headers');
  const { data, error } = await db.from('private_settings').select('clock_lock, clock_device_key').eq('id', 1).maybeSingle();
  if (error || !data?.clock_lock) return true;
  const key = String(data.clock_device_key || '');
  const mine = String((await cookies()).get(DEVICE_COOKIE)?.value || '');
  if (key.length < 24 || mine.length !== key.length) return false;
  const { timingSafeEqual } = await import('crypto');
  return timingSafeEqual(Buffer.from(mine), Buffer.from(key));
}
