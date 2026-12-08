'use server';
import { revalidatePath } from 'next/cache';
import { run } from '@/lib/action';
import { requireAdmin } from '@/lib/auth';
import { CUSTOMER_TAGS } from '@/lib/crm';

export async function saveCustomer(a, b) {
  return run(a, b, async (fd) => {
    const { sb } = await requireAdmin();
    const key = String(fd.get('key') || '');
    if (!/^\d{7,10}$/.test(key)) throw new Error('Not found.');
    const row = {
      phone_key: key,
      name: String(fd.get('name') || '').trim().slice(0, 80) || null,
      email: String(fd.get('email') || '').trim().slice(0, 120) || null,
      notes: String(fd.get('notes') || '').trim().slice(0, 1000) || null,
      tags: fd.getAll('tags').map(String).filter((x) => CUSTOMER_TAGS.includes(x)),
      updated_at: new Date().toISOString(),
    };
    const r = await sb.from('customers').upsert(row);
    if (r.error) { console.error('[customers]', r.error.message); throw new Error(/relation|column|schema/i.test(r.error.message) ? 'Run supabase/update_v12.sql in Supabase first.' : 'Could not save.'); }
    revalidatePath('/admin', 'layout');
    return { ok: true, message: 'Saved.' };
  });
}
