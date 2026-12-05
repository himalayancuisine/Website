import Link from 'next/link';
import PunchForm from '@/components/admin/PunchForm';
import StaffForm from '@/components/admin/StaffForm';
import ConfirmButton from '@/components/admin/ConfirmButton';
import { requireAdmin } from '@/lib/auth';
import { siteUrl } from '@/lib/site';
import { dateShort, todayISO, dayKey, addDays } from '@/lib/format';
import { loadSheet, periodOf, prevPeriod, nextPeriod, periodLabel, printAt, forceAt, clockTime, hhmm, fmtHours, hm, STALE_HOURS, PRINT_TIME, GRACE_DAYS } from '@/lib/staff';
import { toggleStaff, printTimesheet, setClockLock, approveDevice, forgetDevices, saveRule } from './actions';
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
    sb.from('private_settings').select('clock_lock, clock_device_key, round_minutes, grace_minutes').eq('id', 1).maybeSingle(),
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
  const active = staff.filter((s) => s.active);
  const name = Object.fromEntries(staff.map((s) => [s.id, s.name]));
  const stale = Date.now() - STALE_HOURS * 3600e3;
  const open = openR.data || [];
  const missing = open.filter((x) => Date.parse(x.clock_in) < stale || dayKey(x.clock_in) < today);
  const working = open.filter((x) => !missing.includes(x));
  const prints = printsR.data || [];
  const auto = prints.find((x) => x.auto);
  const lastPrint = prints.find((x) => x.printed_at);
  const priv = privR.data || {};
  const site = siteUrl();

  // What happens with this pay period's timesheet.
  let status;
  if (auto?.printed_at) status = <>Printed automatically {fullWhen(auto.printed_at)}{auto.forced ? ' with missing punches left blank' : ''}.</>;
  else if (auto) status = <>Ready, waiting for the tablet app to print it.</>;
  else if (Date.now() < Date.parse(printAt(p))) status = <>Prints automatically on {dateShort(p.end)} at {clockTime(printAt(p))}{sheet.missing ? ` once the ${sheet.missing} missing punch${sheet.missing === 1 ? ' is' : 'es are'} fixed` : ''}.</>;
  else if (sheet.missing && Date.now() < Date.parse(forceAt(p))) status = <b>Not printed: {sheet.missing} missing punch{sheet.missing === 1 ? '' : 'es'}. Fix {sheet.missing === 1 ? 'it' : 'them'} above. On {dateShort(addDays(p.end, GRACE_DAYS))} at {clockTime(forceAt(p))} it prints anyway with blanks to fill in by hand.</b>;
  else if (sheet.missing) status = <b>{sheet.missing} missing punch{sheet.missing === 1 ? '' : 'es'}: prints at the tablet&apos;s next check with blanks to fill in by hand.</b>;
  else status = <>Prints within 5 minutes when the tablet app is open.</>;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Staff</h1>
          <p className="muted">Staff clock in and out with their PIN on the tablet (the <b>Staff clock</b> button in the app) or at <a href={`${site}/clock`} target="_blank" rel="noopener noreferrer">{site.replace(/^https?:\/\//, '')}/clock</a>. Timesheets print on the tablet on the 15th and the last day of each month at {clockTime(`2026-01-01T${PRINT_TIME}:00-06:00`)}.</p>
        </div>
      </div>

      {missing.length > 0 && (
        <div className="panel" style={{ borderLeft: '4px solid var(--red)', marginBottom: '1.5rem' }}>
          <h2 style={{ marginBottom: '.25rem' }}>Missing clock-outs ({missing.length})</h2>
          <p className="muted" style={{ marginTop: 0 }}>The timesheet only prints when every shift has a clock-out. Enter the time they left. If nobody fixes it, the timesheet prints {GRACE_DAYS} days late with blanks to fill in by hand.</p>
          {missing.map((x) => (
            <details className="edit staff-shift" key={x.id}>
              <summary><span className="sum-main"><b>{name[x.staff_id] || 'Former employee'}</b> <span className="status cancelled">No clock-out</span></span><span className="muted">{dateShort(dayKey(x.clock_in))}, in at {clockTime(x.clock_in)}</span></summary>
              <PunchForm punch={x} date={dayKey(x.clock_in)} tin={hhmm(x.clock_in)} />
            </details>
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
        <ConfirmButton action={printTimesheet} id={p.start} label="Print timesheet now" className="btn sm" confirmText={sheet.missing ? `There ${sheet.missing === 1 ? 'is 1 missing punch' : `are ${sheet.missing} missing punches`}. Print anyway with blanks to fill in by hand?` : ''} />

        {sheet.error ? <p className="error">Could not load the hours. Please reload.</p> : sheet.people.length === 0 ? <p className="muted">Add employees below to start.</p> : (
          <>
            <table>
              <thead><tr><th>Employee</th><th>Shifts</th><th>Hours</th><th></th></tr></thead>
              <tbody>
                {sheet.people.map((x) => (
                  <tr key={x.id}><td><b>{x.name}</b>{!x.active && <span className="muted"> (off)</span>}</td><td>{x.shifts.length}</td><td>{fmtHours(x.total)} <span className="muted">({hm(x.total)})</span></td><td>{x.missing > 0 && <span className="status cancelled">{x.missing} missing</span>}</td></tr>
                ))}
                <tr><td><b>All staff</b></td><td>{sheet.people.reduce((n, x) => n + x.shifts.length, 0)}</td><td><b>{fmtHours(sheet.total)}</b></td><td></td></tr>
              </tbody>
            </table>
            {sheet.people.filter((x) => x.shifts.length).map((x) => (
              <details className="edit" key={x.id} style={{ marginTop: '1rem' }}>
                <summary><span className="sum-main"><b>{x.name}</b></span><span className="muted">{x.shifts.length} shift{x.shifts.length === 1 ? '' : 's'} &middot; {fmtHours(x.total)} h</span></summary>
                {x.shifts.map((s) => (
                  <details className="edit staff-shift" key={s.id}>
                    <summary>
                      <span className="sum-main"><span><b>{dateShort(s.day)}</b> &nbsp;{clockTime(s.clock_in)} &ndash; {s.clock_out ? clockTime(s.clock_out) : <span className="status cancelled">no clock-out</span>}</span></span>
                      <span className="muted">{s.clock_out ? `${fmtHours(s.hours)} h` : ''}</span>
                    </summary>
                    <PunchForm punch={s} date={s.day} tin={hhmm(s.raw_in)} tout={s.raw_out ? hhmm(s.raw_out) : ''} />
                  </details>
                ))}
              </details>
            ))}
          </>
        )}
        {active.length > 0 && (
          <details className="edit" style={{ marginTop: '1rem' }}>
            <summary><b>+ Add a shift by hand</b> <span className="muted">(someone forgot to clock in)</span></summary>
            <PunchForm staff={active} date={today <= p.end ? today : p.end} />
          </details>
        )}
      </div>

      <div className="panel" style={{ marginBottom: '1.5rem' }}>
        <h2>Employees</h2>
        <details className="edit" open={staff.length === 0}><summary><b>+ Add an employee</b></summary><StaffForm /></details>
        {staff.map((s) => (
          <details className="edit" key={s.id}>
            <summary><span className="sum-main"><b>{s.name}</b> <span className={`status ${s.active ? 'ready' : ''}`}>{s.active ? 'Active' : 'Off'}</span></span><span className="muted">Added {dateShort(dayKey(s.created_at))}</span></summary>
            <div className="row item-tools">
              <ConfirmButton action={toggleStaff} id={s.id} inline label={s.active ? 'Switch off (left the job)' : 'Switch on'} confirmText={s.active ? `Switch off ${s.name}? Their PIN stops working. Past hours are kept.` : ''} />
            </div>
            <StaffForm s={s} />
          </details>
        ))}
      </div>

      <div className="panel" id="clock-screen" style={{ maxWidth: 700 }}>
        <h2>Clock screen</h2>
        <p className="muted">Lock the clock screen so staff can only clock in and out on the restaurant tablet, not from their phones at home.</p>
        <p><b>Now:</b> {priv.clock_lock ? 'Locked to approved devices.' : 'Works on any device with a staff PIN.'}</p>
        <div className="row" style={{ gap: '.6rem', flexWrap: 'wrap' }}>
          <ConfirmButton action={approveDevice} inline label="Approve this device" className="btn sm" />
          <ConfirmButton action={setClockLock} id={priv.clock_lock ? 'off' : 'on'} inline label={priv.clock_lock ? 'Unlock' : 'Lock to approved devices'} confirmText={priv.clock_lock ? '' : 'Approve the tablet first (open this page on the tablet and press "Approve this device"). Lock now?'} />
          {priv.clock_device_key && <ConfirmButton action={forgetDevices} inline label="Remove all approved devices" confirmText="Every approved device stops working with the clock until you approve it again. Continue?" />}
        </div>
        <ActionForm action={saveRule}>
          <div className="grid2" style={{ marginTop: '1.25rem' }}>
            <div className="field"><label>Round paid time to (minutes)</label>
              <select name="round" defaultValue={String(priv.round_minutes ?? 5)}>{[0, 1, 5, 10, 15].map((m) => <option key={m} value={m}>{m === 0 ? 'Exact minute' : m}</option>)}</select>
              <span className="hint">Clock-in rounds down, clock-out rounds up.</span></div>
            <div className="field"><label>Late clock-in grace (minutes)</label>
              <select name="grace" defaultValue={String(priv.grace_minutes ?? 5)}>{[0, 3, 5, 7, 10].map((m) => <option key={m} value={m}>{m === 0 ? 'Off' : m}</option>)}</select>
              <span className="hint">Clocking in up to this long after :00, :15, :30 or :45 counts from that time.</span></div>
          </div>
          <SubmitButton className="btn sm line">Save paid-time rules</SubmitButton>
        </ActionForm>
      </div>
    </>
  );
}
