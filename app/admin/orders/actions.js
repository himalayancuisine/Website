'use server';
import { revalidatePath } from 'next/cache';
import { run } from '@/lib/action';
import { requireAdmin } from '@/lib/auth';
import { STATUSES, STATUS_LABEL } from '@/lib/format';
import { CANCEL_REASONS } from '@/lib/crm';
const t = (fd, k, n = 500) => String(fd.get(k) ?? '').trim().slice(0, n);
const must = (r) => { if (r.error) { console.error('[orders]', r.error.message); throw new Error(/column|relation|schema/i.test(r.error.message) ? 'Run supabase/update_v12.sql in Supabase first.' : 'Could not save. Please try again.'); } return r; };

async function log(sb, user, order_id, action, detail) {
  const r = await sb.from('order_events').insert({ order_id, action, detail: detail || null, by_email: user?.email || null });
  if (r.error) console.error('[order_events]', r.error.message);
}

// op: status | cancel | reinstate | note | pickup
export async function updateOrder(a, b) {
  return run(a, b, async (fd) => {
    const { sb, user } = await requireAdmin();
    const id = t(fd, 'id', 40);
    const op = t(fd, 'op', 20);
    const cur = must(await sb.from('orders').select('id, status, pickup_time, admin_note').eq('id', id).maybeSingle()).data;
    if (!cur) throw new Error('Order not found.');
    let row, action, detail, msg = 'Saved.';

    if (op === 'status') {
      const status = t(fd, 'status', 20);
      if (!STATUSES.includes(status)) throw new Error('Pick a status.');
      if (status === cur.status) return { ok: true, message: 'No change.' };
      row = { status, ...(status === 'cancelled' ? {} : { cancel_reason: null }) };
      action = 'status'; detail = `${STATUS_LABEL[cur.status]} → ${STATUS_LABEL[status]}`;
    } else if (op === 'cancel') {
      const reason = t(fd, 'reason', 60);
      if (!CANCEL_REASONS.includes(reason)) throw new Error('Pick a reason.');
      if (cur.status === 'cancelled') return { ok: true, message: 'Already cancelled.' };
      row = { status: 'cancelled', cancel_reason: reason };
      action = 'cancelled'; detail = reason; msg = 'Order cancelled.';
    } else if (op === 'reinstate') {
      if (cur.status !== 'cancelled') return { ok: true, message: 'Order is not cancelled.' };
      row = { status: 'new', cancel_reason: null };
      action = 'reinstated'; msg = 'Order reinstated.';
    } else if (op === 'note') {
      const note = t(fd, 'note', 1000);
      if (note === (cur.admin_note || '')) return { ok: true, message: 'No change.' };
      row = { admin_note: note || null };
      action = 'note'; detail = note || 'Note removed';
    } else if (op === 'pickup') {
      const p = t(fd, 'pickup', 60);
      if (!p) throw new Error('Enter the pickup time.');
      if (p === cur.pickup_time) return { ok: true, message: 'No change.' };
      row = { pickup_time: p };
      action = 'pickup'; detail = `${cur.pickup_time} → ${p}`;
    } else throw new Error('Unknown action.');

    must(await sb.from('orders').update(row).eq('id', id));
    await log(sb, user, id, action, detail);
    revalidatePath('/admin', 'layout');
    return { ok: true, message: msg };
  });
}
