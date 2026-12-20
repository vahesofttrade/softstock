// Netlify Function — распознаёт паспорт водителя и техпаспорта для доверенности.
// Использует тот же ключ, что и сканер накладных: Netlify → Site settings →
// Environment variables → ANTHROPIC_API_KEY. Пускает только вошедших в SoftStock.

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://mgozbodeacbsgxxrlopi.supabase.co';
const MODEL = process.env.DOV_MODEL || 'claude-sonnet-4-6';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, apikey',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (statusCode, data) => ({ statusCode, headers: { ...cors, 'Content-Type': 'application/json' }, body: JSON.stringify(data) });

const TOOL = {
  name: 'save_poa_data',
  description: 'Сохранить данные водителя и транспортных средств, прочитанные с документов.',
  input_schema: {
    type: 'object',
    properties: {
      full_name: { type: 'string', description: 'Фамилия и имя водителя латиницей ЗАГЛАВНЫМИ, как в паспорте: сначала фамилия, потом имя (напр. DEMURADZE MERAB). Без отчества.' },
      passport_no: { type: 'string', description: 'Номер паспорта без пробелов (напр. 25AA17444). Пусто, если паспорта нет.' },
      passport_until: { type: 'string', description: 'Срок действия паспорта YYYY-MM-DD, если виден.' },
      vehicle_make: { type: 'string', description: 'Марка тягача латиницей ЗАГЛАВНЫМИ, только марка без модели (MERCEDES, VOLVO, DAF, MAN, SCANIA).' },
      vehicle_plate: { type: 'string', description: 'Госномер тягача без пробелов и дефисов (напр. UU114SU).' },
      trailer_plate: { type: 'string', description: 'Госномер прицепа/полуприцепа без пробелов и дефисов. Пусто, если техпаспорта прицепа нет.' },
      notes: { type: 'string', description: 'Коротко по-русски: что не удалось прочитать или в чём сомнение. Пусто, если всё чётко.' },
    },
    required: ['full_name', 'passport_no', 'vehicle_make', 'vehicle_plate', 'trailer_plate', 'notes'],
  },
};

const PROMPT = 'Это документы водителя-экспедитора для доверенности на получение груза. '
  + 'Файлы с пометкой ПАСПОРТ — паспорт водителя, ТЕХПАСПОРТ — свидетельства о регистрации тягача и/или прицепа '
  + '(грузинские, армянские, российские и др.). Правила: имя бери латиницей из паспорта, лучше из машиночитаемой зоны '
  + '(строки с <<<), порядок ФАМИЛИЯ ИМЯ. Номер паспорта — без контрольной цифры. Тягач (грузовик, категория N) — '
  + 'vehicle_make и vehicle_plate; прицеп/полуприцеп (категория O, trailer) — trailer_plate. Не выдумывай: если поле '
  + 'не видно, оставь пустым и напиши в notes. Вызови инструмент save_poa_data.';

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: cors, body: '' };
  if (event.httpMethod !== 'POST') return reply(405, { error: 'Только POST' });
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return reply(500, { error: 'На Netlify не задан ANTHROPIC_API_KEY' });

  // проверяем, что запрос от вошедшего пользователя SoftStock
  const h = event.headers || {};
  const auth = h.authorization || h.Authorization || '';
  const anon = h.apikey || process.env.SUPABASE_ANON_KEY || '';
  try {
    const u = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: anon, Authorization: auth } });
    if (!u.ok) return reply(401, { error: 'Нужно войти в SoftStock' });
  } catch (e) {
    return reply(502, { error: 'Не удалось проверить вход: ' + e.message });
  }

  let files;
  try { files = JSON.parse(event.body || '{}').files || []; } catch { return reply(400, { error: 'Неверный запрос' }); }
  if (!files.length) return reply(400, { error: 'Нет файлов' });
  if (files.length > 6) return reply(400, { error: 'Не больше 6 файлов за раз' });

  const content = [];
  for (const f of files) {
    content.push({ type: 'text', text: f.role === 'passport' ? 'ПАСПОРТ:' : 'ТЕХПАСПОРТ:' });
    if (f.media_type === 'application/pdf') {
      content.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: f.data } });
    } else if (['image/jpeg', 'image/png', 'image/webp'].includes(f.media_type)) {
      content.push({ type: 'image', source: { type: 'base64', media_type: f.media_type, data: f.data } });
    } else {
      return reply(400, { error: `Формат ${f.media_type} не поддерживается: нужны JPG, PNG или PDF` });
    }
  }
  content.push({ type: 'text', text: PROMPT });

  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: MODEL, max_tokens: 1024, tools: [TOOL],
        tool_choice: { type: 'tool', name: TOOL.name },
        messages: [{ role: 'user', content }],
      }),
    });
    const out = await r.json();
    if (out.error) return reply(502, { error: 'Claude API: ' + (out.error.message || JSON.stringify(out.error)) });
    const use = (out.content || []).find((c) => c.type === 'tool_use');
    if (!use) return reply(502, { error: 'ИИ не вернул данные' });
    const d = use.input || {};
    const clean = (s) => String(s || '').toUpperCase().replace(/[\s\-–]/g, '');
    return reply(200, {
      full_name: String(d.full_name || '').toUpperCase().replace(/\s+/g, ' ').trim(),
      passport_no: clean(d.passport_no),
      passport_until: d.passport_until || '',
      vehicle_make: String(d.vehicle_make || '').toUpperCase().trim(),
      vehicle_plate: clean(d.vehicle_plate),
      trailer_plate: clean(d.trailer_plate),
      notes: d.notes || '',
    });
  } catch (e) {
    return reply(502, { error: 'Ошибка распознавания: ' + e.message });
  }
};
