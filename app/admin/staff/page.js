import Link from 'next/link';
import DeleteButton from '@/components/admin/DeleteButton';
import StaffForm from '@/components/admin/StaffForm';
import ConfirmButton from '@/components/admin/ConfirmButton';
import { requireAdmin } from '@/lib/auth';
import { dateShort, todayISO, dayKey, addDays } from '@/lib/format';
import { loadSheet, periodOf, prevPeriod, nextPeriod, periodLabel, printAt, forceAt, clockTime, fmtHours, hm, STALE_HOURS, GRACE_DAYS } from '@/lib/staff';
import { toggleStaff, printTimesheet, deletePunch, saveRule } from './actions';
import ActionForm, { SubmitButton } from '@/components/ActionForm';

const fullWhen = (iso) => new Date(iso).toLocaleString('en-US', { timeZone: 'America/Chicago', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export default async function Staff({ searchParams }) {
  const { sb } = await requireAdmin();
  const q = await searchParams;
  const today = todayISO();
  const cur = periodOf(today);
  const p = /^\d{4}-\d{2}-\d{2}$/.test(String(q?.p || '')) ? periodOf(q.p) : cur;

  const [staffR, openR, printsR, privR, sheet] = await Promise.all([
    sb.from('staff').select('id, name, active, created_at').order('active', { ascending: false }).order('name'),
    sb.from('time_punches').select('id, staff_id, clock_in').is('clock_out', null).gte('clock_in', new Date(Date.now() - 62 * 86400e3).toISOString()).order('clock_in'),
    sb.from('timesheet_prints').select('*').eq('period_start', p.start).order('created_at', { ascending: false }).limit(10),
    sb.from('private_settings').select('round_minutes, grace_minutes').eq('id', 1).maybeSingle(),
    loadSheet(sb, p),
  ]);

  if (staffR.error) {
    return (
      <>
        <div className="page-head"><div><h1>Staff</h1></div></div>
        <div className="notice-box">Run <b>supabase/update_v11.sql</b> in Supabase &gt; SQL Editor once, then reload this page.</div>
      </>
    );
  }

  const staff = staffR.data || [];
  const name = Object.fromEntries(staff.map((s) => [s.id, s.name]));
  const stale = Date.now() - STALE_HOURS * 3600e3;
  const open = openR.data || [];
  const missing = open.filter((x) => Date.parse(x.clock_in) < stale || dayKey(x.clock_in) < today);
  const working = open.filter((x) => !missing.includes(x));
  const prints = printsR.data || [];
  const auto = prints.find((x) => x.auto);
  const lastPrint = prints.find((x) => x.printed_at);
  const priv = privR.data || {};

  let status;
  if (auto?.printed_at) status = <>Printed automatically {fullWhen(auto.printed_at)}.</>;
  else if (auto) status = <>Waiting for the tablet.</>;
  else if (Date.now() < Date.parse(printAt(p))) status = <>Prints automatically on {dateShort(p.end)} at {clockTime(printAt(p))}.</>;
  else if (sheet.missing && Date.now() < Date.parse(forceAt(p))) status = <b>Waiting for {sheet.missing} missing punch{sheet.missing === 1 ? '' : 'es'}. Prints anyway on {dateShort(addDays(p.end, GRACE_DAYS))} at {clockTime(forceAt(p))}.</b>;
  else if (sheet.missing) status = <>Prints at the tablet&apos;s next check.</>;
  else status = <>Prints at the tablet&apos;s next check.</>;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Staff</h1>
        </div>
      </div>

      {missing.length > 0 && (
        <div className="panel" style={{ borderLeft: '4px solid var(--red)', marginBottom: '1.5rem' }}>
          <h2>Missing clock-outs ({missing.length})</h2>
          {missing.map((x) => (
            <div className="miss-row" key={x.id}>
              <span style={{ flex: '1 1 16rem' }}><b>{name[x.staff_id] || 'Former employee'}</b> <span className="status cancelled">No clock-out</span> <span className="muted">{dateShort(dayKey(x.clock_in))}, in at {clockTime(x.clock_in)}</span></span>
              <DeleteButton action={deletePunch} id={x.id} label="Delete" confirmText="Delete this shift?" />
            </div>
          ))}
        </div>
      )}

      <div className="panel" style={{ marginBottom: '1.5rem' }}>
        <h2>Working now</h2>
        {working.length === 0 ? <p className="muted">Nobody is clocked in.</p> : (
          <div className="staff-chips">{working.map((x) => <span key={x.id}>{name[x.staff_id]} &middot; since {clockTime(x.clock_in)}</span>)}</div>
        )}
      </div>

      <div className="panel" style={{ marginBottom: '1.5rem' }}>
        <div className="period-nav">
          <Link className="btn sm line" href={`/admin/staff?p=${prevPeriod(p).start}`}>&larr; Earlier</Link>
          <h2>Pay period {periodLabel(p)}</h2>
          {p.start < cur.start ? <Link className="btn sm line" href={`/admin/staff?p=${nextPeriod(p).start}`}>Later &rarr;</Link> : <span />}
        </div>
        <p className="muted" style={{ marginTop: 0 }}>{status}{lastPrint && lastPrint !== auto ? ` Last printed ${fullWhen(lastPrint.printed_at)}.` : ''}</p>
        <ConfirmButton action={printTimesheet} id={p.start} label="Print timesheet now" className="btn sm" confirmText={sheet.missing ? `${sheet.missing} missing punch${sheet.missing === 1 ? '' : 'es'}. Print anyway?` : ''} />

        {sheet.error ? <p className="error">Could not load the hours. Please reload.</p> : sheet.people.length === 0 ? <p className="muted">No employees yet.</p> : (
          <>
            <table>
              <thead><tr><th>Employee</th><th>Shifts</th><th>Hours</th><th></th></tr></thead>
              <tbody>
                {sheet.people.map((x) => (
                  <tr key={x.id}><td><b>{x.name}</b>{!x.active && <span className="muted"> (off)</span>}</td><td>{x.shifts.length}</td><td>{fmtHours(x.total)} <span className="muted">({hm(x.total)})</span></td><td>{(() => { const n = x.shifts.filter((s) => !s.clock_out && Date.parse(s.raw_in) < stale).length; return n > 0 && <span className="status cancelled">{n} missing</span>; })()}</td></tr>
                ))}
                <tr><td><b>All staff</b></td><td>{sheet.people.reduce((n, x) => n + x.shifts.length, 0)}</td><td><b>{fmtHours(sheet.total)}</b></td><td></td></tr>
              </tbody>
            </table>
            {sheet.people.filter((x) => x.shifts.length).map((x) => (
              <details className="edit" key={x.id} style={{ marginTop: '1rem' }}>
                <summary><span className="sum-main"><b>{x.name}</b></span><span className="muted">{x.shifts.length} shift{x.shifts.length === 1 ? '' : 's'} &middot; {fmtHours(x.total)} h</span></summary>
                {x.shifts.map((s) => (
                  <div className="miss-row" key={s.id}>
                    <span style={{ flex: '1 1 16rem' }}><b>{dateShort(s.day)}</b> &nbsp;{clockTime(s.clock_in)} &ndash; {s.clock_out ? clockTime(s.clock_out) : Date.parse(s.raw_in) < stale ? <span className="status cancelled">no clock-out</span> : 'working now'}</span>
                    <span className="muted">{s.clock_out ? `${fmtHours(s.hours)} h` : ''}</span>
                    <DeleteButton action={deletePunch} id={s.id} label="Delete" confirmText="Delete this shift?" />
                  </div>
                ))}
              </details>
            ))}
          </>
        )}
      </div>

      <div className="panel" style={{ marginBottom: '1.5rem' }}>
        <h2>Employees</h2>
        <details className="edit" open={staff.length === 0}><summary><b>+ Add an employee</b></summary><StaffForm /></details>
        {staff.map((s) => (
          <details className="edit" key={s.id}>
            <summary><span className="sum-main"><b>{s.name}</b> <span className={`status ${s.active ? 'ready' : ''}`}>{s.active ? 'Active' : 'Off'}</span></span><span className="muted">Added {dateShort(dayKey(s.created_at))}</span></summary>
            <div className="row item-tools">
              <ConfirmButton action={toggleStaff} id={s.id} inline label={s.active ? 'Switch off' : 'Switch on'} confirmText={s.active ? `Switch off ${s.name}?` : ''} />
            </div>
            <StaffForm s={s} />
          </details>
        ))}
      </div>

      <div className="panel" id="paid-time" style={{ maxWidth: 700 }}>
        <h2>Paid time</h2>
        <ActionForm action={saveRule}>
          <div className="grid2">
            <div className="field"><label>Round clock-in down / clock-out up to (minutes)</label>
              <select name="round" defaultValue={String(priv.round_minutes ?? 5)}>{[0, 1, 5, 10, 15].map((m) => <option key={m} value={m}>{m === 0 ? 'Exact minute' : m}</option>)}</select></div>
            <div className="field"><label>Late clock-in grace (minutes after :00, :15, :30, :45)</label>
              <select name="grace" defaultValue={String(priv.grace_minutes ?? 5)}>{[0, 3, 5, 7, 10].map((m) => <option key={m} value={m}>{m === 0 ? 'Off' : m}</option>)}</select></div>
          </div>
          <SubmitButton className="btn sm line">Save paid-time rules</SubmitButton>
        </ActionForm>
      </div>
    </>
  );
}
