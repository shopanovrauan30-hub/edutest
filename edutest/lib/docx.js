// Word (.docx) dan matn, rasm va formulalarni o'qish; namuna .docx yaratish
import { readZip, writeZip } from './zip.js';

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, e) => {
  if (e[0] === '#') {
    const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
  }
  return ENT[e.toLowerCase()] ?? m;
});
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };

// Natija: { lines: [{ text, imgs: [mediaNomi], math: bool }], media: Map(nom -> {mime, data}), badImages: [nom] }
export function readDocx(buf) {
  const zip = readZip(buf);
  const xml = zip.read('word/document.xml');
  if (!xml) throw new Error('Bu Word (.docx) fayl emas. Faylni Word da "Saqlash → .docx" qilib yuklang.');
  let s = xml.toString('utf8');
  // Bir xil rasm ikki marta sanalmasligi uchun zaxira (Fallback) qismlarini olib tashlaymiz
  s = s.replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, '');

  const rels = new Map();
  const relXml = zip.read('word/_rels/document.xml.rels');
  if (relXml) {
    for (const m of relXml.toString('utf8').matchAll(/<Relationship\b[^>]*>/g)) {
      const id = /\bId="([^"]+)"/.exec(m[0]);
      const target = /\bTarget="([^"]+)"/.exec(m[0]);
      if (id && target) rels.set(id[1], target[1]);
    }
  }
  const media = new Map();
  const badImages = [];
  const useImage = (rid) => {
    const target = rels.get(rid);
    if (!target) return null;
    const name = target.replace(/^\/?(word\/)?/, '').replace(/^\.\.\//, '');
    const ext = (name.split('.').pop() || '').toLowerCase();
    const full = 'word/' + name;
    if (!media.has(name)) {
      if (!MIME[ext]) { if (!badImages.includes(name)) badImages.push(name); return name; }
      const data = zip.read(full);
      if (!data) return null;
      media.set(name, { mime: MIME[ext], data });
    }
    return name;
  };

  const lines = [];
  const TOKEN = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br\s*\/?>|<w:br\s[^>]*\/>|<a:blip\b[^>]*?r:embed="([^"]+)"|<v:imagedata\b[^>]*?r:id="([^"]+)"|<m:oMath\b|<o:OLEObject\b[^>]*?ProgID="([^"]*)"/g;
  for (const p of s.match(/<w:p[ >][\s\S]*?<\/w:p>/g) || []) {
    let cur = { text: '', imgs: [], math: false };
    for (const m of p.matchAll(TOKEN)) {
      if (m[1] !== undefined) cur.text += decode(m[1]);
      else if (m[0].startsWith('<w:tab')) cur.text += ' ';
      else if (m[0].startsWith('<w:br')) { lines.push(cur); cur = { text: '', imgs: [], math: false }; }
      else if (m[2] !== undefined || m[3] !== undefined) {
        const name = useImage(m[2] ?? m[3]);
        if (name) cur.imgs.push(name);
      } else if (m[0].startsWith('<m:oMath')) cur.math = true;
      else if (m[4] !== undefined && /equation|mathtype/i.test(m[4])) cur.math = true;
    }
    lines.push(cur);
  }
  return { lines, media, badImages };
}

export function buildDocx(paragraphs) {
  const body = paragraphs.map((p) => {
    const bold = typeof p === 'object' && p.bold;
    const text = typeof p === 'object' ? p.text : p;
    if (!text) return '<w:p/>';
    return `<w:p><w:r>${bold ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t xml:space="preserve">${esc(text)}</w:t></w:r></w:p>`;
  }).join('');
  return writeZip([
    { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>' },
    { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>' },
    { name: 'word/document.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr/></w:body></w:document>` },
  ]);
}
