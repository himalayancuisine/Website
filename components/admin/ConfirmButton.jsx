'use client';
import { useState, useTransition } from 'react';

// A button that (optionally) asks "are you sure?", runs a server action and shows its message.
export default function ConfirmButton({ action, label, confirmText, id, className = 'btn sm line', inline = false }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState(null);
  function go() {
    if (confirmText && !window.confirm(confirmText)) return;
    setMsg(null);
    start(async () => {
      try { const fd = new FormData(); if (id) fd.set('id', id); const r = await action(null, fd); setMsg(r?.error ? { type: 'error', text: r.error } : { type: 'ok', text: r?.message || 'Done.' }); }
      catch { setMsg({ type: 'error', text: 'Something went wrong. Please try again.' }); }
    });
  }
  return (
    <div style={inline ? { display: 'inline-block' } : { marginBottom: '1rem' }}>
      <button type="button" className={className} disabled={pending} onClick={go}>{pending ? 'Working...' : label}</button>
      {msg && <div className={msg.type} role="status" style={{ marginTop: '.6rem', ...(inline ? { position: 'absolute', zIndex: 5, maxWidth: 320 } : {}) }}>{msg.text}</div>}
    </div>
  );
}
