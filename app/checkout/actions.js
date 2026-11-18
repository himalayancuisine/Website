'use server';
import { redirect } from 'next/navigation';
import { after } from 'next/server';
import { run } from '@/lib/action';
import { createAdminClient } from '@/lib/supabase/admin';
import { getAdmin } from '@/lib/auth';
import { sendEmail, isEmail, emailEnabled, sendToRestaurant } from '@/lib/email';
import { customerOrderEmail, adminOrderEmail } from '@/lib/orderEmail';
import { digits, phoneKey, closedDays } from '@/lib/format';
import { siteUrl } from '@/lib/site';
import { priceLines, round2 } from '@/lib/cart';
import { evaluatePromo, promoUses } from '@/lib/promo';
import { orderingState, pickupText, closedMessage } from '@/lib/hours';
import { requester, idKeys, allow } from '@/lib/limit';

const NIL = '00000000-0000-0000-0000-000000000000';
const ORDER_LIMIT = 10; // orders per hour from one device, phone number or email

// Menu rows for the dishes in the cart. Dishes in a hidden category count as unavailable.
async function loadMenu(db, lines) {
  const ids = [...new Set((Array.isArray(lines) ? lines : []).map((l) => l?.itemId).filter((x) => typeof x === 'string' && /^[0-9a-f-]{36}$/i.test(x)))];
  let { data, error } = await db.from('menu_items').select('id,name,price,options,available,spice_levels,addons,menu_categories(visible)').in('id', ids.length ? ids : [NIL]);
  if (error) ({ data } = await db.from('menu_items').select('id,name,price,options,available,spice_levels,addons').in('id', ids.length ? ids : [NIL]));
  return Object.fromEntries((data || []).map((m) => [m.id, { ...m, hidden: m.menu_categories?.visible === false }]));
}

// Preview of a promo code at checkout. The order is checked again when it is placed.
export async function checkPromo(payload) {
  return run(payload, undefined, async (p) => {
    const who = await requester();
    // 10 tries per 10 minutes from one device, 20 from one network: enough for real typos, too few to guess codes.
    if (!(await allow('promo', [['dev', who.dev, 10], ['ip', who.ip, 20]], 600))) return { error: 'Too many promo code attempts. Please wait a few minutes and try again.' };
    const db = createAdminClient();
    const priced = priceLines(await loadMenu(db, p?.items), p?.items);
    if (priced.error) return { error: priced.error };
    const r = await evaluatePromo(db, p?.code, priced.subtotal, p?.phone);
    if (r.none) return { error: 'Please enter a promo code.' };
    if (r.error) return { error: r.error };
    return { ok: true, code: r.code, discount: r.discount, label: r.label };
  });
}

// Prices always come from the database. The browser only says what and how many.
export async function placeOrder(payload) {
  return run(payload, undefined, async (p) => {
    if (await getAdmin()) return { error: 'You cannot place an order as admin.' };

    const name = String(p?.name || '').trim().slice(0, 80);
    const phone = String(p?.phone || '').trim().slice(0, 30);
    const email = String(p?.email || '').trim().slice(0, 120) || null;
    const notes = String(p?.notes || '').trim().slice(0, 500) || null;
    if (!name) return { error: 'Please enter your name.' };
    if (digits(phone).length < 10) return { error: 'Please enter a phone number we can reach, including area code.' };
    if (email && !isEmail(email)) return { error: 'That email address does not look right.' };

    const db = createAdminClient();
    const COLS = 'accepting_orders, tax_rate, email, business_name, address, phone, hours, open_time, close_time, closed_days, closed_dates';
    let { data: settings, error: sErr } = await db.from('settings').select(`${COLS}, hero3d`).eq('id', 1).single();
    if (sErr) ({ data: settings } = await db.from('settings').select(COLS).eq('id', 1).single());
    if (!settings?.accepting_orders) return { error: 'We are not taking online orders right now. Please call us.' };

    // Opening hours, holidays and the pickup time are checked here, not only in the browser.
    const st = orderingState({ open: settings.open_time, close: settings.close_time, closedDays: closedDays(settings.closed_days), closedDates: settings.closed_dates });
    const pick = pickupText(String(p?.pickup || 'asap'), st);
    if (pick.error === 'closed') return { error: closedMessage(st, settings.phone) };
    if (pick.error) return { error: pick.error };

    const priced = priceLines(await loadMenu(db, p?.items), p?.items);
    if (priced.error) return { error: priced.error };
    // The total the guest saw must match today's prices. If a price changed, show them the new prices first.
    if (Number.isFinite(Number(p?.expected)) && Math.abs(Number(p.expected) - priced.subtotal) > 0.005) {
      return { error: 'Some prices on our menu have changed since you added these dishes. Your cart now shows the current prices. Please check it and place the order again.', prices: priced.rows.map((r) => r.unit_price) };
    }

    let discount = 0, promo = null, promoRow = null;
    if (String(p?.code || '').trim()) {
      const r = await evaluatePromo(db, p.code, priced.subtotal, phone);
      if (r.error) return { error: r.error };
      discount = r.discount; promo = r.code; promoRow = r.promo;
    }
    const taxable = round2(priced.subtotal - discount);
    const tax = round2(taxable * Number(settings.tax_rate));
    const total = round2(taxable + tax);
    const pickup = pick.text;

    // Counted only for orders that pass every check above. At most 10 orders an hour from one device,
    // phone number or email, and 30 from one network (shared Wi-Fi such as a campus).
    const who = await requester();
    const ok = await allow('order', [['dev', who.dev, ORDER_LIMIT], ['phone', idKeys.phone(phone), ORDER_LIMIT], ['email', idKeys.email(email), ORDER_LIMIT], ['ip', who.ip, 30]], 3600);
    if (!ok) return { error: `You have placed several orders in the last hour. To place another one, please call us on ${settings.phone}.` };

    const { data: order, error } = await db.from('orders')
      .insert({ customer_name: name, phone, email, notes, pickup_time: pickup, subtotal: priced.subtotal, discount, tax, total, promo_code: promo })
      .select('id, order_number, created_at').single();
    if (error) { console.error('[order] save failed:', error.message); return { error: 'Something went wrong saving your order. Please try again or call us.' }; }

    const { error: e2 } = await db.from('order_items').insert(priced.rows.map((r) => ({ ...r, order_id: order.id })));
    if (e2) {
      console.error('[order] items failed:', e2.message);
      await db.from('orders').delete().eq('id', order.id);
      return { error: 'Something went wrong saving your order. Please try again or call us.' };
    }

    if (promoRow) {
      // Two people could redeem the last use at the same moment, so count again now that this order exists.
      const all = await promoUses(db, promo).catch(() => []);
      const over = (promoRow.max_uses != null && all.length > promoRow.max_uses)
        || (promoRow.per_phone != null && all.filter((o) => phoneKey(o.phone) === phoneKey(phone)).length > promoRow.per_phone);
      if (over) {
        await db.from('orders').delete().eq('id', order.id);
        return { error: 'Sorry, that promo code was just fully redeemed.' };
      }
    }

    // Emails go out after the customer already has their confirmation page, so a slow or failing mail service
    // never delays or breaks an order. The result is saved on the order so the dashboard can flag a failure.
    const full = { ...order, customer_name: name, phone, email, notes, pickup_time: pickup, subtotal: priced.subtotal, discount, tax, total, promo_code: promo };
    after(async () => {
      let restaurant = 'off', customer = email ? 'off' : 'none';
      try {
        if (emailEnabled()) {
          const site = siteUrl();
          const a = adminOrderEmail({ order: full, rows: priced.rows, settings, site });
          restaurant = (await sendToRestaurant(settings, { subject: a.subject, html: a.html, replyTo: email })).ok ? 'sent' : 'failed';
          if (email) {
            const c = customerOrderEmail({ order: full, rows: priced.rows, settings, trackUrl: site ? `${site}/order/${order.id}` : '' });
            customer = (await sendEmail({ to: email, subject: c.subject, html: c.html, replyTo: settings.email })).ok ? 'sent' : 'failed';
          }
        }
      } catch (e) { console.error('[order email]', e?.message); if (restaurant === 'off') restaurant = 'failed'; }
      // Needs update_v8.sql; before that the update is simply skipped.
      await db.from('orders').update({ email_restaurant: restaurant, email_customer: customer }).eq('id', order.id).then(() => {}, () => {});
    });
    redirect(`/order/${order.id}`);
  });
}
