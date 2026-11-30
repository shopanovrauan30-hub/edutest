// Word/matn qatorlaridan test savollarini ajratib olish
//
// Shablon:
//   1. [2] Savol matni          ([2] — savol bali; yozilmasa 1 ball)
//   A) variant
//   *B) to'g'ri variant         (to'g'ri javob oldiga * qo'yiladi)
//   C) variant
//   D) variant
// Eski usul ham ishlaydi: variantlardan keyin "Javob: B" qatori.
// Rasm savol yoki variant bilan bir qatorda yoki alohida qatorda turishi mumkin.

const ANSWER_RE = /^(?:to['’‘`ʻʼ]?g['’‘`ʻʼ]?ri\s+)?(?:javob|answer|ответ|правильный\s+ответ|kalit|key)\s*[:：=\-–]\s*(.+)$/i;
const OPT_RE = /^([*+]\s*)?[(\[]?([A-Fa-fАВСЕавсе])(?:[)\]]\s*|[.:]\s+)(\S.*?)(\s+\*)?\s*$/;
const OPT_IMG_ONLY_RE = /^([*+]\s*)?[(\[]?([A-Fa-fАВСЕавсе])(?:[)\]]|[.:])?\s*$/;
const NUM_RE = /^(?:savol\s*)?(\d+)\s*[.):\-](?:\s+|(?!\d))(?=\S|$)/i;
const BALL_RE = /^\[(\d{1,3})\]\s*/;
const CYR = { 'А': 'A', 'В': 'B', 'С': 'C', 'Е': 'E', 'а': 'a', 'в': 'b', 'с': 'c', 'е': 'e' };
const letterIdx = (ch) => 'ABCDEF'.indexOf((CYR[ch] || ch).toUpperCase());

// lines: [{ text, imgs: [nom], math: bool }]
// Natija: { questions: [{ num, text, imgs, ball, options: [{ t, i }], correct }], errors: [{ num, msg }], mathNums: [num] }
export function parseQuestions(lines) {
  const questions = [];
  const errors = [];
  const mathNums = [];
  let q = null;
  let seq = 0;

  const finish = () => {
    if (!q) return;
    const cur = q;
    q = null;
    if (!cur.options.length && cur.answer == null && !cur.imgs.length) return; // sarlavha yoki izoh matni
    if (!cur.options.length && cur.answer == null) return;
    seq++;
    const num = cur.num ?? seq;
    if (cur.math) mathNums.push(num);
    const label = `${num}-savol`;
    if (cur.options.length < 2) return errors.push({ num, msg: `${label}: kamida 2 ta variant kerak` });
    let correct = -1;
    if (cur.marks.length > 1) return errors.push({ num, msg: `${label}: bir nechta to‘g‘ri javob (*) belgilangan` });
    if (cur.answer != null) {
      const m = cur.answer.match(/^[(\[]?\s*([A-Fa-fАВСЕавсе1-6])(?=[)\].,;:\s]|$)/);
      if (m) correct = /\d/.test(m[1]) ? Number(m[1]) - 1 : letterIdx(m[1]);
      else correct = cur.options.findIndex((o) => o.t.toLowerCase() === cur.answer.trim().toLowerCase());
    } else if (cur.marks.length === 1) correct = cur.marks[0];
    if (correct < 0 || correct >= cur.options.length) return errors.push({ num, msg: `${label}: to‘g‘ri javob belgilanmagan (variant oldiga * qo‘ying)` });
    if (!cur.text && !cur.imgs.length) return errors.push({ num, msg: `${label}: savol matni yoki rasmi yo‘q` });
    questions.push({
      num,
      text: cur.text.slice(0, 3000),
      imgs: cur.imgs,
      ball: cur.ball,
      options: cur.options.map((o) => ({ t: o.t.slice(0, 600), i: o.i })),
      correct,
    });
  };

  for (const ln of lines) {
    const line = String(ln.text || '').replace(/ /g, ' ').trim();
    const imgs = ln.imgs || [];
    if (!line) {
      // faqat rasm turgan qator — oxirgi variantga (variantlar bo'lsa) yoki savolga biriktiriladi
      if (imgs.length && q) {
        if (q.options.length && q.answer == null) q.options[q.options.length - 1].i.push(...imgs);
        else q.imgs.push(...imgs);
      }
      if (ln.math && q) q.math = true;
      continue;
    }
    let m;
    if ((m = line.match(ANSWER_RE)) && q && q.options.length) { q.answer = m[1].trim(); continue; }
    if (q && q.answer == null && q.options.length < 6) {
      if ((m = line.match(OPT_RE))) {
        if (m[1] || m[4]) q.marks.push(q.options.length);
        q.options.push({ t: m[3].trim(), i: [...imgs] });
        if (ln.math) q.math = true;
        continue;
      }
      if (imgs.length && (m = line.match(OPT_IMG_ONLY_RE))) { // "C)" + rasm
        if (m[1]) q.marks.push(q.options.length);
        q.options.push({ t: '', i: [...imgs] });
        continue;
      }
    }
    const nm = line.match(NUM_RE);
    if (!q || q.options.length || q.answer != null || nm) {
      finish();
      let text = nm ? line.replace(NUM_RE, '') : line;
      let ball = 1;
      const bm = text.match(BALL_RE);
      if (bm) { ball = Math.max(1, Number(bm[1])); text = text.replace(BALL_RE, ''); }
      q = { num: nm ? Number(nm[1]) : null, text: text.trim(), imgs: [...imgs], ball, options: [], marks: [], answer: null, math: !!ln.math };
    } else {
      q.text += (q.text ? '\n' : '') + line;
      q.imgs.push(...imgs);
      if (ln.math) q.math = true;
    }
  }
  finish();
  return { questions, errors, mathNums };
}
