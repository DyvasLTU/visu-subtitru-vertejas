// Digital television subtitles: DVB pictures and teletext pages.

// ---- DVB pictures (EN 300 743) -------------------------------------------------
const clamp = v => v < 0 ? 0 : v > 255 ? 255 : v;
function defaultClut() {
  const c = {};
  for (let i = 0; i < 16; i++) { const k = i & 8 ? 127 : 255; c[i] = i ? [i & 1 && k, i & 2 && k, i & 4 && k, 255] : [0, 0, 0, 0]; }
  return c;
}
export class Dvb {
  constructor(page) { this.page = page; this.reset(); this.w = 720; this.h = 576; this.cues = []; this.cur = null; }
  reset() { this.regions = {}; this.cluts = {}; this.objects = {}; }
  // One display set: a row of segments that start with 0x0f.
  packet(d, ms) {
    let o = d[0] === 0x20 && d[1] === 0 ? 2 : 0, page = null;
    for (; o + 6 <= d.length && d[o] === 0x0f;) {
      const type = d[o + 1], id = d[o + 2] << 8 | d[o + 3], n = d[o + 4] << 8 | d[o + 5], b = d.subarray(o + 6, o + 6 + n); o += 6 + n;
      if (this.page != null && id !== this.page && !(this.anc != null && id === this.anc)) continue;
      const u16 = i => b[i] << 8 | b[i + 1];
      if (type === 0x14 && n >= 5) { this.w = u16(1) + 1; this.h = u16(3) + 1; }
      else if (type === 0x10) {
        if ((b[1] >> 2 & 3) === 2) this.reset();
        page = { wait: b[0], list: [] };
        for (let i = 2; i + 6 <= n; i += 6) page.list.push({ id: b[i], x: u16(i + 2), y: u16(i + 4) });
      } else if (type === 0x11 && n >= 10) {
        const r = this.regions[b[0]] ||= {}, w = u16(2), h = u16(4), depth = 1 << (b[6] >> 2 & 7);
        const fill = depth === 2 ? b[9] >> 2 & 3 : depth === 4 ? b[9] >> 4 : b[8];
        if (!r.px || r.w !== w || r.h !== h) { r.w = w; r.h = h; r.px = new Uint8Array(w * h).fill(fill); } else if (b[1] & 8) r.px = new Uint8Array(w * h).fill(fill); else r.px = r.px.slice();
        r.depth = depth; r.clut = b[7]; r.objs = [];
        for (let i = 10; i + 6 <= n;) { const t = b[i + 2] >> 6; r.objs.push({ id: u16(i), x: u16(i + 2) & 0xfff, y: u16(i + 4) & 0xfff }); i += t === 1 || t === 2 ? 8 : 6; }
      } else if (type === 0x12) {
        const c = this.cluts[b[0]] = { ...(this.cluts[b[0]] || defaultClut()) };
        for (let i = 2; i + 2 <= n;) {
          const e = b[i], full = b[i + 1] & 1; i += 2; let y, cr, cb, t;
          if (full) { [y, cr, cb, t] = [b[i], b[i + 1], b[i + 2], b[i + 3]]; i += 4; }
          else { const v = u16(i); i += 2; y = v >> 10 << 2; cr = (v >> 6 & 15) << 4; cb = (v >> 2 & 15) << 4; t = (v & 3) << 6; }
          if (!y) { c[e] = [0, 0, 0, 0]; continue; }
          const k = 1.164 * (y - 16); cr -= 128; cb -= 128;
          c[e] = [clamp(k + 1.596 * cr), clamp(k - .813 * cr - .391 * cb), clamp(k + 2.018 * cb), 255 - t];
        }
      } else if (type === 0x13) this.object(b);
    }
    if (page) this.show(page, ms);
  }
  object(b) {
    const id = b[0] << 8 | b[1], how = b[2] >> 2 & 3; if (how !== 0) return;
    const a = b[3] << 8 | b[4], z = b[5] << 8 | b[6], top = b.subarray(7, 7 + a), low = z ? b.subarray(7 + a, 7 + a + z) : top;
    for (const r of Object.values(this.regions)) for (const o of r.objs || []) if (o.id === id) { rows(top, r, o.x, o.y); rows(low, r, o.x, o.y + 1); }
  }
  show(page, ms) {
    const parts = page.list.map(p => ({ p, r: this.regions[p.id] })).filter(x => x.r?.px).map(({ p, r }) => ({ x: p.x, y: p.y, w: r.w, h: r.h, px: r.px, pal: this.cluts[r.clut] || defaultClut() })).map(cut).filter(Boolean);
    const same = this.cur && parts.length === this.cur.parts.length && parts.every((a, i) => { const b = this.cur.parts[i]; return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h && a.px.every((v, k) => v === b.px[k]); });
    if (same) { this.cur.until = ms + page.wait * 1000; return; }
    if (this.cur) { this.cur.end = Math.min(ms, this.cur.until); this.cur = null; }
    if (parts.length) this.cues.push(this.cur = { start: ms, until: ms + page.wait * 1000, end: null, parts });
  }
  result() {
    return this.cues.map(c => ({ start: c.start, end: c.end ?? c.until, text: '', image: { w: this.w, h: this.h, parts: c.parts.map(p => ({ x: p.x, y: p.y, w: p.w, h: p.h, bmp: () => p })) } }));
  }
}
// Keeps only the visible part of a region.
function cut(r) {
  let x0 = r.w, x1 = -1, y0 = r.h, y1 = -1;
  for (let y = 0, i = 0; y < r.h; y++) for (let x = 0; x < r.w; x++, i++) if (r.pal[r.px[i]]?.[3] > 0) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y; }
  if (x1 < 0) return null;
  const w = x1 - x0 + 1, h = y1 - y0 + 1, px = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) px.set(r.px.subarray((y + y0) * r.w + x0, (y + y0) * r.w + x0 + w), y * w);
  return { x: r.x + x0, y: r.y + y0, w, h, px, pal: r.pal };
}
function rows(d, r, x0, y) {
  let x = x0, i = 0, m24 = [0, 7, 8, 15], m28 = [0, 0x77, 0x88, 0xff], m48 = Array.from({ length: 16 }, (_, k) => k * 17);
  const put = (c, n) => { if (y < r.h) r.px.fill(c, y * r.w + Math.min(x, r.w), y * r.w + Math.min(x + n, r.w)); x += n; };
  while (i < d.length) {
    const t = d[i++];
    if (t === 0xf0) { x = x0; y += 2; continue; }
    if (t === 0x10) {
      const b = bits(d, i), map = r.depth === 4 ? m24 : r.depth === 8 ? m28 : null, p = (c, n) => put(map ? map[c] : c, n);
      for (;;) {
        const c = b.get(2); if (c) { p(c, 1); continue; }
        if (b.get(1)) { const n = b.get(3) + 3; p(b.get(2), n); continue; }
        if (b.get(1)) { p(0, 1); continue; }
        const s = b.get(2); if (!s) break;
        if (s === 1) p(0, 2); else { const n = s === 2 ? b.get(4) + 12 : b.get(8) + 29; p(b.get(2), n); }
      }
      i = b.end();
    } else if (t === 0x11) {
      const b = bits(d, i), p = (c, n) => put(r.depth === 8 ? m48[c] : c, n);
      for (;;) {
        const c = b.get(4); if (c) { p(c, 1); continue; }
        if (!b.get(1)) { const n = b.get(3); if (!n) break; p(0, n + 2); continue; }
        if (!b.get(1)) { const n = b.get(2) + 4; p(b.get(4), n); continue; }
        const s = b.get(2); if (s < 2) p(0, s + 1); else { const n = s === 2 ? b.get(4) + 9 : b.get(8) + 25; p(b.get(4), n); }
      }
      i = b.end();
    } else if (t === 0x12) {
      while (i < d.length) {
        const c = d[i++]; if (c) { put(c, 1); continue; }
        const v = d[i++]; if (!v) break; if (v & 0x80) put(d[i++], v & 127); else put(0, v);
      }
    } else if (t === 0x20) { m24 = [d[i] >> 4, d[i] & 15, d[i + 1] >> 4, d[i + 1] & 15]; i += 2; }
    else if (t === 0x21) { m28 = [...d.subarray(i, i + 4)]; i += 4; }
    else if (t === 0x22) { m48 = [...d.subarray(i, i + 16)]; i += 16; }
    else break;
  }
}
function bits(d, at) {
  let p = at * 8;
  return { get(n) { let v = 0; while (n--) { if (p >> 3 >= d.length) { p++; v <<= 1; continue; } v = v << 1 | d[p >> 3] >> (7 - (p & 7)) & 1; p++; } return v; }, end: () => p + 7 >> 3 };
}

// ---- Teletext (EN 300 706), subtitle pages ---------------------------------------
const REV = Uint8Array.from({ length: 256 }, (_, v) => { let r = 0; for (let i = 0; i < 8; i++) r |= (v >> i & 1) << (7 - i); return r; });
const HAM = new Int8Array(256).fill(-1);
for (let v = 0; v < 16; v++) {
  const [a, b, c, d] = [v & 1, v >> 1 & 1, v >> 2 & 1, v >> 3 & 1];
  const w = (1 ^ a ^ c ^ d) | a << 1 | (1 ^ a ^ b ^ d) << 2 | b << 3 | (1 ^ a ^ b ^ c) << 4 | c << 5 | (b ^ c ^ d) << 6 | d << 7;
  HAM[w] = v; for (let i = 0; i < 8; i++) HAM[w ^ 1 << i] = v;
}
const ham24 = (d, o) => { const v = d[o] | d[o + 1] << 8 | d[o + 2] << 16; return v >> 2 & 1 | v >> 3 & 14 | v >> 4 & 0x7f0 | v >> 5 & 0x3f800; };
// Thirteen letters that differ by country, in the places # $ @ [ \ ] ^ _ ` { | } ~
const AT = [0x23, 0x24, 0x40, 0x5b, 0x5c, 0x5d, 0x5e, 0x5f, 0x60, 0x7b, 0x7c, 0x7d, 0x7e];
const SET = { lt: '#$ŠėęŽčūšąųžį', en: '£$@←½→↑#―¼‖¾÷', de: '#$§ÄÖÜ^_°äöüß', sv: '#¤ÉÄÖÅÜ_éäöåü', it: '£$é°ç→↑#ùàòèì', fr: 'éïàëêùî#èâôûç', es: 'ç$¡áéíóú¿üñèà', cs: '#ůčťžýířéáěúš', pl: '#ńąŻŚŁćóężśłź', tr: 'TğİŞÖÇÜĞışöçü', ro: '#¤ŢÂŞĂÎıţâşăî', et: '#õŠÄÖŽÜÕšäöžü', sr: '#ËČĆŽĐŠëčćžđš' };
// By the region in packet 28/29 or, when there is none, by the language of the track.
const GROUP = { 0: ['en', 'de', 'sv', 'it', 'fr', 'es', 'cs', 'en'], 1: ['pl', 'de', 'sv', 'it', 'fr', 'en', 'cs', 'en'], 2: ['en', 'de', 'sv', 'it', 'fr', 'es', 'tr', 'en'], 3: ['en', 'en', 'en', 'en', 'en', 'sr', 'en', 'ro'], 4: ['en', 'de', 'et', 'lt', 'fr', 'en', 'cs', 'en'] };
const HOME = { pol: 1, tur: 2, hrv: 3, scr: 3, slv: 3, srp: 3, scc: 3, bos: 3, ron: 3, rum: 3, lit: 4, lav: 4, est: 4, rus: 4, ukr: 4, bul: 4 };
const CYR = { rus: 'ЮАБЦДЕФГХИЙКЛМНОПЯРСТУЖВЬЪЗШЭЩЧЫюабцдефгхийклмнопярстужвьъзшэщч', ukr: 'ЮАБЦДЕФГХИЙКЛМНОПЯРСТУЖВЬІЗШЄЩЧЇюабцдефгхийклмнопярстужвьізшєщч', bul: 'ЮАБЦДЕФГХИЙКЛМНОПЯРСТУЖВЬЪЗШЭЩЧЫюабцдефгхийклмнопярстужвьъзшэщч' };
const MARKS = ['', '\u0300', '\u0301', '\u0302', '\u0303', '\u0304', '\u0306', '\u0307', '\u0308', '\u0323', '\u030a', '\u0327', '\u0332', '\u030b', '\u0328', '\u030c'];
const G2 = ' ¡¢£$¥#§¤‘“«←↑→↓°±²³×µ¶·÷’”»¼½¾¿' + ' '.repeat(16) + '―¹®©™♪₠‰α   ⅛⅜⅝⅞ΩÆĐªĦ ĲĿŁØŒºÞŦŊŉĸæđðħıĳŀłøœßþŧŋ';
export class Teletext {
  constructor(page, lang) { this.page = page; this.lang = lang; this.cur = null; this.cues = []; this.region = null; }   // page 0x888 is page 888
  packet(d, ms) {   // one PES packet body
    for (let o = 1; o + 2 <= d.length;) {
      const id = d[o], n = d[o + 1]; if ((id === 2 || id === 3) && n >= 44 && o + 46 <= d.length) this.line(d.subarray(o + 4, o + 46).map(v => REV[v]), ms);
      o += 2 + n;
    }
  }
  line(b, ms) {
    const h0 = HAM[b[0]], h1 = HAM[b[1]]; if (h0 < 0 || h1 < 0) return;
    const mag = h0 & 7 || 8, y = h0 >> 3 | h1 << 1; if (mag !== this.page >> 8) { if (y === 0 && this.cur && this.serial) this.flush(ms); return; }
    if (y === 0) {
      const page = HAM[b[2]] | HAM[b[3]] << 4, c = [4, 5, 6, 7, 8, 9].map(i => HAM[b[i]]);
      this.serial = c[5] & 1;
      if (this.cur) this.flush(ms);
      if (page !== (this.page & 0xff)) return;
      this.cur = { ms, set: (c[5] >> 1 & 1) << 2 | (c[5] >> 2 & 1) << 1 | c[5] >> 3 & 1, rows: new Map(), x26: [] };
      return;
    }
    if (!this.cur) return;
    if (y < 25) { if (y < 24) this.cur.rows.set(y, b.slice(2).map(v => v & 127)); }
    else if (y === 26) for (let i = 3; i + 3 <= 42; i += 3) { const t = ham24(b, i); this.cur.x26.push([t & 63, t >> 6 & 31, t >> 11 & 127]); }
    else if (y === 28 || y === 29) { const dc = HAM[b[2]]; if (dc === 0 || dc === 4) { const t = ham24(b, 3); if ((t & 15) === 0) this.region = t >> 10 & 15; } }
  }
  flush(ms) {
    const p = this.cur; this.cur = null;
    const g = this.region ?? HOME[this.lang] ?? 0, set = SET[(GROUP[g] || GROUP[0])[p.set]], cyr = g === 4 && p.set === 4 ? CYR.rus : g === 4 && p.set === 5 ? CYR.ukr : this.region == null && CYR[this.lang];
    const text = new Map();
    for (const [y, r] of p.rows) text.set(y, [...r].map(c => c < 32 ? c : cyr && c >= 64 ? cyr[c - 64] || ' ' : c === 127 ? ' ' : cyr && c === 0x26 ? cyr === CYR.ukr ? 'ї' : 'ы' : !cyr && AT.includes(c) ? [...set][AT.indexOf(c)] : String.fromCharCode(c)));
    let row = 0;
    for (const [a, m, v] of p.x26) {
      if (a === 63 && m === 31) break;
      if (a >= 40) { if (m === 4) row = a - 40 || 24; else if (m === 1) row = a - 40 || 24; continue; }
      const r = text.get(row); if (!r) continue;
      if (m === 0x0f) r[a] = G2[v - 32] || r[a]; else if (m === 0x10) r[a] = v === 0x2a ? '@' : String.fromCharCode(v); else if (m > 0x10) r[a] = (String.fromCharCode(v) + MARKS[m - 0x10]).normalize('NFC');
    }
    const out = [];
    for (const y of [...text.keys()].sort((a, b) => a - b)) {
      let s = '', boxed = false;
      for (const c of text.get(y)) { if (c === 0x0b) boxed = true; else if (c === 0x0a) boxed = false; s += typeof c === 'number' || !boxed ? ' ' : c; }
      if ((s = s.replace(/\s+/g, ' ').trim())) out.push(s);
    }
    const now = out.join('\n'), last = this.last;
    if (last && last.text === now) return;
    if (last) last.end = p.ms; this.last = null;
    if (now) this.cues.push(this.last = { start: p.ms, end: null, text: now });
  }
  result(ms) { if (this.cur) this.flush(ms); return this.cues; }
}
