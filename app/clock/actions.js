'use server';
import { run } from '@/lib/action';
import { createAdminClient } from '@/lib/supabase/admin';
import { allow, requester } from '@/lib/limit';
import { digits, todayISO } from '@/lib/format';
import { validPin, pinHash, clockTime, clockDeviceOk, periodOf, range, hoursOf, hm, STALE_HOURS, getRule, paid } from '@/lib/staff';

// The staff clock screen (/clock): PIN + "Clock in" or "Clock out". The time comes from the server, not the device.
export async function punch(a, b) {
  return run(a, b, async (fd) => {
    const db = createAdminClient();
    if (!(await clockDeviceOk(db))) throw new Error('This screen is not approved for clocking in. A manager can approve it in Dashboard > Staff.');
    const r = await requester();
    if (!(await allow('clock', [['dev', r.dev, 30], ['ip', r.ip, 60]], 900))) throw new Error('Too many tries. Please wait 15 minutes, or ask your manager.');
    const pin = digits(fd.get('pin'));
    const dir = fd.get('dir') === 'out' ? 'out' : 'in';
    if (!validPin(pin)) throw new Error('Enter your 4 to 6 digit PIN.');

    const who = await db.from('staff').select('id, name').eq('pin_hash', pinHash(pin)).eq('active', true).maybeSingle();
    if (who.error) throw new Error('The clock is not set up yet. Ask your manager.');
    if (!who.data) throw new Error('That PIN is not right. Please try again.');
    const { id, name } = who.data;
    const first = name.split(' ')[0];

    // The shift they are on now (a clock-in older than 16 hours is a forgotten clock-out, not today's shift).
    const open = await db.from('time_punches').select('id, clock_in').eq('staff_id', id).is('clock_out', null)
      .gte('clock_in', new Date(Date.now() - STALE_HOURS * 3600e3).toISOString()).order('clock_in', { ascending: false }).limit(1);
    if (open.error) throw new Error('Could not reach the clock. Please try again.');
    const cur = open.data?.[0];
    const now = new Date().toISOString();

    if (dir === 'in') {
      if (cur) throw new Error(`${first}, you are already clocked in since ${clockTime(cur.clock_in)}.`);
      const ins = await db.from('time_punches').insert({ staff_id: id, clock_in: now });
      if (ins.error) throw new Error('Could not save. Please try again.');
      return { ok: true, message: `Hi ${first}! You clocked in at ${clockTime(now)}.` };
    }

    if (!cur) throw new Error(`${first}, you are not clocked in. Clock in first, or ask your manager to add the time you started.`);
    const upd = await db.from('time_punches').update({ clock_out: now }).eq('id', cur.id).is('clock_out', null);
    if (upd.error) throw new Error('Could not save. Please try again.');
    // Hours so far this pay period, to show on screen.
    const { from, to } = range(periodOf(todayISO()));
    const mine = await db.from('time_punches').select('clock_in, clock_out').eq('staff_id', id).gte('clock_in', from).lt('clock_in', to).limit(500);
    const rule = await getRule(db);
    const total = (mine.data || []).reduce((n, p) => n + hoursOf(paid(p, rule)), 0);
    const today = hoursOf(paid({ clock_in: cur.clock_in, clock_out: now }, rule));
    return { ok: true, message: `Bye ${first}! You clocked out at ${clockTime(now)}. Today: ${hm(today)} hours. This pay period: ${hm(total)} hours.` };
  });
}
