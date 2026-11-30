// O'quvchi sahifalari: kirish, ro'yxat, kabinet, test, natija
import { api, h, clear, sleep, fmtClock, fmtMinSec, fmtDate, topBar, footer, passwordField, textField, note, images } from './common.js';

const app = document.getElementById('app');
let cfg = { center_name: 'EduTest', require_telegram: true };
let me = null;
let cleanups = [];
const onLeave = (fn) => cleanups.push(fn);

function show(...nodes) {
  clear(app);
  app.className = '';
  app.append(...nodes);
}
function shell(content, { nav = null, right = [] } = {}) {
  const main = h('main', null, content);
  show(topBar(cfg.center_name, right), main, footer());
  return main;
}
const go = (hash) => { location.hash = hash; };
const unauth = () => { me = null; if (location.hash === '#/login') route(); else go('#/login'); };

async function logout() {
  try { await api('/api/logout', { method: 'POST' }); } catch { /* e'tiborsiz */ }
  me = null;
  go('#/login');
}

function userBar() {
  return [
    h('span', { class: 'chip' }, `${me.user.first_name} ${me.user.last_name}`),
    h('button', { class: 'toplink', onclick: logout }, 'Chiqish'),
  ];
}

// ---------- Kirish ----------
function loginPage() {
  const err = h('div');
  const phone = textField('Telefon raqami', 'phone', { type: 'tel', placeholder: '90 123 45 67', inputmode: 'tel', autocomplete: 'username' });
  const pw = passwordField('Parol', 'password', 'Parolingiz');
  const btn = h('button', { class: 'btn primary wide', type: 'submit' }, 'Kirish');
  const forgot = h('div');
  const form = h('form', { onsubmit: async (e) => {
    e.preventDefault();
    clear(err);
    btn.disabled = true;
    try {
      const r = await api('/api/login', { method: 'POST', body: { phone: phone.input.value, password: pw.input.value } });
      if (r.admin) { location.href = '/admin#/dashboard'; return; } // admin raqami va paroli: admin panelga o'tadi
      me = await api('/api/me');
      go('#/cabinet');
    } catch (ex) { err.append(note('err', ex.message)); btn.disabled = false; }
  } }, phone.el, pw.el, btn);
  const main = shell(h('div', { class: 'auth' },
    h('div', { class: 'hero' }, h('img', { src: '/hero.svg', alt: '' })),
    h('div', { class: 'card box' },
      h('h1', null, 'Tizimga kirish'),
      h('p', { class: 'muted' }, 'Telefon raqamingiz va parolingizni kiriting'),
      err, form,
      h('div', { class: 'linkrow' }, h('button', { class: 'link', type: 'button', onclick: () => {
        clear(forgot);
        forgot.append(note('warn', 'Parolni o‘qituvchi (administrator) yangilab beradi. Telefon raqamingiz bilan o‘qituvchiga murojaat qiling.'));
      } }, 'Parolni unutdingizmi?')), forgot,
      h('div', { class: 'linkrow' }, 'Hisobingiz yo‘qmi? ', h('a', { href: '#/register' }, 'Ro‘yxatdan o‘tish')))), {
    right: [h('a', { class: 'toplink', href: '#/register' }, 'Ro‘yxatdan o‘tish'), h('a', { class: 'toplink', href: '#/login' }, 'Kirish')],
  });
  phone.input.focus();
  return main;
}

// ---------- Ro'yxatdan o'tish ----------
function registerPage() {
  const err = h('div');
  const first = textField('Ism', 'first_name', { autocomplete: 'given-name', maxlength: 40 });
  const last = textField('Familiya', 'last_name', { autocomplete: 'family-name', maxlength: 40 });
  const phone = textField('Telefon raqami', 'phone', { type: 'tel', placeholder: '90 123 45 67', inputmode: 'tel', autocomplete: 'tel' });
  const tg = textField('Telegram foydalanuvchi nomi', 'telegram', { placeholder: '@ali_uz', required: cfg.require_telegram, maxlength: 40 });
  const pw = passwordField('Parol (kamida 6 belgi)', 'password');
  const pw2 = passwordField('Parolni takrorlang', 'password2');
  const btn = h('button', { class: 'btn primary wide', type: 'submit' }, 'Ro‘yxatdan o‘tish');
  const form = h('form', { onsubmit: async (e) => {
    e.preventDefault();
    clear(err);
    btn.disabled = true;
    try {
      await api('/api/register', { method: 'POST', body: {
        first_name: first.input.value, last_name: last.input.value, phone: phone.input.value, telegram: tg.input.value,
        password: pw.input.value, password2: pw2.input.value,
      } });
      me = await api('/api/me');
      go('#/cabinet');
    } catch (ex) { err.append(note('err', ex.message)); btn.disabled = false; window.scrollTo(0, 0); }
  } }, h('div', { class: 'two' }, first.el, last.el), h('div', { class: 'two' }, phone.el, tg.el), h('div', { class: 'two' }, pw.el, pw2.el), btn);
  return shell(h('div', { class: 'auth' },
    h('div', { class: 'hero' }, h('img', { src: '/hero.svg', alt: '' })),
    h('div', { class: 'card box', style: 'max-width:640px' },
      h('h1', null, 'Ro‘yxatdan o‘tish'),
      h('p', { class: 'muted' }, 'Shaxsiy kabinet uchun ma’lumotlaringizni kiriting'),
      err, form,
      h('div', { class: 'linkrow' }, 'Avval hisobingiz bormi? ', h('a', { href: '#/login' }, 'Kirish')))), {
    right: [h('a', { class: 'toplink', href: '#/login' }, 'Kirish')],
  });
}

// ---------- Kabinet (yon panel bilan) ----------
function cabinetShell(active, content) {
  const nav = [['cabinet', '🏠', 'Kabinet'], ['results', '📊', 'Natijalarim'], ['profile', '👤', 'Profil']];
  const side = h('nav', { class: 'side' }, nav.map(([k, ico, label]) => h('button', { class: active === k ? 'on' : '', onclick: () => go(`#/${k}`) }, h('span', { class: 'ico' }, ico), label)),
    h('button', { onclick: logout }, h('span', { class: 'ico' }, '⎋'), 'Chiqish'));
  return shell(h('div', { class: 'layout' }, side, h('div', null, content)), { right: userBar() });
}

async function cabinetPage() {
  const content = h('div', null, h('div', { class: 'loading' }, 'Yuklanmoqda…'));
  cabinetShell('cabinet', content);
  let groups;
  try {
    [me, groups] = await Promise.all([api('/api/me'), api('/api/groups')]);
  } catch (ex) { if (ex.status === 401) return unauth(); clear(content); content.append(note('err', ex.message)); return; }
  const u = me.user;
  clear(content);
  content.append(h('div', { class: 'card' }, h('div', { class: 'profile' },
    h('div', { class: 'avatar' }, (u.first_name[0] || '?').toUpperCase()),
    h('div', null, h('h2', { style: 'margin:0' }, `${u.first_name} ${u.last_name}`), h('div', { class: 'muted' }, `+${u.phone}${u.telegram ? '  |  ' + u.telegram : ''}`)))));

  if (me.open_attempt) {
    content.append(h('div', { class: 'note warn' }, h('div', { class: 'row' },
      h('div', null, h('b', null, 'Tugallanmagan testingiz bor. '), 'Vaqt ketmoqda — davom ettiring.'),
      h('button', { class: 'btn yellow', onclick: () => go(`#/test/${me.open_attempt}`) }, 'Testni davom ettirish'))));
  }

  const startBox = h('div');
  let selected = null;
  const cardsEl = h('div', { class: 'groups' });
  const drawCards = () => {
    clear(cardsEl);
    for (const g of groups) {
      const t = g.test;
      const state = !t ? h('span', { class: 'badge none' }, 'Test yuklanmagan') : t.status === 'open' ? h('span', { class: 'badge open' }, 'Test ochiq') : h('span', { class: 'badge closed' }, 'Test yopilgan');
      cardsEl.append(h('div', { class: `gcard${g.is_other ? ' other' : ''}${selected === g.id ? ' sel' : ''}` },
        h('div', { class: 'gname' }, g.name),
        h('div', { class: 'muted' }, g.schedule || (g.is_other ? 'Har doim' : '')),
        t ? h('div', { class: 'muted', style: 'font-size:.9rem' }, `${t.question_count} ta savol · ${t.duration_min} daqiqa`) : null,
        h('div', null, state),
        h('button', { class: 'btn primary sm', disabled: !t || t.status !== 'open', onclick: () => { selected = g.id; drawCards(); drawStart(g); } }, 'Tanlash')));
    }
  };
  const drawStart = (g) => {
    clear(startBox);
    const err = h('div');
    const code = h('input', { type: 'text', placeholder: 'Guruh kodi', autocomplete: 'off', autocapitalize: 'characters', maxlength: 30 });
    const btn = h('button', { class: 'btn primary', type: 'submit' }, 'Testni boshlash');
    startBox.append(h('div', { class: 'card' },
      h('h3', null, `${g.name} — ${g.schedule || 'test'}`),
      h('p', { class: 'muted' }, `Test davomiyligi: ${g.test.duration_min} daqiqa · Savollar: ${g.test.question_count} ta`),
      h('div', { class: 'note warn' }, h('b', null, 'Diqqat: '), 'test vaqti boshlangach to‘xtamaydi, sahifani yangilasangiz ham davom etadi. Test paytida boshqa oyna yoki ilovaga o‘tsangiz, bu sanaladi va o‘qituvchiga ko‘rinadi.'),
      err,
      h('form', { onsubmit: async (e) => {
        e.preventDefault();
        clear(err);
        btn.disabled = true;
        try {
          const t = await api('/api/attempts/start', { method: 'POST', body: { group_id: g.id, code: code.value } });
          go(`#/test/${t.id}`);
        } catch (ex) { err.append(note('err', ex.message)); btn.disabled = false; }
      } }, h('label', { class: 'field' }, h('span', null, 'O‘qituvchi darsda aytgan guruh kodi'), code), btn)));
    code.focus();
    startBox.scrollIntoView({ block: 'nearest' });
  };
  content.append(h('h2', null, '👥 Guruhingizni tanlang'), cardsEl, startBox);
  drawCards();
}

async function resultsPage() {
  const content = h('div', null, h('div', { class: 'loading' }, 'Yuklanmoqda…'));
  cabinetShell('results', content);
  try { me = await api('/api/me'); } catch (ex) { if (ex.status === 401) return unauth(); }
  clear(content);
  content.append(h('h1', null, 'Natijalarim'));
  if (!me.attempts.length) return content.append(h('div', { class: 'card muted' }, 'Hali test topshirmagansiz.'));
  content.append(h('div', { class: 'tblwrap' }, h('table', { class: 'tbl' },
    h('thead', null, h('tr', null, ['Guruh', 'Urinish', 'Ball', 'Foiz', 'Sana', ''].map((t) => h('th', null, t)))),
    h('tbody', null, me.attempts.map((a) => h('tr', null,
      h('td', null, a.group_name), h('td', null, a.attempt_no),
      h('td', null, a.finished ? `${a.score} / ${a.max_score}` : 'Davom etmoqda'),
      h('td', null, a.finished ? `${a.percent}%` : ''),
      h('td', null, a.finished ? fmtDate(a.finished_at) : ''),
      h('td', null, h('button', { class: 'btn sm', onclick: () => go(a.finished ? `#/result/${a.id}` : `#/test/${a.id}`) }, a.finished ? 'Ko‘rish' : 'Davom ettirish'))))))));
}

function profilePage() {
  const u = me.user;
  cabinetShell('profile', h('div', null, h('h1', null, 'Profil'),
    h('div', { class: 'card' }, h('div', { class: 'kv' },
      h('b', null, 'Ism'), h('span', null, u.first_name), h('b', null, 'Familiya'), h('span', null, u.last_name),
      h('b', null, 'Telefon'), h('span', null, '+' + u.phone), h('b', null, 'Telegram'), h('span', null, u.telegram || '—')),
    h('p', { class: 'muted' }, 'Parolni o‘zgartirish kerak bo‘lsa, o‘qituvchiga murojaat qiling.'))));
}

// ---------- Test ----------
async function testPage(id) {
  show(h('div', { class: 'loading' }, 'Test yuklanmoqda…'));
  let t;
  try { t = await api(`/api/attempts/${id}`); } catch (ex) {
    if (ex.status === 401) return unauth();
    return shell(h('div', null, note('err', ex.message), h('button', { class: 'btn', onclick: () => go('#/cabinet') }, 'Kabinetga qaytish')));
  }
  if (t.finished) return go(`#/result/${id}`);

  const answers = t.answers.slice();
  const N = t.questions.length;
  let cur = 0;
  let tab = t.tab_switches || 0;
  const offset = t.server_now - Date.now();
  let finishing = false;
  let dirty = false;
  let saving = false;
  let saveTimer = null;

  const timerEl = h('span', { class: 'timer' }, '--:--:--');
  const finishBtn = h('button', { class: 'btn yellow sm', onclick: () => finish(false) }, 'Testni yakunlash');
  const tabBanner = h('div', { class: 'tabwarn', hidden: true });
  const gridEl = h('div', { class: 'qgrid' });
  const qEl = h('div');
  shell(h('div', { class: 'testwrap' },
    h('aside', { class: 'qnav' }, h('b', null, 'Savollar ro‘yxati'), gridEl,
      h('div', { class: 'legend' },
        h('div', null, h('i', { style: 'background:#12326B' }), 'Javob berilgan'),
        h('div', null, h('i', { style: 'background:#e9edf6;border:2px solid #c5cfe4' }), 'Javob berilmagan'),
        h('div', null, h('i', { style: 'background:#F5B51B' }), 'Hozirgi savol'))),
    h('div', null, tabBanner, qEl)), { right: [timerEl, finishBtn] });

  const drawGrid = () => {
    clear(gridEl);
    answers.forEach((a, i) => gridEl.append(h('button', { class: `qdot${a != null ? ' ans' : ''}${i === cur ? ' cur' : ''}`, onclick: () => { cur = i; drawQ(); drawGrid(); } }, i + 1)));
  };
  const drawQ = () => {
    const q = t.questions[cur];
    clear(qEl);
    const opts = q.options.map((o, i) => h('label', { class: `opt${answers[cur] === i ? ' sel' : ''}` },
      h('input', { type: 'radio', name: 'opt', checked: answers[cur] === i, onchange: () => { answers[cur] = i; dirty = true; scheduleSave(); drawGrid(); drawQ(); } }),
      h('span', { class: 'letter' }, 'ABCDEFGH'[i] + ')'),
      h('span', null, o.t ? h('span', { class: 'otext' }, o.t) : null, images(o.i))));
    qEl.append(h('div', { class: 'qcard' },
      h('div', { class: 'qhead' }, h('b', null, `${cur + 1}-savol (${N})`), h('span', { class: 'ball' }, `${q.ball} ball`)),
      q.text ? h('div', { class: 'qtext' }, q.text) : null, images(q.imgs),
      h('div', { class: 'opts' }, opts),
      answers[cur] != null ? h('button', { class: 'link', type: 'button', onclick: () => { answers[cur] = null; dirty = true; scheduleSave(); drawGrid(); drawQ(); } }, 'Javobni tozalash') : null,
      h('div', { class: 'navbtns' },
        h('button', { class: 'btn', disabled: cur === 0, onclick: () => { cur--; drawQ(); drawGrid(); window.scrollTo(0, 0); } }, '← Oldingi'),
        h('button', { class: 'btn primary', disabled: cur === N - 1, onclick: () => { cur++; drawQ(); drawGrid(); window.scrollTo(0, 0); } }, 'Keyingi →'))));
  };
  drawGrid(); drawQ();

  // Javoblarni serverga saqlash (kam so'rov: kechiktirib, bittalab; xatoda keyingi safar qayta uriniladi)
  function scheduleSave() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => { saveTimer = null; doSave(); }, 2000);
  }
  async function doSave() {
    if (saving || !dirty || finishing) return;
    saving = true;
    const snapshot = JSON.stringify(answers);
    dirty = false;
    try {
      await api(`/api/attempts/${id}/save`, { method: 'POST', body: { answers, tab }, retries: 2 });
    } catch (ex) {
      dirty = true; // keyingi urinishda qayta yuboriladi
      if (ex.status === 401 || ex.status === 404) { /* sessiya tugagan bo'lishi mumkin */ }
    } finally { saving = false; void snapshot; }
  }
  const saveLoop = setInterval(() => { if (dirty) doSave(); }, 15000);

  async function finish(auto) {
    if (finishing) return;
    if (!auto) {
      const blank = answers.filter((a) => a == null).length;
      const msg = blank ? `Javob berilmagan savollar: ${blank} ta. Baribir yakunlaysizmi?` : 'Testni yakunlaysizmi? Keyin javoblarni o‘zgartirib bo‘lmaydi.';
      if (!confirm(msg)) return;
    }
    finishing = true;
    clearInterval(tick); clearInterval(saveLoop); clearTimeout(saveTimer);
    const overlay = h('div', { class: 'overlay' }, h('div', { class: 'card' }, h('h2', null, auto ? 'Vaqt tugadi' : 'Yuborilmoqda…'), h('p', { class: 'muted' }, 'Javoblaringiz yuborilmoqda, sahifani yopmang.')));
    document.body.append(overlay);
    for (let n = 0; ; n++) {
      try {
        await api(`/api/attempts/${id}/finish`, { method: 'POST', body: { answers, tab }, retries: 3 });
        break;
      } catch (ex) {
        if (ex.status && ex.status < 500 && ex.status !== 429) break; // masalan, test allaqachon yakunlangan
        await sleep(Math.min(2000 * (n + 1), 10000)); // internet qaytguncha urinishda davom etamiz
      }
    }
    overlay.remove();
    go(`#/result/${id}`);
  }

  const tick = setInterval(() => {
    const left = (t.deadline - (Date.now() + offset)) / 1000;
    timerEl.textContent = fmtClock(left);
    timerEl.classList.toggle('low', left < 300);
    if (left <= 0) finish(true);
  }, 500);

  // Boshqa oynaga o'tishlarni sanash
  let away = false;
  const leave = () => {
    if (away || finishing) return;
    away = true; tab++; dirty = true;
    tabBanner.hidden = false;
    tabBanner.textContent = `Siz test oynasidan ${tab} marta chiqdingiz. Bu qayd etiladi va o‘qituvchiga ko‘rinadi.`;
    scheduleSave();
  };
  const back = () => { away = false; };
  const onVis = () => (document.hidden ? leave() : back());
  document.addEventListener('visibilitychange', onVis);
  window.addEventListener('blur', leave);
  window.addEventListener('focus', back);
  const beforeUnload = (e) => { if (!finishing) { e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('beforeunload', beforeUnload);
  const pageHide = () => { if (dirty && !finishing) doSave(); };
  window.addEventListener('pagehide', pageHide);
  if (tab > 0) { tabBanner.hidden = false; tabBanner.textContent = `Siz test oynasidan ${tab} marta chiqdingiz. Bu qayd etiladi va o‘qituvchiga ko‘rinadi.`; }

  onLeave(() => {
    clearInterval(tick); clearInterval(saveLoop); clearTimeout(saveTimer);
    document.removeEventListener('visibilitychange', onVis);
    window.removeEventListener('blur', leave);
    window.removeEventListener('focus', back);
    window.removeEventListener('beforeunload', beforeUnload);
    window.removeEventListener('pagehide', pageHide);
  });
}

// ---------- Natija ----------
async function resultPage(id) {
  let r;
  try { r = await api(`/api/attempts/${id}`); } catch (ex) { if (ex.status === 401) return unauth(); return shell(note('err', ex.message)); }
  if (!r.finished) return go(`#/test/${id}`);
  shell(h('div', { class: 'card result' },
    h('div', { class: 'trophy' }, '🏆'),
    h('h1', null, '✅ Test yakunlandi!'),
    h('p', { class: 'muted' }, `${r.group_name} · ${r.attempt_no}-urinish`),
    h('div', { class: 'stats' },
      h('div', { class: 'stat' }, h('div', { class: 'l' }, 'Umumiy ball'), h('div', { class: 'v' }, `${r.score} / ${r.max_score}`)),
      h('div', { class: 'stat' }, h('div', { class: 'l' }, 'Foiz'), h('div', { class: 'v' }, `${r.percent}%`)),
      h('div', { class: 'stat' }, h('div', { class: 'l' }, 'Sarflangan vaqt'), h('div', { class: 'v' }, fmtMinSec(r.spent_sec)))),
    h('p', { class: 'muted' }, `To‘g‘ri: ${r.correct} · Xato: ${r.wrong} · Javobsiz: ${r.blank}`),
    r.review_ready ? null : note('warn', 'To‘g‘ri javoblar test yopilgach va hamma o‘quvchi yakunlagach ko‘rinadi.'),
    h('div', { class: 'row', style: 'justify-content:center;margin-top:1rem' },
      h('button', { class: 'btn primary', onclick: () => go(`#/review/${id}`) }, 'Javoblaringizni ko‘rish'),
      h('button', { class: 'btn', onclick: () => go('#/cabinet') }, 'Kabinetga qaytish'))), { right: userBar() });
}

async function reviewPage(id) {
  const content = h('div', null, h('div', { class: 'loading' }, 'Yuklanmoqda…'));
  shell(content, { right: me ? userBar() : [] });
  let r;
  try { r = await api(`/api/attempts/${id}/review`); } catch (ex) {
    if (ex.status === 401) return unauth();
    clear(content);
    return content.append(note('warn', ex.message), h('button', { class: 'btn', onclick: () => go(`#/result/${id}`) }, '← Natijaga qaytish'));
  }
  clear(content);
  content.append(h('div', { class: 'row' }, h('h1', null, `Javoblaringiz — ${r.group_name}`), h('button', { class: 'btn', onclick: () => go(`#/result/${id}`) }, '← Natijaga qaytish')),
    h('p', { class: 'muted' }, `Umumiy ball: ${r.score} / ${r.max_score}`));
  r.questions.forEach((q, qi) => {
    content.append(h('div', { class: 'qcard', style: 'margin-bottom:1rem' },
      h('div', { class: 'qhead' }, h('b', null, `${qi + 1}-savol`), h('span', { class: 'ball' }, `${q.ball} ball`)),
      q.text ? h('div', { class: 'qtext' }, q.text) : null, images(q.imgs),
      h('div', { class: 'opts' }, q.options.map((o, i) => {
        const good = i === q.correct;
        const bad = q.chosen === i && !good;
        return h('div', { class: `opt${good ? ' good' : ''}${bad ? ' bad' : ''}` },
          h('span', { class: 'letter' }, 'ABCDEFGH'[i] + ')'),
          h('span', null, o.t ? h('span', { class: 'otext' }, o.t) : null, images(o.i)),
          good ? h('span', { class: 'tag', style: 'color:#1b7f3b' }, q.chosen === i ? '✔ Sizning javobingiz — to‘g‘ri' : '✔ To‘g‘ri javob') : null,
          bad ? h('span', { class: 'tag', style: 'color:#c62828' }, '✘ Sizning javobingiz') : null);
      })),
      q.chosen == null ? h('div', { class: 'err-text' }, 'Javob berilmagan') : null));
  });
}

// ---------- Yo'naltirish ----------
async function route() {
  cleanups.forEach((f) => f()); cleanups = [];
  const hash = location.hash.slice(1) || '/';
  const parts = hash.split('/').filter(Boolean);
  const page = parts[0] || '';
  const arg = parts[1];
  if (!me) { try { me = await api('/api/me'); } catch { me = { user: null }; } }
  const authed = !!me.user;
  if (!authed) {
    if (page === 'register') return registerPage();
    return loginPage();
  }
  switch (page) {
    case 'results': return resultsPage();
    case 'profile': return profilePage();
    case 'test': return testPage(Number(arg));
    case 'result': return resultPage(Number(arg));
    case 'review': return reviewPage(Number(arg));
    case 'login': case 'register': case 'cabinet': case '': default: return cabinetPage();
  }
}

(async () => {
  try { cfg = await api('/api/config'); } catch { /* standart nom */ }
  document.title = `${cfg.center_name} — Mock test platformasi`;
  window.addEventListener('hashchange', route);
  route();
})();
