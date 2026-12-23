// Netlify Function — отправка доверенностей (Word) поставщикам на почту.
// Почта та же, что у уведомлений SoftStock (email-alerts.js):
//   SMTP_USER / SMTP_PASS (+ SMTP_HOST, SMTP_PORT) — свой ящик, письма уходят на любые адреса (Gmail: пароль приложения);
//   иначе RESEND_API_KEY + EMAIL_FROM — Resend (без своего домена только на адрес владельца Resend).
// Пускает только вошедших в SoftStock. Ответ на письмо уходит тому, кто отправил.
//
// POST JSON: { to:[...], cc:[...], subject, text, attachments:[{ filename, content(base64) }] }

const SUPABASE_URL = (process.env.SUPABASE_URL || 'https://mgozbodeacbsgxxrlopi.supabase.co').replace(/\/$/, '');
const RESEND_KEY = process.env.RESEND_API_KEY || '';
const EMAIL_FROM = process.env.EMAIL_FROM || 'SoftStock <onboarding@resend.dev>';
const SMTP_USER = process.env.SMTP_USER || '';
const SMTP_PASS = (process.env.SMTP_PASS || '').replace(/\s+/g, '');
const FROM_NAME = process.env.DOV_FROM_NAME || 'Soft Trade';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, apikey',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (statusCode, data) => ({ statusCode, headers: { ...cors, 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
const EMAIL_RE = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;
const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const list = (v) => (Array.isArray(v) ? v : String(v || '').split(/[,;\s]+/)).map((x) => String(x).trim()).filter(Boolean);

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: cors, body: '' };
  if (event.httpMethod !== 'POST') return reply(405, { error: 'Только POST' });

  // кто отправляет
  const h = event.headers || {};
  const auth = h.authorization || h.Authorization || '';
  const apikey = h.apikey || process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  let user;
  try {
    const u = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey, Authorization: auth } });
    if (!u.ok) return reply(401, { error: 'Нужно войти в SoftStock' });
    user = await u.json();
  } catch (e) {
    return reply(502, { error: 'Не удалось проверить вход: ' + e.message });
  }

  let b;
  try { b = JSON.parse(event.body || '{}'); } catch { return reply(400, { error: 'Неверный запрос' }); }
  const to = list(b.to), cc = list(b.cc);
  const bad = [...to, ...cc].filter((e) => !EMAIL_RE.test(e));
  if (!to.length) return reply(400, { error: 'Не указан адрес получателя' });
  if (bad.length) return reply(400, { error: 'Неверный адрес: ' + bad.join(', ') });
  if (to.length + cc.length > 15) return reply(400, { error: 'Слишком много адресов (не больше 15)' });
  const atts = (b.attachments || []).filter((a) => a && a.filename && a.content);
  if (!atts.length) return reply(400, { error: 'Нет вложений' });
  if (atts.length > 20) return reply(400, { error: 'Не больше 20 файлов в одном письме' });
  const subject = String(b.subject || 'Доверенность').slice(0, 200);
  const text = String(b.text || '');
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.5;color:#1d2433">${esc(text).replace(/\n/g, '<br>')}</div>`;
  const replyTo = user && user.email ? user.email : undefined;

  try {
    let id;
    if (SMTP_USER && SMTP_PASS) {
      const nodemailer = require('nodemailer');
      const port = Number(process.env.SMTP_PORT || 465);
      const tr = nodemailer.createTransport({ host: process.env.SMTP_HOST || 'smtp.gmail.com', port, secure: port === 465, auth: { user: SMTP_USER, pass: SMTP_PASS } });
      const info = await tr.sendMail({
        from: `"${FROM_NAME}" <${SMTP_USER}>`, to: to.join(', '), cc: cc.length ? cc.join(', ') : undefined,
        replyTo, subject, text, html,
        attachments: atts.map((a) => ({ filename: a.filename, content: Buffer.from(a.content, 'base64') })),
      });
      id = info.messageId;
    } else if (RESEND_KEY) {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + RESEND_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: EMAIL_FROM, to, cc: cc.length ? cc : undefined, reply_to: replyTo, subject, text, html,
          attachments: atts.map((a) => ({ filename: a.filename, content: a.content })) }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error('Resend: ' + (j.message || j.error || 'HTTP ' + res.status)
        + (res.status === 403 ? ' — без своего домена Resend шлёт только на ваш адрес; для отправки поставщикам задайте SMTP_USER и SMTP_PASS в Netlify' : ''));
      id = j.id;
    } else {
      return reply(500, { error: 'Почта не настроена: в Netlify нет SMTP_USER/SMTP_PASS (или RESEND_API_KEY)' });
    }
    return reply(200, { ok: true, id, to, cc });
  } catch (e) {
    return reply(502, { error: 'Почта: ' + (e.response || e.message) });
  }
};
