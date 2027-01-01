// Reading, preparing and writing .srt subtitles.
const TIME = /^\s*(\d{1,3}):(\d{1,2}):(\d{1,2})[,.](\d{1,3})\s*-->\s*(\d{1,3}):(\d{1,2}):(\d{1,2})[,.](\d{1,3})(.*)$/;

export function parse(text) {
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const at = [];
  lines.forEach((l, i) => { const m = TIME.exec(l); if (m) at.push([i, m]); });
  return at.map(([i, m], k) => {
    let end = k + 1 < at.length ? at[k + 1][0] : lines.length;
    if (k + 1 < at.length && /^\s*\d+\s*$/.test(lines[end - 1]) && end - 1 > i) end--;
    const ms = o => +m[o] * 3600000 + +m[o + 1] * 60000 + +m[o + 2] * 1000 + +m[o + 3].padEnd(3, '0');
    return { start: ms(1), end: ms(5), extra: m[9].trimEnd(), text: lines.slice(i + 1, end).join('\n').trim() };
  });
}

export function stamp(ms, sep = ',') {
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)}${sep}${p(ms % 1000, 3)}`;
}

export function build(cues, texts) {
  return cues.map((c, i) => `${i + 1}\r\n${stamp(c.start)} --> ${stamp(c.end)}${c.extra}\r\n${(texts[i] ?? c.text).replace(/\r?\n/g, '\r\n')}\r\n`).join('\r\n');
}

export const plain = s => s.replace(/<[^>]+>|\{\\[^}]*\}/g, '');

const MAX = 42;
// Splits a cue into the pieces that are translated and remembers how to put them back.
export function plan(cue) {
  let t = cue.text, pre = '', post = '';
  const lead = /^(\{\\[^}]*\})+/.exec(t);
  if (lead) { pre = lead[0]; t = t.slice(pre.length); }
  for (let m; (m = /^<(i|b|u|font[^>]*)>([\s\S]*)<\/(i|b|u|font)>$/i.exec(t)) && m[1].split(' ')[0].toLowerCase() === m[3].toLowerCase() && !new RegExp(`</${m[3]}>`, 'i').test(m[2]);) {
    pre += `<${m[1]}>`; post = `</${m[3]}>` + post; t = m[2];
  }
  const lines = t.split('\n').map(s => s.trim()).filter(Boolean);
  const speech = lines.length > 1 && lines.some(l => /^(<[^>]+>)?\s*([-–—♪#]|\p{Lu}[\p{Lu} ]+:)/u.test(l));
  const parts = speech ? lines : lines.length ? [lines.join(' ')] : [];
  return { pre, post, rows: speech ? 0 : lines.length, parts };
}

export const needs = s => /\p{L}/u.test(plain(s));

const fixTags = s => s.replace(/<\s*(\/?)\s*(i|b|u|font)\b([^>]*)>/gi, (_, a, b, c) => `<${a}${b.toLowerCase()}${c.trimEnd()}>`);

function wrap(s, rows) {
  const len = plain(s).length;
  const n = Math.max(1, Math.min(3, len <= MAX ? (rows > 1 && len > MAX * .75 ? 2 : 1) : Math.max(2, Math.ceil(len / (MAX + 6)))));
  if (n === 1) return s;
  const spaced = s.split(' ').length > n;
  const words = spaced ? s.split(' ') : [...s];
  if (!spaced && /<|[a-z]{8}/i.test(s)) return s;
  const out = []; let left = len, k = n, cur = '';
  for (let i = 0; i < words.length; i++) {
    const next = cur ? cur + (spaced ? ' ' : '') + words[i] : words[i];
    const goal = left / k;
    if (cur && k > 1 && plain(next).length - goal > goal - plain(cur).length) { out.push(cur); left -= plain(cur).length; k--; cur = words[i]; }
    else cur = next;
  }
  out.push(cur);
  return out.join('\n');
}

export function join(p, texts) {
  const t = texts.map(s => fixTags(s.trim()));
  return p.pre + (p.rows ? wrap(t.join(' '), p.rows) : t.join('\n')) + p.post;
}
