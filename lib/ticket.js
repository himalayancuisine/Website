import 'server-only';
import { money, dateShort, timeLabel } from '@/lib/format';

// Kitchen tickets for the tablet app. The ticket layout lives here on the website, so it can change without a new
// app: the app only draws these blocks and sends the picture to the printer.
//   { t: 'banner', text }            white text on a black bar
//   { t: 'center', text, size, bold }
//   { t: 'text', text, size, bold }  wraps long lines
//   { t: 'row', left, right, size, bold }
//   { t: 'rule' } / { t: 'rule', heavy: true } / { t: 'space', h }
// size: 'sm' | 'md' | 'lg' | 'xl'
const at = (d) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(d));
const detail = (i) => [i.option_label, i.spice && `${i.spice} spice`, ...(i.addons || []).map((a) => `+ ${a.label}`), i.note && `Note: ${i.note}`].filter(Boolean);

export function orderTicket(o, s) {
  const items = o.order_items || [];
  const count = items.reduce((n, i) => n + Number(i.qty || 0), 0);
  return [
    { t: 'banner', text: `ORDER #${o.order_number}` },
    { t: 'center', text: s.business_name, size: 'sm' },
    { t: 'space', h: 8 },
    { t: 'text', text: `PICKUP: ${o.pickup_time}`, size: 'lg', bold: true },
    { t: 'text', text: o.customer_name, size: 'lg', bold: true },
    { t: 'text', text: o.phone, size: 'md' },
    { t: 'row', left: 'Placed', right: at(o.created_at), size: 'sm' },
    { t: 'rule', heavy: true },
    ...items.flatMap((i) => [
      { t: 'row', left: `${i.qty} x ${i.name}`, right: money(i.qty * i.unit_price), size: 'md', bold: true },
      ...detail(i).map((d) => ({ t: 'text', text: `    ${d}`, size: 'sm' })),
    ]),
    { t: 'rule' },
    ...(o.notes ? [{ t: 'text', text: `NOTE: ${o.notes}`, size: 'md', bold: true }, { t: 'rule' }] : []),
    { t: 'row', left: `Items: ${count}`, right: '', size: 'sm' },
    { t: 'row', left: 'Subtotal', right: money(o.subtotal), size: 'sm' },
    ...(Number(o.discount) > 0 ? [{ t: 'row', left: `Promo ${o.promo_code || ''}`, right: `-${money(o.discount)}`, size: 'sm' }] : []),
    { t: 'row', left: 'Tax', right: money(o.tax), size: 'sm' },
    { t: 'row', left: 'TOTAL', right: money(o.total), size: 'lg', bold: true },
    { t: 'center', text: 'PAY AT PICKUP', size: 'md', bold: true },
    { t: 'space', h: 6 },
    { t: 'center', text: `Printed ${at(new Date())}`, size: 'sm' },
  ];
}

export function reservationTicket(r, s) {
  const when = `${dateShort(r.res_date)} at ${timeLabel(String(r.res_time).slice(0, 5))}`;
  return [
    { t: 'banner', text: `RESERVATION #${r.ref}` },
    { t: 'center', text: `${s.business_name} - CONFIRMED`, size: 'sm' },
    { t: 'space', h: 8 },
    { t: 'text', text: when, size: 'lg', bold: true },
    { t: 'text', text: `${r.kind === 'event' ? 'Event' : 'Table'} for ${r.party_size}${r.event_type ? ` (${r.event_type})` : ''}`, size: 'lg', bold: true },
    { t: 'rule', heavy: true },
    { t: 'text', text: r.name, size: 'md', bold: true },
    { t: 'text', text: r.phone, size: 'md' },
    ...(r.email ? [{ t: 'text', text: r.email, size: 'sm' }] : []),
    ...(r.notes ? [{ t: 'rule' }, { t: 'text', text: `NOTE: ${r.notes}`, size: 'md', bold: true }] : []),
    { t: 'rule' },
    { t: 'center', text: `Printed ${at(new Date())}`, size: 'sm' },
  ];
}
