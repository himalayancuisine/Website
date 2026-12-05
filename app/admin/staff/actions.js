'use server';
import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { randomBytes } from 'crypto';
import { run } from '@/lib/action';
import { requireAdmin } from '@/lib/auth';
import { addDays, digits } from '@/lib/format';
import { validPin, pinHash, centralISO, periodOf, DEVICE_COOKIE } from '@/lib/staff';

// Staff, punches and timesheets (Dashboard > Staff). Every action returns { ok } or { error }.
const t = (fd, k, n = 200) => String(fd.get(k) ?? '').trim().slice(0, n);
const SETUP = 'Run supabase/update_v11.sql in Supabase first.';
const must = (r, msg) => { if (r.error) { console.error('[staff db]', r.error.message); throw new Error(/relation|does not exist|column/i.test(r.error.message) ? SETUP : msg || 'Could not save that. Please try again.'); } return r; };
const isId = (v) => /^[0-9a-f-]{36}$/i.test(String(v || ''));
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
const isTime = (v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || ''));
const done = () => { revalidatePath('/admin/staff'); revalidatePath('/admin', 'layout'); };

export async function saveStaff(a, b) {
  return run(a, b, async (fd) => {
    const { sb } = await requireAdmin();
    const id = t(fd, 'id');
    const name = t(fd, 'name', 60);
    const pin = digits(fd.get('pin'));
    if (!name) throw new Error('Enter the employee\'s name.');
    if (!id && !pin) throw new Error('Give the employee a PIN (4 to 6 digits).');
    if (pin && !validPin(pin)) throw new Error('The PIN must be 4 to 6 digits.');
    if (pin && /^(\d)\1+$/.test(pin)) throw new Error('Pick a PIN that is harder to guess than the same digit repeated.');
    const row = { name, ...(pin ? { pin_hash: pinHash(pin) } : {}) };
    const r = id ? await sb.from('staff').update(row).eq('id', id) : await sb.from('staff').insert(row);
    if (r.error?.code === '23505') throw new Error('Someone else already uses that PIN. Pick another one.');
    must(r);
    done();
    return { ok: true, message: id ? 'Saved.' : `${name} added. They can clock in with their PIN now.` };
  });
}

export async function toggleStaff(a, b) {
  return run(a, b, async (fd) => {
    const { sb } = await requireAdmin();
    const id = t(fd, 'id');
    if (!isId(id)) throw new Error('Not found.');
    const cur = must(await sb.from('staff').select('active').eq('id', id).maybeSingle());
    if (!cur.data) throw new Error('Not found.');
    const active = !cur.data.active;
    const r = await sb.from('staff').update({ active }).eq('id', id);
    if (r.error?.code === '23505') throw new Error('Someone working here now uses the same PIN. Give this person a new PIN first.');
    must(r);
    done();
    return { ok: true, message: active ? 'Switched on.' : 'Switched off. Their past hours are kept.' };
  });
}

// Add a shift, change one, or fill in a missing clock-out. A clock-out earlier than the clock-in means after midnight.
export async function savePunch(a, b) {
  return run(a, b, async (fd) => {
    const { sb } = await requireAdmin();
    const id = t(fd, 'id');
    const date = t(fd, 'date'), tin = t(fd, 'in'), tout = t(fd, 'out');
    if (!isDate(date)) throw new Error('Pick the date.');
    if (!isTime(tin)) throw new Error('Enter the clock-in time.');
    if (tout && !isTime(tout)) throw new Error('Enter the clock-out time, or leave it empty.');
    const clock_in = centralISO(date, tin);
    let clock_out = null;
    if (tout) {
      clock_out = centralISO(tout > tin ? date : addDays(date, 1), tout);
      const h = (Date.parse(clock_out) - Date.parse(clock_in)) / 3600e3;
      if (h <= 0 || h > 20) throw new Error('That shift is longer than 20 hours. Check the times.');
    }
    if (Date.parse(clock_in) > Date.now() + 5 * 60e3) throw new Error('The clock-in time is in the future.');
    const row = { clock_in, clock_out, edited: true };
    let r;
    if (id) {
      if (!isId(id)) throw new Error('Not found.');
      r = await sb.from('time_punches').update(row).eq('id', id);
    } else {
      const staff_id = t(fd, 'staff_id');
      if (!isId(staff_id)) throw new Error('Pick the employee.');
      r = await sb.from('time_punches').insert({ ...row, staff_id });
    }
    must(r);
    done();
    return { ok: true, message: clock_out ? 'Saved.' : 'Saved. The clock-out is still missing.' };
  });
}

export async function deletePunch(a, b) {
  return run(a, b, async (fd) => {
    const { sb } = await requireAdmin();
    const id = t(fd, 'id');
    if (!isId(id)) throw new Error('Not found.');
    must(await sb.from('time_punches').delete().eq('id', id), 'Could not delete.');
    done();
    return { ok: true, message: 'Deleted.' };
  });
}

// "Print timesheet" button: id = the pay period's first day. Prints on the tablet within seconds.
export async function printTimesheet(a, b) {
  return run(a, b, async (fd) => {
    const { sb } = await requireAdmin();
    const start = t(fd, 'id');
    if (!isDate(start)) throw new Error('Pick a pay period.');
    const p = periodOf(start);
    must(await sb.from('timesheet_prints').insert({ period_start: p.start, period_end: p.end, auto: false }));
    done();
    return { ok: true, message: 'Sent to the tablet. It prints within a few seconds if the app is open.' };
  });
}

// Clock screen lock and device approval.
export async function setClockLock(a, b) {
  return run(a, b, async (fd) => {
    const { sb } = await requireAdmin();
    const lock = fd.get('id') === 'on';
    must(await sb.from('private_settings').upsert({ id: 1, clock_lock: lock }));
    done();
    return { ok: true, message: lock ? 'Locked: only approved devices can clock in and out. Approve the tablet from the tablet itself.' : 'Unlocked: the clock screen works on any device.' };
  });
}

export async function approveDevice(a, b) {
  return run(a, b, async () => {
    const { sb } = await requireAdmin();
    const cur = must(await sb.from('private_settings').select('clock_device_key').eq('id', 1).maybeSingle());
    let key = String(cur.data?.clock_device_key || '');
    if (key.length < 24) {
      key = randomBytes(24).toString('base64url');
      must(await sb.from('private_settings').upsert({ id: 1, clock_device_key: key }));
    }
    (await cookies()).set(DEVICE_COOKIE, key, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: 60 * 60 * 24 * 400 });
    return { ok: true, message: 'This device is approved for the staff clock.' };
  });
}

export async function forgetDevices(a, b) {
  return run(a, b, async () => {
    const { sb } = await requireAdmin();
    must(await sb.from('private_settings').upsert({ id: 1, clock_device_key: randomBytes(24).toString('base64url') }));
    (await cookies()).delete(DEVICE_COOKIE);
    done();
    return { ok: true, message: 'All devices removed. Approve the tablet again from the tablet.' };
  });
}

export async function saveRule(a, b) {
  return run(a, b, async (fd) => {
    const { sb } = await requireAdmin();
    const round = Number(fd.get('round')), grace = Number(fd.get('grace'));
    if (![0, 1, 5, 10, 15].includes(round) || ![0, 3, 5, 7, 10].includes(grace)) throw new Error('Pick from the lists.');
    must(await sb.from('private_settings').upsert({ id: 1, round_minutes: round, grace_minutes: grace }));
    done();
    return { ok: true, message: 'Saved. Timesheets use the new rules.' };
  });
}
