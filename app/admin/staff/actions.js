'use server';
import { revalidatePath } from 'next/cache';
import { run } from '@/lib/action';
import { requireAdmin } from '@/lib/auth';
import { digits } from '@/lib/format';
import { validPin, pinHash, periodOf } from '@/lib/staff';

const t = (fd, k, n = 200) => String(fd.get(k) ?? '').trim().slice(0, n);
const SETUP = 'Run supabase/update_v11.sql in Supabase first.';
const must = (r, msg) => { if (r.error) { console.error('[staff db]', r.error.message); throw new Error(/relation|does not exist|column/i.test(r.error.message) ? SETUP : msg || 'Could not save that. Please try again.'); } return r; };
const isId = (v) => /^[0-9a-f-]{36}$/i.test(String(v || ''));
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
const done = () => { revalidatePath('/admin/staff'); revalidatePath('/admin', 'layout'); };

export async function saveStaff(a, b) {
  return run(a, b, async (fd) => {
    const { sb } = await requireAdmin();
    const id = t(fd, 'id');
    const name = t(fd, 'name', 60);
    const pin = digits(fd.get('pin'));
    if (!name) throw new Error('Enter the employee\'s name.');
    if (!id && !pin) throw new Error('Give the employee a PIN (4 to 8 digits).');
    if (pin && !validPin(pin)) throw new Error('The PIN must be 4 to 8 digits.');
    const row = { name, ...(pin ? { pin_hash: pinHash(pin) } : {}) };
    const r = id ? await sb.from('staff').update(row).eq('id', id) : await sb.from('staff').insert(row);
    if (r.error?.code === '23505') throw new Error('Someone else already uses that PIN. Pick another one.');
    must(r);
    done();
    return { ok: true, message: id ? 'Saved.' : `${name} added.` };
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
    return { ok: true, message: active ? 'Switched on.' : 'Switched off.' };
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

export async function printTimesheet(a, b) {
  return run(a, b, async (fd) => {
    const { sb } = await requireAdmin();
    const start = t(fd, 'id');
    if (!isDate(start)) throw new Error('Pick a pay period.');
    const p = periodOf(start);
    must(await sb.from('timesheet_prints').insert({ period_start: p.start, period_end: p.end, auto: false }));
    done();
    return { ok: true, message: 'Sent to the printer.' };
  });
}

export async function saveRule(a, b) {
  return run(a, b, async (fd) => {
    const { sb } = await requireAdmin();
    const round = Number(fd.get('round')), grace = Number(fd.get('grace'));
    if (![0, 1, 5, 10, 15].includes(round) || ![0, 3, 5, 7, 10].includes(grace)) throw new Error('Pick from the lists.');
    must(await sb.from('private_settings').upsert({ id: 1, round_minutes: round, grace_minutes: grace }));
    done();
    return { ok: true, message: 'Saved.' };
  });
}
