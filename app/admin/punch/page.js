import PunchPad from '@/components/admin/PunchPad';
import { requireAdmin } from '@/lib/auth';

export const metadata = { title: 'Punch' };

export default async function Punch() {
  await requireAdmin();
  return <PunchPad />;
}
