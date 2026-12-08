import { timeLabel } from './format';
import { toMin, toHHMM, sessionsOn, nextOpen, DAY_NAMES } from './schedule';

export function centralNow(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d).map((x) => [x.type, x.value]));
  const WEEKDAY = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return { day: WEEKDAY[p.weekday], hhmm: `${p.hour === '24' ? '00' : p.hour}:${p.minute}`, iso: `${p.year}-${p.month}-${p.day}` };
}

// What online ordering can do right now, from the opening schedule.
// mode: 'open' (inside a session), 'before' (before a session later today, including breaks), 'closed', 'paused'.
// Pickup times start `prep` minutes after a session opens and stop `last` minutes before it closes.
export function orderingState({ schedule, now = centralNow(), pausedUntil = null, nowMs = Date.now() }) {
  const prep = schedule.prep, last = schedule.last;
  const cur = toMin(now.hhmm);
  const sessions = sessionsOn(schedule, now.iso).map((x) => ({ ...x, from: toMin(x.open) + prep, to: toMin(x.close) - last }))
    .filter((x) => x.to >= x.from);
  const current = sessions.find((x) => cur >= toMin(x.open) && cur + prep <= x.to);
  const later = sessions.find((x) => toMin(x.open) > cur);

  const slots = [];
  for (const x of sessions) {
    if (x.to < cur + prep) continue;
    const start = Math.max(x.from, cur + prep);
    for (let m = Math.ceil(start / 15) * 15; m <= x.to; m += 15) slots.push(toHHMM(m));
  }

  let mode = current ? 'open' : later ? 'before' : 'closed';
  const pausedMs = pausedUntil ? Date.parse(pausedUntil) : 0;
  if (mode !== 'closed' && pausedMs > nowMs) mode = 'paused';

  const upcoming = later || null;
  const nx = mode === 'closed' ? nextOpen(schedule, now.iso) : null;
  const next = nx ? { label: nx.offset === 1 ? 'tomorrow' : DAY_NAMES[(now.day + nx.offset) % 7], time: timeLabel(nx.session.open) } : null;
  const first = slots[0] || null;
  return {
    mode, slots, next,
    openLabel: upcoming ? timeLabel(upcoming.open) : '',
    readyLabel: mode === 'before' && first ? timeLabel(first) : '',
    asapOk: mode === 'open',
    pausedLabel: mode === 'paused' ? new Date(pausedMs).toLocaleTimeString('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit' }) : '',
  };
}

export function pickupText(choice, st) {
  if (st.mode === 'closed' || st.mode === 'paused') return { error: st.mode };
  if (!choice || choice === 'asap') {
    if (st.mode === 'open' && st.asapOk) return { text: 'ASAP' };
    if (!st.slots.length) return { error: 'closed' };
    return { text: `At ${timeLabel(st.slots[0])}` };
  }
  if (!st.slots.includes(choice)) return { error: 'That pickup time is no longer available. Please choose another time.' };
  return { text: `At ${timeLabel(choice)}` };
}

export const closedMessage = (st, phone) => (st.mode === 'paused'
  ? `We are not taking online orders right now. Please try again after ${st.pausedLabel}${phone ? ` or call us on ${phone}` : ''}.`
  : `Online ordering is closed right now.${st.next ? ` We open again ${st.next.label} at ${st.next.time}.` : ''}${phone ? ` You can also call us on ${phone}.` : ''}`);
