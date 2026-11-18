// Opening-hours logic shared by checkout (browser) and placeOrder (server), so both always agree.
// Everything is in restaurant time (America/Chicago).
import { timeLabel } from './format';

const WEEKDAY = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const DAY_NAME = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const LEAD_MIN = 15; // a pickup time must be at least this far away, and orders stop this long before closing
const toMin = (t) => Number(String(t).slice(0, 2)) * 60 + Number(String(t).slice(3, 5));
const toHHMM = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

export function centralNow(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d).map((x) => [x.type, x.value]));
  return { day: WEEKDAY[p.weekday], hhmm: `${p.hour === '24' ? '00' : p.hour}:${p.minute}`, iso: `${p.year}-${p.month}-${p.day}` };
}
export const closedDateList = (s) => String(s || '').split(/[\s,;]+/).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x));
const addDaysISO = (iso, n) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

// What online ordering can do right now.
// mode: 'open' (ASAP and later times), 'before' (before opening: "when we open" or a time later today), 'closed' (no orders).
export function orderingState({ open = '12:00', close = '21:00', closedDays = [], closedDates = '', now = centralNow() }) {
  const dates = closedDateList(closedDates);
  const shut = (iso, day) => closedDays.includes(day) || dates.includes(iso);
  const last = toMin(close) - LEAD_MIN;
  const cur = toMin(now.hhmm);
  let mode = 'open';
  if (shut(now.iso, now.day) || cur >= last) mode = 'closed';
  else if (cur < toMin(open)) mode = 'before';

  // Pickup times today: every 15 minutes from opening (or now + lead time) until 15 minutes before closing.
  const slots = [];
  if (mode !== 'closed') {
    const from = Math.max(toMin(open), mode === 'open' ? cur + LEAD_MIN : toMin(open));
    for (let m = Math.ceil(from / 15) * 15; m <= last; m += 15) slots.push(toHHMM(m));
  }
  // Next day the restaurant opens (for the "closed" message).
  let next = null;
  for (let i = 1; i <= 21 && !next; i++) {
    const iso = addDaysISO(now.iso, i), day = (now.day + i) % 7;
    if (!shut(iso, day)) next = { iso, label: i === 1 ? 'tomorrow' : DAY_NAME[day], time: timeLabel(open) };
  }
  return { mode, slots, next, openLabel: timeLabel(open) };
}

// Turns the guest's choice into the pickup text stored on the order, or an error.
export function pickupText(choice, st) {
  if (st.mode === 'closed') return { error: 'closed' };
  if (!choice || choice === 'asap') return { text: st.mode === 'before' ? `When we open (${st.openLabel})` : 'ASAP' };
  if (!st.slots.includes(choice)) return { error: 'That pickup time is no longer available. Please choose another time.' };
  return { text: `At ${timeLabel(choice)}` };
}

export const closedMessage = (st, phone) => `Online ordering is closed right now.${st.next ? ` We open again ${st.next.label} at ${st.next.time}.` : ''}${phone ? ` You can also call us on ${phone}.` : ''}`;
