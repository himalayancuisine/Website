'use client';
import { useEffect, useState, useTransition } from 'react';
import { createPortal } from 'react-dom';

// A button that (optionally) asks "are you sure?", runs a server action and shows its message.
export default function ConfirmButton({ action, label, confirmText, id, className = 'btn sm line', inline = false }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState(null);
  // An inline button sits in a tight row, so its result shows as a short notice at the bottom of the screen
  // instead of beside the button, and goes away by itself.
  useEffect(() => {
    if (!inline || !msg) return;
    const timer = setTimeout(() => setMsg(null), msg.type === 'ok' ? 3500 : 8000);
    return () => clearTimeout(timer);
  }, [inline, msg]);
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
      {msg && !inline && <div className={msg.type} role="status" style={{ marginTop: '.6rem' }}>{msg.text}</div>}
      {msg && inline && createPortal(
        <div className={`toast ${msg.type}`} role="status" onClick={() => setMsg(null)}>{msg.type === 'ok' ? '✓ ' : ''}{msg.text}</div>,
        document.body,
      )}
    </div>
  );
}
