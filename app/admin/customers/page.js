import Link from 'next/link';
import { requireAdmin } from '@/lib/auth';
import { money, digits } from '@/lib/format';
import { customerStats } from '@/lib/crm';

export const metadata = { title: 'Customers' };
const day = (iso) => new Date(iso).toLocaleDateString('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric', year: 'numeric' });
const SORTS = { recent: 'Last order', spent: 'Spent', orders: 'Orders' };

export default async function Customers({ searchParams }) {
  const { sb } = await requireAdmin();
  const sp = await searchParams;
  const q = String(sp.q || '').trim().toLowerCase();
  const sort = SORTS[sp.sort] ? sp.sort : 'recent';

  const rows = [];
  for (let page = 0; page < 20; page++) {
    const { data, error } = await sb.from('orders').select('phone_key, phone, customer_name, email, total, status, created_at').order('created_at', { ascending: false }).range(page * 1000, page * 1000 + 999);
    if (error || !data) break;
    rows.push(...data);
    if (data.length < 1000) break;
  }
  const crm = new Map(((await sb.from('customers').select('phone_key, name, tags')).data || []).map((c) => [c.phone_key, c]));
  let list = [...customerStats(rows).values()].map((c) => ({ ...c, file: crm.get(c.key) }));
  if (q) list = list.filter((c) => (c.file?.name || c.name || '').toLowerCase().includes(q) || (c.email || '').toLowerCase().includes(q) || (digits(q) && c.key.includes(digits(q))) || (c.file?.tags || []).some((g) => g.toLowerCase() === q));
  list.sort((x, y) => (sort === 'spent' ? y.spent - x.spent : sort === 'orders' ? y.orders - x.orders : y.last.localeCompare(x.last)));
  const repeat = list.filter((c) => c.orders > 1).length;

  return (
    <>
      <div className="page-head">
        <div><h1>Customers</h1><p className="muted">{list.length} {list.length === 1 ? "customer" : "customers"} &middot; {repeat} came back</p></div>
        <a className="btn sm line" href="/admin/customers/export">Download CSV</a>
      </div>
      <form className="searchbar" action="/admin/customers" method="get">
        <input type="hidden" name="sort" value={sort} />
        <input name="q" defaultValue={q} placeholder="Search name, phone, email or tag" aria-label="Search customers" /><button className="btn sm">Search</button>
      </form>
      <div className="row" style={{ margin: '1rem 0 1.25rem' }}>
        {Object.entries(SORTS).map(([k, l]) => <Link key={k} className="chip" aria-pressed={sort === k} href={`/admin/customers?sort=${k}${q ? `&q=${encodeURIComponent(q)}` : ''}`}>{l}</Link>)}
      </div>
      {!list.length ? <p className="muted">No customers yet.</p> : (
        <div className="panel" style={{ padding: 0 }}>
          <table className="rtable">
            <thead><tr><th>Name</th><th>Phone</th><th>Orders</th><th>Spent</th><th>Last order</th><th></th></tr></thead>
            <tbody>
              {list.slice(0, 500).map((c) => (
                <tr key={c.key}>
                  <td><Link href={`/admin/customers/${c.key}`}><b>{c.file?.name || c.name}</b></Link></td>
                  <td data-l="Phone">{c.phone}</td>
                  <td data-l="Orders">{c.orders}{c.cancelled ? <span className="muted"> (+{c.cancelled} cancelled)</span> : ''}</td>
                  <td data-l="Spent">{money(c.spent)}</td>
                  <td data-l="Last order">{day(c.last)}</td>
                  <td className="rt-full">{(c.file?.tags || []).map((g) => <span className="tag" key={g}>{g}</span>)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
