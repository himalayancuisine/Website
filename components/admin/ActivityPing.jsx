'use client';
import { useEffect } from 'react';

// Real use of the dashboard (a click, a key, a scroll) tells the server "still here" at most every 5 minutes.
// Automatic refreshes do not, so a dashboard left alone for a day is signed out.
export default function ActivityPing() {
  useEffect(() => {
    let last = 0;
    const ping = () => {
      const now = Date.now();
      if (now - last < 5 * 60 * 1000) return;
      last = now;
      fetch('/admin/ping', { method: 'POST', credentials: 'same-origin', keepalive: true }).catch(() => {});
    };
    const evs = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
    evs.forEach((e) => window.addEventListener(e, ping, { passive: true }));
    return () => evs.forEach((e) => window.removeEventListener(e, ping));
  }, []);
  return null;
}
