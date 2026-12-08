import Link from 'next/link';
import { notFound } from 'next/navigation';
import ActionForm, { SubmitButton } from '@/components/ActionForm';
import { requireAdmin } from '@/lib/auth';
import { money, telHref, dateLong, timeLabel, STATUS_LABEL, RES_LABEL } from '@/lib/format';
import { customerStats, CUSTOMER_TAGS } from '@/lib/crm';
import { saveCustomer } from '../actions';

export const metadata = { title: 'Customer' };
const day = (iso) => new Date(iso).toLocaleDateString('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric', year: 'numeric' });

export default async function Customer({ params }) {
  const { key } = await params;
  if (!/^\d{7,10}$/.test(key)) notFound();
  const { sb } = await requireAdmin();
  const [o, res, f] = await Promise.all([
    sb.from('orders').select('id, order_number, phone_key, phone, customer_name, email, total, status, created_at, pickup_time').eq('phone_key', key).order('created_at', { ascending: false }).limit(500),
    sb.from('reservations').select('id, ref, name, phone, email, party_size, res_date, res_time, status').eq('phone_key', key).order('res_date', { ascending: false }).limit(200),
    sb.from('customers').select('*').eq('phone_key', key).maybeSingle(),
  ]);
  const orders = o.data || [];
  const reservations = res.data || [];
  const st = customerStats(orders).get(key);
  const file = f.data || {};
  const name = file.name || st?.name || reservations[0]?.name;
  if (!name && !orders.length && !reservations.length) notFound();
  const phone = st?.phone || reservations[0]?.phone || key;
  const email = file.email || st?.email || reservations[0]?.email || '';

  return (
    <>
      <p><Link href="/admin/customers">&larr; Customers</Link></p>
      <div className="page-head">
        <div>
          <h1>{name}</h1>
          <p className="muted"><a href={telHref(phone)}>{phone}</a>{email && <> &middot; <a href={`mailto:${encodeURIComponent(email)}`}>{email}</a></>}</p>
        </div>
        <span className="row" style={{ gap: '.4rem' }}>{(file.tags || []).map((g) => <span className="tag" key={g}>{g}</span>)}</span>
      </div>

      <div className="stat-row">
        <div className="panel"><small>Orders</small><b>{st?.orders || 0}</b></div>
        <div className="panel"><small>Spent</small><b>{money(st?.spent || 0)}</b></div>
        <div className="panel"><small>Average</small><b>{money(st?.orders ? st.spent / st.orders : 0)}</b></div>
        <div className="panel"><small>Cancelled</small><b>{st?.cancelled || 0}</b></div>
        <div className="panel"><small>Customer since</small><b>{st ? day(st.first) : reservations.length ? dateLong(reservations.at(-1).res_date) : '-'}</b></div>
      </div>

      <div className="panel" style={{ margin: '1.5rem 0' }}>
        <h2>Customer file</h2>
        <ActionForm action={saveCustomer}>
          <input type="hidden" name="key" value={key} />
          <div className="grid2">
            <div className="field"><label>Name</label><input name="name" maxLength={80} defaultValue={file.name || name || ''} /></div>
            <div className="field"><label>Email</label><input name="email" type="email" maxLength={120} defaultValue={email} /></div>
          </div>
          <div className="field"><span className="lbl">Tags</span>
            <div className="checks">{CUSTOMER_TAGS.map((g) => <label key={g}><input type="checkbox" name="tags" value={g} defaultChecked={(file.tags || []).includes(g)} /> {g}</label>)}</div></div>
          <div className="field"><label>Notes (allergies, preferences)</label><textarea name="notes" rows={3} maxLength={1000} defaultValue={file.notes || ''} /></div>
          <SubmitButton className="btn sm">Save</SubmitButton>
        </ActionForm>
      </div>

      <div className="panel" style={{ marginBottom: '1.5rem' }}>
        <h2>Orders</h2>
        {!orders.length ? <p className="muted">None.</p> : (
          <table className="rtable">
            <thead><tr><th>Order</th><th>Date</th><th>Pickup</th><th>Status</th><th>Total</th></tr></thead>
            <tbody>{orders.map((x) => (
              <tr key={x.id}><td><Link href={`/admin/orders?q=${x.order_number}&range=90d`}>#{x.order_number}</Link></td><td data-l="Date">{day(x.created_at)}</td><td data-l="Pickup">{x.pickup_time}</td><td data-l="Status"><span className={`status ${x.status}`}>{STATUS_LABEL[x.status]}</span></td><td data-l="Total">{money(x.total)}</td></tr>
            ))}</tbody>
          </table>
        )}
      </div>

      <div className="panel">
        <h2>Reservations</h2>
        {!reservations.length ? <p className="muted">None.</p> : (
          <table className="rtable">
            <thead><tr><th>Ref</th><th>Date</th><th>Guests</th><th>Status</th></tr></thead>
            <tbody>{reservations.map((x) => (
              <tr key={x.id}><td>#{x.ref}</td><td data-l="Date">{dateLong(x.res_date)} {timeLabel(String(x.res_time).slice(0, 5))}</td><td data-l="Guests">{x.party_size}</td><td data-l="Status">{RES_LABEL[x.status]}</td></tr>
            ))}</tbody>
          </table>
        )}
      </div>
    </>
  );
}
