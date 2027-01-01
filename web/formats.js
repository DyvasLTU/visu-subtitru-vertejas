// Text subtitle formats, old and new. Every reader returns cues { start, end, text } in
// milliseconds, with .srt style <i>, <b>, <u> tags. Missing ends are filled in at the end.
import { parse as srt } from '/srt.js';

const lines = s => s.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
const hms = (h, m, s, ms = 0) => Math.round((+h * 3600 + +m * 60 + +s) * 1000 + ms);
const frac = f => f ? +('0.' + f) * 1000 : 0;
const ent = document.createElement('textarea');
const entities = s => s.includes('&') ? s.replace(/&(#x?[\da-f]+|\w+);/gi, m => { ent.innerHTML = m; return ent.value; }) : s;
const clean = s => entities(s.replace(/<br\s*\/?>/gi, '\n').replace(/<(?!\/?[ibu]>)[^>]*>/gi, '')).replace(/\u00a0/g, ' ').split('\n').map(x => x.trim()).join('\n').trim();

// 00:00:01.500, 0:01.5, or with frames 00:00:01:12
function tc(s, fps = 25) {
  const m = /^(?:(\d+):)?(\d+):(\d+)(?:([.,:;])(\d+))?$/.exec(s.trim());
  if (!m) return NaN;
  return hms(m[1] || 0, m[2], m[3], m[4] ? /[:;]/.test(m[4]) ? m[5] / fps * 1000 : frac(m[5]) : 0);
}

const F = [];
const add = (name, test, read, o = {}) => F.push({ name, test, read, ...o });

add('WebVTT', s => /^\uFEFF?WEBVTT/.test(s), s => {
  const L = lines(s), out = [];
  for (let i = 0; i < L.length; i++) {
    const m = /^\s*([\d:.,]+)\s+-->\s+([\d:.,]+)/.exec(L[i]); if (!m) continue;
    const t = []; while (L[i + 1]?.trim()) t.push(L[++i]);
    out.push({ start: tc(m[1]), end: tc(m[2]), text: clean(t.join('\n').replace(/<([ibu])\.[^>]*>/g, '<$1>')) });
  }
  return out;
});

const assText = s => {
  let an = '', open = [];
  let t = s.replace(/\{([^}]*)\}/g, (_, c) => {
    if (/\\p[1-9]/.test(c)) return '\u0001';
    if (/\\p0/.test(c)) return '\u0002';
    const a = /\\an([1-9])/.exec(c); if (a && a[1] !== '2') an = `{\\an${a[1]}}`;
    let r = '';
    for (const x of c.matchAll(/\\([ibu])(\d+)?(?=\\|$|\s)/g)) {
      const on = +x[2] > 0;
      if (on && !open.includes(x[1])) { open.push(x[1]); r += `<${x[1]}>`; }
      if (!on && open.includes(x[1])) { while (open.length) { const y = open.pop(); r += `</${y}>`; if (y === x[1]) break; } }
    }
    return r;
  });
  while (open.length) t += `</${open.pop()}>`;
  t = t.replace(/\u0001[^\u0002]*\u0002?/g, '').replace(/\\N|\\n/g, '\n').replace(/\\h/g, ' ').replace(/<([ibu])><\/\1>/g, '').trim();
  return t && an + t;
};
export const assLine = (rest, n) => assText(rest.split(',').slice(n).join(','));
add('Advanced SubStation (ASS / SSA)', s => /^\s*\[Script Info\]/im.test(s) || /^Dialogue:/m.test(s), s => {
  let f = ['layer', 'start', 'end', 'style', 'name', 'marginl', 'marginr', 'marginv', 'effect', 'text'], ev = !/^\s*\[Events\]/im.test(s);
  const out = [];
  for (const l of lines(s)) {
    if (/^\s*\[/.test(l)) ev = /^\s*\[Events\]/i.test(l);
    else if (ev && /^Format:/i.test(l)) f = l.slice(7).split(',').map(x => x.trim().toLowerCase());
    else if (ev && /^Dialogue:/i.test(l)) {
      const p = l.slice(9).split(','), at = k => p[f.indexOf(k)];
      const text = assLine(l.slice(9), f.indexOf('text'));
      if (text) out.push({ start: tc(at('start')), end: tc(at('end')), text });
    }
  }
  return out.sort((a, b) => a.start - b.start);
});

add('SAMI', s => /<SAMI|<SYNC\s/i.test(s), s => {
  const by = new Map();
  for (const m of s.matchAll(/<SYNC\s+[^>]*?Start\s*=\s*"?(\d+)[^>]*>([\s\S]*?)(?=<SYNC\s|<\/BODY|<\/SAMI|$)/gi)) {
    const ps = [...m[2].matchAll(/<P([^>]*)>([\s\S]*?)(?=<P[\s>]|$)/gi)];
    for (const [cls, body] of ps.length ? ps.map(p => [(/class\s*=\s*"?([\w-]+)/i.exec(p[1]) || [])[1] || '', p[2]]) : [['', m[2]]]) {
      if (!by.has(cls)) by.set(cls, []);
      const list = by.get(cls), last = list.at(-1);
      if (last && last.end == null) last.end = +m[1];
      list.push({ start: +m[1], end: null, text: clean(body.replace(/\s*\n\s*/g, ' ')) });
    }
  }
  const tracks = [...by].map(([cls, c]) => {
    const css = new RegExp(`\\.${cls}\\s*\\{([^}]*)\\}`, 'i').exec(s)?.[1] || '';
    return { label: (/Name\s*:\s*([^;]+)/i.exec(css) || [])[1]?.trim() || cls, lang: (/lang\s*:\s*([\w-]+)/i.exec(css) || [])[1] || '', cues: c.filter(x => x.text) };
  }).filter(x => x.cues.length);
  return tracks.length > 1 ? { tracks } : tracks[0]?.cues || [];
});

const xmlDoc = s => new DOMParser().parseFromString(s.replace(/^\uFEFF/, '').trim(), 'text/xml');
const kids = (d, n) => [...d.getElementsByTagNameNS('*', n)];
const attr = (e, n) => { for (const a of e.attributes) if (a.localName.toLowerCase() === n) return a.value; return null; };
function xmlText(e, italic = new Set()) {
  let r = '';
  for (const n of e.childNodes) {
    if (n.nodeType === 3 || n.nodeType === 4) r += n.data.replace(/\s+/g, ' ');
    else if (n.nodeType === 1) {
      if (n.localName.toLowerCase() === 'br') { r += '\n'; continue; }
      if (n.localName === 'metadata') continue;
      const t = xmlText(n, italic), it = (attr(n, 'fontstyle') || attr(n, 'italic') || '').match(/italic|yes/) || italic.has(attr(n, 'style')) || n.localName === 'i';
      r += it && t.trim() ? `<i>${t}</i>` : t;
    }
  }
  return r;
}
const tidy = s => s.split('\n').map(x => x.trim()).filter(Boolean).join('\n').replace(/<\/i>(\s*)<i>/g, '$1');

add('BDN XML', s => /<BDN\b/i.test(s), (s, o) => {
  const d = xmlDoc(s), fps = parseFloat(attr(kids(d, 'Format')[0] || d.documentElement, 'framerate')) || o.fps;
  const images = kids(d, 'Event').map(e => ({ start: tc(attr(e, 'intc'), fps), end: tc(attr(e, 'outtc'), fps), files: kids(e, 'Graphic').map(g => ({ name: g.textContent.trim(), x: +attr(g, 'x'), y: +attr(g, 'y') })) }));
  return { images, lang: attr(kids(d, 'Language')[0] || d.documentElement, 'code') || '' };
});
add('YouTube XML', s => /<timedtext|<transcript/i.test(s), s => {
  const d = xmlDoc(s);
  return [...kids(d, 'p').map(p => ({ start: +attr(p, 't'), end: +attr(p, 't') + +attr(p, 'd'), text: tidy(entities(p.textContent)) })),
    ...kids(d, 'text').map(p => ({ start: attr(p, 'start') * 1000, end: attr(p, 'dur') ? (+attr(p, 'start') + +attr(p, 'dur')) * 1000 : null, text: tidy(entities(p.textContent)) }))].filter(c => c.text);
});
add('Universal Subtitle Format', s => /<USFSubtitles/i.test(s), s => kids(xmlDoc(s), 'subtitle').map(e => {
  const a = attr(e, 'start'), b = attr(e, 'stop'), du = attr(e, 'duration');
  const at = x => /:/.test(x) ? tc(x) : x * 1000;
  return { start: at(a), end: b ? at(b) : du ? at(a) + at(du) : null, text: tidy(kids(e, 'text').map(t => xmlText(t)).join('\n')) };
}));
add('D-Cinema XML', s => /TimeIn\s*=/i.test(s), s => {
  const d = xmlDoc(s), rate = parseFloat(kids(d, 'TimeCodeRate')[0]?.textContent) || 24;
  const at = x => { const m = /^(\d+):(\d+):(\d+)([:.])(\d+)$/.exec(x); return m ? hms(m[1], m[2], m[3], m[4] === '.' ? frac(m[5]) : m[5].length === 3 ? m[5] * 4 : m[5] / rate * 1000) : NaN; };
  return kids(d, 'Subtitle').filter(e => attr(e, 'timein')).map(e => ({ start: at(attr(e, 'timein')), end: at(attr(e, 'timeout')), text: tidy(kids(e, 'Text').map(t => { const x = xmlText(t), f = t.parentElement; return f.localName === 'Font' && attr(f, 'italic') === 'yes' ? `<i>${x.trim()}</i>` : x; }).join('\n')) }));
});
add('TTML / DFXP / ITT', s => /<(\w+:)?tt[\s>]/.test(s), s => {
  const d = xmlDoc(s), root = d.documentElement;
  const mul = (attr(root, 'frameratemultiplier') || '1 1').split(/[ :]/), fps = (+attr(root, 'framerate') || 30) * mul[0] / (mul[1] || 1), tick = +attr(root, 'tickrate') || 1;
  const at = x => {
    if (x == null) return null; x = x.trim();
    const m = /^([\d.]+)(h|ms|m|s|f|t)$/.exec(x);
    return m ? m[1] * { h: 3600000, m: 60000, s: 1000, ms: 1, f: 1000 / fps, t: 1000 / tick }[m[2]] : tc(x, fps);
  };
  const it = new Set(kids(d, 'style').filter(e => attr(e, 'fontstyle') === 'italic').map(e => attr(e, 'id')));
  const base = e => { let b = 0; for (let p = e.parentElement; p; p = p.parentElement) b += at(attr(p, 'begin')) || 0; return b; };
  const out = [];
  for (const p of kids(d, 'p')) {
    const own = attr(p, 'begin') != null ? [p] : kids(p, 'span').filter(x => attr(x, 'begin') != null);
    for (const e of own) {
      const o = base(e), b = at(attr(e, 'begin')), f = at(attr(e, 'end')), du = at(attr(e, 'dur'));
      let t = tidy(xmlText(e, it)); if ((attr(e, 'fontstyle') === 'italic' || it.has(attr(e, 'style'))) && t) t = `<i>${t.replace(/<\/?i>/g, '')}</i>`;
      if (t) out.push({ start: o + b, end: f != null ? o + f : du != null ? o + b + du : null, text: t });
    }
  }
  return out;
});
add('RealText', s => /<window[\s>]|<time\s+begin/i.test(s), s => [...s.matchAll(/<time\s+begin\s*=\s*"([\d:.]+)"(?:\s+end\s*=\s*"([\d:.]+)")?[^>]*>([\s\S]*?)(?=<time\s|<\/window|$)/gi)]
  .map(m => { const at = x => x == null ? null : /:/.test(x) ? tc(x) : x * 1000; return { start: at(m[1]), end: at(m[2]), text: clean(m[3].replace(/<clear\/?>/gi, '').replace(/\n/g, ' ')) }; }));
add('JSON', s => /^\s*[[{]\s*["{\]]/.test(s) && (() => { try { JSON.parse(s); return true; } catch { return false; } })(), s => {
  const j = JSON.parse(s);
  if (j.events) return j.events.filter(e => e.segs).map(e => ({ start: e.tStartMs, end: e.tStartMs + (e.dDurationMs || 2000), text: e.segs.map(x => x.utf8).join('').trim() })).filter(c => c.text);
  const list = Array.isArray(j) ? j : Object.values(j).find(v => Array.isArray(v) && typeof v[0] === 'object') || [];
  const pick = (o, ks) => ks.map(k => o[k]).find(v => v != null);
  const rows = list.map(o => ({ a: pick(o, ['start', 'from', 'begin', 'startTime', 'start_time', 'startMs']), b: pick(o, ['end', 'to', 'endTime', 'end_time', 'stop', 'endMs']), d: pick(o, ['dur', 'duration']), t: pick(o, ['text', 'content', 'body', 'line']) })).filter(r => r.a != null && typeof r.t === 'string');
  // Whole numbers above a few hours' worth of seconds are milliseconds.
  const k = rows.some(r => /Ms/.test(Object.keys(list[0]).join())) || rows.every(r => Number.isInteger(+r.a)) && +rows.at(-1)?.a > 20000 ? 1 : 1000;
  const at = v => v == null ? null : typeof v === 'string' && v.includes(':') ? tc(v) : v * k;
  return rows.map(r => ({ start: at(r.a), end: r.b != null ? at(r.b) : r.d != null ? at(r.a) + at(r.d) : null, text: clean(r.t) }));
});

// Closed captions (CEA-608) written as hexadecimal codes.
const C608 = { 0x2a: 'á', 0x5c: 'é', 0x5e: 'í', 0x5f: 'ó', 0x60: 'ú', 0x7b: 'ç', 0x7c: '÷', 0x7d: 'Ñ', 0x7e: 'ñ', 0x7f: '█' };
const SPEC = '®°½¿™¢£♪à èâêîôû', EXT2 = 'ÁÉÓÚÜü‘¡*’—©℠•“”ÀÂÇÈÊËëÎÏïÔÙùÛ«»', EXT3 = 'ÃãÍÌìÒòÕõ{}\\^_|~ÄäÖöß¥¤│ÅåØø┌┐└┘';
function captions(pairs) {
  const out = []; let shown = [], hidden = [], cur = null, mode = 'pop', roll = 2, last = -1, skip = false;
  const text = rows => tidy(rows.filter(r => r.t.trim()).sort((a, b) => a.r - b.r).map(r => r.t + (r.i ? '</i>' : '')).join('\n'));
  const show = (rows, t) => { const s = text(rows); if (cur && cur.text === s) return; if (cur) { cur.end = t; if (cur.end > cur.start) out.push(cur); cur = null; } if (s) cur = { start: t, end: null, text: s }; };
  const buf = () => mode === 'pop' ? hidden : shown;
  const row = () => { const b = buf(); if (!b.length) b.push({ r: 14, t: '', i: false }); return b.at(-1); };
  const put = c => { row().t += c; };
  for (const [t, x, y] of pairs) {
    const a = x & 0x7f, b = y & 0x7f; if (!a && !b) continue;
    if (a >= 0x10 && a < 0x20) {
      const code = a << 8 | b; if (code === last) { last = -1; continue; } last = code;
      if (a & 8) { skip = true; continue; } skip = false;
      if (a === 0x14 && b >= 0x20 && b < 0x30) {
        if (b === 0x20) mode = 'pop';
        else if (b === 0x21) { const r = row(); r.t = r.t.slice(0, -1); }
        else if (b >= 0x25 && b <= 0x27) { if (mode !== 'roll') shown = []; mode = 'roll'; roll = b - 0x23; }
        else if (b === 0x29) mode = 'paint';
        else if (b === 0x2c) { shown = []; show(shown, t); }
        else if (b === 0x2d && mode === 'roll') { show(shown, t); shown.forEach(r => r.r--); shown.push({ r: 14, t: '', i: false }); shown = shown.slice(-roll); }
        else if (b === 0x2e) hidden = [];
        else if (b === 0x2f) { shown = hidden; hidden = []; mode = 'pop'; show(shown, t); }
      } else if (a === 0x11 && b >= 0x30 && b < 0x40) put(SPEC[b - 0x30]);
      else if ((a === 0x12 || a === 0x13) && b >= 0x20 && b < 0x40) { const r = row(); r.t = r.t.slice(0, -1) + (a === 0x12 ? EXT2 : EXT3)[b - 0x20]; }
      else if (a === 0x11 && b >= 0x20 && b < 0x30) { const r = row(); const it = b === 0x2e || b === 0x2f; r.t += it && !r.i ? ' <i>' : !it && r.i ? '</i> ' : ' '; r.i = it; }
      else if (b >= 0x40) {
        const n = ({ 0x11: 1, 0x12: 3, 0x15: 5, 0x16: 7, 0x17: 9, 0x10: 11, 0x13: 12, 0x14: 14 }[a] || 1) - 1 + (b & 0x20 ? 1 : 0), it = (b & 0x1e) === 0x0e;
        if (mode === 'roll') { if (!shown.length) shown.push({ r: 14, t: '', i: false }); }
        else buf().push({ r: n, t: it ? '<i>' : '', i: it });
      }
    } else if (!skip) { last = -1; for (const c of [a, b]) if (c >= 0x20) put(C608[c] || String.fromCharCode(c)); if (mode === 'paint') show(shown, t); }
  }
  if (cur) { cur.end = cur.start + 3000; out.push(cur); }
  return out;
}
add('Scenarist (SCC)', s => /^\uFEFF?Scenarist_SCC/.test(s), s => captions(lines(s).flatMap(l => {
  const m = /^(\d\d):(\d\d):(\d\d)([:;])(\d\d)\s+(.*)$/.exec(l); if (!m) return [];
  let n = (+m[1] * 3600 + +m[2] * 60 + +m[3]) * 30 + +m[5];
  if (m[4] === ';') { const min = +m[1] * 60 + +m[2]; n -= 2 * (min - Math.floor(min / 10)); }
  return m[6].trim().split(/\s+/).map((w, i) => [Math.round((n + i) * 1001 / 30), parseInt(w.slice(0, 2), 16), parseInt(w.slice(2, 4), 16)]);
})));
add('MacCaption (MCC)', s => /File Format=MacCaption_MCC/i.test(s), s => {
  const short = { G: 'FA0000', H: 'FA0000'.repeat(2), I: 'FA0000'.repeat(3), J: 'FA0000'.repeat(4), K: 'FA0000'.repeat(5), L: 'FA0000'.repeat(6), M: 'FA0000'.repeat(7), N: 'FA0000'.repeat(8), O: 'FA0000'.repeat(9), P: 'FB8080', Q: 'FC8080', R: 'FD8080', S: '9669', T: '6101', U: 'E1000000', Z: '00' };
  const rate = parseInt((/Time Code Rate=(\d+)/i.exec(s) || [])[1]) || 30;
  return captions(lines(s).flatMap(l => {
    const m = /^(\d\d:\d\d:\d\d[:;]\d\d)(?:\.\d)?(?:,\d+)?\t(.+)$/.exec(l); if (!m) return [];
    const hex = m[2].trim().replace(/[G-Z]/g, c => short[c] || ''), b = hex.match(/../g).map(x => parseInt(x, 16)), i = b.indexOf(0x72, 3), out = [];
    if (i > 0) for (let k = 0, n = b[i + 1] & 31; k < n; k++) { const [h, x, y] = b.slice(i + 2 + k * 3, i + 5 + k * 3); if ((h & 7) === 4) out.push([tc(m[1], rate), x, y]); }
    return out;
  }));
});

const bar = s => {
  let all = '';
  return s.split('|').map(l => {
    let it = /^\s*\//.test(l); l = l.replace(/^\s*[/\\_]+/, '');
    l = l.replace(/\{([^}]*)\}/g, (_, c) => { if (/^[yY]:.*i/.test(c)) { it = true; if (c[0] === 'Y') all = 'i'; } return ''; });
    return (it || all) && l.trim() ? `<i>${l.trim()}</i>` : l.trim();
  }).join('\n').replace(/<\/i>\n<i>/g, '\n').trim();
};
const rows = (s, re) => lines(s).map(l => re.exec(l)).filter(Boolean);
const some = (s, re) => lines(s.slice(0, 4000)).some(l => re.test(l));

const MD = /^\s*\{(\d+)\}\{(\d*)\}(.*)$/;
add('MicroDVD (SUB)', s => some(s, MD), (s, o) => {
  let list = rows(s, MD); const f = parseFloat(list[0][3].replace(',', '.'));
  const own = /^\s*\d\d([.,]\d+)?\s*$/.test(list[0][3]) && +list[0][1] <= 1;
  if (own) list = list.slice(1);
  const fps = o.fpsSet || own && f || o.fps;
  return { fps, cues: list.map(m => ({ start: m[1] / fps * 1000, end: m[2] ? m[2] / fps * 1000 : null, text: bar(m[3]) })) };
});
const MPL = /^\s*\[(\d+)\]\s*\[(\d*)\](.*)$/;
add('MPL2', s => some(s, MPL), s => rows(s, MPL).map(m => ({ start: m[1] * 100, end: m[2] ? m[2] * 100 : null, text: bar(m[3]) })));
const PSB = /^\s*\{(\d+:\d\d:\d\d(?:[.,]\d+)?)\}\{(\d+:\d\d:\d\d(?:[.,]\d+)?)\}(.*)$/;
add('PowerDivX', s => some(s, PSB), s => rows(s, PSB).map(m => ({ start: tc(m[1]), end: tc(m[2]), text: bar(m[3]) })));
const SV2 = /^\s*(\d+:\d\d:\d\d[.,:]\d{1,3})\s*,\s*(\d+:\d\d:\d\d[.,:]\d{1,3})\s*$/;
add('SubViewer 2 / SBV', s => some(s, SV2), s => {
  const L = lines(s), out = [];
  L.forEach((l, i) => { const m = SV2.exec(l); if (!m) return; const t = []; while (L[++i]?.trim() && !SV2.test(L[i])) t.push(L[i]); out.push({ start: tc(m[1]), end: tc(m[2]), text: clean(t.join('\n').replace(/\[br\]/gi, '\n')) }); });
  return out;
});
add('SubRip (SRT)', s => /\d\s*-->\s*\d/.test(s), s => {
  const c = srt(s); if (c.length) return c;
  return srt(s.replace(/(\d+:)?(\d+:\d+)[.,:](\d+)\s*-->\s*(\d+:)?(\d+:\d+)[.,:](\d+)/g, (_, a, b, x, d, e, y) => `${a || '0:'}${b},${x} --> ${d || '0:'}${e},${y}`));
});
const LRC = /^\s*((?:\[\d+:\d\d(?:[.:]\d+)?\])+)(.*)$/;
const SV1 = /^\s*\[(\d+:\d\d:\d\d(?:\.\d+)?)\](.*)$/;
add('SubViewer 1 / DKS / QuickTime', s => some(s, SV1), s => {
  const scale = +(/\{timeScale:(\d+)\}/i.exec(s) || [])[1] || 0, out = [];
  const at = x => { const [a, f] = x.split('.'); return tc(a) + (f ? scale ? f / scale * 1000 : frac(f) : 0); };
  for (const l of lines(s)) {
    const m = SV1.exec(l);
    if (m) { const p = out.at(-1), t = at(m[1]); if (p && p.end == null) p.end = t; out.push({ start: t, end: null, text: m[2] }); }
    else if (out.length && !/^\s*[[{*]/.test(l)) out.at(-1).text += '\n' + l;
  }
  return out.map(c => ({ ...c, text: clean(c.text.replace(/\[br\]|\|/gi, '\n')).replace(/\n{2,}/g, '\n') })).filter(c => c.text);
});
add('Lyrics (LRC)', s => some(s, LRC), s => {
  const off = +(/\[offset:\s*([+-]?\d+)/i.exec(s) || [])[1] || 0;
  const all = rows(s, LRC).flatMap(m => [...m[1].matchAll(/\[(\d+):(\d\d)(?:[.:](\d+))?\]/g)].map(x => ({ start: hms(0, x[1], x[2], frac(x[3])) - off, end: null, text: m[2].replace(/<\d+:\d\d[.:]\d+>/g, '').trim() }))).sort((a, b) => a.start - b.start);
  all.forEach((c, i) => { if (all[i + 1]) c.end = Math.min(all[i + 1].start, c.start + 8000); });
  return all.filter(c => c.text);
});
add('AQTitle', s => some(s, /^-->>\s*\d+/), (s, o) => {
  const out = []; for (const l of lines(s)) { const m = /^-->>\s*(\d+)/.exec(l); if (m) { const t = m[1] / o.fps * 1000, p = out.at(-1); if (p) p.end = t; out.push({ start: t, end: null, text: '' }); } else if (out.length && l.trim()) out.at(-1).text += (out.at(-1).text && '\n') + l.trim(); }
  return { fps: o.fps, cues: out.filter(c => c.text) };
});
const PJS = /^\s*(\d+)\s*,\s*(\d+)\s*,\s*"(.*)"\s*$/;
add('Phoenix (PJS)', s => some(s, PJS), s => rows(s, PJS).map(m => ({ start: m[1] * 100, end: m[2] * 100, text: bar(m[3]) })));
add('MPlayer (MPSub)', s => /^FORMAT=(TIME|[\d.]+)/m.test(s), s => {
  const f = /^FORMAT=(\S+)/m.exec(s)[1], k = f === 'TIME' ? 1000 : 1000 / f, out = []; let t = 0;
  const L = lines(s); L.forEach((l, i) => { const m = /^\s*(-?[\d.]+)\s+([\d.]+)\s*$/.exec(l); if (!m) return; const x = []; while (L[++i]?.trim()) x.push(L[i]); t += m[1] * k; out.push({ start: t, end: t += m[2] * k, text: x.join('\n') }); });
  return out;
});
add('Whisper TSV', s => /^\uFEFF?start\tend\ttext/i.test(s), s => rows(s, /^(\d+)\t(\d+)\t(.*)$/).map(m => ({ start: +m[1], end: +m[2], text: m[3].trim() })));
// JACOsub, ZeroG, Spruce/DVD Studio Pro, Adobe Encore, Turbo Titler, Avid, CSV …: start and end on one line.
const ANY = /^(?:[^\d]{0,12}?\s*#?\d*[.:]?[\s,;\]]+)?"?(\d+:\d\d:\d\d(?:[.,:;]\d{1,3})?)"?[\s,;\\-]+>?\s*"?(\d+:\d\d:\d\d(?:[.,:;]\d{1,3})?)"?[\s,;]*(.*)$/;
add('Start / end list', s => rows(s, ANY).length > 0, (s, o) => {
  const out = [], jss = /^\s*#T(IMERES)?|\{~\}|^\d+:\d\d:\d\d\.\d\d\s+\d+:\d\d:\d\d\.\d\d\s+\S+\s/m.test(s) && !/^E\s/m.test(s) && !/^\s*\d+\s+\d+:/m.test(s) && /\.(jss|js|jacosub)$/i.test(o.name);
  let on = false, frames = false;
  for (const l of lines(s)) {
    if (/^\s*(\$|\/\/|#[A-Z])/.test(l)) continue;
    const m = ANY.exec(l);
    if (m) {
      frames ||= /[:;]\d+$/.test(m[1]) && m[1].split(/[:;]/).length > 3;
      let t = m[3].replace(/^NTP\s+/, '').replace(/^\S+\s+NTP\s+/, '');
      if (jss) t = t.replace(/^\S+\s+/, '').replace(/\{[^}]*\}/g, '').replace(/\\[iI]([^\\]*)/g, '<i>$1</i>').replace(/\\[bBuUN]/g, '').replace(/~/g, ' ');
      t = t.replace(/\^I([^^]*)(\^I|$)/g, '<i>$1</i>').replace(/\^[BU]/g, '').replace(/\\n|\|/gi, '\n').replace(/^"([\s\S]*)"$/, '$1').replace(/""/g, '"');
      out.push({ start: tc(m[1], o.fps), end: tc(m[2], o.fps), text: t.trim() }); on = true;
    } else if (!l.trim()) { if (out.at(-1)?.text) on = false; }
    else if (on) out.at(-1).text = (out.at(-1).text + '\n' + l.trim()).trim();
  }
  const cues = out.map(c => ({ ...c, text: clean(c.text) })).filter(c => c.text);
  return frames ? { fps: o.fps, cues } : cues;
});
const TMP = /^\s*(\d+:\d\d:\d\d)(?:,\d)?[:=, ](.*)$/;
add('TMPlayer', s => some(s, TMP), s => {
  const out = [];
  for (const m of rows(s, TMP)) { const t = tc(m[1]), p = out.at(-1); if (p && p.start === t && p.text) p.text += '\n' + bar(m[2]); else { if (p) p.end = Math.min(t, p.start + 1000 + Math.max(2000, p.text.length * 80)); out.push({ start: t, end: null, text: bar(m[2]) }); } }
  return out.filter(c => c.text);
});

// ---- EBU STL (television, binary) -------------------------------------------
const L6937 = { 0xa4: '$', 0xa6: '#', 0xa8: '¤', 0xa9: '‘', 0xaa: '“', 0xac: '←', 0xad: '↑', 0xae: '→', 0xaf: '↓', 0xb4: '×', 0xb8: '÷', 0xb9: '’', 0xba: '”', 0xd0: '―', 0xd1: '¹', 0xd2: '®', 0xd3: '©', 0xd4: '™', 0xd5: '♪', 0xd6: '¬', 0xd7: '¦', 0xdc: '⅛', 0xdd: '⅜', 0xde: '⅝', 0xdf: '⅞', 0xe0: 'Ω', 0xe1: 'Æ', 0xe2: 'Đ', 0xe3: 'ª', 0xe4: 'Ħ', 0xe6: 'Ĳ', 0xe7: 'Ŀ', 0xe8: 'Ł', 0xe9: 'Ø', 0xea: 'Œ', 0xeb: 'º', 0xec: 'Þ', 0xed: 'Ŧ', 0xee: 'Ŋ', 0xef: 'ŉ', 0xf0: 'ĸ', 0xf1: 'æ', 0xf2: 'đ', 0xf3: 'ð', 0xf4: 'ħ', 0xf5: 'ı', 0xf6: 'ĳ', 0xf7: 'ŀ', 0xf8: 'ł', 0xf9: 'ø', 0xfa: 'œ', 0xfb: 'ß', 0xfc: 'þ', 0xfd: 'ŧ', 0xfe: 'ŋ' };
const MARK = { 0xc1: '\u0300', 0xc2: '\u0301', 0xc3: '\u0302', 0xc4: '\u0303', 0xc5: '\u0304', 0xc6: '\u0306', 0xc7: '\u0307', 0xc8: '\u0308', 0xca: '\u030a', 0xcb: '\u0327', 0xcd: '\u030b', 0xce: '\u0328', 0xcf: '\u030c' };
export const isEbu = b => b.length > 1024 && /^STL\d\d\.01$/.test(String.fromCharCode(...b.slice(3, 11)));
export function ebu(b) {
  const fps = +String.fromCharCode(b[6], b[7]), cct = String.fromCharCode(b[12], b[13]).trim().padStart(2, '0');
  const dec = { '01': 'iso-8859-5', '02': 'iso-8859-6', '03': 'iso-8859-7', '04': 'iso-8859-8' }[cct], td = dec && new TextDecoder(dec);
  const out = []; let raw = [], at = null;
  const t = o => hms(b[o], b[o + 1], b[o + 2], b[o + 3] / fps * 1000);
  const text = r => {
    let s = '', it = false;
    for (let i = 0; i < r.length; i++) {
      const c = r[i];
      if (c === 0x8f) break;
      if (c === 0x8a) s += '\n';
      else if (c === 0x80 && !it) { s += '<i>'; it = true; }
      else if (c === 0x81 && it) { s += '</i>'; it = false; }
      else if (c < 0x20) s += ' ';
      else if (c >= 0x80 && c < 0xa0) continue;
      else if (td) s += td.decode(new Uint8Array([c]));
      else if (MARK[c] && r[i + 1] > 0x20) s += (String.fromCharCode(r[++i]) + MARK[c]).normalize('NFC');
      else s += c === 0x24 ? '¤' : L6937[c] || String.fromCharCode(c);
    }
    return tidy((s + (it ? '</i>' : '')).replace(/[ ]+/g, ' '));
  };
  for (let o = 1024; o + 128 <= b.length; o += 128) {
    const ebn = b[o + 3]; if (ebn === 0xfe || b[o + 15] === 1) continue;
    if (!at) at = { start: t(o + 5), end: t(o + 9) };
    raw.push(...b.slice(o + 16, o + 128).filter((x, i, a) => ebn === 0xff || x !== 0x8f));
    if (ebn === 0xff) { const s = text(raw); if (s) out.push({ ...at, text: s }); raw = []; at = null; }
  }
  // Programmes often start at 10:00:00:00.
  const zero = Math.floor((out[0]?.start || 0) / 3600000) * 3600000;
  if (zero) out.forEach(c => { c.start -= zero; c.end -= zero; });
  return out;
}

export function finish(cues) {
  const c = cues.filter(x => Number.isFinite(x.start) && (x.image || x.text.trim())).sort((a, b) => a.start - b.start);
  c.forEach((x, i) => {
    x.start = Math.max(0, Math.round(x.start)); x.extra ||= '';
    if (x.image && x.end > x.start) { const n = c[i + 1]?.start; if (n > x.start && x.end > n) x.end = n; if (x.end - x.start > 30000) x.end = x.start + 5000; }
    if (!Number.isFinite(x.end) || x.end <= x.start) x.end = Math.max(x.start + 500, Math.min(c[i + 1]?.start ?? Infinity, x.start + Math.min(7000, Math.max(1500, (x.text || '').length * 75))));
    x.end = Math.round(x.end);
  });
  return c;
}

// Finds the format by content. Returns null when nothing matches.
export function readText(s, name, fpsSet) {
  const o = { name, fps: fpsSet || 23.976, fpsSet };
  if (!fpsSet && /[:;]\d\d\b/.test(s)) o.fps = 25;
  if (/^\s*\{\d+\}\{/m.test(s) || /^-->>/m.test(s)) o.fps = fpsSet || 23.976;
  for (const f of F) {
    if (!f.test(s)) continue;
    let r = f.read(s, o); if (Array.isArray(r)) r = { cues: r };
    if (r.tracks || r.images || r.cues.length) return { format: f.name, ...r };
  }
  return null;
}
