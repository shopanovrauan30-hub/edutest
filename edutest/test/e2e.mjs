// To'liq sinov: serverni vaqtinchalik bazada ishga tushirib, barcha asosiy qoidalarni tekshiradi.
// Ishga tushirish:  npm test
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { writeZip, readZip } from '../lib/zip.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'edutest-'));
const PORT = 3900 + Math.floor(Math.random() * 90);
const TGPORT = PORT + 100;
const BASE = `http://localhost:${PORT}`;
const ADMIN_PW = 'admin-sinov-123';

// ---- soxta Telegram serveri ----
const tgMessages = [];
const tgServer = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    if (req.url.includes('/botTEST_TOKEN/sendMessage')) { tgMessages.push(JSON.parse(body)); res.end(JSON.stringify({ ok: true })); }
    else { res.statusCode = 404; res.end(JSON.stringify({ ok: false, description: 'bad token' })); }
  });
}).listen(TGPORT);

const server = spawn(process.execPath, ['server.js'], {
  cwd: root,
  env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, ADMIN_PASSWORD: ADMIN_PW, TELEGRAM_BOT_TOKEN: 'TEST_TOKEN', TELEGRAM_CHAT_ID: '12345', TELEGRAM_API_BASE: `http://localhost:${TGPORT}` },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
server.stdout.on('data', (d) => (serverLog += d));
server.stderr.on('data', (d) => (serverLog += d));
const stop = () => { server.kill(); tgServer.close(); };

class Client {
  constructor() { this.cookies = {}; }
  async req(p, { method = 'GET', body, raw, expect } = {}) {
    const headers = { 'X-Requested-With': 'fetch', Cookie: Object.entries(this.cookies).map(([k, v]) => `${k}=${v}`).join('; ') };
    let payload;
    if (raw) { headers['Content-Type'] = 'application/octet-stream'; payload = raw; }
    else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
    const r = await fetch(BASE + p, { method, headers, body: payload });
    for (const c of r.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); this.cookies[kv.slice(0, i)] = kv.slice(i + 1); }
    const buf = Buffer.from(await r.arrayBuffer());
    let data = null;
    if ((r.headers.get('content-type') || '').includes('json')) data = JSON.parse(buf.toString());
    if (expect !== undefined) assert.equal(r.status, expect, `${method} ${p} -> ${r.status} ${buf.toString().slice(0, 200)}`);
    return { status: r.status, data, buf, headers: r.headers };
  }
}

// ---- Word fayl yasash (rasm va formula bilan) ----
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');
const para = (t) => `<w:p><w:r><w:t xml:space="preserve">${t.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</w:t></w:r></w:p>`;
const imgPara = (rid, text = '') => `<w:p>${text ? `<w:r><w:t xml:space="preserve">${text}</w:t></w:r>` : ''}<w:r><w:drawing><wp:inline><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="${rid}"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
function makeDocx(paras) {
  return writeZip([
    { name: '[Content_Types].xml', data: '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/></Types>' },
    { name: '_rels/.rels', data: '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>' },
    { name: 'word/_rels/document.xml.rels', data: '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId5" Type="x/image" Target="media/image1.png"/><Relationship Id="rId6" Type="x/image" Target="media/image2.emf"/></Relationships>' },
    { name: 'word/media/image1.png', data: PNG },
    { name: 'word/media/image2.emf', data: Buffer.from('emf-data') },
    { name: 'word/document.xml', data: `<?xml version="1.0"?><w:document xmlns:w="w" xmlns:wp="wp" xmlns:a="a" xmlns:pic="pic" xmlns:r="r" xmlns:m="m"><w:body>${paras.join('')}</w:body></w:document>` },
  ]);
}
const DOC = makeDocx([
  para('Sinov testi'),
  para('1. [2] Poytaxt qaysi shahar?'), para('A) Samarqand'), para('*B) Toshkent'), para('C) Buxoro'), para('D) Xiva'),
  para('2. 5 + 7 nechaga teng?'), para('A) 10'), para('B) 11'), para('*C) 12'), para('D) 13'),
  para('3. [3] Rasmli savol'), imgPara('rId5'), para('A) bir'), para('B) ikki'), para('*C) uch'),
  para('4. Variantda rasm'), para('A) matn'), imgPara('rId5', '*B) rasmli variant'), para('C) boshqa'),
  `<w:p><w:r><w:t>5. Formulali savol</w:t></w:r><m:oMath><m:r><m:t>x</m:t></m:r></m:oMath></w:p>`, para('A) 1'), para('*B) 2'),
  para('6. To‘g‘ri javobsiz savol'), para('A) a'), para('B) b'),
  para('7. EMF rasmli savol'), imgPara('rId6'), para('A) a'), para('*B) b'),
]);

let passed = 0;
const ok = (name) => { passed++; console.log(`  ✔ ${name}`); };

async function waitReady() {
  for (let i = 0; i < 50; i++) {
    try { const r = await fetch(`${BASE}/healthz`); if (r.ok) return; } catch { /* kutamiz */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Server ishga tushmadi:\n' + serverLog);
}

async function main() {
  await waitReady();
  const admin = new Client();
  const s1 = new Client();
  const s2 = new Client();
  const reg = (c, n, ph, tg = '@sinov_' + n) => c.req('/api/register', { method: 'POST', body: { first_name: 'Ali' + n, last_name: 'Valiyev', phone: ph, telegram: tg, password: 'parol123', password2: 'parol123' } });

  // --- Ro'yxatdan o'tish qoidalari ---
  assert.equal((await s1.req('/api/register', { method: 'POST', body: { first_name: 'Ali', last_name: 'V', phone: '901234567', telegram: '@abcde', password: 'parol123', password2: 'boshqa123' } })).status, 400);
  assert.equal((await s1.req('/api/register', { method: 'POST', body: { first_name: '=cmd', last_name: 'Valiyev', phone: '901234567', telegram: '@abcde', password: 'parol123', password2: 'parol123' } })).status, 400);
  assert.equal((await reg(s1, 'A', '90 123 45 67', 'ab')).status, 400);
  assert.equal((await reg(s1, 'A', '90 123 45 67')).status, 200);
  assert.equal((await reg(new Client(), 'A', '+998 90 123-45-67')).status, 409);
  assert.equal((await reg(s2, 'B', '91 555 00 11')).status, 200);
  ok('Ro‘yxatdan o‘tish: tekshiruvlar, takroriy telefon, formula belgilari');

  // --- Parol xatosi: 5 marta -> 10 daqiqa blok ---
  const victim = new Client();
  await reg(victim, 'C', '93 000 11 22');
  const lc = new Client();
  for (let i = 1; i <= 4; i++) assert.equal((await lc.req('/api/login', { method: 'POST', body: { phone: '930001122', password: 'xato' + i } })).status, 401);
  assert.equal((await lc.req('/api/login', { method: 'POST', body: { phone: '930001122', password: 'xato5' } })).status, 429);
  assert.equal((await lc.req('/api/login', { method: 'POST', body: { phone: '930001122', password: 'parol123' } })).status, 429);
  ok('5 marta xato parol -> 10 daqiqa bloklanadi (to‘g‘ri parol ham o‘tmaydi)');

  // --- Admin ---
  assert.equal((await admin.req('/api/admin/groups')).status, 401);
  await admin.req('/api/admin/login', { method: 'POST', body: { password: ADMIN_PW }, expect: 200 });
  const g = (await admin.req('/api/admin/groups', { method: 'POST', body: { name: '5-A', schedule: '14:00 – 15:00' }, expect: 200 })).data.id;
  const groups = (await admin.req('/api/admin/groups')).data;
  assert.equal(groups[groups.length - 1].is_other, true);
  assert.equal((await admin.req(`/api/admin/groups/${groups[groups.length - 1].id}`, { method: 'DELETE' })).status, 400);
  ok('Admin kirishi, guruh yaratish, "Boshqalar uchun" o‘chirilmaydi va oxirida turadi');

  // --- Word yuklash ---
  const up = (await admin.req(`/api/admin/groups/${g}/tests?duration=30&code=5A-2026&shuffle=1&fname=sinov.docx`, { method: 'POST', raw: DOC, expect: 200 })).data;
  assert.equal(up.count, 5, JSON.stringify(up));
  assert.equal(up.total_ball, 2 + 1 + 3 + 1 + 1);
  assert.deepEqual(up.formula_nums, [5]);
  assert.equal(up.error_count, 2);
  assert.ok(up.errors.some((e) => e.msg.startsWith('6-savol')), 'javobsiz savol xatosi');
  assert.ok(up.errors.some((e) => e.msg.startsWith('7-savol') && /emf/i.test(e.msg)), 'emf rasm xatosi');
  assert.equal(up.images, 1);
  const tid = up.test_id;
  const adminQs = (await admin.req(`/api/admin/tests/${tid}/questions`, { expect: 200 })).data;
  assert.equal(adminQs[2].imgs.length, 1);
  assert.equal(adminQs[3].options[1].i.length, 1);
  assert.equal(adminQs[0].ball, 2);
  assert.equal(adminQs[1].ball, 1);
  ok('Word yuklash: bal [2], rasmlar, formula ogohlantirishi, xato savollar raqami bilan');

  // --- O'quvchi: guruhlar, kod, test ---
  const grp = (await s1.req('/api/groups', { expect: 200 })).data;
  assert.equal(grp[grp.length - 1].is_other, true);
  assert.ok(!JSON.stringify(grp).includes('5A-2026'), 'guruh kodi o‘quvchiga yuborilmasligi kerak');
  assert.equal((await s1.req('/api/attempts/start', { method: 'POST', body: { group_id: g, code: 'xato' } })).status, 403);
  const t1 = (await s1.req('/api/attempts/start', { method: 'POST', body: { group_id: g, code: ' 5a-2026 ' }, expect: 200 })).data;
  assert.equal(t1.questions.length, 5);
  assert.ok(!JSON.stringify(t1).includes('"correct"') && !JSON.stringify(t1).includes('"c":'), 'to‘g‘ri javoblar brauzerga yuborilmasligi kerak');
  // rasm yuklanadi
  const imgId = t1.questions.find((q) => q.imgs.length).imgs[0];
  const imgRes = await s1.req(`/api/asset/${imgId}`, { expect: 200 });
  assert.equal(imgRes.headers.get('content-type'), 'image/png');
  assert.equal((await new Client().req(`/api/asset/${imgId}`)).status, 401);
  ok('Guruh kodi serverda tekshiriladi, to‘g‘ri javoblar yuborilmaydi, rasmlar faqat ruxsatli foydalanuvchiga');

  // to'g'ri javoblarni topamiz (matn bo'yicha) va 1 ta savolni xato, 1 tasini javobsiz qoldiramiz
  const correctText = new Map(adminQs.map((q) => [q.text, q.options[q.correct]]));
  const answers = t1.questions.map((q) => {
    const c = correctText.get(q.text);
    return q.options.findIndex((o) => o.t === c.t && o.i.length === c.i.length);
  });
  const wrongIdx = t1.questions.findIndex((q) => q.text.startsWith('5 + 7'));
  const blankIdx = t1.questions.findIndex((q) => q.text.startsWith('Poytaxt'));
  answers[wrongIdx] = (answers[wrongIdx] + 1) % t1.questions[wrongIdx].options.length;
  answers[blankIdx] = null;
  await s1.req(`/api/attempts/${t1.id}/save`, { method: 'POST', body: { answers, tab: 2 }, expect: 200 });
  // sahifa yangilansa test davom etadi (qayta boshlanmaydi, javoblar saqlangan)
  const again = (await s1.req(`/api/attempts/${t1.id}`, { expect: 200 })).data;
  assert.equal(again.deadline, t1.deadline);
  assert.deepEqual(again.answers, answers);
  assert.equal(again.tab_switches, 2);
  const resume = (await s1.req('/api/attempts/start', { method: 'POST', body: { group_id: g, code: 'x' }, expect: 200 })).data;
  assert.equal(resume.id, t1.id);
  // test ochiq: javoblar ko'rinmaydi
  const fin = (await s1.req(`/api/attempts/${t1.id}/finish`, { method: 'POST', body: { answers, tab: 2 }, expect: 200 })).data;
  const expectedScore = adminQs.reduce((s, q) => s + q.ball, 0) - 1 /* 5+7 */ - 2 /* poytaxt */;
  assert.equal(fin.score, expectedScore);
  assert.equal(fin.max_score, 8);
  assert.equal(fin.correct, 3); assert.equal(fin.wrong, 1); assert.equal(fin.blank, 1);
  const fin2 = (await s1.req(`/api/attempts/${t1.id}/finish`, { method: 'POST', body: { answers: answers.map(() => 0), tab: 0 }, expect: 200 })).data;
  assert.equal(fin2.score, expectedScore, 'ikkinchi yuborish natijani o‘zgartirmasligi kerak');
  assert.equal((await s1.req(`/api/attempts/${t1.id}/review`)).status, 403);
  ok('Aralashtirilgan variantlar to‘g‘ri baholanadi (ball, xato, javobsiz), yangilansa davom etadi, qayta yuborish natijani o‘zgartirmaydi');

  // --- Bir marta topshirish va qayta ruxsat ---
  assert.equal((await s1.req('/api/attempts/start', { method: 'POST', body: { group_id: g, code: '5A-2026' } })).status, 409);
  const stu = (await admin.req('/api/admin/students?q=1234567', { expect: 200 })).data;
  assert.equal(stu.length, 1);
  await admin.req(`/api/admin/students/${stu[0].id}/retake`, { method: 'POST', body: { test_id: tid }, expect: 200 });
  assert.equal((await admin.req(`/api/admin/students/${stu[0].id}/retake`, { method: 'POST', body: { test_id: tid } })).status, 409);
  ok('Bir marta ishlash; admin ruxsat bersa yana ishlaydi');

  // --- Taymer: muddat o'tgach (2 daqiqa muhlatdan keyin) avtomatik yakunlanadi ---
  const t2 = (await s1.req('/api/attempts/start', { method: 'POST', body: { group_id: g, code: '5A-2026' }, expect: 200 })).data;
  const t2b = (await s2.req('/api/attempts/start', { method: 'POST', body: { group_id: g, code: '5A-2026' }, expect: 200 })).data;
  const raw = new DatabaseSync(path.join(dataDir, 'edutest.db'));
  const savedAnswers = t2.questions.map((_, i) => (i === 0 ? 0 : null));
  await s1.req(`/api/attempts/${t2.id}/save`, { method: 'POST', body: { answers: savedAnswers, tab: 0 }, expect: 200 });
  raw.prepare('UPDATE attempts SET deadline = ? WHERE id = ?').run(Date.now() - 60 * 1000, t2.id); // 1 daqiqa o'tgan: muhlat ichida
  const late = (await s1.req(`/api/attempts/${t2.id}/finish`, { method: 'POST', body: { answers: savedAnswers.map(() => 0), tab: 0 }, expect: 200 })).data;
  assert.ok(late.finished, '2 daqiqagacha kechikkan javob qabul qilinadi');
  raw.prepare('UPDATE attempts SET deadline = ? WHERE id = ?').run(Date.now() - 10 * 60 * 1000, t2b.id); // muhlatdan ham o'tgan
  const expired = (await s2.req(`/api/attempts/${t2b.id}`, { expect: 200 })).data;
  assert.ok(expired.finished, 'muhlat o‘tgach avtomatik yakunlanadi');
  assert.equal(expired.blank, 5);
  ok('Taymer serverda: 2 daqiqa muhlat qabul qilinadi, undan keyin avtomatik yakunlanadi');

  // --- Testni yopish va javoblarni ko'rish qoidasi ---
  const s3 = new Client();
  await reg(s3, 'D', '97 777 88 99');
  const t3 = (await s3.req('/api/attempts/start', { method: 'POST', body: { group_id: g, code: '5A-2026' }, expect: 200 })).data;
  await admin.req(`/api/admin/tests/${tid}/close`, { method: 'POST', body: {}, expect: 200 });
  assert.equal((await s1.req(`/api/attempts/${t2.id}/review`)).status, 403, 'hamma yakunlamaguncha javoblar ko‘rinmaydi');
  assert.equal((await new Client().req('/api/attempts/start', { method: 'POST', body: { group_id: g, code: '5A-2026' } })).status, 401);
  const s4 = new Client(); await reg(s4, 'E', '98 111 22 33');
  assert.equal((await s4.req('/api/attempts/start', { method: 'POST', body: { group_id: g, code: '5A-2026' } })).status, 409, 'yopilgan testni boshlab bo‘lmaydi');
  assert.equal((await admin.req(`/api/admin/students/${stu[0].id}/retake`, { method: 'POST', body: { test_id: tid } })).status, 409, 'yopilgan testga qayta ruxsat yo‘q');
  await s3.req(`/api/attempts/${t3.id}`, { expect: 200 }); // boshlaganlar davom etadi
  await s3.req(`/api/attempts/${t3.id}/finish`, { method: 'POST', body: { answers: t3.questions.map(() => 0), tab: 0 }, expect: 200 });
  const rev = (await s1.req(`/api/attempts/${t2.id}/review`, { expect: 200 })).data;
  assert.equal(rev.questions.length, 5);
  assert.ok(rev.questions.every((q) => q.correct >= 0));
  ok('Test yopilgach yangi boshlanmaydi/qayta ruxsat yo‘q; javoblar hamma yakunlagach ko‘rinadi');

  // --- Yangi test eskisini almashtiradi, eski natijalar qoladi ---
  const up2 = (await admin.req(`/api/admin/groups/${g}/tests?duration=20&code=YANGI&shuffle=0&fname=ikkinchi.docx`, { method: 'POST', raw: DOC, expect: 200 })).data;
  assert.notEqual(up2.test_id, tid);
  const results = (await admin.req('/api/admin/results', { expect: 200 })).data;
  assert.ok(results.length >= 4);
  assert.ok(results[0].score >= results[results.length - 1].score, 'ball bo‘yicha tartiblangan');
  ok('Yangi test yuklansa, eski natijalar saqlanadi');

  // --- Excel ---
  const xl = await admin.req('/api/admin/results.xlsx', { expect: 200 });
  const z = readZip(xl.buf);
  const wb = z.read('xl/workbook.xml').toString();
  assert.ok(wb.includes('name="Natijalar"') && wb.includes('name="Tahlil"'));
  const sh1 = z.read('xl/worksheets/sheet1.xml').toString();
  for (const col of ['Umumiy ball', 'Telegram', 'Xato javoblar', 'Javobsiz', 'Sarflangan vaqt', 'Oynadan chiqishlar', 'Urinish raqami']) assert.ok(sh1.includes(col), col);
  assert.ok(sh1.includes('<v>2</v>'), 'oynadan chiqishlar yozilgan');
  const sh2 = z.read('xl/worksheets/sheet2.xml').toString();
  assert.ok(sh2.includes('Xato javoblar soni'));
  ok('Excel: "Natijalar" va "Tahlil" varaqlari, kerakli ustunlar');

  // --- Telegram ---
  await new Promise((r) => setTimeout(r, 2500));
  assert.ok(tgMessages.length >= 4, `Telegram xabarlari: ${tgMessages.length}`);
  assert.ok(tgMessages.every((m) => m.chat_id === '12345'));
  const msg = tgMessages.find((m) => m.text.includes('AliA'));
  assert.ok(msg.text.includes('5-A') && msg.text.includes('Valiyev') && msg.text.includes(`${expectedScore} / 8`), msg.text);
  assert.equal(tgMessages.filter((m) => m.text.includes('AliA')).length, 2, 'AliA ikki urinish qildi: har urinish uchun bitta xabar (ikki marta yuborilmaydi)');
  ok('Telegram: natija (ism, familiya, guruh, ball) bir martadan yuboriladi');

  // --- Parolni yangilash ---
  await admin.req(`/api/admin/students/${stu[0].id}/password`, { method: 'POST', body: { password: 'yangiParol9' }, expect: 200 });
  assert.equal((await new Client().req('/api/login', { method: 'POST', body: { phone: '901234567', password: 'parol123' } })).status, 401);
  assert.equal((await new Client().req('/api/login', { method: 'POST', body: { phone: '901234567', password: 'yangiParol9' } })).status, 200);
  ok('Admin parolni yangilaydi');

  // --- Statik sahifalar va sarlavhalar ---
  for (const p of ['/', '/admin', '/app.js', '/admin.js', '/style.css', '/logo.svg']) assert.equal((await new Client().req(p)).status, 200, p);
  assert.equal((await new Client().req('/api/admin/backup.db')).status, 401);
  assert.equal((await admin.req('/api/admin/backup.db', { expect: 200 })).buf.subarray(0, 15).toString(), 'SQLite format 3');
  ok('Sahifalar ochiladi, zaxira nusxa faqat adminga');

  // --- Admin paroli 5 marta xato -> blok (oxirida, chunki IP bloklanadi) ---
  const bad = new Client();
  for (let i = 0; i < 4; i++) assert.equal((await bad.req('/api/admin/login', { method: 'POST', body: { password: 'xato' } })).status, 401);
  assert.equal((await bad.req('/api/admin/login', { method: 'POST', body: { password: 'xato' } })).status, 401);
  assert.equal((await bad.req('/api/admin/login', { method: 'POST', body: { password: ADMIN_PW } })).status, 429);
  ok('Admin paroli 5 marta xato kiritilsa, 10 daqiqa bloklanadi');

  console.log(`\nHammasi yaxshi: ${passed} ta tekshiruv guruhi o‘tdi.`);
}

main().then(() => { stop(); process.exit(0); }).catch((e) => {
  console.error('\nSINOV YIQILDI:', e.message);
  console.error('--- server logi ---\n' + serverLog);
  stop();
  process.exit(1);
});
