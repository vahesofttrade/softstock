// SoftStock — модуль «Доверенности водителям»
(() => {
  // ---------- подключение к Supabase (берём ключи из config.js) ----------
  const pick = (...names) => {
    for (const n of names) {
      try { const v = (0, eval)(`typeof ${n} !== 'undefined' ? ${n} : undefined`); if (v) return v; } catch (_) {}
      if (window[n]) return window[n];
    }
  };
  const URL_ = pick('SUPABASE_URL', 'SB_URL', 'supabaseUrl');
  const KEY_ = pick('SUPABASE_ANON_KEY', 'SUPABASE_KEY', 'SUPABASE_PUBLISHABLE_KEY', 'SB_KEY', 'supabaseKey');
  if (!URL_ || !KEY_) {
    document.querySelector('main').innerHTML =
      '<div class="card msg err">Не нашёл адрес и ключ Supabase в config.js. Пришлите содержимое config.js (без пароля), я поправлю.</div>';
    return;
  }
  const sb = window.supabase.createClient(URL_, KEY_);

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const todayISO = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
  const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  const DEFAULT_CARRIER = 'ООО “АРМЕС”, (юр. адрес: Республика Армения, г. Ереван, ул. Оганова 53, ИНН 01267734 )';
  const msg = (box, kind, text) => { box.innerHTML = text ? `<div class="msg ${kind}">${text}</div>` : ''; };

  let suppliers = [], ssSuppliers = [], drivers = [], lastNo = '', cardSeq = 0;

  // ---------- вход ----------
  async function start() {
    const { data } = await sb.auth.getSession();
    if (!data.session) { $('#login').classList.remove('hidden'); return; }
    $('#login').classList.add('hidden');
    $('#tabs').classList.remove('hidden');
    $('#cDate').value = todayISO();
    $('#cUntil').value = addDays(todayISO(), 10);
    $('#cCarrier').value = localStorage.getItem('dov_carrier') || DEFAULT_CARRIER;
    await Promise.all([loadSuppliers(), loadDrivers(), loadLastNo()]);
    showTab('make');
    if (!$$('.drv').length) addCard();
  }
  $('#lgBtn').onclick = async () => {
    const { error } = await sb.auth.signInWithPassword({ email: $('#lgEmail').value.trim(), password: $('#lgPass').value });
    if (error) return msg($('#lgMsg'), 'err', 'Не удалось войти: ' + esc(error.message));
    start();
  };

  // ---------- вкладки ----------
  function showTab(t) {
    $$('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
    ['make', 'log', 'sup'].forEach((p) => $('#pane-' + p).classList.toggle('hidden', p !== t));
    if (t === 'log') renderLog();
    if (t === 'sup') renderSuppliers();
  }
  $$('#tabs button').forEach((b) => (b.onclick = () => showTab(b.dataset.tab)));

  // ---------- данные ----------
  async function loadSuppliers() {
    const { data, error } = await sb.from('poa_suppliers').select('*').order('name');
    if (error) { alert('Нет таблиц доверенностей. Выполните migration_dov.sql в Supabase.\n' + error.message); return; }
    suppliers = data;
    const ss = await sb.from('suppliers').select('id,name').order('name');
    ssSuppliers = ss.data || [];
    $$('.drv').forEach(fillSupplierSelect);
  }
  async function loadDrivers() {
    const { data } = await sb.from('poa_drivers').select('*').order('full_name');
    drivers = data || [];
    $$('.drv').forEach(fillDriverSelect);
  }
  async function loadLastNo() {
    const { data } = await sb.from('poa_log').select('doc_no').order('id', { ascending: false }).limit(1);
    lastNo = data?.[0]?.doc_no || '';
  }
  const nextNo = (no) => { const m = String(no || '').match(/^(\d+)(.*)$/); return m ? String(+m[1] + 1) + m[2] : ''; };
  const usedNos = () => $$('.drv [data-k="doc_no"]').map((i) => i.value).filter(Boolean);
  function suggestNo() {
    let n = nextNo(lastNo);
    const used = usedNos();
    while (n && used.includes(n)) n = nextNo(n);
    return n;
  }

  function fillSupplierSelect(card) {
    const sel = $('[data-k="supplier_id"]', card);
    const cur = sel.value || localStorage.getItem('dov_supplier') || '';
    sel.innerHTML = suppliers.filter((s) => s.active).map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')
      || '<option value="">— добавьте поставщика —</option>';
    if (cur && suppliers.some((s) => String(s.id) === cur && s.active)) sel.value = cur;
    updatePreview(card);
  }
  function fillDriverSelect(card) {
    const sel = $('.saved', card);
    const cur = sel.value;
    sel.innerHTML = '<option value="">— выбрать из сохранённых водителей —</option>' +
      drivers.map((d) => `<option value="${d.id}">${esc(d.full_name)} · ${esc(d.vehicle_plate || '')}${d.trailer_plate ? ' / ' + esc(d.trailer_plate) : ''}</option>`).join('');
    sel.value = cur;
  }

  // ---------- карточка водителя ----------
  function addCard() {
    const card = $('#tplCard').content.firstElementChild.cloneNode(true);
    card.files = { passport: [], vehicle: [] };
    $('.n', card).textContent = ++cardSeq;
    $('#cards').appendChild(card);
    $('[data-k="carrier"]', card).value = $('#cCarrier').value;
    $('[data-k="doc_no"]', card).value = suggestNo();
    fillSupplierSelect(card);
    fillDriverSelect(card);

    $('.rm', card).onclick = () => card.remove();
    $('.saved', card).onchange = (e) => {
      const d = drivers.find((x) => String(x.id) === e.target.value);
      if (!d) return;
      ['full_name', 'passport_no', 'vehicle_make', 'vehicle_plate', 'trailer_plate'].forEach((k) => ($(`[data-k="${k}"]`, card).value = d[k] || ''));
      if (d.carrier) $('[data-k="carrier"]', card).value = d.carrier;
      if (d.passport_until && d.passport_until < $('#cUntil').value)
        msg($('.out', card), 'warn', `Внимание: паспорт водителя действует только до ${poaFmtDate(d.passport_until)}.`);
      else msg($('.out', card), '', '');
      updatePreview(card);
    };
    $$('.drop', card).forEach((drop) => {
      const input = $('input', drop);
      drop.onclick = (e) => { if (e.target.tagName !== 'I') input.click(); };
      input.onchange = () => { addFiles(card, drop, [...input.files]); input.value = ''; };
      drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
      drop.ondragleave = () => drop.classList.remove('over');
      drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); addFiles(card, drop, [...e.dataTransfer.files]); };
    });
    $$('input, select', card).forEach((el) => el.addEventListener('input', () => updatePreview(card)));
    $('.scan', card).onclick = () => scan(card);
    $('.dl', card).onclick = () => download(card);
    $('.ml', card).onclick = () => mailCards([card]);
    updatePreview(card);
    return card;
  }
  $('#addCard').onclick = () => addCard();
  $('#cCarrier').onchange = (e) => localStorage.setItem('dov_carrier', e.target.value);
  ['#cDate', '#cUntil'].forEach((s) => $(s).addEventListener('input', () => $$('.drv').forEach(updatePreview)));

  function addFiles(card, drop, files) {
    const role = drop.dataset.role;
    for (const f of files) {
      if (!/^image\//.test(f.type) && f.type !== 'application/pdf') { alert(`${f.name}: нужен JPG, PNG или PDF`); continue; }
      card.files[role].push(f);
    }
    renderThumbs(card, drop);
  }
  function renderThumbs(card, drop) {
    const role = drop.dataset.role, box = $('.thumbs', drop);
    box.innerHTML = '';
    card.files[role].forEach((f, i) => {
      const s = document.createElement('span');
      s.innerHTML = f.type === 'application/pdf' ? '<div class="pdf">PDF</div>' : `<img src="${URL.createObjectURL(f)}">`;
      const x = document.createElement('i'); x.textContent = '×';
      x.onclick = (e) => { e.stopPropagation(); card.files[role].splice(i, 1); renderThumbs(card, drop); };
      s.appendChild(x); box.appendChild(s);
    });
  }

  // уменьшаем фото до 2000 px, чтобы быстрее отправлялось
  async function toPayload(file, role) {
    const b64 = (blob) => new Promise((res) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.readAsDataURL(blob); });
    if (file.type === 'application/pdf') {
      if (file.size > 15e6) throw new Error(`${file.name}: PDF больше 15 МБ`);
      return { role, media_type: 'application/pdf', data: await b64(file) };
    }
    const img = await createImageBitmap(file);
    const k = Math.min(1, 2000 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.88));
    return { role, media_type: 'image/jpeg', data: await b64(blob) };
  }

  async function scan(card) {
    const out = $('.out', card), btn = $('.scan', card);
    const all = [...card.files.passport.map((f) => ['passport', f]), ...card.files.vehicle.map((f) => ['vehicle', f])];
    if (!all.length) return msg(out, 'warn', 'Сначала загрузите фото паспорта и техпаспортов.');
    btn.disabled = true; msg(out, 'info', 'Распознаю документы… обычно 10–20 секунд.');
    try {
      const files = await Promise.all(all.map(([r, f]) => toPayload(f, r)));
      const { data: ses } = await sb.auth.getSession();
      const res = await fetch('/.netlify/functions/scan-dov', {
        method: 'POST',
        headers: { 'content-type': 'application/json', apikey: KEY_, Authorization: 'Bearer ' + (ses.session?.access_token || '') },
        body: JSON.stringify({ files }),
      });
      const text = await res.text();
      let data;
      try { data = JSON.parse(text); } catch (_) {
        throw new Error(res.status === 404 ? 'функция scan-dov не найдена на сайте — дождитесь деплоя Netlify'
          : res.status === 504 ? 'сервер не успел, попробуйте фото поменьше' : 'сервер ответил HTTP ' + res.status);
      }
      if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
      for (const k of ['full_name', 'passport_no', 'vehicle_make', 'vehicle_plate', 'trailer_plate']) {
        if (data[k]) $(`[data-k="${k}"]`, card).value = data[k];
      }
      card.passportUntil = data.passport_until || '';
      // если такой водитель уже есть — подставим его перевозчика
      const known = drivers.find((d) => d.passport_no === data.passport_no);
      if (known?.carrier) $('[data-k="carrier"]', card).value = known.carrier;
      const warn = [];
      if (data.notes) warn.push(esc(data.notes));
      if (card.passportUntil && card.passportUntil < $('#cUntil').value) warn.push(`Паспорт действует только до ${poaFmtDate(card.passportUntil)}.`);
      msg(out, warn.length ? 'warn' : 'ok', (warn.length ? 'Проверьте: ' + warn.join(' ') : 'Готово. Проверьте данные и скачайте Word.'));
      updatePreview(card);
    } catch (e) {
      msg(out, 'err', 'Ошибка: ' + esc(e.message));
    } finally { btn.disabled = false; }
  }

  function cardData(card) {
    const v = (k) => $(`[data-k="${k}"]`, card).value.trim();
    const s = suppliers.find((x) => String(x.id) === v('supplier_id')) || {};
    return {
      doc_no: v('doc_no'), doc_date: $('#cDate').value, valid_until: $('#cUntil').value,
      full_name: v('full_name').toUpperCase(), passport_no: v('passport_no').toUpperCase().replace(/\s/g, ''),
      vehicle_make: v('vehicle_make').toUpperCase(), vehicle_plate: v('vehicle_plate').toUpperCase().replace(/[\s-]/g, ''),
      trailer_plate: v('trailer_plate').toUpperCase().replace(/[\s-]/g, ''), carrier: v('carrier'),
      supplier_id: s.id || null, supplier_name: s.name || '', contract_no: s.contract_no || '',
      contract_date: s.contract_date || '', goods: s.goods || '',
    };
  }
  function updatePreview(card) {
    const d = cardData(card);
    $('.preview', card).textContent = d.full_name || d.supplier_name ? poaBodyText({ ...d, full_name: d.full_name || '…', passport_no: d.passport_no || '…' }) : '';
  }

  // ---------- Word ----------
  let assets;
  async function loadAssets() {
    if (assets) return assets;
    if (!window.docx) await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'vendor/docx.iife.js'; s.onload = res; s.onerror = () => rej(new Error('не загрузилась библиотека Word')); document.head.appendChild(s); });
    const get = async (u) => new Uint8Array(await (await fetch(u)).arrayBuffer());
    // печать с подписью хранится в закрытой таблице poa_assets (видна только вошедшим)
    const { data: st } = await sb.from('poa_assets').select('data').eq('name', 'stamp').maybeSingle();
    const stamp = st?.data ? Uint8Array.from(atob(st.data), (c) => c.charCodeAt(0)) : null;
    if (!stamp) alert('Печать не найдена в базе: выполните dov_stamp.sql в Supabase. Пока доверенность будет без печати.');
    assets = { logo: await get('img/dov-logo.jpg'), stamp };
    if (!stamp) { const a = assets; assets = null; return a; }
    return assets;
  }
  function saveBlob(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  async function docxBlob(d) {
    const img = await loadAssets();
    return window.docx.Packer.toBlob(buildPoaDoc(window.docx, d, img));
  }
  async function makeDocx(d) { saveBlob(await docxBlob(d), poaFileName(d)); }
  const blobB64 = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(blob); });

  // проверка карточки + запись водителя и доверенности в журнал (один раз; при правке — обновляем ту же запись)
  async function issue(card) {
    const out = $('.out', card), d = cardData(card);
    const miss = [];
    if (!d.full_name) miss.push('водитель'); if (!d.passport_no) miss.push('паспорт');
    if (!d.vehicle_plate) miss.push('госномер'); if (!d.supplier_id) miss.push('поставщик');
    if (!d.doc_date || !d.valid_until) miss.push('даты');
    if (miss.length) { msg(out, 'err', 'Не заполнено: ' + miss.join(', ')); return null; }
    const key = JSON.stringify(d);
    if (card.logId && card.issuedKey === key) return { d, logId: card.logId };
    const drv = { full_name: d.full_name, passport_no: d.passport_no, vehicle_make: d.vehicle_make,
      vehicle_plate: d.vehicle_plate, trailer_plate: d.trailer_plate || null, carrier: d.carrier || null, updated_at: new Date().toISOString() };
    if (card.passportUntil) drv.passport_until = card.passportUntil;
    const { data: dr, error: e1 } = await sb.from('poa_drivers').upsert(drv, { onConflict: 'passport_no' }).select('id').single();
    const row = {
      doc_no: d.doc_no || null, doc_date: d.doc_date, valid_until: d.valid_until, driver_id: dr?.id ?? null,
      supplier_id: d.supplier_id, full_name: d.full_name, passport_no: d.passport_no, vehicle_make: d.vehicle_make,
      vehicle_plate: d.vehicle_plate, trailer_plate: d.trailer_plate || null, supplier_name: d.supplier_name,
    };
    const q = card.logId ? sb.from('poa_log').update(row).eq('id', card.logId).select('id').single()
                         : sb.from('poa_log').insert(row).select('id').single();
    const { data: lg, error: e2 } = await q;
    if (lg?.id) { card.logId = lg.id; card.issuedKey = key; }
    if (d.doc_no) lastNo = d.doc_no;
    localStorage.setItem('dov_supplier', String(d.supplier_id));
    if (e1 || e2) msg(out, 'warn', 'Запись в журнал не сохранилась: ' + esc((e1 || e2).message));
    loadDrivers();
    return { d, logId: card.logId || null };
  }

  async function download(card) {
    const out = $('.out', card);
    try {
      const it = await issue(card); if (!it) return false;
      await makeDocx(it.d);
      if (!out.querySelector('.msg.warn')) msg(out, 'ok', 'Файл скачан и записан в журнал.' + (card.mailed ? ' Отправлено на почту ✓' : ''));
      return true;
    } catch (e) { msg(out, 'err', 'Ошибка: ' + esc(e.message)); return false; }
  }
  $('#dlAll').onclick = async () => {
    for (const card of $$('.drv')) { await download(card); await new Promise((r) => setTimeout(r, 600)); }
  };

  // ---------- почта ----------
  const supOf = (id) => suppliers.find((x) => String(x.id) === String(id)) || {};
  function mailSubject(items) {
    if (items.length === 1) { const d = items[0].d; return `Доверенность №${d.doc_no || ''} — ${d.full_name}, ${d.vehicle_plate}${d.trailer_plate ? ' / ' + d.trailer_plate : ''}`; }
    return `Доверенности №${items.map((i) => i.d.doc_no || '—').join(', ')} — ${items.length} машины`;
  }
  function mailText(items) {
    const d0 = items[0].d;
    const lines = items.map(({ d }) => `— №${d.doc_no || '—'}: водитель ${d.full_name}, паспорт ${d.passport_no}, ${d.vehicle_make} ${d.vehicle_plate}` +
      `${d.trailer_plate ? ', прицеп ' + d.trailer_plate : ''}. Действует до ${poaFmtDate(d.valid_until)}.`);
    return `Добрый день!\n\n${items.length > 1 ? 'Направляем доверенности' : 'Направляем доверенность'} на получение груза` +
      `${d0.goods ? ' (' + d0.goods + ')' : ''}${d0.contract_no ? ' по контракту № ' + d0.contract_no : ''}:\n${lines.join('\n')}\n\n` +
      `С уважением,\nООО «Софт Трейд»\n+37411 277070`;
  }
  // окно отправки; возвращает Promise: true — отправлено, false — отменено
  function openMail(items) {
    return new Promise((resolve) => {
      const sup = supOf(items[0].d.supplier_id);
      const m = $('#mailModal');
      $('#mlSup').textContent = sup.name || items[0].d.supplier_name || '';
      $('#mlTo').value = sup.emails || '';
      $('#mlCc').value = sup.emails_cc || '';
      $('#mlSubj').value = mailSubject(items);
      $('#mlText').value = mailText(items);
      $('#mlSave').checked = !sup.emails;
      $('#mlSaveRow').classList.toggle('hidden', !sup.id);
      $('#mlFiles').innerHTML = items.map((i) => `<span class="tag">📄 ${esc(poaFileName(i.d))}</span>`).join(' ');
      msg($('#mlMsg'), '', '');
      m.classList.remove('hidden');
      const done = (v) => { m.classList.add('hidden'); $('#mlSend').onclick = $('#mlCancel').onclick = null; resolve(v); };
      $('#mlCancel').onclick = () => done(false);
      $('#mlSend').onclick = async () => {
        const btn = $('#mlSend'), to = $('#mlTo').value.trim(), cc = $('#mlCc').value.trim();
        if (!to) return msg($('#mlMsg'), 'err', 'Укажите адрес получателя.');
        btn.disabled = true; msg($('#mlMsg'), 'info', 'Отправляю…');
        try {
          const attachments = [];
          for (const i of items) attachments.push({ filename: poaFileName(i.d), content: await blobB64(await docxBlob(i.d)) });
          const { data: ses } = await sb.auth.getSession();
          const res = await fetch('/.netlify/functions/send-dov-mail', {
            method: 'POST',
            headers: { 'content-type': 'application/json', apikey: KEY_, Authorization: 'Bearer ' + (ses.session?.access_token || '') },
            body: JSON.stringify({ to, cc, subject: $('#mlSubj').value, text: $('#mlText').value, attachments }),
          });
          const t = await res.text(); let j = {};
          try { j = JSON.parse(t); } catch (_) { throw new Error(res.status === 404 ? 'функция отправки ещё не на сайте — дождитесь деплоя Netlify' : 'HTTP ' + res.status); }
          if (!res.ok) throw new Error(j.error || 'HTTP ' + res.status);
          const sent = [to, cc].filter(Boolean).join(', ');
          const ids = items.map((i) => i.logId).filter(Boolean);
          if (ids.length) await sb.from('poa_log').update({ emailed_at: new Date().toISOString(), emailed_to: sent }).in('id', ids);
          if ($('#mlSave').checked && sup.id && (to !== (sup.emails || '') || cc !== (sup.emails_cc || ''))) {
            await sb.from('poa_suppliers').update({ emails: to, emails_cc: cc || null }).eq('id', sup.id);
            await loadSuppliers();
          }
          btn.disabled = false;
          done(true);
        } catch (e) {
          btn.disabled = false;
          msg($('#mlMsg'), 'err', 'Не отправлено: ' + esc(e.message));
        }
      };
    });
  }
  async function mailCards(cards) {
    // одно письмо на поставщика: все его машины — вложениями
    const groups = new Map();
    for (const card of cards) {
      const it = await issue(card); if (!it) continue;
      const k = String(it.d.supplier_id);
      if (!groups.has(k)) groups.set(k, { items: [], cards: [] });
      groups.get(k).items.push(it); groups.get(k).cards.push(card);
    }
    for (const g of groups.values()) {
      const ok = await openMail(g.items);
      g.cards.forEach((c) => { if (ok) { c.mailed = true; msg($('.out', c), 'ok', 'Отправлено на почту ✓ и записано в журнал.'); } });
    }
  }
  $('#mailAll').onclick = () => mailCards($$('.drv'));

  // ---------- журнал ----------
  function logDoc(r) {
    const s = suppliers.find((x) => x.id === r.supplier_id) || {};
    const drv = drivers.find((x) => x.id === r.driver_id) || {};
    return { ...r, supplier_name: r.supplier_name, contract_no: s.contract_no || '', contract_date: s.contract_date || '',
      goods: s.goods || '', carrier: drv.carrier ?? $('#cCarrier').value };
  }
  async function renderLog() {
    const { data, error } = await sb.from('poa_log').select('*').order('id', { ascending: false }).limit(100);
    const tb = $('#logBody');
    if (error) { tb.innerHTML = `<tr><td colspan="9">${esc(error.message)}</td></tr>`; return; }
    tb.innerHTML = data.map((r) => `<tr>
      <td>${esc(r.doc_no)}</td><td>${poaFmtDate(r.doc_date)}</td><td>${poaFmtDate(r.valid_until)}</td>
      <td>${esc(r.full_name)}</td><td>${esc(r.passport_no)}</td>
      <td>${esc(r.vehicle_make)} ${esc(r.vehicle_plate)}${r.trailer_plate ? ' / ' + esc(r.trailer_plate) : ''}</td>
      <td>${esc(r.supplier_name)}${r.emailed_at ? `<br><span class="tag" title="${esc(r.emailed_to)}">✉ ${poaFmtDate(r.emailed_at)}</span>` : ''}</td>
      <td>${{ open: '<span class="tag" style="background:#e7f0ff;color:#1f5fbf">в пути</span>', arrived: '<span class="tag" style="background:#e7f6ed;color:#1e8a4c">приехала</span>', closed: '<span class="tag">убрана</span>' }[r.status] || ''}</td>
      <td style="white-space:nowrap"><button class="btn sec sm" data-again="${r.id}">Word</button> <button class="btn sec sm" data-mail="${r.id}" title="Отправить на почту">✉</button></td></tr>`).join('') || '<tr><td colspan="9">Пока пусто</td></tr>';
    $$('[data-again]', tb).forEach((b) => (b.onclick = async () => {
      await makeDocx(logDoc(data.find((x) => String(x.id) === b.dataset.again)));
    }));
    $$('[data-mail]', tb).forEach((b) => (b.onclick = async () => {
      const r = data.find((x) => String(x.id) === b.dataset.mail);
      if (await openMail([{ d: logDoc(r), logId: r.id }])) renderLog();
    }));
  }

  // ---------- поставщики ----------
  function renderSuppliers() {
    $('#supBody').innerHTML = suppliers.map((s) => `<tr data-id="${s.id}">
      <td><input data-f="name" value="${esc(s.name)}"></td>
      <td><input data-f="contract_no" value="${esc(s.contract_no)}" style="max-width:130px"></td>
      <td><input data-f="contract_date" type="date" value="${esc(s.contract_date)}"></td>
      <td><input data-f="goods" value="${esc(s.goods)}"></td>
      <td><input data-f="emails" value="${esc(s.emails)}" placeholder="sales@firma.am, logist@firma.am" style="min-width:200px"><input data-f="emails_cc" value="${esc(s.emails_cc)}" placeholder="копия (необязательно)" style="margin-top:4px;min-width:200px"></td>
      <td><select data-f="softstock_supplier_id"><option value="">— не связан —</option>${ssSuppliers.map((x) => `<option value="${x.id}" ${x.id === s.softstock_supplier_id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></td>
      <td><input data-f="active" type="checkbox" ${s.active ? 'checked' : ''} style="width:auto"></td>
      <td><button class="btn sm save">Сохранить</button></td></tr>`).join('');
    $$('#supBody .save').forEach((b) => (b.onclick = async () => {
      const tr = b.closest('tr'), f = (k) => $(`[data-f="${k}"]`, tr);
      const row = { name: f('name').value.trim(), contract_no: f('contract_no').value.trim() || null,
        contract_date: f('contract_date').value || null, goods: f('goods').value.trim() || null, active: f('active').checked,
        softstock_supplier_id: f('softstock_supplier_id').value ? +f('softstock_supplier_id').value : null,
        emails: f('emails').value.trim() || null, emails_cc: f('emails_cc').value.trim() || null };
      if (!row.name) return alert('Укажите название');
      const q = tr.dataset.id === 'new' ? sb.from('poa_suppliers').insert(row) : sb.from('poa_suppliers').update(row).eq('id', tr.dataset.id);
      const { error } = await q;
      if (error) return alert('Ошибка: ' + error.message);
      b.textContent = '✓'; await loadSuppliers(); renderSuppliers();
    }));
  }
  $('#supAdd').onclick = () => {
    suppliers.push({ id: 'new', name: '', contract_no: '', contract_date: '', goods: 'Бумажная основа', active: true });
    renderSuppliers();
    suppliers = suppliers.filter((s) => s.id !== 'new');
  };

  start();
})();
