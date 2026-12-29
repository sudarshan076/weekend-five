const STOP = new Set(('a an and are as at be been but by can could did do does for from had has have how i in is it its me my ' +
  'of on or our should so that the their them there these they this to was we were what when where which who why will with would you your').split(' '));

const stem = (w) => (w.length > 4 ? w.replace(/(ies)$/, 'y').replace(/(ing|ed|es|s)$/, '') : w.replace(/s$/, ''));
export const words = (text) =>
  (text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).filter((w) => !STOP.has(w)).map(stem);

// Splits on paragraphs, keeping passages near `size` characters.
export function passages(text, size = 700) {
  const out = [];
  let cur = '';
  for (const para of text.replace(/\r/g, '').split(/\n\s*\n/)) {
    for (const bit of para.length > size ? para.match(new RegExp(`[\\s\\S]{1,${size}}(?=\\s|$)|[\\s\\S]{1,${size}}`, 'g')) : [para]) {
      if (cur && cur.length + bit.length > size) { out.push(cur.trim()); cur = ''; }
      cur += `${bit}\n\n`;
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

// BM25 over docs of { title, text, ... }. A word in the title counts extra.
export function search(docs, query, limit = 6) {
  const terms = [...new Set(words(query))];
  if (!terms.length || !docs.length) return [];
  const rows = docs.map((doc) => {
    const tokens = [...words(doc.text), ...words(doc.title), ...words(doc.title)];
    const tf = new Map();
    for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
    return { doc, tf, len: tokens.length };
  });
  const avg = rows.reduce((s, r) => s + r.len, 0) / rows.length || 1;
  const idf = new Map(terms.map((t) => {
    const n = rows.filter((r) => r.tf.has(t)).length;
    return [t, Math.log(1 + (rows.length - n + 0.5) / (n + 0.5))];
  }));
  return rows
    .map((r) => ({
      ...r.doc,
      score: terms.reduce((s, t) => {
        const f = r.tf.get(t) ?? 0;
        return s + (idf.get(t) * f * 2.2) / (f + 1.2 * (0.25 + (0.75 * r.len) / avg));
      }, 0),
    }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
