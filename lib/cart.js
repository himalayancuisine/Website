// Prices a cart from the database's own menu data. The browser only says WHAT was chosen, never the price.
export const round2 = (n) => Math.round(n * 100) / 100;

// Online order size limits. Bigger orders are welcome by phone or as catering.
export const MAX_QTY = 20;        // of one dish
export const MAX_LINES = 30;      // different dishes
export const MAX_ITEMS = 60;      // dishes in total
export const MAX_SUBTOTAL = 600;  // dollars before tax

export function priceLines(menuById, lines) {
  if (!Array.isArray(lines) || !lines.length) return { error: 'Your cart is empty.' };
  if (lines.length > MAX_LINES) return { error: 'That is a lot of different dishes for one online order. Please call us for large orders, or ask about catering.' };
  const rows = [];
  for (const l of lines) {
    const m = menuById[l?.itemId];
    const qty = Math.floor(Number(l?.qty));
    if (!m || !m.available || m.hidden) return { error: `${l?.name || 'An item'} is no longer available. Please remove it and try again.` };
    if (!(qty >= 1 && qty <= MAX_QTY)) return { error: `You can order up to ${MAX_QTY} of one dish online. Please call us for more.` };

    let price = Number(m.price), optionLabel = null;
    if (m.options?.length) {
      const o = m.options.find((x) => x.label === l.option);
      if (!o) return { error: `Please re-add ${m.name}. Its options changed.` };
      price = Number(o.price); optionLabel = o.label;
    }

    let spice = null;
    if (m.spice_levels?.length) {
      if (!m.spice_levels.includes(l.spice)) return { error: `Please choose a spice level for ${m.name}.` };
      spice = l.spice;
    }

    const labels = Array.isArray(l.addons) ? l.addons : [];
    if (new Set(labels).size !== labels.length) return { error: 'Duplicate add-ons were selected.' };
    const addons = [];
    for (const label of labels) {
      const a = (m.addons || []).find((x) => x.label === label);
      if (!a) return { error: `An add-on for ${m.name} is no longer offered. Please re-add the dish.` };
      addons.push({ label: a.label, price: Number(a.price) });
      price += Number(a.price);
    }

    const note = String(l.note || '').trim().slice(0, 200) || null;
    rows.push({ menu_item_id: m.id, name: m.name, option_label: optionLabel, spice, addons, note, unit_price: round2(price), qty });
  }
  const subtotal = round2(rows.reduce((n, r) => n + r.unit_price * r.qty, 0));
  if (rows.reduce((n, r) => n + r.qty, 0) > MAX_ITEMS || subtotal > MAX_SUBTOTAL) return { error: `Online orders are limited to ${MAX_ITEMS} dishes and $${MAX_SUBTOTAL} before tax. For a bigger order please call us, or ask about catering.` };
  return { rows, subtotal };
}
