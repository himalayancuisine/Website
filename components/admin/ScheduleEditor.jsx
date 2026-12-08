'use client';
import { useState } from 'react';
import ActionForm, { SubmitButton } from '@/components/ActionForm';
import { saveSchedule } from '@/app/admin/hours/actions';
import { DAY_NAMES, WEEK_ORDER, hoursLines, readSchedule } from '@/lib/schedule';

const blank = () => ({ name: '', open: '11:00', close: '15:00' });

function Sessions({ list, onChange }) {
  const set = (i, k, v) => onChange(list.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  return (
    <div className="sch-sessions">
      {list.length === 0 && <span className="muted">Closed</span>}
      {list.map((x, i) => (
        <div className="sch-session" key={i}>
          <input aria-label="Name" placeholder="Lunch" value={x.name} maxLength={30} onChange={(e) => set(i, 'name', e.target.value)} />
          <input aria-label="Opens" type="time" value={x.open} onChange={(e) => set(i, 'open', e.target.value)} />
          <span>to</span>
          <input aria-label="Closes" type="time" value={x.close} onChange={(e) => set(i, 'close', e.target.value)} />
          <button type="button" className="sch-x" aria-label="Remove" onClick={() => onChange(list.filter((_, j) => j !== i))}>&times;</button>
        </div>
      ))}
      {list.length < 4 && <button type="button" className="btn sm line" onClick={() => {
        const prev = list[list.length - 1];
        onChange([...list, prev ? { name: '', open: prev.close, close: prev.close < '22:00' ? '22:00' : '23:00' } : blank()]);
      }}>+ Add time</button>}
    </div>
  );
}

export default function ScheduleEditor({ initial, today }) {
  const [sch, setSch] = useState(initial);
  const setDay = (d, list) => setSch((s) => ({ ...s, week: { ...s.week, [d]: list } }));
  const setSpecial = (i, v) => setSch((s) => ({ ...s, special: s.special.map((x, j) => (j === i ? { ...x, ...v } : x)) }));
  const preview = hoursLines(readSchedule({ schedule: sch }), today);

  return (
    <ActionForm action={saveSchedule}>
      <input type="hidden" name="schedule" value={JSON.stringify(sch)} />
      <div className="panel" style={{ marginBottom: '1.5rem' }}>
        <h2>Weekly hours</h2>
        <div className="sch-week">
          {WEEK_ORDER.map((d) => (
            <div className="sch-day" key={d}>
              <b>{DAY_NAMES[d]}</b>
              <Sessions list={sch.week[d] || []} onChange={(l) => setDay(d, l)} />
              <button type="button" className="btn sm line sch-copy" onClick={() => setSch((s) => ({ ...s, week: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((x) => [x, (s.week[x] || []).length || x === d ? s.week[d].map((y) => ({ ...y })) : []])) }))} disabled={!(sch.week[d] || []).length}>Copy to open days</button>
            </div>
          ))}
        </div>
      </div>

      <div className="panel" style={{ marginBottom: '1.5rem' }}>
        <h2>Online orders</h2>
        <div className="grid2">
          <div className="field"><label htmlFor="prep">First pickup after opening (minutes)</label>
            <input id="prep" type="number" min={0} max={120} value={sch.prep} onChange={(e) => setSch({ ...sch, prep: e.target.value })} /></div>
          <div className="field"><label htmlFor="last">Last pickup before closing (minutes)</label>
            <input id="last" type="number" min={0} max={120} value={sch.last} onChange={(e) => setSch({ ...sch, last: e.target.value })} /></div>
        </div>
      </div>

      <div className="panel" style={{ marginBottom: '1.5rem' }}>
        <h2>Holidays and special hours</h2>
        {sch.special.length === 0 && <p className="muted">None.</p>}
        {sch.special.map((x, i) => (
          <div className="sch-day" key={i}>
            <div className="sch-sp">
              <input type="date" aria-label="Date" value={x.date} min={today} onChange={(e) => setSpecial(i, { date: e.target.value })} />
              <input aria-label="Note" placeholder="Christmas" value={x.note || ''} maxLength={60} onChange={(e) => setSpecial(i, { note: e.target.value })} />
              <label className="check-row" style={{ margin: 0 }}><input type="checkbox" checked={!!x.closed} onChange={(e) => setSpecial(i, { closed: e.target.checked, sessions: e.target.checked ? [] : [blank()] })} /><span>Closed</span></label>
            </div>
            {!x.closed ? <Sessions list={x.sessions || []} onChange={(l) => setSpecial(i, { sessions: l })} /> : <span />}
            <button type="button" className="btn sm line" onClick={() => setSch((s) => ({ ...s, special: s.special.filter((_, j) => j !== i) }))}>Remove</button>
          </div>
        ))}
        <button type="button" className="btn sm line" style={{ marginTop: '.75rem' }} onClick={() => setSch((s) => ({ ...s, special: [...s.special, { date: today, closed: true, note: '', sessions: [] }] }))}>+ Add date</button>
      </div>

      <div className="panel" style={{ marginBottom: '1.5rem' }}>
        <h2>Shown on the website</h2>
        <p className="pre" style={{ margin: 0 }}>{preview.join('\n')}</p>
      </div>
      <SubmitButton className="btn">Save hours</SubmitButton>
    </ActionForm>
  );
}
