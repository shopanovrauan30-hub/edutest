// Umumiy yordamchilar (o'quvchi va admin sahifalari uchun)

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// api(yo'l, { method, body, raw, retries }) — xato bo'lsa Error(xabar) tashlaydi.
// retries > 0 bo'lsa, internet uzilganda yoki server band bo'lganda avtomatik qayta uriniladi.
export async function api(path, { method = 'GET', body, raw, retries = 0 } = {}) {
  const headers = { 'X-Requested-With': 'fetch' };
  let payload;
  if (raw !== undefined) { headers['Content-Type'] = 'application/octet-stream'; payload = raw; }
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await fetch(path, { method, headers, body: payload, credentials: 'same-origin', keepalive: payload && payload.length < 60000 && method !== 'GET' });
    } catch (e) {
      if (attempt < retries) { await sleep(Math.min(1000 * 2 ** attempt, 8000)); continue; }
      throw new Error('Internet bilan aloqa yo‘q. Ulanishni tekshirib, qayta urinib ko‘ring.');
    }
    if ([502, 503, 504].includes(res.status) && attempt < retries) { await sleep(Math.min(1000 * 2 ** attempt, 8000)); continue; }
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const err = new Error((data && data.error) || `Xatolik (${res.status})`);
      err.status = res.status;
      throw err;
    }
    return data;
  }
}

// h('div', { class: 'card', onclick: fn }, 'matn', boshqaElement) — xavfsiz element yaratish (matn har doim textContent)
export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v === null || v === undefined) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') el.value = v;
    else if (k === 'checked' || k === 'disabled' || k === 'hidden' || k === 'selected') el[k] = !!v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  const add = (c) => {
    if (c === null || c === undefined || c === false) return;
    if (Array.isArray(c)) c.forEach(add);
    else el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  };
  kids.forEach(add);
  return el;
}

export function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }

export const fmtClock = (sec) => {
  sec = Math.max(0, Math.floor(sec));
  const hh = String(Math.floor(sec / 3600)).padStart(2, '0');
  const mm = String(Math.floor((sec % 3600) / 60)).padStart(2, '0');
  const ss = String(sec % 60).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
};
export const fmtMinSec = (sec) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
export const fmtDate = (ts) => (ts ? new Date(ts + 5 * 3600 * 1000).toISOString().replace('T', ' ').slice(0, 16) : '');

// Yuqori ko'k qism + sariq chiziq (logotip, markaz nomi, "Mock test platformasi")
export function topBar(centerName, rightKids = []) {
  return h('header', { class: 'top' }, h('div', { class: 'top-in' },
    h('div', { class: 'brand' },
      h('img', { src: '/logo.svg', alt: 'Logotip' }),
      h('span', { class: 'brand-name' }, centerName),
      h('span', { class: 'brand-sep' }),
      h('span', { class: 'brand-tag' }, 'Mock test platformasi')),
    h('div', { class: 'top-right' }, rightKids)));
}
export const footer = () => h('footer', { class: 'foot' }, 'Bilim sari bir qadam');

export function passwordField(label, name, placeholder = '') {
  const input = h('input', { type: 'password', name, placeholder, autocomplete: name === 'password' ? 'current-password' : 'new-password', required: true });
  const btn = h('button', { type: 'button', onclick: () => {
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    btn.textContent = show ? 'Yashirish' : 'Ko‘rsatish';
  } }, 'Ko‘rsatish');
  return { input, el: h('label', { class: 'field' }, h('span', null, label), h('div', { class: 'pw' }, input, btn)) };
}

export function textField(label, name, opts = {}) {
  const input = h('input', { type: opts.type || 'text', name, placeholder: opts.placeholder || '', autocomplete: opts.autocomplete || 'off', inputmode: opts.inputmode, maxlength: opts.maxlength, required: opts.required !== false });
  return { input, el: h('label', { class: 'field' }, h('span', null, label), input) };
}

export function note(kind, ...kids) { return h('div', { class: `note ${kind}` }, kids); }

export function images(ids) {
  return (ids || []).map((id) => h('img', { class: 'qimg', src: `/api/asset/${id}`, alt: 'Savol rasmi' }));
}
