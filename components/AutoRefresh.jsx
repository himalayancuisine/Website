'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

// Keeps a screen up to date. It pauses while the tab is hidden (and refreshes as soon as it is shown again),
// and with stopAfter (minutes) it stops on its own, so a forgotten tab does not load the server forever.
export default function AutoRefresh({ seconds = 30, stopAfter = 0 }) {
  const router = useRouter();
  useEffect(() => {
    const started = Date.now();
    const expired = () => stopAfter > 0 && Date.now() - started > stopAfter * 60000;
    const t = setInterval(() => { if (!document.hidden && !expired()) router.refresh(); }, seconds * 1000);
    const back = () => { if (!document.hidden && !expired()) router.refresh(); };
    document.addEventListener('visibilitychange', back);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', back); };
  }, [router, seconds, stopAfter]);
  return null;
}
