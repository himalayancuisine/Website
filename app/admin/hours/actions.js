'use server';
import { revalidatePath, revalidateTag } from 'next/cache';
import { run } from '@/lib/action';
import { requireAdmin } from '@/lib/auth';
import { todayISO } from '@/lib/format';
import { validateSchedule, hoursLines, WEEK_ORDER } from '@/lib/schedule';
import { centralISO } from '@/lib/staff';

const done = () => { revalidateTag('settings'); revalidatePath('/', 'layout'); };
const must = (r) => { if (r.error) { console.error('[hours]', r.error.message); throw new Error(/column|schema/i.test(r.error.message) ? 'Run supabase/update_v12.sql in Supabase first.' : 'Could not save. Please try again.'); } return r; };

export async function saveSchedule(a, b) {
  return run(a, b, async (fd) => {
    const { sb } = await requireAdmin();
    let input;
    try { input = JSON.parse(String(fd.get('schedule') || '{}')); } catch { throw new Error('Could not read the hours.'); }
    if (Array.isArray(input?.special) && input.special.some((x) => !/^\d{4}-\d{2}-\d{2}$/.test(String(x?.date || '')))) throw new Error('Every special date needs a date.');
    const v = validateSchedule(input);
    if (v.error) throw new Error(v.error);
    const sch = v.schedule;
    const all = WEEK_ORDER.flatMap((d) => sch.week[d]);
    const legacy = {
      hours: hoursLines(sch).join('\n'),
      open_time: all.length ? all.map((x) => x.open).sort()[0] : '12:00',
      close_time: all.length ? all.map((x) => x.close).sort().at(-1) : '21:00',
      closed_days: [0, 1, 2, 3, 4, 5, 6].filter((d) => !sch.week[d].length).join(','),
      closed_dates: sch.special.filter((x) => x.closed).map((x) => x.date).join(', '),
    };
    must(await sb.from('settings').update({ schedule: sch, ...legacy }).eq('id', 1));
    done();
    return { ok: true, message: 'Saved.' };
  });
}

// id: minutes to pause, 'day' for the rest of today, or 'resume'.
export async function pauseOrders(a, b) {
  return run(a, b, async (fd) => {
    const { sb } = await requireAdmin();
    const v = String(fd.get('id') || '');
    let until = null;
    if (v === 'day') until = centralISO(todayISO(), '23:59');
    else if (/^\d{1,3}$/.test(v) && Number(v) > 0) until = new Date(Date.now() + Number(v) * 60e3).toISOString();
    else if (v !== 'resume') throw new Error('Pick how long.');
    must(await sb.from('settings').update({ orders_paused_until: until }).eq('id', 1));
    done();
    revalidatePath('/admin', 'layout');
    return { ok: true, message: until ? 'Online orders paused.' : 'Online orders resumed.' };
  });
}
