import { phoneKey } from './format';

export const CANCEL_REASONS = ['Customer asked', 'No show', 'Item not available', 'Kitchen too busy', 'Duplicate order', 'Test or spam', 'Other'];
export const CUSTOMER_TAGS = ['VIP', 'Regular', 'Allergy', 'Catering', 'Late pickup'];
export const keyOf = (phone) => phoneKey(phone).slice(-10);

// Order count, spend and visits per customer, from order rows with phone_key, total, status, created_at.
export function customerStats(orders) {
  const m = new Map();
  for (const o of orders) {
    const k = o.phone_key || keyOf(o.phone);
    if (!k) continue;
    const c = m.get(k) || { key: k, name: o.customer_name, phone: o.phone, email: o.email, orders: 0, cancelled: 0, spent: 0, first: o.created_at, last: o.created_at };
    if (o.status === 'cancelled') c.cancelled += 1;
    else { c.orders += 1; c.spent += Number(o.total) || 0; }
    if (o.created_at < c.first) c.first = o.created_at;
    if (o.created_at >= c.last) { c.last = o.created_at; c.name = o.customer_name || c.name; c.phone = o.phone || c.phone; c.email = o.email || c.email; }
    m.set(k, c);
  }
  return m;
}
