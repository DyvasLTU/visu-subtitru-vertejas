// Finds the subtitle tracks inside a film without loading the whole file into memory.
// Every reader gives a list of { label, lang, kind, cues, image?, raw?, unknown? }.
import { Pgs, spu, vobsub, isVob } from '/images.js';
import { readText } from '/formats.js';
import { mkv, Reader, vttText } from '/mkv.js';
import { Dvb, Teletext } from '/dvb.js';

export const VIDEO = /^(mkv|mks|mk3d|webm|mp4|m4v|mov|qt|3gp|3g2|f4v|ismv|m4s|ts|m2ts|mts|m2t|tp|trp|tod|vob|mpg|mpeg|m2p|mod|evo|avi|divx|wmv|asf|flv|ogm|ogv|ogg|rm|rmvb|dv|mxf|wtv|m2v|m1v|nut|y4m)$/;
const cc = (b, o = 0) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
const u16 = (b, o) => b[o] << 8 | b[o + 1], u32 = (b, o) => (b[o] << 24 | b[o + 1] << 16 | b[o + 2] << 8 | b[o + 3]) >>> 0, u64 = (b, o) => u32(b, o) * 2 ** 32 + u32(b, o + 4);
const l16 = (b, o) => b[o] | b[o + 1] << 8, l32 = (b, o) => (b[o] | b[o + 1] << 8 | b[o + 2] << 16 | b[o + 3] << 24) >>> 0;
const utf8 = b => new TextDecoder().decode(b);
const rest = () => new Promise(f => setTimeout(f));

// What kind of film the file is, by its first bytes; '' when it is not a film.
export function container(b) {
  if (u32(b, 0) === 0x1a45dfa3) return 'Matroska';
  if (b[0] === 0 && /^(ftyp|moov|mdat|wide|free|skip|styp|pnot|moof|sidx)$/.test(cc(b, 4))) return 'MP4';
  if (cc(b) === 'RIFF' && cc(b, 8) === 'AVI ') return 'AVI';
  if (isVob(b)) return 'MPEG';
  if (tsSize(b)) return 'MPEG-TS';
  if (cc(b) === 'OggS' || cc(b).startsWith('FLV') || u32(b, 0) === 0x3026b275 || cc(b) === '.RMF') return 'other';
  return '';
}
function tsSize(b) {
  for (const [n, o] of [[188, 0], [192, 4], [204, 0]]) { let ok = b.length > n * 4; for (let i = 0; ok && i < 5 && o + i * n < b.length; i++) ok = b[o + i * n] === 0x47; if (ok) return [n, o]; }
  return null;
}
export async function tracksOf(file, kind, tick) {
  const fn = { Matroska: mkv, MP4: mp4, AVI: avi, MPEG: mpeg, 'MPEG-TS': ts }[kind];
  return fn ? fn(file, tick) : [];
}

// ---- MP4, MOV ------------------------------------------------------------------
function* boxes(b, o = 0) { while (o + 8 <= b.length) { let n = u32(b, o), h = 8; if (n === 1) { n = u64(b, o + 8); h = 16; } else if (!n) n = b.length - o; if (n < h) return; yield [cc(b, o + 4), b.subarray(o + h, o + n)]; o += n; } }
const box = (b, path) => { for (const p of path.split('/')) { let hit = null; for (const [k, d] of boxes(b)) if (k === p) { hit = d; break; } if (!hit) return null; b = hit; } return b; };
async function mp4(file, tick) {
  const r = new Reader(file), tracks = new Map(); let moved = 0;
  for (let o = 0; o + 8 <= file.size;) {
    const h = await r.bytes(o, 16); let n = u32(h, 0), k = cc(h, 4), head = 8; if (n === 1) { n = u64(h, 8); head = 16; } else if (!n) n = file.size - o; if (n < head) break;
    if (k === 'moov') trakList((await r.bytes(o + head, n - head)).slice(), tracks);
    else if (k === 'moof' && tracks.size) fragment((await r.bytes(o, n)).slice(), o, tracks);
    o += n; if (++moved % 50 === 0) { tick(o / file.size); await rest(); }
  }
  const out = []; let done = 0; const total = [...tracks.values()].reduce((s, t) => s + t.samples.length, 0);
  for (const t of tracks.values()) {
    const cues = [], pics = t.codec === 'mp4s';
    if (['tx3g', 'text', 'wvtt', 'stpp', 'mp4s'].includes(t.codec)) for (const s of t.samples) {
      const d = await r.bytes(s.at, s.size), start = (s.time / t.scale) * 1000 + t.shift, end = ((s.time + s.dur) / t.scale) * 1000 + t.shift;
      if (++done % 400 === 0) { tick(done / total); await rest(); }
      if (t.codec === 'tx3g' || t.codec === 'text') { const text = timed(d); if (text) cues.push({ start, end, text }); }
      else if (t.codec === 'wvtt') { for (const [k, x] of boxes(d)) if (k === 'vttc') { const p = box(x, 'payl'), text = p && vttText(utf8(p)); if (text) cues.push({ start, end, text }); } }
      else if (t.codec === 'stpp') { const c = readText(utf8(d), 'x.ttml')?.cues || [], late = start > 1000 && c.length && Math.max(...c.map(x => x.start)) < start - 500; c.forEach(x => cues.push(late ? { ...x, start: x.start + start, end: x.end + start } : x)); }
      else if (d.length > 8) { const c = spu(d.slice(), start, t); if (c) { c.end ??= end; cues.push(c); } }
    }
    const last = []; for (const c of cues) { const p = last.at(-1); if (p && !c.image && p.text === c.text && c.start - p.end < 2) p.end = c.end; else last.push(c); }
    const known = ['tx3g', 'text', 'wvtt', 'stpp', 'mp4s'].includes(t.codec);
    out.push({ label: t.label, lang: t.lang, kind: { tx3g: 'MP4', text: 'MOV', wvtt: 'WebVTT', stpp: 'TTML', mp4s: 'VobSub', c608: 'CEA-608', c708: 'CEA-708' }[t.codec] || t.codec, cues: last, image: pics || undefined, unknown: !known });
  }
  return out;
}
// Older QuickTime files number the languages.
const MAC = { 0: 'eng', 1: 'fra', 2: 'deu', 3: 'ita', 4: 'nld', 5: 'swe', 6: 'spa', 7: 'dan', 8: 'por', 9: 'nor', 10: 'heb', 11: 'jpn', 12: 'ara', 13: 'fin', 14: 'ell', 15: 'isl', 17: 'tur', 18: 'hrv', 19: 'zh-TW', 20: 'urd', 21: 'hin', 22: 'tha', 23: 'kor', 24: 'lit', 25: 'pol', 26: 'hun', 27: 'est', 28: 'lav', 32: 'rus', 33: 'zh-CN', 37: 'ron', 38: 'ces', 39: 'slk', 40: 'slv', 42: 'srp', 43: 'mkd', 44: 'bul', 45: 'ukr', 46: 'bel' };
function trakList(moov, tracks) {
  const found = [], chap = new Set(), movie = u32(box(moov, 'mvhd') || new Uint8Array(20), (box(moov, 'mvhd')?.[0] ? 20 : 12)) || 1000;
  for (const [k, b] of boxes(moov)) if (k === 'trak') {
    const c = box(b, 'tref/chap'); if (c) for (let i = 0; i + 4 <= c.length; i += 4) chap.add(u32(c, i));
    const type = cc(box(b, 'mdia/hdlr') || new Uint8Array(12), 8), tk = box(b, 'tkhd'), md = box(b, 'mdia/mdhd'), st = box(b, 'mdia/minf/stbl'), sd = st && box(st, 'stsd');
    if (!['sbtl', 'subt', 'text', 'subp', 'clcp'].includes(type) || !sd || !md) continue;
    const v = tk[0] === 1, m = md[0] === 1, l = u16(md, m ? 32 : 20), lang = l >= 0x400 && l < 0x7fff ? String.fromCharCode((l >> 10) + 96, (l >> 5 & 31) + 96, (l & 31) + 96) : '';
    const t = { id: u32(tk, v ? 20 : 12), scale: u32(md, m ? 20 : 12) || 1000, lang: lang === 'und' ? '' : lang || MAC[l] || '', label: '', codec: cc(sd, 12), samples: [], shift: 0, w: u16(tk, tk.length - 8) || 720, h: u16(tk, tk.length - 4) || 576, next: 0 };
    const nm = box(b, 'udta/name'); if (nm) t.label = utf8(nm).replace(/\0/g, '').trim();
    const e = box(b, 'edts/elst');
    if (e) { const e1 = e[0] === 1, dur = e1 ? u64(e, 8) : u32(e, 8), at = e1 ? u32(e, 16) : u32(e, 12); if (at === 0xffffffff) t.shift = dur / movie * 1000; else t.shift = -at / t.scale * 1000; }
    if (t.codec === 'mp4s') t.pal = palette(sd.subarray(8));
    samples(st, t.samples); t.next = t.samples.length ? t.samples.at(-1).time + t.samples.at(-1).dur : 0; found.push(t);
  }
  const ex = box(moov, 'mvex'); if (ex) for (const [k, b] of boxes(ex)) if (k === 'trex') { const t = found.find(x => x.id === u32(b, 4)); if (t) t.def = { dur: u32(b, 12), size: u32(b, 16) }; }
  for (const t of found) if (!chap.has(t.id)) tracks.set(t.id, t);
}
function palette(b) {   // the DVD colours are inside the esds box, in the part with tag 5 and 64 bytes
  for (let i = 0; i + 66 <= b.length; i++) if (b[i] === 5) {
    let o = i + 1, n = 0; do n = n << 7 | b[o] & 127; while (b[o++] & 128 && o < i + 5);
    if (n !== 64 || o + 64 > b.length) continue;
    return Array.from({ length: 16 }, (_, k) => { const y = 1.164 * (b[o + k * 4 + 1] - 16), cr = b[o + k * 4 + 2] - 128, cb = b[o + k * 4 + 3] - 128, f = v => Math.max(0, Math.min(255, Math.round(v))); return [f(y + 1.596 * cr), f(y - .813 * cr - .391 * cb), f(y + 2.018 * cb)]; });
  }
  return null;
}
function samples(st, out) {
  const tt = box(st, 'stts'), sc = box(st, 'stsc'), sz = box(st, 'stsz'), co = box(st, 'stco'), c8 = box(st, 'co64'); if (!tt || !sc || !sz || !(co || c8)) return;
  const n = u32(sz, 8), same = u32(sz, 4), chunks = u32(co || c8, 4), runs = u32(sc, 4); let i = 0, run = 0;
  for (let c = 1; c <= chunks && i < n; c++) {
    while (run + 1 < runs && u32(sc, 8 + (run + 1) * 12) <= c) run++;
    let at = co ? u32(co, 4 + c * 4) : u64(c8, c * 8);
    for (let k = u32(sc, 12 + run * 12); k > 0 && i < n; k--, i++) { const size = same || u32(sz, 12 + i * 4); out.push({ at, size }); at += size; }
  }
  let time = 0, s = 0; for (let e = 0; e < u32(tt, 4); e++) for (let k = u32(tt, 8 + e * 8), dur = u32(tt, 12 + e * 8); k > 0 && s < out.length; k--) { out[s].time = time; out[s++].dur = dur; time += dur; }
  while (s < out.length) { out[s].time = time; out[s++].dur = 0; }
}
function fragment(b, start, tracks) {
  for (const [k, f] of boxes(b, 8)) if (k === 'traf') {
    const h = box(f, 'tfhd'); if (!h) continue; const t = tracks.get(u32(h, 4)); if (!t) continue;
    const fl = u32(h, 0) & 0xffffff; let o = 8, base = start, dur = t.def?.dur || 0, size = t.def?.size || 0, at = null;
    if (fl & 1) { base = u64(h, o); o += 8; } if (fl & 2) o += 4; if (fl & 8) { dur = u32(h, o); o += 4; } if (fl & 16) size = u32(h, o);
    const d = box(f, 'tfdt'); if (d) t.next = d[0] === 1 ? u64(d, 4) : u32(d, 4);
    for (const [q, r] of boxes(f)) if (q === 'trun') {
      const g = u32(r, 0) & 0xffffff, n = u32(r, 4); let p = 8; if (g & 1) { at = base + (u32(r, p) | 0); p += 4; } at ??= base; if (g & 4) p += 4;
      for (let i = 0; i < n; i++) { const s = { at, dur, size, time: t.next }; if (g & 0x100) { s.dur = u32(r, p); p += 4; } if (g & 0x200) { s.size = u32(r, p); p += 4; } if (g & 0x400) p += 4; if (g & 0x800) p += 4; t.samples.push(s); at += s.size; t.next += s.dur; }
    }
  }
}
function timed(d) {   // 3GPP timed text with its bold, italic and underlined parts
  const n = u16(d, 0); if (!n || d.length < 2 + n) return '';
  const b = d.subarray(2, 2 + n), wide = u16(b, 0) === 0xfeff || u16(b, 0) === 0xfffe;
  const ch = [...new TextDecoder(wide ? (b[0] === 0xfe ? 'utf-16be' : 'utf-16le') : 'utf-8').decode(b)], pre = {}, post = {};
  for (const [k, s] of boxes(d, 2 + n)) if (k === 'styl') for (let i = 0; i < u16(s, 0); i++) {
    const o = 2 + i * 12, a = u16(s, o), z = Math.min(u16(s, o + 2), ch.length), f = s[o + 6]; if (z <= a) continue;
    for (const [bit, g] of [[1, 'b'], [2, 'i'], [4, 'u']]) if (f & bit) { pre[a] = (pre[a] || '') + `<${g}>`; post[z - 1] = `</${g}>` + (post[z - 1] || ''); }
  }
  return ch.map((c, i) => (pre[i] || '') + c + (post[i] || '')).join('').replace(/\r\n?/g, '\n').split('\n').map(x => x.trim()).filter(Boolean).join('\n');
}

// ---- AVI -----------------------------------------------------------------------
async function avi(file, tick) {
  const r = new Reader(file), st = []; let told = 0;
  for (let o = 0; o + 8 <= file.size;) {
    const h = await r.bytes(o, 12), k = cc(h), n = l32(h, 4);
    if (o - told > 1 << 25) { told = o; tick(o / file.size); await rest(); }
    if (k === 'RIFF' || k === 'LIST') { if (k === 'LIST' && cc(h, 8) === 'strl') st.push({ type: '', label: '', cues: [] }); if (k === 'LIST' && !/^(hdrl|strl|movi|rec )$/.test(cc(h, 8))) o += 8 + n + (n & 1); else o += 12; continue; }
    const t = st.at(-1);
    if (k === 'strh' && t) { const d = await r.bytes(o + 8, 8); t.type = cc(d); t.codec = cc(d, 4); }
    else if (k === 'strn' && t) t.label = utf8((await r.bytes(o + 8, n)).slice()).replace(/\0.*$/s, '').trim();
    else if (/^\d\d(sb|tx|st)/.test(k)) { const s = st[+k.slice(0, 2)]; if (s?.type === 'txts' && n) { const d = (await r.bytes(o + 8, n)).slice(); cc(d) === 'GAB2' ? s.text = gab2(d) : s.cues.push(xsub(d)); } }
    o += 8 + n + (n & 1);
  }
  return st.filter(s => s.type === 'txts').map(s => { const cues = s.text || s.cues.filter(Boolean); return { label: s.label, lang: '', kind: s.text ? 'SRT' : 'XSUB', image: !s.text || undefined, cues, unknown: !cues.length }; });
}
function gab2(d) {   // a whole subtitle file as one block
  for (let o = 5; o + 6 <= d.length;) { const id = l16(d, o), n = l32(d, o + 2); if (id === 4) { const b = d.subarray(o + 6, o + 6 + n); let s; try { s = new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { s = new TextDecoder('windows-1252').decode(b); } return readText(s, 'x.srt')?.cues || []; } o += 6 + n; }
  return [];
}
function xsub(d) {
  const m = /^\[(\d+):(\d\d):(\d\d)\.(\d{3})-(\d+):(\d\d):(\d\d)\.(\d{3})\]/.exec(String.fromCharCode(...d.subarray(0, 27))); if (!m || d.length < 53) return null;
  const ms = o => (m[o] * 3600 + m[o + 1] * 60 + +m[o + 2]) * 1000 + +m[o + 3], w = l16(d, 27), h = l16(d, 29), x = l16(d, 31), y = l16(d, 33);
  const pal = Object.fromEntries([0, 1, 2, 3].map(i => [i, [...d.subarray(41 + i * 3, 44 + i * 3), i ? 255 : 0]]));
  const bmp = () => {
    const px = new Uint8Array(w * h); let n = 53 * 2; const nib = () => { const v = n & 1 ? d[n >> 1] & 15 : d[n >> 1] >> 4; n++; return v || 0; };
    for (const f of [0, 1]) for (let r = f; r < h; r += 2) {
      for (let c = 0; c < w;) { let v = nib(); if (v < 4) { v = v << 4 | nib(); if (v < 16) { v = v << 4 | nib(); if (v < 64) v = v << 4 | nib(); } } const run = v >> 2 || w - c; if (v & 3) px.fill(v & 3, r * w + c, r * w + Math.min(w, c + run)); c += run; }
      if (n & 1) n++;
    }
    return { px, pal };
  };
  return { start: ms(1), end: ms(5), text: '', image: { w: x * 2 + w, h: y + h, parts: [{ x, y, w, h, bmp }] } };
}

// ---- MPEG (DVD .vob, .mpg) --------------------------------------------------------
const stampOf = (b, o) => ((b[o] & 14) * 536870912 + (b[o + 1] << 22) + ((b[o + 2] & 254) << 14) + (b[o + 3] << 7) + (b[o + 4] >> 1)) / 90;
async function mpeg(file, tick) {
  const r = new Reader(file), keep = []; let first = null, told = 0, h264 = 576;
  for (let o = 0; o + 16 < file.size;) {
    const b = await r.bytes(o, 65536 + 6);
    if (o - told > 1 << 25) { told = o; tick(o / file.size); await rest(); }
    if (b[0] || b[1] || b[2] !== 1) { let i = 1; while (i + 3 < b.length && (b[i] || b[i + 1] || b[i + 2] !== 1)) i++; o += i; continue; }
    const id = b[3]; if (id === 0xba) { o += (b[4] & 0xc0) === 0x40 ? 14 + (b[13] & 7) : 12; continue; }
    if (id < 0xbb) { o += 4; continue; }
    const n = u16(b, 4);
    if ((id & 0xf0) === 0xe0 && first == null && (b[6] & 0xc0) === 0x80 && b[7] & 0x80) { first = stampOf(b, 9); for (let i = 9; i + 7 < n; i++) if (!b[i] && !b[i + 1] && b[i + 2] === 1 && b[i + 3] === 0xb3) { h264 = (b[i + 5] & 15) << 8 | b[i + 6]; break; } }
    if (id === 0xbd && (b[9 + b[8]] & 0xe0) === 0x20) keep.push(b.slice(0, 6 + n));
    o += 6 + n;
  }
  const all = new Uint8Array(await new Blob(keep).arrayBuffer());
  return Object.entries(vobsub(all, { w: 720, h: h264 })).sort((a, b) => a[0] - b[0]).map(([, cues]) => ({ label: '', lang: '', kind: 'DVD', image: true, cues: cues.map(c => ({ ...c, start: c.start - (first || 0), end: c.end == null ? null : c.end - (first || 0) })) }));
}

// ---- MPEG-TS (television recordings, Blu-ray .m2ts) ------------------------------------
async function ts(file, tick) {
  const [size, skip] = tsSize(new Uint8Array(await file.slice(0, 2048).arrayBuffer())), STEP = size * 40000;
  const pids = new Array(8192).fill(null), tracks = []; let first = null, now = 0;
  const sections = fn => { let buf = null; return (b, start) => { if (start) { buf = b.slice(1 + b[0]); } else if (buf) { const q = new Uint8Array(buf.length + b.length); q.set(buf); q.set(b, buf.length); buf = q; } if (buf && buf.length >= 3 && buf.length >= 3 + (u16(buf, 1) & 0xfff)) { fn(buf); buf = null; } }; };
  const pes = fn => {
    let parts = [], len = 0;
    const end = () => { if (!parts.length) return; const d = new Uint8Array(len); let o = 0; for (const p of parts) { d.set(p, o); o += p.length; } parts = []; len = 0; if (d[0] || d[1] || d[2] !== 1) return; const n = u16(d, 4), body = d.subarray(9 + d[8], n ? 6 + n : d.length); fn(body, d[7] & 0x80 ? at(d) : now); };
    const f = (b, start) => { if (start) end(); if (start || parts.length) { parts.push(b.slice()); len += b.length; } }; f.end = end; return f;
  };
  const at = d => { let t = stampOf(d, 9); if (first != null && t < first - 3.6e6) t += 2 ** 33 / 90; return now = t; };
  const clock = (b, start) => { if (start && !b[0] && !b[1] && b[2] === 1 && b[7] & 0x80) { const t = at(b); first ??= t; } };
  const program = s => {
    if (s[0] !== 2) return; const end = 3 + (u16(s, 1) & 0xfff) - 4;
    for (let o = 12 + (u16(s, 10) & 0xfff); o + 5 <= end;) {
      const type = s[o], pid = u16(s, o + 1) & 0x1fff, n = u16(s, o + 3) & 0xfff, desc = s.subarray(o + 5, o + 5 + n); o += 5 + n; if (pids[pid]) continue;
      let lang = ''; const dvb = [], text = [];
      for (let i = 0; i + 2 <= desc.length; i += 2 + desc[i + 1]) {
        const k = desc[i], d = desc.subarray(i + 2, i + 2 + desc[i + 1]), l = j => String.fromCharCode(d[j], d[j + 1], d[j + 2]).toLowerCase();
        if (k === 0x0a && d.length >= 3) lang = l(0);
        if (k === 0x59) for (let j = 0; j + 8 <= d.length; j += 8) dvb.push({ lang: l(j), page: u16(d, j + 4), anc: u16(d, j + 6), hard: d[j + 3] >= 0x20 });
        if (k === 0x56 || k === 0x46) for (let j = 0; j + 5 <= d.length; j += 5) { const kind = d[j + 3] >> 3; if (kind === 2 || kind === 5) text.push({ lang: l(j), page: (d[j + 3] & 7 || 8) << 8 | d[j + 4], hard: kind === 5 }); }
      }
      if (type === 0x90) { const g = new Pgs(), raw = [], t = { label: '', lang, kind: 'PGS', image: true, raw, get: () => g.result() }; tracks.push(t); pids[pid] = pes((d, ms) => { for (let i = 0; i + 3 <= d.length;) { const n = u16(d, i + 1); g.segment(d[i], d.subarray(i + 3, i + 3 + n), ms); raw.push([ms, d.subarray(i, i + 3 + n)]); i += 3 + n; } }); }
      else if (type === 6 && dvb.length) { const all = dvb.map(x => { const g = new Dvb(x.page); g.anc = x.anc; tracks.push({ label: x.hard ? 'SDH' : '', lang: x.lang, kind: 'DVB', image: true, get: () => g.result() }); return g; }); pids[pid] = pes((d, ms) => all.forEach(g => g.packet(d, ms))); }
      else if (type === 6 && text.length) { const all = text.map(x => { const g = new Teletext(x.page, x.lang); tracks.push({ label: `${x.page.toString(16)}${x.hard ? ' SDH' : ''}`, lang: x.lang, kind: 'Teletext', get: () => g.result(now) }); return g; }); pids[pid] = pes((d, ms) => all.forEach(g => g.packet(d, ms))); }
      else if ([1, 2, 0x10, 0x1b, 0x24, 0x33, 0xd1, 0xea].includes(type)) pids[pid] = clock;
    }
  };
  pids[0] = sections(s => { if (s[0] === 0) for (let o = 8; o + 4 <= 3 + (u16(s, 1) & 0xfff) - 4; o += 4) { const pid = u16(s, o + 2) & 0x1fff; if (u16(s, o)) pids[pid] ||= sections(program); } });
  for (let o = 0; o < file.size;) {
    const b = new Uint8Array(await file.slice(o, o + STEP).arrayBuffer()); tick(o / file.size); let i = skip;
    for (; i + 188 <= b.length; i += size) {
      if (b[i] !== 0x47) { let j = i + 1; while (j + size < b.length && !(b[j] === 0x47 && b[j + size] === 0x47)) j++; if (j + size >= b.length) { i = j; break; } i = j; }
      const f = pids[(b[i + 1] & 31) << 8 | b[i + 2]]; if (!f || b[i + 1] & 0x80 || b[i + 3] & 0xc0) continue;
      const c = b[i + 3] >> 4 & 3, p = i + 4 + (c & 2 ? 1 + b[i + 4] : 0); if (c & 1 && p < i + 188) f(b.subarray(p, i + 188), (b[i + 1] & 0x40) > 0);
    }
    o += Math.max(size, i - skip);
  }
  pids.forEach(f => f?.end?.());
  const base = first || 0;
  return tracks.map(({ get, raw, ...t }) => ({ ...t, raw: raw?.map(([ms, d]) => [Math.max(0, ms - base), d]), cues: get().map(c => ({ ...c, start: c.start - base, end: c.end == null ? null : c.end - base })) }));
}

// The pictures of a Blu-ray track as a .sup file.
export function supFile(raw) {
  return new Blob(raw.flatMap(([ms, d]) => { const h = new Uint8Array(10), t = Math.round(ms * 90); h.set([0x50, 0x47, t >>> 24, t >>> 16, t >>> 8, t]); return [h, d]; }), { type: 'application/octet-stream' });
}
