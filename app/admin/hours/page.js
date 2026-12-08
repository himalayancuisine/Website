import ScheduleEditor from '@/components/admin/ScheduleEditor';
import { requireAdmin } from '@/lib/auth';
import { getSettings } from '@/lib/settings';
import { readSchedule } from '@/lib/schedule';
import { todayISO } from '@/lib/format';

export const metadata = { title: 'Hours' };

export default async function Hours() {
  await requireAdmin();
  const s = await getSettings();
  return (
    <>
      <div className="page-head"><div><h1>Hours</h1><p className="muted">Opening hours, breaks and holidays. The website, online orders and reservations all follow these.</p></div></div>
      <ScheduleEditor initial={readSchedule(s)} today={todayISO()} />
    </>
  );
}
