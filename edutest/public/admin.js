// Admin panel: dashboard, guruhlar, testlar bazasi, natijalar, o'quvchilar, sozlamalar
import { api, h, clear, topBar, footer, passwordField, note, images } from './common.js';

const app = document.getElementById('app');
let centerName = 'EduTest';

function show(...nodes) { clear(app); app.className = ''; app.append(...nodes); }
const go = (hash) => { location.hash = hash; };

async function logout() {
  try { await api('/api/admin/logout', { method: 'POST' }); } catch { /* e'tiborsiz */ }
  go('#/login');
  route();
}
const errBox = (el, ex) => { clear(el); el.append(note('err', ex.message)); };
const okBox = (el, msg) => { clear(el); el.append(note('ok', msg)); };

// ---------- Kirish ----------
function loginPage() {
  const err = h('div');
  const pw = passwordField('Admin paroli', 'password', 'Parol');
  const btn = h('button', { class: 'btn primary wide', type: 'submit' }, 'Kirish');
  show(topBar(centerName, [h('span', { class: 'chip' }, 'Admin panel')]),
    h('main', null, h('div', { class: 'auth', style: 'grid-template-columns:1fr' },
      h('div', { class: 'card box' }, h('h1', null, 'Admin panelga kirish'), h('p', { class: 'muted' }, 'Admin parolini kiriting'), err,
        h('form', { onsubmit: async (e) => {
          e.preventDefault(); clear(err); btn.disabled = true;
          try { await api('/api/admin/login', { method: 'POST', body: { password: pw.input.value } }); go('#/dashboard'); route(); } catch (ex) { errBox(err, ex); btn.disabled = false; }
        } }, pw.el, btn)))), footer());
  pw.input.focus();
}

// ---------- Umumiy sahifa qobig'i ----------
const NAV = [['dashboard', '📋', 'Dashboard'], ['groups', '👥', 'Guruhlar'], ['tests', '📄', 'Testlar bazasi'], ['results', '📊', 'Natijalar'], ['students', '🎓', 'O‘quvchilar'], ['settings', '⚙️', 'Sozlamalar']];
function layout(active, content) {
  const side = h('nav', { class: 'side' }, NAV.map(([k, ico, label]) => h('button', { class: active === k ? 'on' : '', onclick: () => go(`#/${k}`) }, h('span', { class: 'ico' }, ico), label)),
    h('button', { onclick: logout }, h('span', { class: 'ico' }, '⎋'), 'Chiqish'));
  show(topBar(centerName, [h('span', { class: 'chip' }, '👑 Admin panel')]), h('main', null, h('div', { class: 'layout' }, side, content)), footer());
}
const loading = () => h('div', { class: 'loading' }, 'Yuklanmoqda…');
const statusBadge = (t) => (!t ? h('span', { class: 'badge none' }, 'Test yo‘q') : t.status === 'open' ? h('span', { class: 'badge open' }, 'Ochiq') : h('span', { class: 'badge closed' }, 'Yopilgan'));

// ---------- Dashboard ----------
async function dashboardPage() {
  const content = h('div', null, h('h1', null, 'Dashboard'), loading());
  layout('dashboard', content);
  const d = await api('/api/admin/dashboard');
  clear(content);
  const stat = (v, l) => h('div', { class: 'stat' }, h('div', { class: 'v' }, v), h('div', { class: 'l' }, l));
  content.append(h('h1', null, 'Dashboard'),
    h('div', { class: 'stats' }, stat(d.students, 'Ro‘yxatdan o‘tganlar'), stat(d.groups, 'Guruhlar'), stat(d.open_tests, 'Ochiq testlar'), stat(d.running, 'Hozir ishlayotganlar'), stat(d.finished, 'Topshirilgan testlar')),
    d.groups <= 1 ? note('warn', 'Avval "Guruhlar" bo‘limida guruhlaringizni qo‘shing, so‘ng "Testlar bazasi"da har guruhga Word test yuklang.') : null,
    d.telegram ? (d.tg_pending ? note('warn', `Telegramga yuborilmagan natijalar: ${d.tg_pending} ta. "Sozlamalar"da qayta yuborishingiz mumkin.`) : note('ok', 'Telegram ulangan, natijalar chatingizga kelmoqda.'))
      : note('warn', 'Telegram ulanmagan (ixtiyoriy). Natijalar chatingizga kelishi uchun "Sozlamalar" bo‘limiga qarang.'));
}

// ---------- Guruhlar ----------
async function groupsPage() {
  const content = h('div', null, h('h1', null, 'Guruhlar'), loading());
  layout('groups', content);
  const draw = async () => {
    const groups = await api('/api/admin/groups');
    clear(content);
    const err = h('div');
    const name = h('input', { type: 'text', placeholder: 'Guruh nomi (masalan: 5-A)', maxlength: 80 });
    const sched = h('input', { type: 'text', placeholder: 'Dars vaqti (masalan: 14:00 – 15:00)', maxlength: 80 });
    content.append(h('h1', null, 'Guruhlar'), h('p', { class: 'muted' }, 'Guruh nomi va vaqti o‘quvchi kabinetida karta ko‘rinishida chiqadi. Ro‘yxat oxirida doim "Boshqalar uchun" turadi.'),
      h('div', { class: 'card' }, h('h3', null, 'Yangi guruh qo‘shish'), err,
        h('div', { class: 'filters' }, name, sched, h('button', { class: 'btn primary', onclick: async () => {
          try { await api('/api/admin/groups', { method: 'POST', body: { name: name.value, schedule: sched.value } }); await draw(); } catch (ex) { errBox(err, ex); }
        } }, '+ Qo‘shish'))),
      h('div', { class: 'grid2' }, groups.map((g) => {
        const n = h('input', { type: 'text', value: g.name, maxlength: 80 });
        const s = h('input', { type: 'text', value: g.schedule, maxlength: 80 });
        const e2 = h('div');
        return h('div', { class: 'card' }, h('div', { class: 'row' }, h('h3', null, g.name), statusBadge(g.test)), e2,
          h('label', { class: 'field' }, h('span', null, 'Nomi'), n), h('label', { class: 'field' }, h('span', null, 'Dars vaqti'), s),
          h('div', { class: 'row' },
            h('button', { class: 'btn primary sm', onclick: async () => { try { await api(`/api/admin/groups/${g.id}`, { method: 'PUT', body: { name: n.value, schedule: s.value } }); await draw(); } catch (ex) { errBox(e2, ex); } } }, 'Saqlash'),
            g.is_other ? h('span', { class: 'muted' }, 'O‘chirib bo‘lmaydi') : h('button', { class: 'btn danger sm', onclick: async () => {
              if (!confirm(`"${g.name}" guruhini o‘chirasizmi?`)) return;
              try { await api(`/api/admin/groups/${g.id}`, { method: 'DELETE' }); await draw(); } catch (ex) { errBox(e2, ex); }
            } }, 'O‘chirish')));
      })));
  };
  await draw();
}

// ---------- Testlar bazasi ----------
async function testsPage() {
  const content = h('div', null, h('h1', null, 'Testlar bazasi'), loading());
  layout('tests', content);
  const draw = async () => {
    const groups = await api('/api/admin/groups');
    clear(content);
    content.append(h('div', { class: 'row' }, h('h1', null, 'Testlar bazasi'), h('a', { class: 'btn', href: '/api/admin/template.docx' }, '⬇ Word shablonini yuklab olish')),
      h('p', { class: 'muted' }, 'Har guruhga alohida Word (.docx) fayl yuklang. Yangi test eskisini almashtiradi, eski natijalar saqlanib qoladi. Format: "1. [2] Savol matni", variantlar A) B) C) D), to‘g‘ri javob oldiga * qo‘yiladi.'),
      h('div', { class: 'grid2' }, groups.map((g) => groupTestCard(g, draw))));
  };
  await draw();
}

function groupTestCard(g, redraw) {
  const t = g.test;
  const msg = h('div');
  const file = h('input', { type: 'file', accept: '.docx,.txt' });
  const dur = h('input', { type: 'number', min: 1, max: 300, value: t ? t.duration_min : 30 });
  const code = h('input', { type: 'text', maxlength: 30, placeholder: 'masalan: 5A-2026' });
  const shuf = h('input', { type: 'checkbox', checked: t ? t.shuffle_options : true });
  const upBtn = h('button', { class: 'btn primary', onclick: async () => {
    clear(msg);
    const f = file.files[0];
    if (!f) return errBox(msg, new Error('Avval Word faylni tanlang'));
    upBtn.disabled = true; upBtn.textContent = 'Yuklanmoqda…';
    try {
      const q = new URLSearchParams({ duration: dur.value, code: code.value, shuffle: shuf.checked ? '1' : '0', fname: f.name });
      const r = await api(`/api/admin/groups/${g.id}/tests?${q}`, { method: 'POST', raw: await f.arrayBuffer() });
      await redraw();
      // yangi karta chizilgach natijani ko'rsatish uchun vaqtincha xabarni sahifa tepasiga qo'yamiz
      showUploadReport(r);
    } catch (ex) { errBox(msg, ex); upBtn.disabled = false; upBtn.textContent = 'Yuklash'; }
  } }, 'Yuklash');

  const preview = h('div');
  const edit = h('div');
  const parts = [h('div', { class: 'row' }, h('h3', null, `${g.name}${g.schedule ? ' — ' + g.schedule : ''}`), statusBadge(t))];
  if (t) {
    parts.push(h('div', { class: 'kv' },
      h('b', null, 'Fayl'), h('span', null, t.filename || '—'),
      h('b', null, 'Savollar'), h('span', null, `${t.question_count} ta (jami ${t.total_ball} ball)`),
      h('b', null, 'Davomiyligi'), h('span', null, `${t.duration_min} daqiqa`),
      h('b', null, 'Guruh kodi'), h('span', null, h('b', { style: 'color:#12326B' }, t.code)),
      h('b', null, 'Variantlar'), h('span', null, t.shuffle_options ? 'aralashtiriladi' : 'aralashtirilmaydi'),
      h('b', null, 'Topshirgan'), h('span', null, `${t.finished} ta${t.running ? ` (hozir ishlayotgan: ${t.running})` : ''}`)));
    const btns = [h('button', { class: 'btn sm', onclick: async () => {
      if (preview.firstChild) return clear(preview);
      try { renderPreview(preview, await api(`/api/admin/tests/${t.id}/questions`)); } catch (ex) { errBox(preview, ex); }
    } }, '👁 Savollarni ko‘rish')];
    if (t.status === 'open') {
      btns.push(h('button', { class: 'btn sm', onclick: () => {
        if (edit.firstChild) return clear(edit);
        const c2 = h('input', { type: 'text', value: t.code, maxlength: 30 });
        const d2 = h('input', { type: 'number', min: 1, max: 300, value: t.duration_min });
        const s2 = h('input', { type: 'checkbox', checked: t.shuffle_options });
        const e3 = h('div');
        edit.append(h('div', { class: 'card flat', style: 'background:#f7f9fd' }, e3,
          h('label', { class: 'field' }, h('span', null, 'Guruh kodi'), c2), h('label', { class: 'field' }, h('span', null, 'Davomiyligi (daqiqa)'), d2),
          h('label', { class: 'check' }, s2, 'Variantlarni aralashtirish'),
          h('button', { class: 'btn primary sm', onclick: async () => {
            try { await api(`/api/admin/tests/${t.id}`, { method: 'PUT', body: { code: c2.value, duration_min: Number(d2.value), shuffle_options: s2.checked } }); await redraw(); } catch (ex) { errBox(e3, ex); }
          } }, 'Saqlash')));
      } }, '✏️ Kod / vaqtni o‘zgartirish'));
      btns.push(h('button', { class: 'btn danger sm', onclick: async () => {
        if (!confirm('Testni yopasizmi? Yopilgan testni yangi boshlab bo‘lmaydi va unga qayta ruxsat berilmaydi. Boshlaganlar o‘z vaqtida yakunlaydi.')) return;
        try { await api(`/api/admin/tests/${t.id}/close`, { method: 'POST' }); await redraw(); } catch (ex) { errBox(msg, ex); }
      } }, '⛔ Testni yopish'));
    }
    parts.push(h('div', { class: 'row', style: 'justify-content:flex-start' }, btns), edit, preview);
  } else parts.push(h('p', { class: 'muted' }, 'Bu guruh uchun test hali yuklanmagan.'));
  parts.push(h('hr', { style: 'border:0;border-top:1px solid #d9e0ee;margin:1rem 0' }),
    h('b', null, t ? 'Yangi test yuklash (eskisini almashtiradi)' : 'Test yuklash'), msg,
    h('label', { class: 'field' }, h('span', null, 'Word fayl (.docx)'), file),
    h('div', { class: 'two' }, h('label', { class: 'field' }, h('span', null, 'Davomiyligi (daqiqa)'), dur), h('label', { class: 'field' }, h('span', null, 'Guruh kodi'), code)),
    h('label', { class: 'check' }, shuf, 'Variantlarni aralashtirish'), upBtn);
  return h('div', { class: 'card' }, parts);
}

function renderPreview(el, qs) {
  clear(el);
  el.append(h('div', { style: 'max-height:420px;overflow:auto;margin-top:.6rem' }, qs.map((q) => h('div', { class: 'qprev' },
    h('b', null, `${q.num}. `), q.text ? q.text : '(rasmli savol)', h('span', { class: 'ball', style: 'margin-left:.5rem' }, `${q.ball} ball`), images(q.imgs),
    q.options.map((o, i) => h('div', { class: `o${i === q.correct ? ' c' : ''}` }, `${'ABCDEFGH'[i]}) ${o.t}${i === q.correct ? '  ✔' : ''}`, images(o.i)))))));
}

function showUploadReport(r) {
  const main = document.querySelector('main');
  const box = h('div', null,
    note('ok', `✅ Test yuklandi: ${r.count} ta savol, jami ${r.total_ball} ball${r.images ? `, ${r.images} ta rasm` : ''}.`),
    r.formula_nums.length ? note('warn', h('b', null, 'Word formulasi topildi: '), `${r.formula_nums.join(', ')}-savollar. Word formulalari yuklanmaydi — formulani rasm qilib qo‘yib, faylni qayta yuklang.`) : null,
    r.error_count ? note('err', h('b', null, `${r.error_count} ta savol o‘tkazib yuborildi:`), h('ul', null, r.errors.map((e) => h('li', null, e.msg)))) : null);
  main.prepend(box);
  window.scrollTo(0, 0);
}

// ---------- Natijalar ----------
async function resultsPage() {
  const content = h('div', null, h('h1', null, 'Natijalar jadvali'), loading());
  layout('results', content);
  const groups = await api('/api/admin/groups');
  clear(content);
  const gSel = h('select', null, h('option', { value: '' }, 'Barcha guruhlar'), groups.map((g) => h('option', { value: g.id }, g.name)));
  const tSel = h('select', null, h('option', { value: '' }, 'Barcha testlar'));
  const date = h('input', { type: 'date' });
  const q = h('input', { type: 'text', placeholder: 'Ism, familiya yoki telefon' });
  const xl = h('a', { class: 'btn green', href: '/api/admin/results.xlsx' }, '⬇ Excel yuklab olish');
  const out = h('div');
  const params = () => {
    const p = new URLSearchParams();
    if (gSel.value) p.set('group', gSel.value);
    if (tSel.value) p.set('test', tSel.value);
    if (date.value) p.set('date', date.value);
    return p;
  };
  const load = async () => {
    const p = params();
    xl.href = `/api/admin/results.xlsx?${p}`;
    if (q.value.trim()) p.set('q', q.value.trim());
    clear(out).append(loading());
    try {
      const rows = await api(`/api/admin/results?${p}`);
      clear(out);
      if (!rows.length) return out.append(h('div', { class: 'card muted' }, 'Natijalar topilmadi.'));
      out.append(h('div', { class: 'tblwrap' }, h('table', { class: 'tbl' },
        h('thead', null, h('tr', null, ['№', 'Ism', 'Familiya', 'Guruh', 'Ball', 'Foiz', 'Sana', 'Telefon', 'Telegram', 'Vaqt', 'Oynadan chiqish', 'Urinish'].map((x) => h('th', null, x)))),
        h('tbody', null, rows.map((r, i) => h('tr', null, h('td', null, i + 1), h('td', null, r.first_name), h('td', null, r.last_name), h('td', null, r.group_name),
          h('td', null, h('b', null, `${r.score} / ${r.max_score}`)), h('td', null, `${r.percent}%`), h('td', null, r.finished_text), h('td', null, r.phone), h('td', null, r.telegram),
          h('td', null, r.spent), h('td', { style: r.tab_switches ? 'color:#c62828;font-weight:700' : '' }, r.tab_switches), h('td', null, r.attempt_no)))))));
    } catch (ex) { clear(out).append(note('err', ex.message)); }
  };
  gSel.addEventListener('change', async () => {
    clear(tSel).append(h('option', { value: '' }, 'Barcha testlar'));
    if (gSel.value) (await api(`/api/admin/tests?group=${gSel.value}`)).forEach((t) => tSel.append(h('option', { value: t.id }, `#${t.id} ${t.filename || 'test'} (${t.created_text.slice(0, 10)}${t.status === 'closed' ? ', yopilgan' : ''})`)));
    load();
  });
  [tSel, date].forEach((el) => el.addEventListener('change', load));
  content.append(h('h1', null, '📊 Natijalar jadvali'),
    h('div', { class: 'filters' }, gSel, tSel, date, q, h('button', { class: 'btn primary', onclick: load }, 'Qidirish'), xl),
    h('p', { class: 'muted' }, 'Excel faylda ikki varaq bor: "Natijalar" (barcha urinishlar, ball bo‘yicha tartiblangan) va "Tahlil" (har savol bo‘yicha xatolar, oxirgi urinishlar asosida).'), out);
  q.addEventListener('keydown', (e) => { if (e.key === 'Enter') load(); });
  await load();
}

// ---------- O'quvchilar ----------
async function studentsPage() {
  const content = h('div', null);
  layout('students', content);
  const list = h('div');
  const detail = h('div');
  const q = h('input', { type: 'text', placeholder: 'Telefon raqamining bir qismi yoki ism', inputmode: 'tel' });
  const search = async () => {
    clear(list); clear(detail);
    try {
      const rows = await api(`/api/admin/students?q=${encodeURIComponent(q.value.trim())}`);
      if (!rows.length) return list.append(h('div', { class: 'card muted' }, q.value.trim().length < 2 ? 'Kamida 2 ta belgi kiriting.' : 'O‘quvchi topilmadi.'));
      list.append(h('div', { class: 'tblwrap' }, h('table', { class: 'tbl' }, h('tbody', null, rows.map((u) => h('tr', null,
        h('td', null, `${u.last_name} ${u.first_name}`), h('td', null, u.phone), h('td', null, u.telegram),
        h('td', null, h('button', { class: 'btn sm primary', onclick: () => showStudent(u.id) }, 'Ochish'))))))));
      if (rows.length === 1) showStudent(rows[0].id);
    } catch (ex) { list.append(note('err', ex.message)); }
  };
  async function showStudent(id) {
    clear(detail);
    const d = await api(`/api/admin/students/${id}`);
    const u = d.user;
    const msg = h('div');
    const pw = h('input', { type: 'text', placeholder: 'Yangi parol (kamida 6 belgi)', autocomplete: 'off' });
    detail.append(h('div', { class: 'card', style: 'margin-top:1rem' },
      h('h2', { style: 'margin-top:0' }, `${u.last_name} ${u.first_name}`),
      h('div', { class: 'kv' }, h('b', null, 'Telefon'), h('span', null, u.phone), h('b', null, 'Telegram'), h('span', null, u.telegram || '—'), h('b', null, 'Ro‘yxatdan o‘tgan'), h('span', null, u.created_text)),
      msg,
      u.locked ? note('warn', 'Hisob parol xatosi sababli vaqtincha bloklangan. ', h('button', { class: 'btn sm', onclick: async () => { await api(`/api/admin/students/${id}/unlock`, { method: 'POST', body: {} }); showStudent(id); } }, 'Blokni olib tashlash')) : null,
      h('h3', null, 'Parolni yangilash'),
      h('div', { class: 'filters' }, pw, h('button', { class: 'btn primary', onclick: async () => {
        try { await api(`/api/admin/students/${id}/password`, { method: 'POST', body: { password: pw.value } }); pw.value = ''; okBox(msg, 'Parol yangilandi. O‘quvchiga yangi parolni yetkazing.'); } catch (ex) { errBox(msg, ex); }
      } }, 'Yangilash')),
      h('h3', null, 'Testni qayta ishlashga ruxsat'),
      d.tests.length ? h('div', { class: 'tblwrap' }, h('table', { class: 'tbl' },
        h('thead', null, h('tr', null, ['Guruh testi', 'Holati', 'Urinishlar', ''].map((x) => h('th', null, x)))),
        h('tbody', null, d.tests.map((t) => h('tr', null, h('td', null, t.group_name), h('td', null, statusBadge({ status: t.status })), h('td', null, `${t.attempts} / ${t.allowed}`),
          h('td', null, t.status !== 'open' ? h('span', { class: 'muted' }, 'Yopilgan — ruxsat berilmaydi') : t.can_grant ? h('button', { class: 'btn sm yellow', onclick: async () => {
            try { await api(`/api/admin/students/${id}/retake`, { method: 'POST', body: { test_id: t.test_id } }); showStudent(id); } catch (ex) { errBox(msg, ex); }
          } }, 'Qayta ishlashga ruxsat berish') : h('span', { class: 'muted' }, t.attempts < t.allowed ? 'Ruxsat berilgan' : 'Hali topshirmagan')))))))
        : h('p', { class: 'muted' }, 'Hozircha testlar yo‘q.'),
      h('h3', null, 'Urinishlar'),
      d.attempts.length ? h('div', { class: 'tblwrap' }, h('table', { class: 'tbl' },
        h('thead', null, h('tr', null, ['Guruh', 'Urinish', 'Ball', 'Sana', 'Oynadan chiqish'].map((x) => h('th', null, x)))),
        h('tbody', null, d.attempts.map((a) => h('tr', null, h('td', null, a.group_name), h('td', null, a.attempt_no), h('td', null, a.finished ? `${a.score} / ${a.max_score}` : 'Davom etmoqda'), h('td', null, a.finished_text), h('td', null, a.tab_switches))))))
        : h('p', { class: 'muted' }, 'Hali urinish yo‘q.')));
  }
  q.addEventListener('keydown', (e) => { if (e.key === 'Enter') search(); });
  content.append(h('h1', null, 'O‘quvchilar'), h('p', { class: 'muted' }, 'Telefon raqami bo‘yicha o‘quvchini toping, parolini yangilang yoki testni qayta ishlashga ruxsat bering.'),
    h('div', { class: 'filters' }, q, h('button', { class: 'btn primary', onclick: search }, 'Qidirish')), list, detail);
}

// ---------- Sozlamalar ----------
async function settingsPage() {
  const content = h('div', null, h('h1', null, 'Sozlamalar'), loading());
  layout('settings', content);
  const s = await api('/api/admin/settings');
  clear(content);
  const name = h('input', { type: 'text', value: s.center_name, maxlength: 40 });
  const m1 = h('div'); const m2 = h('div');
  content.append(h('h1', null, '⚙️ Sozlamalar'),
    h('div', { class: 'card' }, h('h3', null, 'O‘quv markaz nomi'), h('p', { class: 'muted' }, 'Saytning yuqori qismida ko‘rinadi.'), m1,
      h('div', { class: 'filters' }, name, h('button', { class: 'btn primary', onclick: async () => {
        try { await api('/api/admin/settings', { method: 'PUT', body: { center_name: name.value } }); centerName = name.value.trim(); okBox(m1, 'Saqlandi. Sahifa yangilanganda yangi nom ko‘rinadi.'); } catch (ex) { errBox(m1, ex); }
      } }, 'Saqlash'))),
    h('div', { class: 'card' }, h('h3', null, 'Telegram bot'), m2,
      s.telegram ? note('ok', 'Telegram ulangan: har topshirilgan natija chatingizga keladi.') : note('warn', 'Telegram ulanmagan. Hosting sozlamalariga (Render → Environment) TELEGRAM_BOT_TOKEN va TELEGRAM_CHAT_ID qiymatlarini qo‘shing, so‘ng saytni qayta ishga tushiring. Natijalar Telegram bo‘lmasa ham saqlanadi.'),
      h('div', { class: 'row', style: 'justify-content:flex-start' },
        h('button', { class: 'btn', disabled: !s.telegram, onclick: async () => { try { await api('/api/admin/telegram/test', { method: 'POST', body: {} }); okBox(m2, 'Sinov xabari yuborildi — Telegramni tekshiring.'); } catch (ex) { errBox(m2, ex); } } }, 'Sinov xabarini yuborish'),
        h('button', { class: 'btn', disabled: !s.telegram, onclick: async () => { try { const r = await api('/api/admin/telegram/resend', { method: 'POST', body: {} }); okBox(m2, `${r.queued} ta yuborilmagan natija navbatga qo‘yildi.`); } catch (ex) { errBox(m2, ex); } } }, 'Yuborilmagan natijalarni qayta yuborish'))),
    h('div', { class: 'card' }, h('h3', null, 'Zaxira nusxa'), h('p', { class: 'muted' }, 'Barcha ma’lumotlar (o‘quvchilar, testlar, natijalar) bazasini yuklab oling. Muntazam saqlab boring.'),
      h('a', { class: 'btn', href: '/api/admin/backup.db' }, '⬇ Bazani yuklab olish (.db)')));
}

// ---------- Yo'naltirish ----------
async function route() {
  const page = (location.hash.slice(1) || '/dashboard').split('/').filter(Boolean)[0] || 'dashboard';
  try {
    const me = await api('/api/admin/me');
    centerName = me.center_name;
  } catch { return loginPage(); }
  try {
    switch (page) {
      case 'groups': return await groupsPage();
      case 'tests': return await testsPage();
      case 'results': return await resultsPage();
      case 'students': return await studentsPage();
      case 'settings': return await settingsPage();
      default: return await dashboardPage();
    }
  } catch (ex) {
    if (ex.status === 401) return loginPage();
    show(topBar(centerName), h('main', null, note('err', ex.message)), footer());
  }
}
window.addEventListener('hashchange', route);
route();
