import 'server-only';
import nodemailer from 'nodemailer';
import { createAdminClient } from '@/lib/supabase/admin';

// Email through Gmail SMTP. Runs on the server only: the password is never sent to the browser,
// and nothing here is reachable from the browser except through the server actions that call it.
// Does nothing until GMAIL_USER and GMAIL_APP_PASSWORD are set, and never stops an order from going through.
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// One plain address only: no commas, semicolons, angle brackets, spaces or line breaks,
// so a customer cannot turn the order form into a way to mail other people or inject headers.
export const isEmail = (v) => typeof v === 'string' && v.length <= 120 && /^[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/.test(v);

const textOf = (html) => String(html).replace(/<(style|head|title)[\s\S]*?<\/\1>/gi, '').replace(/<div style="display:none[\s\S]*?<\/div>/i, '').replace(/<a [^>]*href="(https?:[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (m, u, t) => (t.includes(u) ? u : `${t} ${u}`)).replace(/<\/td>/gi, '  ').replace(/<(br|\/p|\/li|\/tr|\/h\d)\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;|&zwnj;|&#847;/g, ' ').replace(/&times;/g, 'x').replace(/&minus;/g, '-').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

// Gmail SMTP. Needs a Google account with 2-Step Verification and an App Password (not the normal password).
// Gmail allows about 500 emails a day, so the site only sends what matters: one email per order.
let transport;
function mailer() {
  const user = process.env.GMAIL_USER, pass = String(process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '');
  if (!user || !pass) return null;
  if (!transport) {
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'smtp.gmail.com', port: Number(process.env.SMTP_PORT || 465), secure: Number(process.env.SMTP_PORT || 465) === 465,
      auth: { user, pass }, connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 12000,
    });
  }
  return transport;
}
const fromAddress = () => (String(process.env.EMAIL_FROM || '').match(/<([^>]+@[^>]+)>/)?.[1] || process.env.GMAIL_USER || '').trim().toLowerCase();
const BRAND = () => String(process.env.EMAIL_FROM || '').match(/^\s*"?([^"<]+?)"?\s*</)?.[1] || process.env.EMAIL_FROM_NAME || 'Himalayan Nepalese & Indian Cuisine';
export const emailEnabled = () => !!(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD);

export async function sendEmail({ to, subject, html, text, replyTo }) {
  const t = mailer();
  if (!t || !isEmail(to)) return { ok: false, skipped: true };
  const user = process.env.GMAIL_USER;
  // Gmail only sends from the signed-in address (or an alias set up in Gmail), so the name is the only thing we choose.
  const from = process.env.EMAIL_FROM && /<[^>]+@[^>]+>/.test(process.env.EMAIL_FROM) ? process.env.EMAIL_FROM : `"${String(process.env.EMAIL_FROM_NAME || 'Himalayan').replace(/["\r\n]/g, '')}" <${user}>`;
  try {
    // Short messages written as plain paragraphs get the same branded layout as the order emails.
    if (!/^\s*<!doctype/i.test(html)) html = emailLayout({ name: BRAND(), heading: subject, body: html, footer: `${esc(BRAND())}<br>Sent automatically by the website.` });
    await t.sendMail({ from, to, subject: String(subject).replace(/[\r\n]+/g, ' ').slice(0, 200), html, text: text || textOf(html), ...(isEmail(replyTo) ? { replyTo } : {}) });
    return { ok: true };
  } catch (err) {
    console.error('[email] Gmail refused or could not send:', err?.code || '', err?.responseCode || '', String(err?.message || '').slice(0, 200));
    return { ok: false };
  }
}

// Where the restaurant's own alerts go (new order, reservation, message, feedback).
// The addresses typed in Dashboard > Settings > "Send alerts to" come first; otherwise the public email, otherwise the sending Gmail.
// The list is kept in the private_settings table (only admins and the server can read it). Before update_v8.sql
// has been run it is still read from the old place in the public settings.
export async function alertAddresses(s) {
  try {
    const { data, error } = await createAdminClient().from('private_settings').select('alert_emails').eq('id', 1).maybeSingle();
    if (!error) return String(data?.alert_emails || '');
  } catch {}
  return String(s?.hero3d?.alerts || '');
}
export function alertList(s, saved = s?.hero3d?.alerts) {
  const typed = String(saved || '').split(/[\s,;]+/).map((v) => v.trim().toLowerCase()).filter(isEmail);
  // Only ever one source: the "Send alerts to" list when it has addresses, otherwise the website email.
  let list = [...new Set(typed.length ? typed : [String(s?.email || '').toLowerCase()].filter(isEmail))];
  // An alert addressed to the address the site sends FROM just loops back to the sender and is hidden by Gmail, so skip it when there is another address.
  const self = fromAddress();
  if (list.length > 1) list = list.filter((v) => v !== self);
  if (!list.length && isEmail(process.env.GMAIL_USER || '')) list = [process.env.GMAIL_USER.toLowerCase()];
  return list.slice(0, 5);
}
// One separate email per address, so one bad address never blocks the others.
export async function sendToRestaurant(s, msg) {
  let ok = false;
  for (const to of alertList(s, await alertAddresses(s))) { const r = await sendEmail({ ...msg, to }); ok = ok || !!r.ok; }
  return { ok };
}

// Shared look for every email. Built the way mail apps need it: tables and inline styles, plus a small
// <style> block that switches to a dark palette when the reader's device is in dark mode (Apple Mail, iOS Mail,
// Outlook app and others). Gmail does its own dark-mode recolouring; the colours are chosen so that still reads well.
// Class names: e-bg page, e-card card, e-head brand bar, e-h heading, e-t text, e-m muted text, e-box tinted panel,
// e-line hairline, e-btn button, e-a link.
const CSS = `
:root{color-scheme:light dark;supported-color-schemes:light dark}
body{margin:0;padding:0;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%}
table{border-collapse:collapse}
a{color:#9a4f26}
@media (max-width:600px){.e-pad{padding-left:20px!important;padding-right:20px!important}.e-wrap{padding:0!important}.e-card{border-radius:0!important;border-left:0!important;border-right:0!important}}
@media (prefers-color-scheme:dark){
.e-bg{background:#14100d!important}
.e-card{background:#1f1814!important;border-color:#3a2d25!important}
.e-head{background:#120d0a!important}
.e-h,.e-t{color:#f5ede6!important}
.e-m{color:#b8a79a!important}
.e-box{background:#2a211b!important;border-color:#3a2d25!important}
.e-line{border-color:#3a2d25!important}
.e-a{color:#ffd21a!important}
.e-btn{background:#ffd21a!important;color:#2b1810!important}
.e-pill{background:#3a2d25!important;color:#ffd21a!important}
}
[data-ogsc] .e-bg{background:#14100d!important}
[data-ogsc] .e-card{background:#1f1814!important;border-color:#3a2d25!important}
[data-ogsc] .e-h,[data-ogsc] .e-t{color:#f5ede6!important}
[data-ogsc] .e-m{color:#b8a79a!important}
[data-ogsc] .e-box{background:#2a211b!important;border-color:#3a2d25!important}
[data-ogsc] .e-line{border-color:#3a2d25!important}
[data-ogsc] .e-a{color:#ffd21a!important}
[data-ogsc] .e-btn{background:#ffd21a!important;color:#2b1810!important}
`.replace(/\n/g, '');
const FONT = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;";

// A solid button that also works in Outlook.
export const emailButton = (href, label) => `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0;"><tr><td class="e-btn" align="center" bgcolor="#9a4f26" style="background:#9a4f26;border-radius:8px;"><a class="e-btn" href="${esc(href)}" target="_blank" style="${FONT}display:inline-block;padding:13px 26px;font-size:15px;font-weight:700;line-height:1;color:#ffffff;text-decoration:none;border-radius:8px;background:#9a4f26;">${esc(label)}</a></td></tr></table>`;

export function emailLayout({ name, heading, preheader = '', body, footer = '', label = '' }) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><meta name="format-detection" content="telephone=no,address=no,email=no,date=no"><title>${esc(heading)}</title><style>${CSS}</style></head>
<body class="e-bg" style="margin:0;padding:0;background:#f4eee8;${FONT}color:#2b1810;">
<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;color:#f4eee8;">${esc(preheader)}${'&#847;&zwnj;&nbsp;'.repeat(30)}</div>
<table role="presentation" class="e-bg" width="100%" cellpadding="0" cellspacing="0" style="background:#f4eee8;"><tr><td class="e-wrap" align="center" style="padding:28px 12px;">
<table role="presentation" class="e-card" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border:1px solid #e6dbd1;border-radius:14px;overflow:hidden;">
<tr><td class="e-head e-pad" style="background:#2b1810;padding:22px 32px;border-bottom:4px solid #ffd21a;"><div style="font-family:Georgia,'Times New Roman',serif;font-size:21px;line-height:1.25;font-weight:700;color:#ffffff;">${esc(name)}</div></td></tr>
<tr><td class="e-pad" style="padding:30px 32px 28px;">
${label ? `<div class="e-m" style="${FONT}font-size:12px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;color:#9a4f26;margin:0 0 8px;">${esc(label)}</div>` : ''}
<h1 class="e-h" style="font-family:Georgia,'Times New Roman',serif;font-size:26px;line-height:1.2;font-weight:700;margin:0 0 16px;color:#2b1810;">${esc(heading)}</h1>
${body}</td></tr>
<tr><td class="e-pad e-line e-m" style="padding:18px 32px 24px;border-top:1px solid #e6dbd1;${FONT}font-size:12px;line-height:1.7;color:#7a675b;">${footer}</td></tr>
</table></td></tr></table></body></html>`;
}

// Small pieces shared by every email.
export const P = (html, extra = '') => `<p class="e-t" style="${FONT}font-size:15px;line-height:1.65;margin:0 0 16px;color:#2b1810;${extra}">${html}</p>`;
export const small = (html, extra = '') => `<p class="e-m" style="${FONT}font-size:13px;line-height:1.6;margin:0 0 16px;color:#7a675b;${extra}">${html}</p>`;
// A tinted panel with label/value rows, e.g. [['Pickup', 'ASAP'], ['Phone', '...']]. Values are HTML (escape them first).
export function emailFacts(rows) {
  const list = rows.filter((r) => r && r[1]);
  return `<table role="presentation" class="e-box" width="100%" cellpadding="0" cellspacing="0" style="background:#faf5f0;border:1px solid #efe5dc;border-radius:10px;margin:0 0 20px;"><tr><td style="padding:6px 18px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${list.map(([k, v], i) => `<tr><td class="e-m e-line" width="34%" valign="top" style="${FONT}padding:10px 8px 10px 0;font-size:13px;color:#7a675b;${i < list.length - 1 ? 'border-bottom:1px solid #efe5dc;' : ''}">${esc(k)}</td><td class="e-t e-line" valign="top" style="${FONT}padding:10px 0;font-size:14px;line-height:1.5;font-weight:600;color:#2b1810;${i < list.length - 1 ? 'border-bottom:1px solid #efe5dc;' : ''}">${v}</td></tr>`).join('')}</table></td></tr></table>`;
}
