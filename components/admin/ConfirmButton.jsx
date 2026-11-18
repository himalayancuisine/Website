'use client';
import { useState, useTransition } from 'react';

// A button that asks "are you sure?", runs a server action and shows its message.
export default function ConfirmButton({ action, label, confirmText, className = 'btn sm line' }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState(null);
  function go() {
    if (!window.confirm(confirmText)) return;
    setMsg(null);
    start(async () => {
      try { const r = await action(null, new FormData()); setMsg(r?.error ? { type: 'error', text: r.error } : { type: 'ok', text: r?.message || 'Done.' }); }
      catch { setMsg({ type: 'error', text: 'Something went wrong. Please try again.' }); }
    });
  }
  return (
    <div style={{ marginBottom: '1rem' }}>
      <button type="button" className={className} disabled={pending} onClick={go}>{pending ? 'Working...' : label}</button>
      {msg && <div className={msg.type} role="status" style={{ marginTop: '.6rem' }}>{msg.text}</div>}
    </div>
  );
}
