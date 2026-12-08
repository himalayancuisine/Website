import Link from 'next/link';
import AutoRefresh from '@/components/AutoRefresh';
import LineDetails from '@/components/LineDetails';
import RangePicker from '@/components/admin/RangePicker';
import ActionForm, { SubmitButton } from '@/components/ActionForm';
import { requireAdmin } from '@/lib/auth';
import { getSettings } from '@/lib/settings';
import { parseRange, fetchOrders } from '@/lib/range';
import DeleteButton from '@/components/admin/DeleteButton';
import ConfirmButton from '@/components/admin/ConfirmButton';
import { setStatus, deleteOrder, reprintOrder } from '../actions';
import { updateOrder } from './actions';
import { pauseOrders } from '../hours/actions';
import { money, when, telHref, digits, STATUSES, STATUS_LABEL } from '@/lib/format';
import { CANCEL_REASONS, customerStats, keyOf } from '@/lib/crm';

const NEXT = { new: 'preparing', preparing: 'ready', ready: 'completed' };
const ago = (iso) => new Date(iso).toLocaleString('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

function Op({ id, op, children, label, className = 'btn sm line' }) {
  return (
    <ActionForm action={updateOrder}>
      <input type="hidden" name="id" value={id} /><input type="hidden" name="op" value={op} />
      {children}
      <SubmitButton className={className}>{label}</SubmitButton>
    </ActionForm>
  );
}

export default async function Orders({ searchParams }) {
  const { sb } = await requireAdmin();
  const sp = await searchParams;
  const r = parseRange(sp.from || sp.range ? sp : { range: '30d' });
  const status = STATUSES.includes(sp.status) ? sp.status : '';
  const q = String(sp.q || '').trim().toLowerCase();
  const s = await getSettings();

  const all = await fetchOrders(sb, r.from, r.to, '*, order_items(name, option_label, spice, addons, note, qty, unit_price)');
  const counts = Object.fromEntries(STATUSES.map((x) => [x, all.filter((o) => o.status === x).length]));
  let list = all;
  if (status) list = list.filter((o) => o.status === status);
  if (q) list = list.filter((o) => o.customer_name.toLowerCase().includes(q) || String(o.order_number) === q.replace('#', '') || (digits(q) && digits(o.phone).includes(digits(q))));
  const total = list.filter((o) => o.status !== 'cancelled').reduce((n, o) => n + Number(o.total), 0);
  const base = `from=${r.from}&to=${r.to}${q ? `&q=${encodeURIComponent(q)}` : ''}`;
  const shown = list.slice(0, 200);

  const keys = [...new Set(shown.map((o) => o.phone_key || keyOf(o.phone)).filter(Boolean))];
  const [hist, cust, ev] = keys.length ? await Promise.all([
    sb.from('orders').select('phone_key, total, status, created_at, customer_name, phone, email').in('phone_key', keys).limit(5000),
    sb.from('customers').select('phone_key, tags, notes').in('phone_key', keys),
    sb.from('order_events').select('order_id, action, detail, by_email, created_at').in('order_id', shown.slice(0, 60).map((o) => o.id)).order('created_at'),
  ]) : [{ data: [] }, { data: [] }, { data: [] }];
  const stats = customerStats(hist.data || []);
  const crm = new Map((cust.data || []).map((c) => [c.phone_key, c]));
  const events = new Map();
  for (const e of ev.data || []) events.set(e.order_id, [...(events.get(e.order_id) || []), e]);

  const paused = s.orders_paused_until && Date.parse(s.orders_paused_until) > Date.now();

  return (
    <>
      <AutoRefresh seconds={20} />
      <div className="page-head">
        <div><h1>Orders</h1><p className="muted">{list.length} {list.length === 1 ? 'order' : 'orders'} &middot; {money(total)} in sales</p></div>
        <a className="btn sm line" href={`/admin/export?from=${r.from}&to=${r.to}`}>Download CSV</a>
      </div>

      <div className={`panel order-pause${paused ? ' on' : ''}`}>
        <b>{!s.accepting_orders ? 'Online orders are off (Settings).' : paused ? `Online orders paused until ${ago(s.orders_paused_until)}` : 'Online orders are on'}</b>
        <div className="row">
          {paused
            ? <ConfirmButton action={pauseOrders} id="resume" label="Resume now" inline className="btn sm" />
            : [['15', '15 min'], ['30', '30 min'], ['60', '1 hour'], ['day', 'Rest of today']].map(([v, l]) => <ConfirmButton key={v} action={pauseOrders} id={v} label={`Pause ${l}`} inline />)}
          <Link className="btn sm line" href="/admin/hours">Hours</Link>
        </div>
      </div>

      <RangePicker r={r} path="/admin/orders" extra={{ status, q }} />
      <form className="searchbar" action="/admin/orders" method="get">
        <input type="hidden" name="from" value={r.from} /><input type="hidden" name="to" value={r.to} />{status && <input type="hidden" name="status" value={status} />}
        <input name="q" defaultValue={q} placeholder="Search name, phone or order number" aria-label="Search orders" /><button className="btn sm">Search</button>
      </form>
      <div className="row" style={{ margin: '1rem 0 1.25rem' }}>
        <Link className="chip" aria-pressed={!status} href={`/admin/orders?${base}`}>All {all.length}</Link>
        {STATUSES.map((x) => <Link key={x} className="chip" aria-pressed={status === x} href={`/admin/orders?${base}&status=${x}`}>{STATUS_LABEL[x]} {counts[x]}</Link>)}
      </div>

      {!list.length && <p className="muted">No orders match.</p>}
      {shown.map((o) => {
        const k = o.phone_key || keyOf(o.phone);
        const st = stats.get(k);
        const c = crm.get(k);
        const log = events.get(o.id) || [];
        return (
          <div className="order" key={o.id}>
            <div className="order-top">
              <b>#{o.order_number} &nbsp;<Link href={`/admin/customers/${k}`}>{o.customer_name}</Link></b>
              <span className="row" style={{ gap: '.4rem' }}>
                {(c?.tags || []).map((g) => <span className="tag" key={g}>{g}</span>)}
                <span className="tag">{!st || st.orders <= 1 ? 'New customer' : `${st.orders} orders · ${money(st.spent)}`}</span>
                <span className={`status ${o.status}`}>{STATUS_LABEL[o.status]}</span>
              </span>
            </div>
            <div className="muted">{when(o.created_at)} &nbsp; Pickup: <b style={{ color: 'var(--fg)' }}>{o.pickup_time}</b> &nbsp; <a href={telHref(o.phone)}>{o.phone}</a>{o.email && <> &nbsp; {o.email}</>}</div>
            <ul className="order-lines">{o.order_items.map((i, n) => (
              <li key={n}><div>{i.qty} x <b>{i.name}</b><LineDetails line={i} /></div><span>{money(i.qty * i.unit_price)}</span></li>
            ))}</ul>
            {o.notes && <p className="note">Customer note: {o.notes}</p>}
            {o.admin_note && <p className="note staff-note">Staff note: {o.admin_note}</p>}
            {c?.notes && <p className="note staff-note">Customer file: {c.notes}</p>}
            {o.status === 'cancelled' && o.cancel_reason && <p className="muted" style={{ margin: '.25rem 0' }}>Cancelled: {o.cancel_reason}</p>}
            {o.email_customer === 'failed' && <p className="error" style={{ margin: '.5rem 0' }}>Confirmation email failed. Call <a href={telHref(o.phone)}>{o.phone}</a> to confirm.</p>}
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <span>
                {money(o.subtotal)}{Number(o.discount) > 0 && <> &minus; <b>{o.promo_code}</b> {money(o.discount)}</>} + tax {money(o.tax)} = <b>{money(o.total)}</b>
              </span>
              <div className="row">
                {NEXT[o.status] && (
                  <form action={setStatus}><input type="hidden" name="id" value={o.id} /><input type="hidden" name="status" value={NEXT[o.status]} />
                    <button className="btn sm">Mark {STATUS_LABEL[NEXT[o.status]].toLowerCase()}</button></form>
                )}
                {o.status === 'cancelled' && <Op id={o.id} op="reinstate" label="Reinstate" className="btn sm" />}
                {o.status !== 'cancelled' && <ConfirmButton action={reprintOrder} id={o.id} label="Print again" inline />}
              </div>
            </div>
            <details className="edit order-manage">
              <summary><b>Manage</b><span className="muted">{log.length ? `${log.length} update${log.length === 1 ? '' : 's'}` : ''}</span></summary>
              <div className="manage-grid">
                <Op id={o.id} op="status" label="Set status">
                  <div className="field"><label>Status</label><select name="status" defaultValue={o.status}>{STATUSES.map((x) => <option key={x} value={x}>{STATUS_LABEL[x]}</option>)}</select></div>
                </Op>
                {o.status !== 'cancelled' && (
                  <Op id={o.id} op="cancel" label="Cancel order">
                    <div className="field"><label>Cancel reason</label><select name="reason" defaultValue="" required><option value="" disabled>Choose...</option>{CANCEL_REASONS.map((x) => <option key={x}>{x}</option>)}</select></div>
                  </Op>
                )}
                <Op id={o.id} op="pickup" label="Change pickup">
                  <div className="field"><label>Pickup time</label><input name="pickup" maxLength={60} defaultValue={o.pickup_time} /></div>
                </Op>
                <Op id={o.id} op="note" label="Save note">
                  <div className="field"><label>Staff note</label><textarea name="note" rows={2} maxLength={1000} defaultValue={o.admin_note || ''} /></div>
                </Op>
              </div>
              <ul className="order-log">
                <li><span>{ago(o.created_at)}</span>Order placed</li>
                {log.map((e, n) => <li key={n}><span>{ago(e.created_at)}</span>{e.action === 'status' ? 'Status' : e.action === 'note' ? 'Note' : e.action === 'pickup' ? 'Pickup' : e.action === 'cancelled' ? 'Cancelled' : e.action === 'reinstated' ? 'Reinstated' : e.action}{e.detail ? `: ${e.detail}` : ''}{e.by_email && <em> &middot; {e.by_email}</em>}</li>)}
              </ul>
              {o.status === 'cancelled' && <DeleteButton action={deleteOrder} id={o.id} confirmText={`Delete order #${o.order_number} for good? This cannot be undone.`} />}
            </details>
          </div>
        );
      })}
      {list.length > 200 && <p className="muted">Showing the 200 most recent. Narrow the dates or download the CSV.</p>}
    </>
  );
}
