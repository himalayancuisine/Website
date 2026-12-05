import ClockPad from '@/components/ClockPad';
import { createAdminClient } from '@/lib/supabase/admin';
import { clockDeviceOk } from '@/lib/staff';

export const metadata = { title: 'Staff clock', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

// Staff clock in / out screen, meant for the restaurant tablet ("Staff clock" button in the app).
export default async function ClockPage() {
  let ok = true;
  try { ok = await clockDeviceOk(createAdminClient()); } catch {}
  return (
    <div className="clock-page">
      {ok ? <ClockPad /> : (
        <div className="clock-card"><h1>Staff clock</h1><p>This screen is not approved for clocking in.</p><p className="muted">A manager can approve it in Dashboard &gt; Staff &gt; Clock screen.</p></div>
      )}
    </div>
  );
}
