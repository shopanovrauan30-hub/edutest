// EduTest — mock test platformasi (Node 22.13+, tashqi kutubxonalarsiz)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { readDocx, buildDocx } from './lib/docx.js';
import { buildXlsx } from './lib/xlsx.js';
import { parseQuestions } from './lib/parse.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(__dirname, 'public');
const ENV_FILE = path.join(__dirname, '.env');

// ---------- Sozlamalar (.env yoki hosting muhit o'zgaruvchilari) ----------
let generatedPassword = '';
if (fs.existsSync(ENV_FILE)) {
  for (const line of fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
if (!process.env.ADMIN_PASSWORD) {
  generatedPassword = crypto.randomBytes(6).toString('base64url');
  process.env.ADMIN_PASSWORD = generatedPassword;
  try { fs.appendFileSync(ENV_FILE, `\nADMIN_PASSWORD=${generatedPassword}\n`); } catch { /* hostingda fayl yozib bo'lmasligi mumkin */ }
}

const PORT = Number(process.env.PORT || 3100);
const DEFAULT_CENTER = process.env.CENTER_NAME || 'EduTest';
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const REQUIRE_TELEGRAM = process.env.REQUIRE_TELEGRAM !== '0';
// Admin telefon raqami (ixtiyoriy): shu raqam + ADMIN_PASSWORD bilan oddiy kirish formasidan admin panelga kiriladi
const ADMIN_PHONE = (() => {
  const d = String(process.env.ADMIN_PHONE || '').replace(/\D/g, '');
  if (!d) return '';
  return d.length === 9 ? '998' + d : d;
})();
const SESSION_TTL = 14 * 24 * 3600 * 1000;
const ADMIN_TTL = 12 * 3600 * 1000;
const GRACE_MS = 2 * 60 * 1000; // internet sababli kechikkan javoblarni qabul qilish muhlati (2 daqiqa)
const MAX_UPLOAD = 40 * 1024 * 1024;
const MAX_IMAGE = 3 * 1024 * 1024;
const LOCK_AFTER = 5;
const LOCK_MS = 10 * 60 * 1000;

// ---------- Ma'lumotlar bazasi ----------
// Hostingda DATA_DIR ni doimiy disk papkasiga yo'naltiring (masalan /var/data)
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'edutest.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 5000;
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    first_name TEXT NOT NULL,
    last_name TEXT NOT NULL,
    phone TEXT NOT NULL UNIQUE,
    telegram TEXT NOT NULL DEFAULT '',
    pw_salt TEXT NOT NULL,
    pw_hash TEXT NOT NULL,
    fail_count INTEGER NOT NULL DEFAULT 0,
    locked_until INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS groups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    schedule TEXT NOT NULL DEFAULT '',
    is_other INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS tests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    group_id INTEGER NOT NULL,
    filename TEXT NOT NULL DEFAULT '',
    code TEXT NOT NULL,
    duration_min INTEGER NOT NULL,
    shuffle_options INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'open',
    created_at INTEGER NOT NULL,
    closed_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_tests_group ON tests(group_id);
  CREATE TABLE IF NOT EXISTS questions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    test_id INTEGER NOT NULL,
    position INTEGER NOT NULL,
    num INTEGER NOT NULL,
    text TEXT NOT NULL,
    imgs TEXT NOT NULL DEFAULT '[]',
    ball INTEGER NOT NULL DEFAULT 1,
    options TEXT NOT NULL,
    correct INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_q_test ON questions(test_id);
  CREATE TABLE IF NOT EXISTS assets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    test_id INTEGER NOT NULL,
    mime TEXT NOT NULL,
    data BLOB NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_assets_test ON assets(test_id);
  CREATE TABLE IF NOT EXISTS attempts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    test_id INTEGER NOT NULL,
    group_id INTEGER NOT NULL,
    group_name TEXT NOT NULL,
    attempt_no INTEGER NOT NULL,
    started_at INTEGER NOT NULL,
    deadline INTEGER NOT NULL,
    finished_at INTEGER,
    payload TEXT NOT NULL,
    answers TEXT NOT NULL DEFAULT '[]',
    score INTEGER,
    max_score INTEGER NOT NULL,
    correct_count INTEGER,
    wrong_count INTEGER,
    blank_count INTEGER,
    tab_switches INTEGER NOT NULL DEFAULT 0,
    tg_state INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_att_user ON attempts(user_id);
  CREATE INDEX IF NOT EXISTS idx_att_test ON attempts(test_id);
  CREATE TABLE IF NOT EXISTS grants (
    user_id INTEGER NOT NULL,
    test_id INTEGER NOT NULL,
    extra INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, test_id)
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER,
    is_admin INTEGER NOT NULL DEFAULT 0,
    expires INTEGER NOT NULL
  );
`);
if (!db.prepare('SELECT 1 FROM groups WHERE is_other = 1').get()) {
  db.prepare('INSERT INTO groups (name, schedule, is_other, created_at) VALUES (?,?,1,?)')
    .run('Boshqalar uchun', 'Boshqa markazdan kelganlar', Date.now());
}
const getSetting = (k, d = '') => db.prepare('SELECT value FROM settings WHERE key = ?').get(k)?.value ?? d;
const setSetting = (k, v) => db.prepare('INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, v);
const centerName = () => getSetting('center_name', DEFAULT_CENTER);

// ---------- Yordamchilar ----------
class HttpError extends Error {
  constructor(code, msg) { super(msg); this.code = code; }
}
const scrypt = promisify(crypto.scrypt);
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const now = () => Date.now();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function send(res, code, body, headers = {}) {
  res.writeHead(code, headers);
  res.end(body);
}
function json(res, code, obj) {
  send(res, code, JSON.stringify(obj), { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
}
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new HttpError(413, 'Fayl juda katta')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
async function readJson(req) {
  const buf = await readBody(req, 512 * 1024);
  if (!buf.length) return {};
  try { return JSON.parse(buf.toString('utf8')); } catch { throw new HttpError(400, 'Noto‘g‘ri so‘rov'); }
}
function clientIp(req) {
  if (TRUST_PROXY) {
    const cf = req.headers['cf-connecting-ip'];
    if (cf) return String(cf).trim();
    if (req.headers['x-forwarded-for']) return String(req.headers['x-forwarded-for']).split(',')[0].trim();
  }
  return req.socket.remoteAddress || '?';
}
const hits = new Map();
function limit(key, max, windowMs) {
  const t = now();
  const h = hits.get(key);
  if (!h || h.reset < t) { hits.set(key, { n: 1, reset: t + windowMs }); return; }
  if (++h.n > max) throw new HttpError(429, 'Juda ko‘p urinish. Birozdan so‘ng qayta urinib ko‘ring.');
}
const adminFails = new Map(); // ip -> { n, until }
setInterval(() => {
  const t = now();
  for (const [k, v] of hits) if (v.reset < t) hits.delete(k);
  for (const [k, v] of adminFails) if (v.until < t && v.n === 0) adminFails.delete(k);
  db.prepare('DELETE FROM sessions WHERE expires < ?').run(t);
}, 10 * 60 * 1000).unref();

function getCookie(req, name) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return '';
}
function setCookie(req, res, name, value, maxAgeSec) {
  const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  const cookie = `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure}`;
  const prev = res.getHeader('Set-Cookie');
  res.setHeader('Set-Cookie', prev ? [].concat(prev, cookie) : cookie);
}
function openSession(req, res, cookieName, { userId = null, isAdmin = 0 }, ttl) {
  const token = crypto.randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO sessions (token, user_id, is_admin, expires) VALUES (?,?,?,?)').run(sha(token), userId, isAdmin, now() + ttl);
  setCookie(req, res, cookieName, token, Math.floor(ttl / 1000));
}
function closeSession(req, res, cookieName) {
  const token = getCookie(req, cookieName);
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(sha(token));
  setCookie(req, res, cookieName, '', 0);
}
function sessionOf(req, cookieName) {
  const token = getCookie(req, cookieName);
  if (!token) return null;
  return db.prepare('SELECT * FROM sessions WHERE token = ? AND expires > ?').get(sha(token), now()) || null;
}
function requireUser(req) {
  const s = sessionOf(req, 'sid');
  const u = s && !s.is_admin && db.prepare('SELECT * FROM users WHERE id = ?').get(s.user_id);
  if (!u) throw new HttpError(401, 'Avval tizimga kiring');
  return u;
}
const isAdmin = (req) => { const s = sessionOf(req, 'asid'); return !!(s && s.is_admin); };
function requireAdmin(req) {
  if (!isAdmin(req)) throw new HttpError(401, 'Admin sifatida kiring');
}
async function hashPw(pw, saltHex) {
  return (await scrypt(pw, Buffer.from(saltHex, 'hex'), 64)).toString('hex');
}
function safeEqual(a, b) {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}
const NAME_RE = /^[\p{L}][\p{L}\p{M}'’‘ʻʼ`.\- ]*$/u;
const cleanName = (s, label) => {
  const v = String(s ?? '').replace(/\s+/g, ' ').trim();
  if (v.length < 2 || v.length > 40) throw new HttpError(400, `${label} 2–40 belgidan iborat bo‘lsin`);
  if (!NAME_RE.test(v)) throw new HttpError(400, `${label} faqat harflardan iborat bo‘lsin`);
  return v;
};
function cleanPhone(s) {
  let d = String(s ?? '').replace(/\D/g, '');
  if (d.length === 9) d = '998' + d;
  if (d.length < 11 || d.length > 15) throw new HttpError(400, 'Telefon raqamni to‘liq kiriting (masalan: 90 123 45 67)');
  return d;
}
function cleanTelegram(s) {
  let v = String(s ?? '').trim().replace(/^@/, '').replace(/^https?:\/\/t\.me\//i, '');
  if (!v) {
    if (REQUIRE_TELEGRAM) throw new HttpError(400, 'Telegram foydalanuvchi nomini kiriting (masalan: @ali_uz)');
    return '';
  }
  if (!/^[A-Za-z0-9_]{5,32}$/.test(v)) throw new HttpError(400, 'Telegram nomi 5–32 ta lotin harf, raqam yoki _ dan iborat bo‘lsin');
  return '@' + v;
}
const toInt = (v, min, max, label) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(400, `${label}: ${min}–${max} oralig‘ida butun son kiriting`);
  return n;
};
function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
// O'zbekiston vaqti (UTC+5)
const fmtTs = (ts) => (ts ? new Date(ts + 5 * 3600 * 1000).toISOString().replace('T', ' ').slice(0, 16) : '');
const fmtDur = (sec) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

// ---------- Telegram (token faqat muhit o'zgaruvchisida) ----------
const tgConfigured = () => !!(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID);
async function tgSend(text) {
  const base = process.env.TELEGRAM_API_BASE || 'https://api.telegram.org';
  const r = await fetch(`${base}/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: process.env.TELEGRAM_CHAT_ID, text }),
    signal: AbortSignal.timeout(10000),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.ok) {
    const e = new Error(d.description || `Telegram xatosi (${r.status})`);
    e.retryAfter = d.parameters?.retry_after;
    throw e;
  }
}
const tgQueue = [];
let tgBusy = false;
function enqueueTelegram(id) {
  tgQueue.push(id);
  pumpTelegram();
}
async function pumpTelegram() {
  if (tgBusy) return;
  tgBusy = true;
  try {
    while (tgQueue.length) {
      await deliverTelegram(tgQueue.shift());
      await sleep(350);
    }
  } finally { tgBusy = false; }
}
async function deliverTelegram(id) {
  try {
    const a = db.prepare('SELECT a.*, u.first_name, u.last_name FROM attempts a JOIN users u ON u.id = a.user_id WHERE a.id = ?').get(id);
    if (!a || a.tg_state === 1 || a.finished_at == null) return;
    if (!tgConfigured()) { db.prepare('UPDATE attempts SET tg_state = 3 WHERE id = ?').run(id); return; }
    const pct = a.max_score ? Math.round((a.score / a.max_score) * 100) : 0;
    const text = `🆕 Yangi natija\n👤 ${a.first_name} ${a.last_name}\n👥 Guruh: ${a.group_name}\n🏆 Ball: ${a.score} / ${a.max_score} (${pct}%)`;
    for (let n = 0; n < 3; n++) {
      try {
        await tgSend(text);
        db.prepare('UPDATE attempts SET tg_state = 1 WHERE id = ?').run(id);
        return;
      } catch (e) {
        await sleep(e.retryAfter ? Math.min(e.retryAfter, 30) * 1000 : 1000 * (n + 1) * 2);
      }
    }
    db.prepare('UPDATE attempts SET tg_state = 2 WHERE id = ?').run(id);
  } catch (e) {
    console.error('Telegram yetkazishda xato:', e.message);
  }
}

// ---------- Test mantiqi ----------
function gradeAttempt(a, answers, tab) {
  const payload = JSON.parse(a.payload);
  const arr = Array.isArray(answers) ? answers : JSON.parse(a.answers);
  let correct = 0; let wrong = 0; let blank = 0; let score = 0; let max = 0;
  payload.forEach((q, i) => {
    max += q.b;
    const v = arr[i];
    if (v == null) blank++;
    else if (v === q.c) { correct++; score += q.b; } else wrong++;
  });
  const t = Math.min(now(), a.deadline);
  const r = db.prepare(`UPDATE attempts SET finished_at = ?, score = ?, max_score = ?, correct_count = ?, wrong_count = ?, blank_count = ?,
      answers = ?, tab_switches = MAX(tab_switches, ?) WHERE id = ? AND finished_at IS NULL`)
    .run(t, score, max, correct, wrong, blank, JSON.stringify(arr), tab, a.id);
  if (r.changes) enqueueTelegram(a.id); // natija faqat bir marta yoziladi va yuboriladi
  return db.prepare('SELECT * FROM attempts WHERE id = ?').get(a.id);
}
function settle(a) {
  if (a && a.finished_at == null && now() > a.deadline + GRACE_MS) return gradeAttempt(a, null, 0);
  return a;
}
function settleExpired() {
  for (const a of db.prepare('SELECT * FROM attempts WHERE finished_at IS NULL AND deadline < ?').all(now() - GRACE_MS)) gradeAttempt(a, null, 0);
}
setInterval(() => { try { settleExpired(); } catch (e) { console.error(e); } }, 15 * 1000).unref();

function cleanAnswers(raw, payload) {
  if (!Array.isArray(raw) || raw.length > payload.length) throw new HttpError(400, 'Javoblar noto‘g‘ri');
  return payload.map((q, i) => {
    const v = raw[i];
    return Number.isInteger(v) && v >= 0 && v < q.o.length ? v : null;
  });
}
const cleanTab = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? Math.min(n, 9999) : 0; };

function reviewReady(testId) {
  const t = db.prepare('SELECT status FROM tests WHERE id = ?').get(testId);
  if (!t || t.status !== 'closed') return false;
  settleExpired();
  return !db.prepare('SELECT 1 FROM attempts WHERE test_id = ? AND finished_at IS NULL').get(testId);
}
function resultView(a) {
  const spent = Math.max(0, Math.round(((a.finished_at ?? now()) - a.started_at) / 1000));
  return {
    id: a.id,
    finished: a.finished_at != null,
    group_name: a.group_name,
    attempt_no: a.attempt_no,
    score: a.score,
    max_score: a.max_score,
    correct: a.correct_count,
    wrong: a.wrong_count,
    blank: a.blank_count,
    percent: a.score == null || !a.max_score ? null : Math.round((a.score / a.max_score) * 1000) / 10,
    spent_sec: spent,
    finished_at: a.finished_at,
    review_ready: a.finished_at != null && reviewReady(a.test_id),
  };
}
function testView(a) {
  const payload = JSON.parse(a.payload);
  return {
    id: a.id,
    finished: false,
    group_name: a.group_name,
    deadline: a.deadline,
    started_at: a.started_at,
    server_now: now(),
    tab_switches: a.tab_switches,
    questions: payload.map((q) => ({ text: q.t, imgs: q.i, ball: q.b, options: q.o })),
    answers: JSON.parse(a.answers),
  };
}
function latestTest(groupId) {
  return db.prepare('SELECT * FROM tests WHERE group_id = ? ORDER BY id DESC LIMIT 1').get(groupId);
}
function startAttempt(user, groupId, code) {
  const g = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId);
  if (!g) throw new HttpError(404, 'Guruh topilmadi');
  const mine = db.prepare('SELECT * FROM attempts WHERE user_id = ? ORDER BY id').all(user.id).map(settle);
  const open = mine.find((a) => a.finished_at == null);
  if (open) {
    if (open.group_id !== g.id) throw new HttpError(409, `Sizda tugallanmagan test bor: "${open.group_name}". Avval shuni yakunlang.`);
    return testView(open);
  }
  const t = latestTest(g.id);
  if (!t) throw new HttpError(400, 'Bu guruh uchun test hali yuklanmagan');
  if (t.status !== 'open') throw new HttpError(409, 'Bu test yopilgan. Yopilgan testni boshlab bo‘lmaydi.');
  limit(`code:${user.id}`, 15, 10 * 60 * 1000);
  if (String(code ?? '').trim().toLowerCase() !== t.code.trim().toLowerCase()) throw new HttpError(403, 'Guruh kodi noto‘g‘ri. Darsda aytilgan kodni kiriting.');
  const done = mine.filter((a) => a.test_id === t.id).length;
  const extra = db.prepare('SELECT extra FROM grants WHERE user_id = ? AND test_id = ?').get(user.id, t.id)?.extra ?? 0;
  if (done >= 1 + extra) throw new HttpError(409, 'Siz bu testni allaqachon topshirgansiz. Qayta topshirish uchun o‘qituvchiga murojaat qiling.');
  let qs = db.prepare('SELECT * FROM questions WHERE test_id = ?').all(t.id);
  if (!qs.length) throw new HttpError(400, 'Bu testda savollar yo‘q');
  shuffle(qs);
  const payload = qs.map((q) => {
    const opts = JSON.parse(q.options);
    const order = t.shuffle_options ? shuffle(opts.map((_, i) => i)) : opts.map((_, i) => i);
    return { q: q.id, t: q.text, i: JSON.parse(q.imgs), b: q.ball, o: order.map((i) => opts[i]), c: order.indexOf(q.correct) };
  });
  const ts = now();
  const max = payload.reduce((s, q) => s + q.b, 0);
  const id = Number(db.prepare(`INSERT INTO attempts (user_id, test_id, group_id, group_name, attempt_no, started_at, deadline, payload, answers, max_score)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).run(user.id, t.id, g.id, g.name, done + 1, ts, ts + t.duration_min * 60000, JSON.stringify(payload), JSON.stringify(payload.map(() => null)), max).lastInsertRowid);
  return testView(db.prepare('SELECT * FROM attempts WHERE id = ?').get(id));
}
function ownAttempt(user, id) {
  const a = db.prepare('SELECT * FROM attempts WHERE id = ? AND user_id = ?').get(id, user.id);
  if (!a) throw new HttpError(404, 'Test topilmadi');
  return settle(a);
}
function reviewView(a) {
  if (a.finished_at == null) throw new HttpError(409, 'Avval testni yakunlang');
  const test = db.prepare('SELECT status FROM tests WHERE id = ?').get(a.test_id);
  if (!test || test.status !== 'closed') throw new HttpError(403, 'Javoblar test yopilgandan so‘ng ko‘rinadi.');
  if (!reviewReady(a.test_id)) throw new HttpError(403, 'To‘g‘ri javoblar hamma o‘quvchi testni yakunlagach ko‘rinadi.');
  const payload = JSON.parse(a.payload);
  const ans = JSON.parse(a.answers);
  return {
    group_name: a.group_name,
    score: a.score,
    max_score: a.max_score,
    questions: payload.map((q, i) => ({ text: q.t, imgs: q.i, ball: q.b, options: q.o, chosen: ans[i] ?? null, correct: q.c })),
  };
}

// ---------- Natijalar va tahlil (admin) ----------
function dayRange(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
  if (!m) return null;
  const start = Date.UTC(+m[1], +m[2] - 1, +m[3]) - 5 * 3600 * 1000;
  return [start, start + 24 * 3600 * 1000];
}
function filterSql(f, alias = 'a') {
  let sql = '';
  const params = [];
  if (f.group) { sql += ` AND ${alias}.group_id = ?`; params.push(f.group); }
  if (f.test) { sql += ` AND ${alias}.test_id = ?`; params.push(f.test); }
  const day = dayRange(f.date);
  if (day) { sql += ` AND ${alias}.finished_at >= ? AND ${alias}.finished_at < ?`; params.push(day[0], day[1]); }
  return { sql, params };
}
function resultRows(f) {
  settleExpired();
  const { sql, params } = filterSql(f);
  let extra = sql;
  if (f.q) {
    extra += " AND (u.last_name || ' ' || u.first_name || ' ' || u.phone || ' ' || u.telegram) LIKE ?";
    params.push(`%${f.q}%`);
  }
  return db.prepare(`SELECT a.*, u.first_name, u.last_name, u.phone, u.telegram
    FROM attempts a JOIN users u ON u.id = a.user_id
    WHERE a.finished_at IS NOT NULL${extra}
    ORDER BY a.score DESC, (a.finished_at - a.started_at) ASC LIMIT 5000`).all(...params);
}
function analysisRows(f) {
  settleExpired();
  const { sql, params } = filterSql(f);
  const atts = db.prepare(`SELECT a.* FROM attempts a WHERE a.finished_at IS NOT NULL${sql}
    AND a.id IN (SELECT MAX(id) FROM attempts WHERE finished_at IS NOT NULL GROUP BY user_id, test_id)`).all(...params);
  const byTest = new Map();
  for (const a of atts) {
    if (!byTest.has(a.test_id)) byTest.set(a.test_id, { stats: new Map(), n: 0, group: a.group_name });
    const bt = byTest.get(a.test_id);
    bt.n++;
    const payload = JSON.parse(a.payload);
    const ans = JSON.parse(a.answers);
    payload.forEach((q, i) => {
      const s = bt.stats.get(q.q) || { right: 0, wrong: 0, blank: 0 };
      if (ans[i] == null) s.blank++;
      else if (ans[i] === q.c) s.right++;
      else s.wrong++;
      bt.stats.set(q.q, s);
    });
  }
  const out = [];
  const tests = [...byTest.keys()].map((id) => db.prepare('SELECT * FROM tests WHERE id = ?').get(id)).filter(Boolean)
    .sort((x, y) => byTest.get(x.id).group.localeCompare(byTest.get(y.id).group, 'uz') || y.id - x.id);
  for (const t of tests) {
    const bt = byTest.get(t.id);
    const label = `#${t.id} ${t.filename || 'test'} (${fmtTs(t.created_at).slice(0, 10)})`;
    const rows = db.prepare('SELECT * FROM questions WHERE test_id = ? ORDER BY position').all(t.id).map((q) => {
      const s = bt.stats.get(q.id) || { right: 0, wrong: 0, blank: 0 };
      const opts = JSON.parse(q.options);
      return {
        group: bt.group, label, num: q.num, text: q.text || '(rasmli savol)', answer: opts[q.correct]?.t || '(rasm)',
        right: s.right, wrong: s.wrong, blank: s.blank, total: bt.n,
        wrongPct: bt.n ? Math.round((s.wrong / bt.n) * 1000) / 10 : 0,
      };
    });
    rows.sort((x, y) => y.wrong - x.wrong || y.blank - x.blank || x.num - y.num);
    out.push(...rows);
  }
  return out;
}

// ---------- Word faylni qayta ishlash ----------
function processUpload(buf) {
  let lines;
  let media = new Map();
  let badImages = [];
  if (buf[0] === 0x50 && buf[1] === 0x4b) {
    let d;
    try { d = readDocx(buf); } catch (e) { throw new HttpError(400, e.message || 'Faylni o‘qib bo‘lmadi'); }
    lines = d.lines; media = d.media; badImages = d.badImages;
  } else {
    lines = buf.toString('utf8').replace(/^﻿/, '').split(/\r?\n/).map((text) => ({ text, imgs: [], math: false }));
  }
  const parsed = parseQuestions(lines);
  const errors = [...parsed.errors];
  const good = [];
  for (const q of parsed.questions) {
    const names = [...q.imgs, ...q.options.flatMap((o) => o.i)];
    const bad = names.find((n) => badImages.includes(n));
    if (bad) { errors.push({ num: q.num, msg: `${q.num}-savol: rasm formati (${bad.split('.').pop()}) qo‘llab-quvvatlanmaydi — rasmni PNG yoki JPG qilib qo‘ying` }); continue; }
    const big = names.find((n) => (media.get(n)?.data.length || 0) > MAX_IMAGE);
    if (big) { errors.push({ num: q.num, msg: `${q.num}-savol: rasm 3 MB dan katta — kichraytiring` }); continue; }
    good.push(q);
  }
  errors.sort((a, b) => a.num - b.num);
  return { questions: good, errors, mathNums: parsed.mathNums, media };
}
function saveTest(groupId, meta, up) {
  db.exec('BEGIN');
  try {
    const prev = latestTest(groupId);
    if (prev) {
      const hasAttempts = db.prepare('SELECT 1 FROM attempts WHERE test_id = ?').get(prev.id);
      if (!hasAttempts) { // hech kim topshirmagan — eskisini almashtiramiz
        db.prepare('DELETE FROM questions WHERE test_id = ?').run(prev.id);
        db.prepare('DELETE FROM assets WHERE test_id = ?').run(prev.id);
        db.prepare('DELETE FROM grants WHERE test_id = ?').run(prev.id);
        db.prepare('DELETE FROM tests WHERE id = ?').run(prev.id);
      } else if (prev.status === 'open') {
        db.prepare("UPDATE tests SET status = 'closed', closed_at = ? WHERE id = ?").run(now(), prev.id); // eski natijalar saqlanadi
      }
    }
    const testId = Number(db.prepare('INSERT INTO tests (group_id, filename, code, duration_min, shuffle_options, status, created_at) VALUES (?,?,?,?,?,?,?)')
      .run(groupId, meta.filename, meta.code, meta.duration, meta.shuffle ? 1 : 0, 'open', now()).lastInsertRowid);
    const assetId = new Map();
    const useAsset = (name) => {
      if (!assetId.has(name)) {
        const m = up.media.get(name);
        assetId.set(name, Number(db.prepare('INSERT INTO assets (test_id, mime, data) VALUES (?,?,?)').run(testId, m.mime, m.data).lastInsertRowid));
      }
      return assetId.get(name);
    };
    const ins = db.prepare('INSERT INTO questions (test_id, position, num, text, imgs, ball, options, correct) VALUES (?,?,?,?,?,?,?,?)');
    up.questions.forEach((q, i) => {
      const imgs = q.imgs.filter((n) => up.media.has(n)).map(useAsset);
      const options = q.options.map((o) => ({ t: o.t, i: o.i.filter((n) => up.media.has(n)).map(useAsset) }));
      ins.run(testId, i, q.num, q.text, JSON.stringify(imgs), q.ball, JSON.stringify(options), q.correct);
    });
    db.exec('COMMIT');
    return testId;
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}
function testSummary(t) {
  if (!t) return null;
  const q = db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(ball),0) AS ball FROM questions WHERE test_id = ?').get(t.id);
  settleExpired();
  const done = db.prepare('SELECT COUNT(*) AS n FROM attempts WHERE test_id = ? AND finished_at IS NOT NULL').get(t.id).n;
  const running = db.prepare('SELECT COUNT(*) AS n FROM attempts WHERE test_id = ? AND finished_at IS NULL').get(t.id).n;
  return {
    id: t.id, filename: t.filename, code: t.code, duration_min: t.duration_min, shuffle_options: !!t.shuffle_options,
    status: t.status, created_at: t.created_at, closed_at: t.closed_at,
    question_count: q.n, total_ball: q.ball, finished: done, running,
  };
}

// ---------- API ----------
async function api(req, res, url) {
  const m = req.method;
  const p = url.pathname;
  const ip = clientIp(req);
  if (m !== 'GET' && m !== 'HEAD' && req.headers['x-requested-with'] !== 'fetch') throw new HttpError(403, 'Noto‘g‘ri so‘rov');
  let r;

  if (m === 'GET' && p === '/api/config') return json(res, 200, { center_name: centerName(), require_telegram: REQUIRE_TELEGRAM });

  // ----- Rasmlar (savol va variantlardagi) -----
  if ((r = /^\/api\/asset\/(\d+)$/.exec(p)) && m === 'GET') {
    const asset = db.prepare('SELECT * FROM assets WHERE id = ?').get(Number(r[1]));
    if (!asset) throw new HttpError(404, 'Rasm topilmadi');
    if (!isAdmin(req)) {
      const u = requireUser(req);
      if (!db.prepare('SELECT 1 FROM attempts WHERE user_id = ? AND test_id = ?').get(u.id, asset.test_id)) throw new HttpError(403, 'Ruxsat yo‘q');
    }
    return send(res, 200, asset.data, { 'Content-Type': asset.mime, 'Cache-Control': 'private, max-age=86400', 'Content-Disposition': 'inline' });
  }

  // ----- O'quvchi: kirish / ro'yxatdan o'tish -----
  if (m === 'POST' && p === '/api/register') {
    limit(`reg:${ip}`, 60, 3600 * 1000);
    const b = await readJson(req);
    const first = cleanName(b.first_name, 'Ism');
    const last = cleanName(b.last_name, 'Familiya');
    const phone = cleanPhone(b.phone);
    if (ADMIN_PHONE && phone === ADMIN_PHONE) throw new HttpError(409, 'Bu telefon raqam bilan ro‘yxatdan o‘tib bo‘lmaydi.');
    const tg = cleanTelegram(b.telegram);
    const pw = String(b.password ?? '');
    if (pw.length < 6 || pw.length > 100) throw new HttpError(400, 'Parol kamida 6 belgidan iborat bo‘lsin');
    if (pw !== String(b.password2 ?? '')) throw new HttpError(400, 'Parollar bir xil emas');
    if (db.prepare('SELECT 1 FROM users WHERE phone = ?').get(phone)) throw new HttpError(409, 'Bu telefon raqam bilan allaqachon ro‘yxatdan o‘tilgan. "Kirish" bo‘limidan kiring.');
    const salt = crypto.randomBytes(16).toString('hex');
    const id = Number(db.prepare('INSERT INTO users (first_name, last_name, phone, telegram, pw_salt, pw_hash, created_at) VALUES (?,?,?,?,?,?,?)')
      .run(first, last, phone, tg, salt, await hashPw(pw, salt), now()).lastInsertRowid);
    openSession(req, res, 'sid', { userId: id }, SESSION_TTL);
    return json(res, 200, { ok: true });
  }
  if (m === 'POST' && p === '/api/login') {
    limit(`login:${ip}`, 80, 10 * 60 * 1000);
    const b = await readJson(req);
    let phone;
    try { phone = cleanPhone(b.phone); } catch { throw new HttpError(400, 'Telefon raqam yoki parol noto‘g‘ri'); }
    // Admin ham shu forma orqali kiradi: admin telefon raqami + admin paroli bo'lsa, admin panelga o'tkaziladi
    if (ADMIN_PHONE && phone === ADMIN_PHONE) {
      const f = adminFails.get(ip);
      if (f && f.until > now()) throw new HttpError(429, `Juda ko‘p xato urinish. ${Math.ceil((f.until - now()) / 60000)} daqiqadan so‘ng urinib ko‘ring.`);
      if (safeEqual(String(b.password ?? ''), process.env.ADMIN_PASSWORD)) {
        adminFails.delete(ip);
        openSession(req, res, 'asid', { isAdmin: 1 }, ADMIN_TTL);
        return json(res, 200, { ok: true, admin: true });
      }
      const cur = f || { n: 0, until: 0 };
      cur.n++;
      if (cur.n >= LOCK_AFTER) { cur.n = 0; cur.until = now() + LOCK_MS; }
      adminFails.set(ip, cur);
      throw new HttpError(401, 'Telefon raqam yoki parol noto‘g‘ri');
    }
    const u = db.prepare('SELECT * FROM users WHERE phone = ?').get(phone);
    if (u && u.locked_until > now()) {
      throw new HttpError(429, `Parol ${LOCK_AFTER} marta xato kiritildi. Hisob ${Math.ceil((u.locked_until - now()) / 60000)} daqiqaga bloklandi.`);
    }
    const salt = u ? u.pw_salt : '00'.repeat(16);
    const h = await hashPw(String(b.password ?? ''), salt);
    if (!u || !safeEqual(h, u.pw_hash)) {
      if (u) {
        const n = u.fail_count + 1;
        if (n >= LOCK_AFTER) {
          db.prepare('UPDATE users SET fail_count = 0, locked_until = ? WHERE id = ?').run(now() + LOCK_MS, u.id);
          throw new HttpError(429, `Parol ${LOCK_AFTER} marta xato kiritildi. Hisob 10 daqiqaga bloklandi.`);
        }
        db.prepare('UPDATE users SET fail_count = ? WHERE id = ?').run(n, u.id);
      }
      throw new HttpError(401, 'Telefon raqam yoki parol noto‘g‘ri');
    }
    db.prepare('UPDATE users SET fail_count = 0, locked_until = 0 WHERE id = ?').run(u.id);
    openSession(req, res, 'sid', { userId: u.id }, SESSION_TTL);
    return json(res, 200, { ok: true });
  }
  if (m === 'POST' && p === '/api/logout') {
    closeSession(req, res, 'sid');
    return json(res, 200, { ok: true });
  }
  if (m === 'GET' && p === '/api/me') {
    const s = sessionOf(req, 'sid');
    const u = s && !s.is_admin && db.prepare('SELECT * FROM users WHERE id = ?').get(s.user_id);
    if (!u) return json(res, 200, { user: null });
    const attempts = db.prepare('SELECT * FROM attempts WHERE user_id = ? ORDER BY id DESC').all(u.id).map(settle).map(resultView);
    return json(res, 200, {
      user: { first_name: u.first_name, last_name: u.last_name, phone: u.phone, telegram: u.telegram },
      attempts,
      open_attempt: attempts.find((a) => !a.finished)?.id ?? null,
    });
  }
  if (m === 'GET' && p === '/api/groups') {
    requireUser(req);
    const rows = db.prepare('SELECT * FROM groups ORDER BY is_other, id').all();
    return json(res, 200, rows.map((g) => {
      const t = latestTest(g.id);
      const qn = t ? db.prepare('SELECT COUNT(*) AS n FROM questions WHERE test_id = ?').get(t.id).n : 0;
      return {
        id: g.id, name: g.name, schedule: g.schedule, is_other: !!g.is_other,
        test: t ? { status: t.status, duration_min: t.duration_min, question_count: qn } : null,
      };
    }));
  }

  // ----- O'quvchi: test -----
  if (m === 'POST' && p === '/api/attempts/start') {
    const u = requireUser(req);
    const b = await readJson(req);
    return json(res, 200, startAttempt(u, toInt(b.group_id, 1, 1e9, 'Guruh'), b.code));
  }
  if ((r = /^\/api\/attempts\/(\d+)$/.exec(p)) && m === 'GET') {
    const a = ownAttempt(requireUser(req), Number(r[1]));
    return json(res, 200, a.finished_at != null ? resultView(a) : testView(a));
  }
  if ((r = /^\/api\/attempts\/(\d+)\/review$/.exec(p)) && m === 'GET') {
    return json(res, 200, reviewView(ownAttempt(requireUser(req), Number(r[1]))));
  }
  if ((r = /^\/api\/attempts\/(\d+)\/(save|finish)$/.exec(p)) && m === 'POST') {
    const a = ownAttempt(requireUser(req), Number(r[1]));
    if (a.finished_at != null) return json(res, 200, resultView(a)); // ikkinchi marta yuborilsa ham natija bitta
    const b = await readJson(req);
    const payload = JSON.parse(a.payload);
    const answers = cleanAnswers(b.answers, payload);
    const tab = cleanTab(b.tab);
    if (r[2] === 'save') {
      db.prepare('UPDATE attempts SET answers = ?, tab_switches = MAX(tab_switches, ?) WHERE id = ? AND finished_at IS NULL').run(JSON.stringify(answers), tab, a.id);
      return json(res, 200, { ok: true, server_now: now() });
    }
    return json(res, 200, resultView(gradeAttempt(a, answers, tab)));
  }

  // ----- Admin -----
  if (m === 'POST' && p === '/api/admin/login') {
    const f = adminFails.get(ip);
    if (f && f.until > now()) throw new HttpError(429, `Juda ko‘p xato urinish. ${Math.ceil((f.until - now()) / 60000)} daqiqadan so‘ng urinib ko‘ring.`);
    const b = await readJson(req);
    if (!safeEqual(String(b.password ?? ''), process.env.ADMIN_PASSWORD)) {
      const cur = f || { n: 0, until: 0 };
      cur.n++;
      if (cur.n >= LOCK_AFTER) { cur.n = 0; cur.until = now() + LOCK_MS; }
      adminFails.set(ip, cur);
      throw new HttpError(401, 'Parol noto‘g‘ri');
    }
    adminFails.delete(ip);
    openSession(req, res, 'asid', { isAdmin: 1 }, ADMIN_TTL);
    return json(res, 200, { ok: true });
  }
  if (p.startsWith('/api/admin/')) {
    if (m === 'POST' && p === '/api/admin/logout') {
      closeSession(req, res, 'asid');
      return json(res, 200, { ok: true });
    }
    requireAdmin(req);
    if (m === 'GET' && p === '/api/admin/me') return json(res, 200, { ok: true, center_name: centerName() });

    if (m === 'GET' && p === '/api/admin/dashboard') {
      settleExpired();
      const c = (sql) => db.prepare(sql).get().n;
      return json(res, 200, {
        students: c('SELECT COUNT(*) AS n FROM users'),
        groups: c('SELECT COUNT(*) AS n FROM groups'),
        open_tests: c("SELECT COUNT(*) AS n FROM tests WHERE status = 'open'"),
        finished: c('SELECT COUNT(*) AS n FROM attempts WHERE finished_at IS NOT NULL'),
        running: c('SELECT COUNT(*) AS n FROM attempts WHERE finished_at IS NULL'),
        tg_pending: c('SELECT COUNT(*) AS n FROM attempts WHERE finished_at IS NOT NULL AND tg_state != 1'),
        telegram: tgConfigured(),
      });
    }

    // Guruhlar
    if (m === 'GET' && p === '/api/admin/groups') {
      return json(res, 200, db.prepare('SELECT * FROM groups ORDER BY is_other, id').all().map((g) => ({
        id: g.id, name: g.name, schedule: g.schedule, is_other: !!g.is_other,
        attempts: db.prepare('SELECT COUNT(*) AS n FROM attempts WHERE group_id = ?').get(g.id).n,
        test: testSummary(latestTest(g.id)),
      })));
    }
    if (m === 'POST' && p === '/api/admin/groups') {
      const b = await readJson(req);
      const name = String(b.name ?? '').trim();
      if (!name || name.length > 80) throw new HttpError(400, 'Guruh nomini kiriting (80 belgigacha)');
      const id = Number(db.prepare('INSERT INTO groups (name, schedule, created_at) VALUES (?,?,?)').run(name, String(b.schedule ?? '').trim().slice(0, 80), now()).lastInsertRowid);
      return json(res, 200, { id });
    }
    if ((r = /^\/api\/admin\/groups\/(\d+)$/.exec(p))) {
      const id = Number(r[1]);
      const g = db.prepare('SELECT * FROM groups WHERE id = ?').get(id);
      if (!g) throw new HttpError(404, 'Guruh topilmadi');
      if (m === 'PUT') {
        const b = await readJson(req);
        const name = String(b.name ?? '').trim();
        if (!name || name.length > 80) throw new HttpError(400, 'Guruh nomini kiriting (80 belgigacha)');
        db.prepare('UPDATE groups SET name = ?, schedule = ? WHERE id = ?').run(name, String(b.schedule ?? '').trim().slice(0, 80), id);
        return json(res, 200, { ok: true });
      }
      if (m === 'DELETE') {
        if (g.is_other) throw new HttpError(400, '"Boshqalar uchun" guruhini o‘chirib bo‘lmaydi');
        if (db.prepare('SELECT 1 FROM attempts WHERE group_id = ?').get(id)) throw new HttpError(409, 'Bu guruhda natijalar bor, shuning uchun o‘chirib bo‘lmaydi (natijalar saqlanishi kerak).');
        for (const t of db.prepare('SELECT id FROM tests WHERE group_id = ?').all(id)) {
          db.prepare('DELETE FROM questions WHERE test_id = ?').run(t.id);
          db.prepare('DELETE FROM assets WHERE test_id = ?').run(t.id);
          db.prepare('DELETE FROM grants WHERE test_id = ?').run(t.id);
        }
        db.prepare('DELETE FROM tests WHERE group_id = ?').run(id);
        db.prepare('DELETE FROM groups WHERE id = ?').run(id);
        return json(res, 200, { ok: true });
      }
    }

    // Testlar
    if ((r = /^\/api\/admin\/groups\/(\d+)\/tests$/.exec(p)) && m === 'POST') {
      const id = Number(r[1]);
      if (!db.prepare('SELECT 1 FROM groups WHERE id = ?').get(id)) throw new HttpError(404, 'Guruh topilmadi');
      const sp = url.searchParams;
      const duration = toInt(sp.get('duration'), 1, 300, 'Davomiylik (daqiqa)');
      const code = String(sp.get('code') ?? '').trim();
      if (code.length < 2 || code.length > 30) throw new HttpError(400, 'Guruh kodi 2–30 belgidan iborat bo‘lsin');
      const buf = await readBody(req, MAX_UPLOAD);
      if (!buf.length) throw new HttpError(400, 'Fayl bo‘sh');
      const up = processUpload(buf);
      if (!up.questions.length) {
        throw new HttpError(400, `Faylda to‘g‘ri formatdagi savol topilmadi. Namuna faylga qarang.${up.errors.length ? ' ' + up.errors[0].msg : ''}`);
      }
      const testId = saveTest(id, {
        filename: String(sp.get('fname') ?? '').slice(0, 120), code, duration, shuffle: sp.get('shuffle') === '1',
      }, up);
      return json(res, 200, {
        test_id: testId, count: up.questions.length, total_ball: up.questions.reduce((s, q) => s + q.ball, 0),
        images: up.media.size, errors: up.errors.slice(0, 60), error_count: up.errors.length, formula_nums: up.mathNums,
      });
    }
    if ((r = /^\/api\/admin\/tests\/(\d+)$/.exec(p)) && m === 'PUT') {
      const t = db.prepare('SELECT * FROM tests WHERE id = ?').get(Number(r[1]));
      if (!t) throw new HttpError(404, 'Test topilmadi');
      if (t.status !== 'open') throw new HttpError(409, 'Yopilgan testni o‘zgartirib bo‘lmaydi');
      const b = await readJson(req);
      const code = String(b.code ?? '').trim();
      if (code.length < 2 || code.length > 30) throw new HttpError(400, 'Guruh kodi 2–30 belgidan iborat bo‘lsin');
      db.prepare('UPDATE tests SET code = ?, duration_min = ?, shuffle_options = ? WHERE id = ?')
        .run(code, toInt(b.duration_min, 1, 300, 'Davomiylik (daqiqa)'), b.shuffle_options ? 1 : 0, t.id);
      return json(res, 200, { ok: true });
    }
    if ((r = /^\/api\/admin\/tests\/(\d+)\/close$/.exec(p)) && m === 'POST') {
      const t = db.prepare('SELECT * FROM tests WHERE id = ?').get(Number(r[1]));
      if (!t) throw new HttpError(404, 'Test topilmadi');
      if (t.status === 'open') db.prepare("UPDATE tests SET status = 'closed', closed_at = ? WHERE id = ?").run(now(), t.id);
      return json(res, 200, { ok: true });
    }
    if ((r = /^\/api\/admin\/tests\/(\d+)\/questions$/.exec(p)) && m === 'GET') {
      const id = Number(r[1]);
      if (!db.prepare('SELECT 1 FROM tests WHERE id = ?').get(id)) throw new HttpError(404, 'Test topilmadi');
      return json(res, 200, db.prepare('SELECT * FROM questions WHERE test_id = ? ORDER BY position').all(id)
        .map((q) => ({ num: q.num, text: q.text, imgs: JSON.parse(q.imgs), ball: q.ball, options: JSON.parse(q.options), correct: q.correct })));
    }
    if (m === 'GET' && p === '/api/admin/tests') {
      const g = Number(url.searchParams.get('group')) || 0;
      const rows = db.prepare(`SELECT t.*, g.name AS group_name FROM tests t JOIN groups g ON g.id = t.group_id ${g ? 'WHERE t.group_id = ?' : ''} ORDER BY t.id DESC`).all(...(g ? [g] : []));
      return json(res, 200, rows.map((t) => ({ id: t.id, group_id: t.group_id, group_name: t.group_name, filename: t.filename, status: t.status, created_at: t.created_at, created_text: fmtTs(t.created_at) })));
    }
    if (m === 'GET' && p === '/api/admin/template.docx') {
      const buf = buildDocx([
        { text: 'EduTest — test shabloni (shu tartibda yozing)', bold: true },
        'Har savol: raqam, [ball] va savol matni. To‘g‘ri javob oldiga * qo‘ying. [ball] yozilmasa 1 ball.',
        'Rasm kerak bo‘lsa, uni savol yoki variant yonida (yoki alohida qatorda) Word ichiga qo‘ying. Formulalarni rasm qilib qo‘ying.',
        '',
        '1. [2] O‘zbekistonning poytaxti qaysi shahar?',
        'A) Samarqand',
        '*B) Toshkent',
        'C) Buxoro',
        'D) Xiva',
        '',
        '2. [1] 5 + 7 nechaga teng?',
        'A) 10',
        'B) 11',
        '*C) 12',
        'D) 13',
        '',
        '3. Quyidagilardan qaysi biri mevaga kiradi?',
        'A) Sabzi',
        '*B) Olma',
        'C) Piyoz',
        'D) Kartoshka',
      ]);
      return send(res, 200, buf, {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'Content-Disposition': 'attachment; filename="edutest-shablon.docx"',
      });
    }

    // Natijalar
    if (m === 'GET' && p === '/api/admin/results') {
      const sp = url.searchParams;
      const rows = resultRows({ group: Number(sp.get('group')) || 0, test: Number(sp.get('test')) || 0, date: sp.get('date'), q: (sp.get('q') || '').trim().slice(0, 60) });
      return json(res, 200, rows.slice(0, 1000).map((x) => ({
        id: x.id, first_name: x.first_name, last_name: x.last_name, group_name: x.group_name, score: x.score, max_score: x.max_score,
        percent: x.max_score ? Math.round((x.score / x.max_score) * 1000) / 10 : 0, finished_text: fmtTs(x.finished_at), phone: '+' + x.phone,
        telegram: x.telegram, attempt_no: x.attempt_no, tab_switches: x.tab_switches, spent: fmtDur(Math.round((x.finished_at - x.started_at) / 1000)),
      })));
    }
    if (m === 'GET' && p === '/api/admin/results.xlsx') {
      const sp = url.searchParams;
      const f = { group: Number(sp.get('group')) || 0, test: Number(sp.get('test')) || 0, date: sp.get('date'), q: '' };
      const rows = resultRows(f);
      const analysis = analysisRows(f);
      const buf = buildXlsx([
        {
          name: 'Natijalar',
          columns: [
            { header: '№', width: 5 }, { header: 'Ism', width: 16 }, { header: 'Familiya', width: 20 }, { header: 'Guruh', width: 22 },
            { header: 'Umumiy ball', width: 13 }, { header: 'Maks. ball', width: 11 }, { header: 'Sana', width: 18 }, { header: 'Telefon', width: 16 },
            { header: 'Telegram', width: 18 }, { header: 'To‘g‘ri javoblar', width: 15 }, { header: 'Xato javoblar', width: 14 }, { header: 'Javobsiz', width: 10 },
            { header: 'Foiz (%)', width: 10 }, { header: 'Sarflangan vaqt', width: 15 }, { header: 'Oynadan chiqishlar', width: 18 }, { header: 'Urinish raqami', width: 14 },
          ],
          rows: rows.map((x, i) => [
            i + 1, x.first_name, x.last_name, x.group_name, x.score, x.max_score, fmtTs(x.finished_at), '+' + x.phone, x.telegram,
            x.correct_count, x.wrong_count, x.blank_count, x.max_score ? Math.round((x.score / x.max_score) * 1000) / 10 : 0,
            fmtDur(Math.round((x.finished_at - x.started_at) / 1000)), x.tab_switches, x.attempt_no,
          ]),
        },
        {
          name: 'Tahlil',
          columns: [
            { header: 'Guruh', width: 22 }, { header: 'Test', width: 34 }, { header: 'Savol №', width: 9 }, { header: 'Savol', width: 60 },
            { header: 'To‘g‘ri javob', width: 30 }, { header: 'To‘g‘ri javoblar soni', width: 18 }, { header: 'Xato javoblar soni', width: 18 },
            { header: 'Javobsiz', width: 10 }, { header: 'Jami o‘quvchi', width: 14 }, { header: 'Xato (%)', width: 10 },
          ],
          rows: analysis.map((a) => [a.group, a.label, a.num, a.text.slice(0, 200), a.answer.slice(0, 120), a.right, a.wrong, a.blank, a.total, a.wrongPct]),
        },
      ]);
      return send(res, 200, buf, {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="edutest-natijalar-${fmtTs(now()).slice(0, 10)}.xlsx"`,
        'Cache-Control': 'no-store',
      });
    }

    // O'quvchilar: telefon bo'yicha qidirish, parolni yangilash, qayta ruxsat
    if (m === 'GET' && p === '/api/admin/students') {
      const q = String(url.searchParams.get('q') || '').trim().slice(0, 60);
      if (q.length < 2) return json(res, 200, []);
      const digits = q.replace(/\D/g, '');
      const rows = digits.length >= 3
        ? db.prepare('SELECT * FROM users WHERE phone LIKE ? ORDER BY id DESC LIMIT 20').all(`%${digits}%`)
        : db.prepare("SELECT * FROM users WHERE (last_name || ' ' || first_name) LIKE ? ORDER BY id DESC LIMIT 20").all(`%${q}%`);
      return json(res, 200, rows.map((u) => ({ id: u.id, first_name: u.first_name, last_name: u.last_name, phone: '+' + u.phone, telegram: u.telegram })));
    }
    if ((r = /^\/api\/admin\/students\/(\d+)$/.exec(p)) && m === 'GET') {
      const u = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(r[1]));
      if (!u) throw new HttpError(404, 'O‘quvchi topilmadi');
      const attempts = db.prepare('SELECT * FROM attempts WHERE user_id = ? ORDER BY id DESC').all(u.id).map(settle);
      const tests = [];
      for (const g of db.prepare('SELECT * FROM groups ORDER BY is_other, id').all()) {
        const t = latestTest(g.id);
        if (!t) continue;
        const done = attempts.filter((a) => a.test_id === t.id).length;
        const extra = db.prepare('SELECT extra FROM grants WHERE user_id = ? AND test_id = ?').get(u.id, t.id)?.extra ?? 0;
        tests.push({ test_id: t.id, group_name: g.name, status: t.status, attempts: done, allowed: 1 + extra, can_grant: t.status === 'open' && done >= 1 + extra });
      }
      return json(res, 200, {
        user: { id: u.id, first_name: u.first_name, last_name: u.last_name, phone: '+' + u.phone, telegram: u.telegram, locked: u.locked_until > now(), created_text: fmtTs(u.created_at) },
        tests,
        attempts: attempts.map((a) => ({ id: a.id, group_name: a.group_name, attempt_no: a.attempt_no, finished: a.finished_at != null, score: a.score, max_score: a.max_score, finished_text: fmtTs(a.finished_at || a.started_at), tab_switches: a.tab_switches })),
      });
    }
    if ((r = /^\/api\/admin\/students\/(\d+)\/(password|unlock|retake)$/.exec(p)) && m === 'POST') {
      const u = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(r[1]));
      if (!u) throw new HttpError(404, 'O‘quvchi topilmadi');
      const b = await readJson(req);
      if (r[2] === 'password') {
        const pw = String(b.password ?? '');
        if (pw.length < 6 || pw.length > 100) throw new HttpError(400, 'Parol kamida 6 belgidan iborat bo‘lsin');
        const salt = crypto.randomBytes(16).toString('hex');
        db.prepare('UPDATE users SET pw_salt = ?, pw_hash = ?, fail_count = 0, locked_until = 0 WHERE id = ?').run(salt, await hashPw(pw, salt), u.id);
        db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id);
        return json(res, 200, { ok: true });
      }
      if (r[2] === 'unlock') {
        db.prepare('UPDATE users SET fail_count = 0, locked_until = 0 WHERE id = ?').run(u.id);
        return json(res, 200, { ok: true });
      }
      const t = db.prepare('SELECT * FROM tests WHERE id = ?').get(toInt(b.test_id, 1, 1e9, 'Test'));
      if (!t) throw new HttpError(404, 'Test topilmadi');
      if (t.status !== 'open') throw new HttpError(409, 'Yopilgan testga qayta ruxsat berib bo‘lmaydi');
      if (latestTest(t.group_id)?.id !== t.id) throw new HttpError(409, 'Bu test almashtirilgan');
      settle(db.prepare('SELECT * FROM attempts WHERE user_id = ? AND test_id = ? AND finished_at IS NULL').get(u.id, t.id));
      if (db.prepare('SELECT 1 FROM attempts WHERE user_id = ? AND test_id = ? AND finished_at IS NULL').get(u.id, t.id)) throw new HttpError(409, 'O‘quvchining tugallanmagan urinishi bor');
      const done = db.prepare('SELECT COUNT(*) AS n FROM attempts WHERE user_id = ? AND test_id = ?').get(u.id, t.id).n;
      const extra = db.prepare('SELECT extra FROM grants WHERE user_id = ? AND test_id = ?').get(u.id, t.id)?.extra ?? 0;
      if (done < 1 + extra) throw new HttpError(409, 'O‘quvchiga ruxsat allaqachon berilgan');
      db.prepare('INSERT INTO grants (user_id, test_id, extra) VALUES (?,?,1) ON CONFLICT(user_id, test_id) DO UPDATE SET extra = extra + 1').run(u.id, t.id);
      return json(res, 200, { ok: true });
    }

    // Sozlamalar va Telegram
    if (m === 'GET' && p === '/api/admin/settings') {
      return json(res, 200, { center_name: centerName(), telegram: tgConfigured(), telegram_chat: !!process.env.TELEGRAM_CHAT_ID, telegram_token: !!process.env.TELEGRAM_BOT_TOKEN });
    }
    if (m === 'PUT' && p === '/api/admin/settings') {
      const b = await readJson(req);
      const name = String(b.center_name ?? '').trim();
      if (!name || name.length > 40) throw new HttpError(400, 'Markaz nomi 1–40 belgidan iborat bo‘lsin');
      setSetting('center_name', name);
      return json(res, 200, { ok: true });
    }
    if (m === 'POST' && p === '/api/admin/telegram/test') {
      if (!tgConfigured()) throw new HttpError(400, 'Telegram sozlanmagan: TELEGRAM_BOT_TOKEN va TELEGRAM_CHAT_ID ni muhit o‘zgaruvchilariga yozing.');
      try { await tgSend(`✅ ${centerName()}: Telegram ulanishi ishlayapti`); } catch (e) { throw new HttpError(502, `Telegramga yuborib bo‘lmadi: ${String(e.message).slice(0, 120)}`); }
      return json(res, 200, { ok: true });
    }
    if (m === 'POST' && p === '/api/admin/telegram/resend') {
      if (!tgConfigured()) throw new HttpError(400, 'Telegram sozlanmagan');
      const ids = db.prepare('SELECT id FROM attempts WHERE finished_at IS NOT NULL AND tg_state != 1 ORDER BY id LIMIT 500').all().map((x) => x.id);
      ids.forEach(enqueueTelegram);
      return json(res, 200, { queued: ids.length });
    }
    if (m === 'GET' && p === '/api/admin/backup.db') {
      const tmp = path.join(DATA_DIR, `backup-${Date.now()}.db`);
      db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
      try {
        const data = fs.readFileSync(tmp);
        return send(res, 200, data, {
          'Content-Type': 'application/octet-stream',
          'Content-Disposition': `attachment; filename="edutest-zaxira-${fmtTs(now()).slice(0, 10)}.db"`,
          'Cache-Control': 'no-store',
        });
      } finally { fs.rmSync(tmp, { force: true }); }
    }
  }
  throw new HttpError(404, 'Topilmadi');
}

// ---------- Statik fayllar ----------
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon',
};
function serveStatic(req, res, p) {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Ruxsat yo‘q');
  let rel;
  try { rel = decodeURIComponent(p); } catch { throw new HttpError(400, 'Noto‘g‘ri manzil'); }
  if (rel === '/') rel = '/index.html';
  if (rel === '/admin') rel = '/admin.html';
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) throw new HttpError(404, 'Sahifa topilmadi');
  send(res, 200, req.method === 'HEAD' ? '' : fs.readFileSync(file), {
    'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
    'Cache-Control': 'no-cache',
  });
}

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'");
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/healthz') return send(res, 200, 'ok', { 'Content-Type': 'text/plain' });
    if (url.pathname.startsWith('/api/')) await api(req, res, url);
    else serveStatic(req, res, url.pathname);
  } catch (e) {
    if (res.headersSent) return res.end();
    if (e instanceof HttpError) {
      if (req.url.startsWith('/api/')) return json(res, e.code, { error: e.message });
      return send(res, e.code, e.message, { 'Content-Type': 'text/plain; charset=utf-8' });
    }
    console.error(e);
    json(res, 500, { error: 'Serverda xatolik yuz berdi' });
  }
});

server.listen(PORT, () => {
  console.log('\n==============================================');
  console.log(`  ${centerName()} — Mock test platformasi ishga tushdi`);
  console.log(`  Sayt:        http://localhost:${PORT}`);
  console.log(`  Admin panel: http://localhost:${PORT}/admin`);
  if (generatedPassword) console.log(`  Admin paroli: ${generatedPassword}   (.env fayliga yozildi)`);
  else console.log('  Admin paroli: ADMIN_PASSWORD muhit o‘zgaruvchisi / .env fayli');
  console.log(`  Telegram: ${tgConfigured() ? 'ulangan' : 'ulanmagan (ixtiyoriy)'}`);
  console.log('==============================================\n');
});
