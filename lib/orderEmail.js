import 'server-only';
import { emailLayout, emailButton, emailFacts, P, small, esc } from '@/lib/email';
import { money } from '@/lib/format';

const FONT = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;";
const addr = (s) => String(s.address || '').replace(/\s*\n\s*/g, ', ');
const mapUrl = (s) => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(addr(s))}`;
const tel = (p) => `tel:+1${String(p || '').replace(/\D/g, '').slice(-10)}`;
const when = (d) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(d ? new Date(d) : new Date());
const lineDetail = (r) => [r.option_label, r.spice && `${r.spice} spice`, ...(r.addons || []).map((a) => `+ ${a.label}`), r.note && `Note: ${r.note}`].filter(Boolean);

// The receipt: Item / Qty / Amount, then the totals.
function receipt(order, rows) {
  const th = `${FONT}padding:0 0 8px;font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:#7a675b;border-bottom:2px solid #2b1810;`;
  const td = `${FONT}padding:12px 0;font-size:14px;line-height:1.5;color:#2b1810;border-bottom:1px solid #efe5dc;vertical-align:top;`;
  const items = rows.map((r) => `<tr>
<td class="e-t e-line" style="${td}"><b>${esc(r.name)}</b>${lineDetail(r).map((d) => `<br><span class="e-m" style="font-size:12px;color:#7a675b;">${esc(d)}</span>`).join('')}</td>
<td class="e-t e-line" align="center" style="${td}white-space:nowrap;padding-left:10px;padding-right:10px;">${r.qty}</td>
<td class="e-t e-line" align="right" style="${td}white-space:nowrap;">${money(r.qty * r.unit_price)}</td></tr>`).join('');
  const sum = (a, b) => `<tr><td class="e-m" style="${FONT}padding:5px 0;font-size:14px;color:#7a675b;">${a}</td><td class="e-t" align="right" style="${FONT}padding:5px 0;font-size:14px;color:#2b1810;white-space:nowrap;">${b}</td></tr>`;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 6px;">
<tr><td class="e-m e-line" style="${th}">Item</td><td class="e-m e-line" align="center" style="${th}padding-left:10px;padding-right:10px;">Qty</td><td class="e-m e-line" align="right" style="${th}">Amount</td></tr>${items}</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 22px;">
${sum('Subtotal', money(order.subtotal))}${Number(order.discount) > 0 ? sum(`Promo ${esc(order.promo_code || '')}`, `&minus;${money(order.discount)}`) : ''}${sum('Sales tax', money(order.tax))}
<tr><td class="e-t e-line" style="${FONT}padding:12px 0 0;font-size:17px;font-weight:700;color:#2b1810;border-top:2px solid #2b1810;">Total</td><td class="e-t e-line" align="right" style="${FONT}padding:12px 0 0;font-size:17px;font-weight:700;color:#2b1810;border-top:2px solid #2b1810;white-space:nowrap;">${money(order.total)}</td></tr></table>`;
}

// Sent to the customer right after the order is saved: confirmation, tracking link and receipt in one email.
export function customerOrderEmail({ order, rows, settings: s, trackUrl }) {
  const first = String(order.customer_name || '').trim().split(/\s+/)[0] || 'there';
  const body = `${P(`Hi ${esc(first)}, thank you for your order at ${esc(s.business_name)}. ${/^When we open/i.test(order.pickup_time) ? 'We have received it and our kitchen will start on it as soon as we open.' : 'We have received it and our kitchen is getting it ready.'}`)}
${trackUrl ? `${emailButton(trackUrl, 'Track your order')}${small(`Follow your order live. Button not working? Open <a class="e-a" href="${esc(trackUrl)}" style="color:#9a4f26;word-break:break-all;">${esc(trackUrl)}</a>`, 'margin-top:12px;margin-bottom:24px;')}` : ''}
${emailFacts([
    ['Order number', `#${esc(order.order_number)}`],
    ['Placed', esc(when(order.created_at))],
    ['Pickup time', esc(order.pickup_time)],
    ['Pickup at', `${esc(addr(s))}<br><a class="e-a" href="${esc(mapUrl(s))}" style="color:#9a4f26;font-weight:600;">Get directions</a>`],
    ['Payment', `Pay at the restaurant &middot; ${money(order.total)} due at pickup`],
    order.notes && ['Your note', esc(order.notes)],
  ])}
<h2 class="e-h" style="font-family:Georgia,'Times New Roman',serif;font-size:18px;line-height:1.3;margin:0 0 14px;color:#2b1810;">Order summary</h2>
${receipt(order, rows)}
${small(`<b class="e-t" style="color:#2b1810;">Need to change or cancel?</b> Call us on <a class="e-a" href="${tel(s.phone)}" style="color:#9a4f26;font-weight:600;">${esc(s.phone)}</a> and mention order #${esc(order.order_number)}. This is the only email we send for this order; the tracking page shows every update.`, 'margin-bottom:0;')}`;
  return {
    subject: `Order confirmed: #${order.order_number} at ${s.business_name}`,
    html: emailLayout({
      name: s.business_name, label: 'Order confirmation', heading: 'Thank you for your order',
      preheader: `Order #${order.order_number} is confirmed. Pickup: ${order.pickup_time}. Total ${money(order.total)}, pay at the restaurant.`,
      body,
      footer: `<b>${esc(s.business_name)}</b><br>${esc(addr(s))}<br>${esc(s.phone)}${s.hours ? `<br>${String(s.hours).split('\n').map(esc).join('<br>')}` : ''}<br><br>You received this email because an order was placed on our website with this email address.`,
    }),
  };
}

// Sent to the restaurant so the kitchen sees the order straight away.
export function adminOrderEmail({ order, rows, settings: s, site }) {
  const count = rows.reduce((n, r) => n + Number(r.qty || 0), 0);
  const body = `${emailFacts([
    ['Pickup time', `<span style="font-size:16px;">${esc(order.pickup_time)}</span>`],
    ['Customer', esc(order.customer_name)],
    ['Phone', `<a class="e-a" href="${tel(order.phone)}" style="color:#9a4f26;">${esc(order.phone)}</a>`],
    order.email && ['Email', `<a class="e-a" href="mailto:${esc(encodeURIComponent(order.email))}" style="color:#9a4f26;">${esc(order.email)}</a>`],
    ['Placed', esc(when(order.created_at))],
    ['Payment', `Collect ${money(order.total)} at pickup`],
    order.notes && ['Customer note', esc(order.notes)],
  ])}
<h2 class="e-h" style="font-family:Georgia,'Times New Roman',serif;font-size:18px;line-height:1.3;margin:0 0 14px;color:#2b1810;">${count} ${count === 1 ? 'item' : 'items'} to prepare</h2>
${receipt(order, rows)}
${site ? `${emailButton(`${site}/admin/orders`, 'Open orders in the dashboard')}${small('Update the order status there so the customer sees it on their tracking page.', 'margin-top:12px;margin-bottom:0;')}` : ''}`;
  return {
    subject: `New order #${order.order_number}: ${order.customer_name}, ${money(order.total)}, pickup ${order.pickup_time}`,
    html: emailLayout({
      name: s.business_name, label: 'New online order', heading: `Order #${order.order_number}`,
      preheader: `${order.customer_name}, ${count} ${count === 1 ? 'item' : 'items'}, ${money(order.total)}, pickup ${order.pickup_time}`,
      body,
      footer: `Sent automatically by your website when an order is placed. Reply to this email to write to the customer.`,
    }),
  };
}
