import { timeLabel } from './format';

export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
const T = /^([01]\d|2[0-3]):[0-5]\d$/;
const D = /^\d{4}-\d{2}-\d{2}$/;
export const toMin = (t) => Number(String(t).slice(0, 2)) * 60 + Number(String(t).slice(3, 5));
export const toHHMM = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
export const addDaysISO = (iso, n) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const weekdayOf = (iso) => new Date(`${iso}T12:00:00Z`).getUTCDay();

const LUNCH = { name: 'Lunch', open: '11:00', close: '15:00' };
const DINNER = { name: 'Dinner', open: '17:00', close: '22:00' };
export const DEFAULT_SCHEDULE = {
  week: { 0: [LUNCH, DINNER], 1: [], 2: [LUNCH, DINNER], 3: [LUNCH, DINNER], 4: [LUNCH, DINNER], 5: [LUNCH, DINNER], 6: [LUNCH, DINNER] },
  special: [],
  prep: 15,
  last: 15,
};

const cleanSessions = (list) => (Array.isArray(list) ? list : [])
  .map((x) => ({ name: String(x?.name || '').trim().slice(0, 30), open: String(x?.open || ''), close: String(x?.close || '') }))
  .filter((x) => T.test(x.open) && T.test(x.close) && toMin(x.close) > toMin(x.open))
  .sort((a, b) => toMin(a.open) - toMin(b.open))
  .slice(0, 4);

// Turns stored settings into a clean schedule. Older settings (one open/close time) are converted.
export function readSchedule(s = {}) {
  const raw = s.schedule && typeof s.schedule === 'object' ? s.schedule : null;
  if (!raw) {
    if (!s.open_time) return DEFAULT_SCHEDULE;
    const closed = String(s.closed_days ?? '').split(',').filter((x) => x.trim() !== '').map(Number);
    const one = [{ name: '', open: String(s.open_time).slice(0, 5), close: String(s.close_time || '21:00').slice(0, 5) }];
    return {
      week: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, closed.includes(d) ? [] : one])),
      special: String(s.closed_dates || '').split(/[\s,;]+/).filter((x) => D.test(x)).map((date) => ({ date, closed: true, note: '' })),
      prep: 15, last: 15,
    };
  }
  const num = (v, d, max) => { const n = parseInt(v, 10); return Number.isFinite(n) && n >= 0 && n <= max ? n : d; };
  return {
    week: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, cleanSessions(raw.week?.[d])])),
    special: (Array.isArray(raw.special) ? raw.special : [])
      .filter((x) => D.test(String(x?.date || '')))
      .map((x) => ({ date: x.date, closed: !!x.closed, note: String(x.note || '').trim().slice(0, 60), sessions: x.closed ? [] : cleanSessions(x.sessions) }))
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 60),
    prep: num(raw.prep, 15, 120),
    last: num(raw.last, 15, 120),
  };
}

export function sessionsOn(sch, iso) {
  const sp = sch.special.find((x) => x.date === iso);
  if (sp) return sp.closed ? [] : sp.sessions;
  return sch.week[weekdayOf(iso)] || [];
}

const range = (days) => {
  const idx = WEEK_ORDER.filter((d) => days.includes(d));
  const out = [];
  let i = 0;
  while (i < idx.length) {
    let j = i;
    while (j + 1 < idx.length && WEEK_ORDER.indexOf(idx[j + 1]) === WEEK_ORDER.indexOf(idx[j]) + 1) j++;
    out.push(j - i >= 2 ? `${DAY_NAMES[idx[i]]} - ${DAY_NAMES[idx[j]]}` : idx.slice(i, j + 1).map((d) => DAY_NAMES[d]).join(', '));
    i = j + 1;
  }
  return out.join(', ');
};
const span = (x) => `${timeLabel(x.open)} - ${timeLabel(x.close)}`;

// "Lunch: Tuesday - Sunday: 11:00 AM - 3:00 PM" lines for the website, plus closed days and upcoming special dates.
export function hoursLines(sch, today) {
  const groups = new Map();
  for (const d of WEEK_ORDER) for (const x of sch.week[d] || []) {
    const k = `${x.name}|${x.open}|${x.close}`;
    if (!groups.has(k)) groups.set(k, { ...x, days: [] });
    groups.get(k).days.push(d);
  }
  const lines = [...groups.values()].map((g) => `${g.name ? `${g.name}: ` : ''}${range(g.days)}: ${span(g)}`);
  const closed = WEEK_ORDER.filter((d) => !(sch.week[d] || []).length);
  if (closed.length) lines.push(`Closed: ${range(closed)}`);
  if (today) {
    const until = addDaysISO(today, 30);
    for (const sp of sch.special.filter((x) => x.date >= today && x.date <= until)) {
      const day = new Date(`${sp.date}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
      lines.push(`${day}${sp.note ? ` (${sp.note})` : ''}: ${sp.closed || !sp.sessions.length ? 'Closed' : sp.sessions.map(span).join(', ')}`);
    }
  }
  return lines;
}

// Reservation times on a date: every 30 minutes from opening until an hour before closing, per session.
export function reservationSlots(sch, iso) {
  const out = [];
  for (const x of sessionsOn(sch, iso)) for (let m = toMin(x.open); m <= toMin(x.close) - 60; m += 30) out.push(toHHMM(m));
  return out;
}

// Next date (from today, up to 3 weeks) with at least one session.
export function nextOpen(sch, fromIso, includeToday = false) {
  for (let i = includeToday ? 0 : 1; i <= 21; i++) {
    const iso = addDaysISO(fromIso, i);
    const list = sessionsOn(sch, iso);
    if (list.length) return { iso, offset: i, session: list[0] };
  }
  return null;
}

// For schema.org: one entry per session with the days it runs.
export function openingSpecs(sch) {
  const short = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const groups = new Map();
  for (const d of WEEK_ORDER) for (const x of sch.week[d] || []) {
    const k = `${x.open}|${x.close}`;
    if (!groups.has(k)) groups.set(k, { opens: x.open, closes: x.close, dayOfWeek: [] });
    groups.get(k).dayOfWeek.push(short[d]);
  }
  return [...groups.values()].map((g) => ({ '@type': 'OpeningHoursSpecification', ...g }));
}

// Checks a schedule sent from the dashboard. Returns the clean schedule or an error message.
export function validateSchedule(input) {
  const s = readSchedule({ schedule: input });
  for (const d of [0, 1, 2, 3, 4, 5, 6]) {
    const list = s.week[d];
    if ((input?.week?.[d] || []).length !== list.length) return { error: `${DAY_NAMES[d]}: each time needs an opening before its closing.` };
    for (let i = 1; i < list.length; i++) if (toMin(list[i].open) < toMin(list[i - 1].close)) return { error: `${DAY_NAMES[d]}: times overlap.` };
  }
  return { schedule: s };
}
