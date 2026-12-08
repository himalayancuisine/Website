'use server';
import { revalidatePath, revalidateTag } from 'next/cache';
import { run } from '@/lib/action';
import { requireAdmin } from '@/lib/auth';
import { sendEmail, esc, isEmail } from '@/lib/email';
import { getSettings } from '@/lib/settings';
import { PLATFORMS } from '@/lib/socials';
import { STATUSES, STATUS_LABEL, RES_STATUSES, BUFFET_GROUPS, buffetGroupFor, slugify, dateLong, timeLabel } from '@/lib/format';

// Every action returns { ok } or { error }. Nothing here throws to the page, so a typo or a
// database hiccup shows a message next to the form instead of crashing the site.
const done = () => { revalidateTag('settings'); revalidatePath('/', 'layout'); };
const t = (fd, k, n = 2000) => String(fd.get(k) ?? '').trim().slice(0, n);
const on = (fd, k) => fd.get(k) === 'on';
// Database errors are logged for the developer; the dashboard shows a plain message.
const must = (r, msg) => { if (r.error) { console.error('[admin db]', r.error.message); throw new Error(msg || 'Could not save that. Please try again.'); } return r; };

// "Chicken | 14.99" per line -> [{label, price}]
function parseOptions(text) {
  return String(text || '').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
    const [label, price] = l.split('|').map((x) => x.trim());
    const p = Number(String(price).replace('$', ''));
    if (!label || !(p >= 0)) throw new Error(`Option "${l}" should look like: Chicken | 14.99`);
    return { label, price: p };
  });
}

export async function setStatus(a, b) {
  return run(a, b, async (fd) => {
    const { sb, user } = await requireAdmin();
    const status = t(fd, 'status');
    if (!STATUSES.includes(status)) throw new Error('Unknown status.');
    const prev = (await sb.from('orders').select('status').eq('id', t(fd, 'id')).maybeSingle()).data;
    must(await sb.from('orders').update({ status }).eq('id', t(fd, 'id')));
    if (prev && prev.status !== status) await sb.from('order_events').insert({ order_id: t(fd, 'id'), action: 'status', detail: `${STATUS_LABEL[prev.status]} → ${STATUS_LABEL[status]}`, by_email: user?.email || null });
    revalidatePath('/admin', 'layout');
    return { ok: true };
  });
}

export async function saveCategory(a, b) {
  return run(a, b, async (fd) => {
    const { sb } = await requireAdmin();
    const name = t(fd, 'name', 60);
    if (!name) throw new Error('Please enter a category name.');
    const row = { name, description: t(fd, 'description', 200) || null, sort_order: Number(fd.get('sort_order')) || 0 };
    const id = t(fd, 'id');
    if (id) must(await sb.from('menu_categories').update({ ...row, visible: on(fd, 'visible') }).eq('id', id));
    else {
      const r = await sb.from('menu_categories').insert({ ...row, slug: slugify(name), visible: true });
      if (r.error?.code === '23505') throw new Error('A category with that name already exists.');
      must(r);
    }
    done();
    return { ok: true, message: id ? 'Category saved.' : 'Category added.' };
  });
}

export async function deleteCategory(a, b) {
  return run(a, b, async (fd) => {
    const { sb } = await requireAdmin();
    must(await sb.from('menu_categories').delete().eq('id', t(fd, 'id')));
    done();
    return { ok: true };
  });
}

export async function saveItem(a, b) {
  return run(a, b, async (fd) => {
    const { sb } = await requireAdmin();
    const name = t(fd, 'name', 80);
    if (!name) throw new Error('Please enter the dish name.');
    if (!t(fd, 'category_id')) throw new Error('Please choose a category. Add a category first if the list is empty.');
    const options = parseOptions(fd.get('options'));
    const priceText = t(fd, 'price', 12);
    const price = priceText === '' ? NaN : Number(priceText);
    if (!options.length && !(price >= 0)) throw new Error('Add a price, or at least one option such as: Chicken | 14.99');
    const image = t(fd, 'image_url', 600);
    if (image && !/^https?:\/\//.test(image)) throw new Error('The photo link must start with https://');

    const row = {
      category_id: t(fd, 'category_id'), name, description: t(fd, 'description', 400) || null,
      price: options.length ? null : price, options, image_url: image || null,
      addons: parseOptions(fd.get('addons')),
      spice_levels: t(fd, 'spice_levels', 120).split(',').map((x) => x.trim()).filter(Boolean).slice(0, 8),
      tags: t(fd, 'tags', 200).split(',').map((x) => x.trim()).filter(Boolean).slice(0, 6),
      vegetarian: on(fd, 'vegetarian'), featured: on(fd, 'featured'), available: on(fd, 'available'),
      sort_order: Number(fd.get('sort_order')) || 0,
    };
    const id = t(fd, 'id');
    // Checkout suggestions: dishes that go well with this one (shown in "Complete your meal" when this dish is in the cart).
    const pairs = [...new Set(fd.getAll('pairs').map(String).filter((x) => /^[0-9a-f-]{36}$/i.test(x) && x !== id))].slice(0, 12);
    const withUp = { ...row, pairs, ...(fd.has('upsell_present') ? { upsell: on(fd, 'upsell') } : {}) };
    const save = (r) => (id ? sb.from('menu_items').update(r).eq('id', id) : sb.from('menu_items').insert(r));
    let res = await save(withUp);
    if (res.error?.code === '42703') res = await save(row); // the v7 update has not been run yet
    must(res);
    done();
    return { ok: true, message: id ? 'Dish saved.' : `${name} added to the menu.` };
  });
}

export async function deleteItem(a, b) {
  return run(a, b, async (fd) => {
    const { sb } = await requireAdmin();
    must(await sb.from('menu_items').delete().eq('id', t(fd, 'id')));
    done();
    return { ok: true };
  });
}

export async function toggleAvailable(a, b) {
  return run(a, b, async (fd) => {
    const { sb } = await requireAdmin();
    must(await sb.from('menu_items').update({ available: t(fd, 'available') !== 'true' }).eq('id', t(fd, 'id')));
    done();
    return { ok: true };
  });
}

export async function saveSettings(a, b) {
  return run(a, b, async (fd) => {
    const { sb } = await requireAdmin();
    const pct = Number(fd.get('tax_percent'));
    const url = (k) => { const v = t(fd, k, 600); if (v && !/^https?:\/\//.test(v)) throw new Error('Links must start with https://'); return v; };
    const row = {
      business_name: t(fd, 'business_name', 100) || 'Himalayan Nepalese & Indian Cuisine',
      phone: t(fd, 'phone', 30), email: t(fd, 'email', 120), address: t(fd, 'address', 200),
      story: t(fd, 'story', 1500), philosophy: t(fd, 'philosophy', 800), about_image_url: url('about_image_url') || null, hero_image_url: url('hero_image_url') || null,
      hero_title: t(fd, 'hero_title', 80) || 'Himalayan flavors, made from scratch.', hero_subtitle: t(fd, 'hero_subtitle', 120),
      hero_video_url: url('hero_video_url') || null,
      instagram_url: url('instagram_url'), facebook_url: url('facebook_url'), google_review_url: url('google_review_url'), doordash_url: url('doordash_url'),
      announcement: t(fd, 'announcement', 160), tax_rate: Number.isNaN(pct) ? 0.0825 : pct / 100,
      accepting_orders: on(fd, 'accepting_orders'), reservations_enabled: on(fd, 'reservations_enabled'), catering_enabled: on(fd, 'catering_enabled'),
    };
    // 3D food on the home page. Older databases without the v6 column simply skip it.
    const alerts = t(fd, 'alerts', 400).split(/[\s,;]+/).filter(Boolean);
    for (const v of alerts) if (!/^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(v)) throw new Error(`"${v}" is not a valid email address.`);
    if (alerts.length > 5) throw new Error('You can add up to 5 alert email addresses.');
    let foods = [];
    try { foods = JSON.parse(String(fd.get('hero3d_items') || '[]')); } catch { throw new Error('Could not read the food images. Please try again.'); }
    foods = (Array.isArray(foods) ? foods : []).filter((u) => /^https?:\/\//.test(String(u))).slice(0, 12).map(String);
    const hero3d = {
      enabled: on(fd, 'hero3d_enabled'), items: foods,
      bg: ['auto', 'video', 'photo', 'plain'].includes(t(fd, 'hero_bg')) ? t(fd, 'hero_bg') : 'auto',
      shape: t(fd, 'hero3d_shape') === 'round' ? 'round' : 'cutout',
      layer: on(fd, 'hero3d_layer'), layer_url: url('hero3d_layer_url') || null,
    };
    // Alert addresses are private (only admins can read them). Before update_v8.sql they stay in the old place.
    const priv = await sb.from('private_settings').upsert({ id: 1, alert_emails: alerts.join(', ') });
    if (priv.error) hero3d.alerts = alerts.join(', ');
    else {
      const { data: cur } = await sb.from('settings').select('hero3d').eq('id', 1).maybeSingle();
      if (cur?.hero3d?.alerts !== undefined) hero3d.alerts = undefined; // removed from the public settings
    }
    let r = await sb.from('settings').update({ ...row, hero3d }).eq('id', 1);
    if (r.error?.code === '42703') r = await sb.from('settings').update(row).eq('id', 1);
    must(r);
    done();
    return { ok: true, message: 'Settings saved. The website is updated.' };
  });
}

export async function saveReview(a, b) {
  return run(a, b, async (fd) => {
    const { sb } = await requireAdmin();
    const author = t(fd, 'author', 60), body = t(fd, 'body', 700), rating = parseInt(fd.get('rating'), 10);
    if (!author || body.length < 5) throw new Error('Please add the customer name and what they said.');
    must(await sb.from('reviews').insert({ author, body, rating: rating >= 1 && rating <= 5 ? rating : 5, source: t(fd, 'source', 20) || 'website', published: true }));
    done();
    return { ok: true, message: 'Review added to the website.' };
  });
}
export async function toggleReview(a, b) {
  return run(a, b, async (fd) => { const { sb } = await requireAdmin(); must(await sb.from('reviews').update({ published: t(fd, 'published') !== 'true' }).eq('id', t(fd, 'id'))); done(); return { ok: true }; });
}
export async function deleteReview(a, b) {
  return run(a, b, async (fd) => { const { sb } = await requireAdmin(); must(await sb.from('reviews').delete().eq('id', t(fd, 'id'))); done(); return { ok: true }; });
}

export async function saveGalleryItem(a, b) {
  return run(a, b, async (fd) => {
    const { sb } = await requireAdmin();
    const url = t(fd, 'url', 600);
    if (!/^https?:\/\//.test(url)) throw new Error('Please upload a photo or video first.');
    const cat = ['food', 'restaurant', 'events'].includes(t(fd, 'category')) ? t(fd, 'category') : 'food';
    const row = { url, media_type: t(fd, 'media_type') === 'video' ? 'video' : 'image', category: cat, caption: t(fd, 'caption', 120) || null };
    let r = await sb.from('gallery_items').insert({ ...row, show_on_home: on(fd, 'show_on_home') });
    if (r.error?.code === '42703') r = await sb.from('gallery_items').insert(row); // gallery update not applied yet
    must(r);
    done();
    return { ok: true, message: 'Added to the gallery.' };
  });
}
export async function toggleGallery(a, b) {
  return run(a, b, async (fd) => { const { sb } = await requireAdmin(); must(await sb.from('gallery_items').update({ visible: t(fd, 'visible') !== 'true' }).eq('id', t(fd, 'id'))); done(); return { ok: true }; });
}
export async function toggleGalleryHome(a, b) {
  return run(a, b, async (fd) => { const { sb } = await requireAdmin(); must(await sb.from('gallery_items').update({ show_on_home: t(fd, 'home') !== 'true' }).eq('id', t(fd, 'id')), 'Run the gallery update in supabase/schema.sql first.'); done(); return { ok: true }; });
}
export async function deleteGalleryItem(a, b) {
  return run(a, b, async (fd) => { const { sb } = await requireAdmin(); must(await sb.from('gallery_items').delete().eq('id', t(fd, 'id'))); done(); return { ok: true }; });
}

export async function savePost(a, b) {
  return run(a, b, async (fd) => {
    const { sb } = await requireAdmin();
    const title = t(fd, 'title', 120), body = t(fd, 'body', 20000);
    if (!title) throw new Error('Please enter a title.');
    if (!body) throw new Error('Please write the article text.');
    const published = on(fd, 'published'), id = t(fd, 'id');
    const cover = t(fd, 'cover_url', 600);
    if (cover && !/^https:\/\//i.test(cover)) throw new Error('The cover photo link must start with https://');
    const row = { title, excerpt: t(fd, 'excerpt', 300) || null, body, cover_url: cover || null, published };
    if (published) row.published_at = t(fd, 'published_at') || new Date().toISOString();
    // Fields added in the v5 database update. Older databases simply skip them.
    const extra = { show_on_home: on(fd, 'show_on_home'), seo_title: t(fd, 'seo_title', 70) || null, seo_description: t(fd, 'seo_description', 170) || null, cover_alt: t(fd, 'cover_alt', 160) || null, updated_at: new Date().toISOString() };
    const slugFor = async () => {
      const slug = slugify(title) || 'post';
      const { data: clash } = await sb.from('posts').select('id').eq('slug', slug).maybeSingle();
      return clash ? `${slug}-${Date.now().toString(36).slice(-4)}` : slug;
    };
    const slug = id ? null : await slugFor();
    const write = (r) => (id ? sb.from('posts').update(r).eq('id', id) : sb.from('posts').insert({ ...r, slug }));
    let r = await write({ ...row, ...extra });
    if (r.error?.code === '42703') r = await write(row);
    must(r);
    done();
    return { ok: true, message: published ? 'Published.' : 'Saved as a draft.' };
  });
}
export async function deletePost(a, b) {
  return run(a, b, async (fd) => { const { sb } = await requireAdmin(); must(await sb.from('posts').delete().eq('id', t(fd, 'id'))); done(); return { ok: true }; });
}

export async function setReservationStatus(a, b) {
  return run(a, b, async (fd) => {
    const { sb } = await requireAdmin();
    const status = t(fd, 'status');
    if (!RES_STATUSES.includes(status)) throw new Error('Unknown status.');
    // Confirming a reservation sends it to the tablet printer (printed_at empty = waiting to print).
    const prev = (await sb.from('reservations').select('status').eq('id', t(fd, 'id')).maybeSingle()).data?.status;
    const fresh = status === 'confirmed' && (prev === 'pending' || prev === 'cancelled');
    const upd = (extra) => sb.from('reservations').update({ status, ...extra }).eq('id', t(fd, 'id')).select('*').single();
    let { data: r, error } = await upd(fresh ? { printed_at: null } : {});
    if (error?.code === '42703') ({ data: r, error } = await upd({})); // update_v9.sql not run yet
    must({ error });
    if (r.email && ((status === 'confirmed' && prev === 'pending') || (status === 'declined' && prev === 'pending'))) {
      const s = await getSettings();
      const when = `${dateLong(r.res_date)} at ${timeLabel(String(r.res_time).slice(0, 5))}`;
      await sendEmail({
        to: r.email,
        subject: status === 'confirmed' ? `Your reservation is confirmed (#${r.ref})` : `About your reservation request (#${r.ref})`,
        html: status === 'confirmed'
          ? `<p>Hi ${esc(r.name)},</p><p>Your table for ${r.party_size} on <b>${esc(when)}</b> is confirmed. We look forward to seeing you.</p><p>${esc(s.business_name)}<br>${esc(s.phone)}</p>`
          : `<p>Hi ${esc(r.name)},</p><p>Sorry, we cannot take your request for ${esc(when)}. Please call ${esc(s.phone)} and we will find another time.</p>`,
      });
    }
    revalidatePath('/admin', 'layout');
    return { ok: true };
  });
}
export async function setMessageHandled(a, b) {
  return run(a, b, async (fd) => { const { sb } = await requireAdmin(); must(await sb.from('messages').update({ handled: t(fd, 'handled') !== 'true' }).eq('id', t(fd, 'id'))); revalidatePath('/admin', 'layout'); return { ok: true }; });
}
export async function setFeedbackResolved(a, b) {
  return run(a, b, async (fd) => { const { sb } = await requireAdmin(); must(await sb.from('feedback').update({ resolved: t(fd, 'resolved') !== 'true' }).eq('id', t(fd, 'id'))); revalidatePath('/admin', 'layout'); return { ok: true }; });
}

// ---------- menu ordering and duplicating ----------
async function reorder(sb, table, scope, id, dir) {
  let q = sb.from(table).select('id').order('sort_order').order('name');
  if (scope) q = q.eq(scope[0], scope[1]);
  const { data, error } = await q;
  if (error) { console.error('[admin db]', error.message); throw new Error('Could not reorder. Please try again.'); }
  const ids = data.map((r) => r.id);
  const i = ids.indexOf(id), j = i + (dir === 'up' ? -1 : 1);
  if (i < 0 || j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  await Promise.all(ids.map((x, k) => sb.from(table).update({ sort_order: (k + 1) * 10 }).eq('id', x)));
}

export async function moveCategory(a, b) {
  return run(a, b, async (fd) => { const { sb } = await requireAdmin(); await reorder(sb, 'menu_categories', null, t(fd, 'id'), t(fd, 'dir')); done(); return { ok: true }; });
}
export async function moveItem(a, b) {
  return run(a, b, async (fd) => {
    const { sb } = await requireAdmin();
    const { data: it } = await sb.from('menu_items').select('category_id').eq('id', t(fd, 'id')).single();
    if (it) await reorder(sb, 'menu_items', ['category_id', it.category_id], t(fd, 'id'), t(fd, 'dir'));
    done();
    return { ok: true };
  });
}
export async function duplicateItem(a, b) {
  return run(a, b, async (fd) => {
    const { sb } = await requireAdmin();
    const { data: it, error } = await sb.from('menu_items').select('*').eq('id', t(fd, 'id')).single();
    if (error || !it) throw new Error('Dish not found.');
    const { id, created_at, ...rest } = it;
    must(await sb.from('menu_items').insert({ ...rest, name: `${it.name} (copy)`, available: false, featured: false, sort_order: (it.sort_order || 0) + 1 }));
    done();
    return { ok: true };
  });
}

// ---------- promo codes ----------
export async function savePromo(a, b) {
  return run(a, b, async (fd) => {
    const { sb } = await requireAdmin();
    const code = t(fd, 'code', 24).toUpperCase().replace(/\s+/g, '');
    if (!/^[A-Z0-9_-]{3,24}$/.test(code)) throw new Error('Codes use 3 to 24 letters, numbers, dashes or underscores, for example WELCOME10.');
    const kind = t(fd, 'kind') === 'amount' ? 'amount' : 'percent';
    const value = Number(fd.get('value'));
    if (!(value > 0)) throw new Error('Enter how much the code takes off.');
    if (kind === 'percent' && value > 100) throw new Error('A percentage cannot be more than 100.');
    const whole = (k, label) => { const v = t(fd, k, 8); if (v === '') return null; const n = Math.floor(Number(v)); if (!(n > 0)) throw new Error(`${label} must be a whole number above zero, or empty for no limit.`); return n; };
    const starts_on = t(fd, 'starts_on', 10) || null, expires_on = t(fd, 'expires_on', 10) || null;
    if (starts_on && expires_on && expires_on < starts_on) throw new Error('The expiry date is before the start date.');
    const row = {
      code, description: t(fd, 'description', 120) || null, kind, value, min_subtotal: Math.max(0, Number(fd.get('min_subtotal')) || 0),
      max_uses: whole('max_uses', 'Total uses'), per_phone: whole('per_phone', 'Uses per customer'), starts_on, expires_on, active: on(fd, 'active'),
    };
    const id = t(fd, 'id');
    const r = id ? await sb.from('promo_codes').update(row).eq('id', id) : await sb.from('promo_codes').insert(row);
    if (r.error?.code === '23505') throw new Error('That code already exists. Edit the existing one instead.');
    must(r);
    revalidatePath('/admin', 'layout');
    return { ok: true, message: id ? 'Promo code saved.' : `${code} created.` };
  });
}
export async function togglePromo(a, b) {
  return run(a, b, async (fd) => { const { sb } = await requireAdmin(); must(await sb.from('promo_codes').update({ active: t(fd, 'active') !== 'true' }).eq('id', t(fd, 'id'))); revalidatePath('/admin', 'layout'); return { ok: true }; });
}
export async function deletePromo(a, b) {
  return run(a, b, async (fd) => { const { sb } = await requireAdmin(); must(await sb.from('promo_codes').delete().eq('id', t(fd, 'id'))); revalidatePath('/admin', 'layout'); return { ok: true }; });
}

// ---------- reservations: admin can add, reschedule and edit ----------
export async function saveReservation(a, b) {
  return run(a, b, async (fd) => {
    const { sb } = await requireAdmin();
    const name = t(fd, 'name', 80), phone = t(fd, 'phone', 30), email = t(fd, 'email', 120);
    const size = parseInt(fd.get('party_size'), 10), date = t(fd, 'res_date', 10), time = t(fd, 'res_time', 5);
    if (!name) throw new Error('Please enter the guest name.');
    if (!phone) throw new Error('Please enter a phone number.');
    if (!(size >= 1 && size <= 500)) throw new Error('Guests must be between 1 and 500.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Please choose a date.');
    if (!/^\d{2}:\d{2}$/.test(time)) throw new Error('Please choose a time.');
    if (email && !isEmail(email)) throw new Error('That email address does not look right.');
    const status = RES_STATUSES.includes(t(fd, 'status')) ? t(fd, 'status') : 'confirmed';
    const row = { kind: t(fd, 'kind') === 'event' ? 'event' : 'table', name, phone, email: email || null, party_size: size, res_date: date, res_time: time, event_type: t(fd, 'event_type', 40) || null, notes: t(fd, 'notes', 500) || null, status };
    const id = t(fd, 'id');
    const save = (x) => (id ? sb.from('reservations').update(x).eq('id', id).select('*').single() : sb.from('reservations').insert(x).select('*').single());
    // A confirmed booking (new or changed) prints on the tablet.
    let { data: r, error } = await save(status === 'confirmed' ? { ...row, printed_at: null } : row);
    if (error?.code === '42703') ({ data: r, error } = await save(row));
    if (error) { console.error('[admin db]', error.message); throw new Error('Could not save the reservation. Please try again.'); }
    if (on(fd, 'notify') && email) {
      const s = await getSettings();
      const when = `${dateLong(date)} at ${timeLabel(time)}`;
      await sendEmail({
        to: email, subject: `Your reservation (#${r.ref})`,
        html: `<p>Hi ${esc(name)},</p><p>Your reservation for ${size} ${size === 1 ? 'guest' : 'guests'} is <b>${esc(status)}</b> for <b>${esc(when)}</b>.</p><p>${esc(s.business_name)}<br>${esc(s.phone)}</p>`,
      });
    }
    revalidatePath('/admin', 'layout');
    return { ok: true, message: id ? 'Reservation updated.' : 'Reservation added.' };
  });
}

// ---------- /connect business card ----------
export async function saveConnect(a, b) {
  return run(a, b, async (fd) => {
    const { sb } = await requireAdmin();
    const url = (k) => { const v = t(fd, k, 600); if (v && !/^https?:\/\//.test(v)) throw new Error('Links must start with https://'); return v || null; };
    let raw = [];
    try { raw = JSON.parse(String(fd.get('socials') || '[]')); } catch { throw new Error('Could not read the social links. Please try again.'); }
    const socials = (Array.isArray(raw) ? raw : []).slice(0, 12).filter((r) => String(r?.url || '').trim()).map((r) => {
      const link = String(r.url).trim().slice(0, 600);
      if (!/^https?:\/\//i.test(link)) throw new Error(`"${link}" must start with https://`);
      return { platform: PLATFORMS.some((p) => p.key === r.platform) ? r.platform : 'website', url: link };
    });
    const connect = {
      name: t(fd, 'name', 60), tagline: t(fd, 'tagline', 60), bio: t(fd, 'bio', 400), phone: t(fd, 'phone', 30),
      cover_url: url('cover_url'), logo_url: url('logo_url'), socials,
      show: { order: on(fd, 'show_order'), reserve: on(fd, 'show_reserve'), call: on(fd, 'show_call'), directions: on(fd, 'show_directions'), review: on(fd, 'show_review') },
    };
    must(await sb.from('settings').update({ connect }).eq('id', 1));
    done();
    return { ok: true, message: 'Business card saved.' };
  });
}

// ---------- buffet ----------
const NEEDS_UPDATE = 'Run supabase/update_v4.sql in Supabase first (it adds the buffet tables).';

export async function saveBuffetSettings(a, b) {
  return run(a, b, async (fd) => {
    const { sb } = await requireAdmin();
    const buffet = { show_today: on(fd, 'show_today'), price: t(fd, 'price', 60), hours: t(fd, 'hours', 80), note: t(fd, 'note', 300) };
    must(await sb.from('settings').update({ buffet }).eq('id', 1), NEEDS_UPDATE);
    done();
    return { ok: true, message: buffet.show_today ? "Saved. \"What's in the buffet today\" is visible on the Buffet page." : "Saved. \"What's in the buffet today\" is hidden." };
  });
}
export async function saveBuffetToday(a, b) {
  return run(a, b, async (fd) => {
    const { sb } = await requireAdmin();
    const own = fd.getAll('today').map(String);        // buffet-only dishes
    const fromMenu = fd.getAll('menu_today').map(String); // dishes picked from the main menu
    must(await sb.from('buffet_items').update({ today: false }).eq('today', true), NEEDS_UPDATE);
    if (own.length) must(await sb.from('buffet_items').update({ today: true }).in('id', own));
    if (fromMenu.length) {
      const { data: dishes } = await sb.from('menu_items').select('id,name,category_id,menu_categories(slug)').in('id', fromMenu);
      const rows = (dishes || []).map((d) => ({ menu_item_id: d.id, name: d.name, category: buffetGroupFor(d.menu_categories?.slug), today: true }));
      must(await sb.from('buffet_items').upsert(rows, { onConflict: 'menu_item_id' }), 'Run supabase/update_v5.sql in Supabase first (it lets the buffet use menu dishes).');
    }
    done();
    const n = own.length + fromMenu.length;
    return { ok: true, message: n ? `Today's buffet saved: ${n} ${n === 1 ? 'dish' : 'dishes'}.` : "Today's buffet cleared." };
  });
}
export async function clearBuffetToday(a, b) {
  return run(a, b, async () => { const { sb } = await requireAdmin(); must(await sb.from('buffet_items').update({ today: false }).eq('today', true), NEEDS_UPDATE); done(); return { ok: true }; });
}
export async function saveBuffetItem(a, b) {
  return run(a, b, async (fd) => {
    const { sb } = await requireAdmin();
    const name = t(fd, 'name', 80);
    if (!name) throw new Error('Please enter the dish name.');
    const category = BUFFET_GROUPS.includes(t(fd, 'category')) ? t(fd, 'category') : 'Mains';
    const row = { name, description: t(fd, 'description', 200) || null, category, vegetarian: on(fd, 'vegetarian') };
    const id = t(fd, 'id');
    if (id) must(await sb.from('buffet_items').update(row).eq('id', id), NEEDS_UPDATE);
    else must(await sb.from('buffet_items').insert({ ...row, sort_order: Date.now() % 100000000 }), NEEDS_UPDATE);
    done();
    return { ok: true, message: id ? 'Dish saved.' : 'Dish added. Tick it under "Today" to put it on the buffet.' };
  });
}
export async function deleteBuffetItem(a, b) {
  return run(a, b, async (fd) => { const { sb } = await requireAdmin(); must(await sb.from('buffet_items').delete().eq('id', t(fd, 'id'))); done(); return { ok: true }; });
}
export async function setBuffetFeedbackRead(a, b) {
  return run(a, b, async (fd) => { const { sb } = await requireAdmin(); must(await sb.from('buffet_feedback').update({ is_read: t(fd, 'read') !== 'true' }).eq('id', t(fd, 'id'))); revalidatePath('/admin', 'layout'); return { ok: true }; });
}
export async function deleteBuffetFeedback(a, b) {
  return run(a, b, async (fd) => { const { sb } = await requireAdmin(); must(await sb.from('buffet_feedback').delete().eq('id', t(fd, 'id'))); revalidatePath('/admin', 'layout'); return { ok: true }; });
}

// Dashboard > Checkout add-ons: which dishes are offered to everyone in "Complete your meal".
export async function saveUpsell(a, b) {
  return run(a, b, async (fd) => {
    const { sb } = await requireAdmin();
    const ids = [...new Set(fd.getAll('upsell').map(String).filter((x) => /^[0-9a-f-]{36}$/i.test(x)))].slice(0, 40);
    const off = await sb.from('menu_items').update({ upsell: false }).eq('upsell', true);
    if (off.error) { console.error('[admin db]', off.error.message); throw new Error(off.error.code === '42703' ? 'Run supabase/update_v7.sql in the Supabase SQL editor first.' : 'Could not save. Please try again.'); }
    if (ids.length) must(await sb.from('menu_items').update({ upsell: true }).in('id', ids));
    done();
    return { ok: true, message: ids.length ? `${ids.length} ${ids.length === 1 ? 'dish is' : 'dishes are'} offered at checkout.` : 'Checkout suggestions are off for everyone. Dishes with their own pairings still show.' };
  });
}

// ---------- removing spam and old records ----------
const del = (table, path, a, b) => run(a, b, async (fd) => {
  const { sb } = await requireAdmin();
  const id = t(fd, 'id');
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error('Nothing to delete.');
  must(await sb.from(table).delete().eq('id', id), table === 'orders' || table === 'reservations' ? 'Could not delete. Run supabase/update_v8.sql in Supabase first.' : undefined);
  revalidatePath(path, 'layout');
  return { ok: true };
});
export async function deleteOrder(a, b) { return del('orders', '/admin', a, b); }
export async function deleteReservation(a, b) { return del('reservations', '/admin', a, b); }
export async function deleteMessage(a, b) { return del('messages', '/admin', a, b); }
export async function deleteFeedback(a, b) { return del('feedback', '/admin', a, b); }

// Deletes customer records past the time we keep them: orders and reservations after 4 years
// (Texas asks businesses to keep sales records at least 4 years), messages and feedback after 2 years.
export async function deleteOldRecords(a, b) {
  return run(a, b, async () => {
    const { sb } = await requireAdmin();
    const ago = (y) => { const d = new Date(); d.setFullYear(d.getFullYear() - y); return d.toISOString(); };
    const counts = {};
    for (const [table, years] of [['orders', 4], ['reservations', 4], ['messages', 2], ['feedback', 2], ['buffet_feedback', 2]]) {
      const r = await sb.from(table).delete({ count: 'exact' }).lt('created_at', ago(years));
      if (r.error) { console.error('[cleanup]', table, r.error.message); throw new Error('Could not delete old records. Run supabase/update_v8.sql in Supabase first.'); }
      counts[table] = r.count || 0;
    }
    revalidatePath('/admin', 'layout');
    const n = Object.values(counts).reduce((x, y) => x + y, 0);
    return { ok: true, message: n ? `Deleted ${counts.orders} orders, ${counts.reservations} reservations, ${counts.messages} messages and ${counts.feedback + counts.buffet_feedback} feedback notes.` : 'Nothing old enough to delete.' };
  });
}

// Photos and videos that are no longer used anywhere on the site are removed from storage.
// Files uploaded in the last 24 hours are always kept (they may belong to a form that is still open).
export async function cleanUploads(a, b) {
  return run(a, b, async () => {
    const { sb } = await requireAdmin();
    const [st, items, gallery, posts, buffet] = await Promise.all([
      sb.from('settings').select('*').eq('id', 1).maybeSingle(),
      sb.from('menu_items').select('image_url'),
      sb.from('gallery_items').select('url'),
      sb.from('posts').select('cover_url, body'),
      sb.from('buffet_items').select('*'),
    ]);
    for (const r of [st, items, gallery, posts]) if (r.error) { console.error('[cleanup]', r.error.message); throw new Error('Could not check which files are in use. Nothing was deleted.'); }
    const used = JSON.stringify([st.data, items.data, gallery.data, posts.data, buffet.data || []]);
    const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
    let removed = 0;
    for (const bucket of ['site', 'menu']) {
      const unused = [];
      for (let offset = 0; offset < 20000; offset += 1000) {
        const { data, error } = await sb.storage.from(bucket).list('', { limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } });
        if (error) { console.error('[cleanup]', bucket, error.message); throw new Error('Could not read the list of uploaded files. Nothing was deleted.'); }
        for (const f of data || []) {
          if (!f.id) continue; // a folder
          const made = Date.parse(f.created_at || f.updated_at || '') || Date.now();
          if (made > dayAgo || used.includes(f.name)) continue;
          unused.push(f.name);
        }
        if (!data || data.length < 1000) break;
      }
      for (let i = 0; i < unused.length; i += 100) {
        const { error } = await sb.storage.from(bucket).remove(unused.slice(i, i + 100));
        if (error) { console.error('[cleanup]', bucket, error.message); throw new Error('Some files could not be removed. Please try again.'); }
        removed += Math.min(100, unused.length - i);
      }
    }
    return { ok: true, message: removed ? `Removed ${removed} unused ${removed === 1 ? 'file' : 'files'}.` : 'No unused files found.' };
  });
}

// ---------- tablet printing ----------
async function reprint(table, a, b) {
  return run(a, b, async (fd) => {
    const { sb } = await requireAdmin();
    const id = t(fd, 'id');
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error('Nothing to print.');
    must(await sb.from(table).update({ reprint: true }).eq('id', id), 'Run supabase/update_v9.sql in Supabase first.');
    revalidatePath('/admin', 'layout');
    return { ok: true, message: 'Sent to the printer. It prints within a few seconds if the tablet app is running.' };
  });
}
export async function reprintOrder(a, b) { return reprint('orders', a, b); }
export async function reprintReservation(a, b) { return reprint('reservations', a, b); }

// The secret key the tablet app uses to fetch tickets. Making a new key stops any tablet that has the old one.
export async function makePrintKey(a, b) {
  return run(a, b, async () => {
    const { sb } = await requireAdmin();
    const { randomBytes } = await import('crypto');
    const key = randomBytes(24).toString('base64url');
    must(await sb.from('private_settings').upsert({ id: 1, print_key: key }), 'Run supabase/update_v8.sql and update_v9.sql in Supabase first.');
    revalidatePath('/admin/settings');
    return { ok: true, message: 'New printing key made. Enter it in the tablet app.' };
  });
}
