'use client';
import { useEffect, useRef, useState, useTransition } from 'react';
import { punch, myHours, addClockOut, addShift } from '@/app/admin/punch/actions';

const TZ = { timeZone: 'America/Chicago' };
const dayLabel = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });

export default function PunchPad() {
  const [pin, setPin] = useState('');
  const [msg, setMsg] = useState(null);
  const [me, setMe] = useState(null);
  const [now, setNow] = useState(null);
  const [pending, start] = useTransition();
  const timer = useRef(null);
  const meRef = useRef(null);
  meRef.current = me;

  useEffect(() => { const tick = () => setNow(new Date()); tick(); const t = setInterval(tick, 1000); return () => clearInterval(t); }, []);

  function reset() { setMe(null); setPin(''); setMsg(null); }
  function idle(ms) { clearTimeout(timer.current); timer.current = setTimeout(reset, ms); }
  useEffect(() => () => clearTimeout(timer.current), []);

  const press = (d) => { if (meRef.current) return; setMsg(null); setPin((p) => (p.length < 8 ? p + d : p)); };
  const back = () => { if (!meRef.current) setPin((p) => p.slice(0, -1)); };

  useEffect(() => {
    const onKey = (e) => {
      if (e.target.closest?.('input, select, textarea')) return;
      if (/^\d$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') back(); else if (e.key === 'Escape') setPin('');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  function call(action, fields, after) {
    if (pending) return;
    const fd = new FormData();
    fd.set('pin', pin);
    Object.entries(fields || {}).forEach(([k, v]) => fd.set(k, v));
    start(async () => {
      let r;
      try { r = await action(null, fd); } catch { r = { error: 'Could not reach the clock. Check the internet and try again.' }; }
      after(r);
    });
  }

  function go(dir) {
    if (pin.length < 4) { setMsg({ type: 'error', text: 'Enter your PIN first.' }); return; }
    call(punch, { dir }, (r) => { setMsg(r?.error ? { type: 'error', text: r.error } : { type: 'ok', text: r?.message || 'Saved.' }); setPin(''); idle(7000); });
  }
  function open() {
    if (pin.length < 4) { setMsg({ type: 'error', text: 'Enter your PIN first.' }); return; }
    call(myHours, {}, (r) => {
      if (r?.error) { setMsg({ type: 'error', text: r.error }); setPin(''); idle(7000); return; }
      setMe(r.me); setMsg(null); idle(180000);
    });
  }
  function save(action, fields, form) {
    idle(180000);
    call(action, fields, (r) => {
      if (r?.error) { setMsg({ type: 'error', text: r.error }); return; }
      if (r.me) setMe(r.me);
      setMsg({ type: 'ok', text: r.message || 'Saved.' });
      form?.reset();
    });
  }

  if (me) {
    return (
      <div className="punch-me" onPointerDown={() => idle(180000)}>
        <div className="period-nav"><h1 style={{ margin: 0 }}>{me.name}</h1><button type="button" className="btn" onClick={reset}>Done</button></div>
        {msg && <div className={msg.type} role="status">{msg.text}</div>}
        {me.periods.map((p) => (
          <div className="panel" key={p.start} style={{ marginBottom: '1rem' }}>
            <div className="period-nav"><h2>{p.label}</h2><b>{p.total} h</b></div>
            {p.shifts.length === 0 ? <p className="muted">No shifts.</p> : p.shifts.map((s) => (
              <div className="miss-row" key={s.id}>
                <span style={{ flex: '1 1 14rem' }}><b>{dayLabel(s.day)}</b> &nbsp;{s.in} &ndash; {s.out || (s.working ? 'working now' : <span className="status cancelled">no clock-out</span>)}</span>
                {s.missing ? (
                  <form className="row" style={{ gap: '.5rem' }} onSubmit={(e) => { e.preventDefault(); save(addClockOut, { id: s.id, out: e.currentTarget.out.value }, e.currentTarget); }}>
                    <label className="muted" htmlFor={`o-${s.id}`}>Left at</label>
                    <input id={`o-${s.id}`} type="time" name="out" required />
                    <button className="btn sm" disabled={pending}>Save</button>
                  </form>
                ) : <span className="muted">{s.hours && `${s.hours} h`}</span>}
              </div>
            ))}
          </div>
        ))}
        <div className="panel">
          <h2>Add missing shift</h2>
          <form onSubmit={(e) => { e.preventDefault(); const f = e.currentTarget; save(addShift, { date: f.date.value, in: f.in.value, out: f.out.value }, f); }}>
            <div className="grid2">
              <div className="field"><label>Day</label><input type="date" name="date" required min={me.earliest} max={me.today} defaultValue={me.today} /></div>
              <div className="field"><label>Started</label><input type="time" name="in" required /></div>
              <div className="field"><label>Left</label><input type="time" name="out" required /></div>
            </div>
            <button className="btn sm" disabled={pending}>{pending ? 'Saving...' : 'Add shift'}</button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="clock-card punch-card">
      <div className="clock-now" aria-live="off">
        <b>{now ? now.toLocaleTimeString('en-US', { ...TZ, hour: 'numeric', minute: '2-digit' }) : ' '}</b>
        <span>{now ? now.toLocaleDateString('en-US', { ...TZ, weekday: 'long', month: 'long', day: 'numeric' }) : ' '}</span>
      </div>
      <h1>Punch</h1>
      <div className="clock-dots" aria-label={`${pin.length} digits entered`}>
        {Array.from({ length: Math.max(4, pin.length) }, (_, i) => <i key={i} className={i < pin.length ? 'on' : ''} />)}
      </div>
      <div className="clock-keys">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => <button key={d} type="button" onClick={() => press(d)}>{d}</button>)}
        <button type="button" className="soft" onClick={() => setPin('')}>Clear</button>
        <button type="button" onClick={() => press('0')}>0</button>
        <button type="button" className="soft" onClick={back} aria-label="Delete last digit">&larr;</button>
      </div>
      <div className="clock-go">
        <button type="button" className="btn in" disabled={pending} onClick={() => go('in')}>{pending ? 'Saving...' : 'Clock in'}</button>
        <button type="button" className="btn out" disabled={pending} onClick={() => go('out')}>{pending ? 'Saving...' : 'Clock out'}</button>
      </div>
      <button type="button" className="btn line punch-hours" disabled={pending} onClick={open}>My hours</button>
      <div className="clock-msg" role="status">{msg && <div className={msg.type}>{msg.text}</div>}</div>
    </div>
  );
}
