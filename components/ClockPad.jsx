'use client';
import { useEffect, useRef, useState, useTransition } from 'react';
import { punch } from '@/app/clock/actions';

// PIN pad with two big buttons. Clears itself a few seconds after each punch, ready for the next person.
export default function ClockPad() {
  const [pin, setPin] = useState('');
  const [msg, setMsg] = useState(null);
  const [now, setNow] = useState(null);
  const [pending, start] = useTransition();
  const timer = useRef(null);

  useEffect(() => {
    const tick = () => setNow(new Date());
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, []);

  function later() {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => { setMsg(null); setPin(''); }, 7000);
  }
  const press = (d) => { setMsg(null); setPin((p) => (p.length < 6 ? p + d : p)); };
  const back = () => setPin((p) => p.slice(0, -1));

  function go(dir) {
    if (pending) return;
    if (pin.length < 4) { setMsg({ type: 'error', text: 'Enter your 4 to 6 digit PIN first.' }); return; }
    const fd = new FormData();
    fd.set('pin', pin);
    fd.set('dir', dir);
    start(async () => {
      let r;
      try { r = await punch(null, fd); } catch { r = { error: 'Could not reach the clock. Check the internet and try again.' }; }
      setMsg(r?.error ? { type: 'error', text: r.error } : { type: 'ok', text: r?.message || 'Saved.' });
      setPin('');
      later();
    });
  }

  useEffect(() => {
    const onKey = (e) => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') back();
      else if (e.key === 'Escape') setPin('');
    };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); clearTimeout(timer.current); };
  }, []);

  const tz = { timeZone: 'America/Chicago' };
  return (
    <div className="clock-card">
      <div className="clock-now" aria-live="off">
        <b>{now ? now.toLocaleTimeString('en-US', { ...tz, hour: 'numeric', minute: '2-digit' }) : ' '}</b>
        <span>{now ? now.toLocaleDateString('en-US', { ...tz, weekday: 'long', month: 'long', day: 'numeric' }) : ' '}</span>
      </div>
      <h1>Staff clock</h1>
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
      <div className="clock-msg" role="status">{msg && <div className={msg.type}>{msg.text}</div>}</div>
    </div>
  );
}
