import { getAdmin } from '@/lib/auth';
import { customerStats } from '@/lib/crm';

const cell = (v) => {
  let t = String(v ?? '');
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return `"${t.replace(/"/g, '""')}"`;
};
const day = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });

export async function GET() {
  const admin = await getAdmin();
  if (!admin) return new Response('Not found', { status: 404 });
  const rows = [];
  for (let page = 0; page < 20; page++) {
    const { data, error } = await admin.sb.from('orders').select('phone_key, phone, customer_name, email, total, status, created_at').order('created_at', { ascending: false }).range(page * 1000, page * 1000 + 999);
    if (error || !data) break;
    rows.push(...data);
    if (data.length < 1000) break;
  }
  const crm = new Map(((await admin.sb.from('customers').select('*')).data || []).map((c) => [c.phone_key, c]));
  const head = ['Name', 'Phone', 'Email', 'Orders', 'Cancelled', 'Spent', 'First order', 'Last order', 'Tags', 'Notes'];
  const out = [...customerStats(rows).values()].map((c) => {
    const f = crm.get(c.key) || {};
    return [f.name || c.name, c.phone, f.email || c.email, c.orders, c.cancelled, c.spent.toFixed(2), day(c.first), day(c.last), (f.tags || []).join('; '), f.notes];
  });
  const csv = [head, ...out].map((r) => r.map(cell).join(',')).join('\r\n');
  return new Response('﻿' + csv, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="customers.csv"' } });
}
