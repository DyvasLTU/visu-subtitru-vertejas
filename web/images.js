// Picture subtitles: Blu-ray (PGS), DVD (VobSub) and BDN. A picture is { w, h, parts:[{x,y,w,h,bmp()}] }
// where bmp() gives indexed pixels and a palette; it is unpacked only when needed.
const clamp = v => v < 0 ? 0 : v > 255 ? 255 : v;

export class Pgs {
  constructor() { this.cues = []; this.pal = {}; this.obj = {}; this.cur = null; this.ods = new Set(); this.pcs = null; }
  segment(type, d, ms) {
    const u16 = o => d[o] << 8 | d[o + 1];
    if (type === 0x14) {
      const p = this.pal[d[0]] = { ...(this.pal[d[0]] || {}) };
      for (let o = 2; o + 5 <= d.length; o += 5) {
        const y = 1.164 * (d[o + 1] - 16), cr = d[o + 2] - 128, cb = d[o + 3] - 128;
        p[d[o]] = [clamp(y + 1.793 * cr), clamp(y - .213 * cb - .533 * cr), clamp(y + 2.112 * cb), d[o + 4]];
      }
    } else if (type === 0x15) {
      const id = u16(0), flag = d[3];
      if (flag & 0x80) { this.obj[id] = { w: u16(7), h: u16(9), rle: [d.slice(11)] }; this.ods.add(id); }
      else this.obj[id]?.rle.push(d.slice(4));
    } else if (type === 0x16) {
      this.pcs = { ms, w: u16(0), h: u16(2), pal: d[9], start: d[7] & 0x80, list: [] };
      for (let i = 0, o = 11; i < d[10]; i++) { const crop = d[o + 3] & 0x80; this.pcs.list.push({ id: u16(o), x: u16(o + 4), y: u16(o + 6) }); o += crop ? 16 : 8; }
    } else if (type === 0x80 && this.pcs) {
      const p = this.pcs; this.pcs = null;
      if (p.start && this.ods.size) for (const k in this.obj) if (!this.ods.has(+k)) delete this.obj[k];
      this.ods.clear();
      const parts = p.list.filter(x => this.obj[x.id]).map(x => ({ ...x, o: this.obj[x.id], pal: this.pal[p.pal] || {} }));
      const same = this.cur && parts.length === this.cur.src.length && parts.every((x, i) => { const y = this.cur.src[i]; return x.x === y.x && x.y === y.y && (x.o === y.o || equal(x.o, y.o)); });
      if (same) { if (alpha(parts) > alpha(this.cur.src)) this.cur.src = parts; return; }
      if (this.cur) { this.cur.end = p.ms; this.cur = null; }
      if (parts.length) this.cues.push(this.cur = { start: p.ms, end: null, src: parts, w: p.w, h: p.h });
    }
  }
  result() {
    return this.cues.map(c => ({ start: c.start, end: c.end, text: '', image: { w: c.w, h: c.h, parts: c.src.map(s => ({ x: s.x, y: s.y, w: s.o.w, h: s.o.h, bmp: () => ({ px: pgsRle(join(s.o.rle), s.o.w, s.o.h), pal: s.pal }) })) } }));
  }
}
const alpha = l => Math.max(0, ...l.flatMap(p => Object.values(p.pal).map(c => c[3])));
const join = l => { if (l.length === 1) return l[0]; const r = new Uint8Array(l.reduce((n, x) => n + x.length, 0)); let o = 0; for (const x of l) { r.set(x, o); o += x.length; } return r; };
const equal = (a, b) => { if (a.w !== b.w || a.h !== b.h) return false; const x = join(a.rle), y = join(b.rle); return x.length === y.length && x.every((v, i) => v === y[i]); };
function pgsRle(d, w, h) {
  const px = new Uint8Array(w * h); let x = 0, y = 0;
  for (let i = 0; i < d.length && y < h;) {
    let c = d[i++], n = 1;
    if (!c) {
      const f = d[i++];
      if (!f) { x = 0; y++; continue; }
      n = f & 0x3f; if (f & 0x40) n = n << 8 | d[i++];
      c = f & 0x80 ? d[i++] : 0;
    }
    if (c) px.fill(c, y * w + x, Math.min(y * w + x + n, (y + 1) * w));
    x += n;
  }
  return px;
}
export function sup(b) {
  const p = new Pgs(), v = new DataView(b.buffer, b.byteOffset, b.length);
  for (let o = 0; o + 13 <= b.length;) {
    if (b[o] !== 0x50 || b[o + 1] !== 0x47) { o++; continue; }
    const n = v.getUint16(o + 11); p.segment(b[o + 10], b.subarray(o + 13, o + 13 + n), v.getUint32(o + 2) / 90); o += 13 + n;
  }
  return p.result();
}

// ---- DVD ---------------------------------------------------------------------
const GREY = [0, 0xffffff, 0x000000, 0x808080, 0xffffff, 0xcccccc, 0x404040, 0xffff00, 0, 0xffffff, 0, 0x808080, 0xffffff, 0, 0x808080, 0xffffff].map(rgb => [rgb >> 16, rgb >> 8 & 255, rgb & 255]);
export function idx(text) {
  const r = { pal: null, tracks: {}, w: 720, h: 576 }; let cur = null, delay = 0;
  for (const l of text.split(/\r?\n/)) {
    let m;
    if ((m = /^size:\s*(\d+)x(\d+)/i.exec(l))) { r.w = +m[1]; r.h = +m[2]; }
    else if ((m = /^palette:\s*(.+)/i.exec(l))) r.pal = m[1].split(/[,\s]+/).filter(Boolean).map(x => parseInt(x, 16)).map(x => [x >> 16, x >> 8 & 255, x & 255]);
    else if ((m = /^id:\s*([\w-]+).*index:\s*(\d+)/i.exec(l))) { cur = r.tracks[m[2]] = { lang: m[1] === '--' ? '' : m[1], at: new Map() }; delay = 0; }
    else if ((m = /^delay:\s*(-?)(\d+):(\d+):(\d+):(\d+)/i.exec(l))) delay += (m[1] ? -1 : 1) * (m[2] * 3600000 + m[3] * 60000 + m[4] * 1000 + +m[5]);
    else if (cur && (m = /^timestamp:\s*(-?)(\d+):(\d+):(\d+):(\d+),\s*filepos:\s*([\da-f]+)/i.exec(l))) cur.at.set(parseInt(m[6], 16), (m[1] ? -1 : 1) * (m[2] * 3600000 + m[3] * 60000 + m[4] * 1000 + +m[5]) + delay);
  }
  return r;
}
export function spu(d, ms, info) {
  const u16 = o => d[o] << 8 | d[o + 1], c = { start: null, end: null };
  let pal = [0, 1, 2, 3], al = [0, 15, 15, 15], box = null, off = null;
  if (d.length < 8) return null;
  for (let o = u16(2), seen = -1; o > seen && o + 4 <= d.length;) {
    const at = ms + u16(o) * 1024 / 90, next = u16(o + 2); let i = o + 4;
    for (let k = d[i++]; k !== 0xff && i <= d.length; k = d[i++]) {
      if (k === 0 || k === 1) c.start ??= at; else if (k === 2) c.end = at;
      else if (k === 3) { pal = [d[i + 1] & 15, d[i + 1] >> 4, d[i] & 15, d[i] >> 4]; i += 2; }
      else if (k === 4) { const a = [d[i + 1] & 15, d[i + 1] >> 4, d[i] & 15, d[i] >> 4]; if (a.some(Boolean)) al = a; i += 2; }
      else if (k === 5) { const x1 = d[i] << 4 | d[i + 1] >> 4, x2 = (d[i + 1] & 15) << 8 | d[i + 2], y1 = d[i + 3] << 4 | d[i + 4] >> 4, y2 = (d[i + 4] & 15) << 8 | d[i + 5]; box = { x: x1, y: y1, w: x2 - x1 + 1, h: y2 - y1 + 1 }; i += 6; }
      else if (k === 6) { off = [u16(i), u16(i + 2)]; i += 4; }
      else if (k === 7) i += u16(i); else break;
    }
    seen = o; o = next;
  }
  if (!box || !off || box.w < 2 || box.h < 2) return null;
  const table = info.pal || GREY, colors = Object.fromEntries(pal.map((p, i) => [i, [...(table[p] || [255, 255, 255]), al[i] * 17]]));
  return { start: c.start ?? ms, end: c.end, text: '', image: { w: info.w, h: info.h, parts: [{ ...box, bmp: () => ({ px: dvdRle(d, off, box.w, box.h), pal: colors, dvd: true }) }] } };
}
function dvdRle(d, off, w, h) {
  const px = new Uint8Array(w * h);
  for (const f of [0, 1]) {
    let n = off[f] * 2; const nib = () => { const v = n & 1 ? d[n >> 1] & 15 : d[n >> 1] >> 4; n++; return v || 0; };
    for (let y = f; y < h; y += 2) {
      for (let x = 0; x < w;) {
        let v = nib(); if (v < 4) { v = v << 4 | nib(); if (v < 16) { v = v << 4 | nib(); if (v < 64) v = v << 4 | nib(); } }
        const run = v >> 2 || w - x; if (v & 3) px.fill(v & 3, y * w + x, y * w + Math.min(w, x + run)); x += run;
      }
      if (n & 1) n++;
    }
  }
  return px;
}
export const isVob = b => b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0xba;
export function vobsub(b, info) {
  const by = {}, out = {};
  for (let o = 0; o + 6 < b.length;) {
    if (b[o] || b[o + 1] || b[o + 2] !== 1) { o++; continue; }
    const id = b[o + 3];
    if (id === 0xba) { o += (b[o + 4] & 0xc0) === 0x40 ? 14 + (b[o + 13] & 7) : 12; continue; }
    if (id === 0xb9) { o += 4; continue; }
    const len = b[o + 4] << 8 | b[o + 5];
    if (id === 0xbd) {
      let p = o + 9 + b[o + 8]; const sid = b[p] & 31;
      if ((b[p] & 0xe0) === 0x20) {
        const t = b[o + 7] & 0x80 ? ((b[o + 9] & 14) * 536870912 + (b[o + 10] << 22) + ((b[o + 11] & 254) << 14) + (b[o + 12] << 7) + (b[o + 13] >> 1)) / 90 : null;
        const s = by[sid] ||= { need: 0, got: [], n: 0 }, d = b.subarray(p + 1, o + 6 + len);
        if (!s.n) { s.need = d[0] << 8 | d[1]; s.ms = info.tracks?.[sid]?.at.get(Math.floor(o / 2048) * 2048) ?? t ?? 0; }
        s.got.push(d); s.n += d.length;
        if (s.n >= s.need) { const c = spu(join(s.got).slice(0, s.need), s.ms, info); if (c) (out[sid] ||= []).push(c); by[sid] = null; }
      }
    }
    o += 6 + len;
  }
  return out;
}
export const isDvdSup = b => b[0] === 0x53 && b[1] === 0x50;
export function dvdSup(b) {
  const out = [], v = new DataView(b.buffer, b.byteOffset, b.length);
  for (let o = 0; o + 14 < b.length;) {
    if (b[o] !== 0x53 || b[o + 1] !== 0x50) { o++; continue; }
    const n = v.getUint16(o + 10), c = spu(b.slice(o + 10, o + 10 + n), v.getUint32(o + 2, true) / 90, { w: 720, h: 576 }); if (c) out.push(c); o += 10 + n;
  }
  return out;
}

// ---- Drawing -------------------------------------------------------------------
export const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
// The picture as seen on screen, cut to its content.
export async function draw(img) {
  if (img.files) {
    const ps = await Promise.all(img.files.map(async f => ({ ...f, b: await createImageBitmap(f.blob) }))), y0 = Math.min(...ps.map(p => p.y)), x0 = Math.min(...ps.map(p => p.x));
    const c = canvas(Math.max(...ps.map(p => p.x - x0 + p.b.width)), Math.max(...ps.map(p => p.y - y0 + p.b.height)));
    ps.forEach(p => c.getContext('2d').drawImage(p.b, p.x - x0, p.y - y0)); return c;
  }
  const y0 = Math.min(...img.parts.map(p => p.y)), x0 = Math.min(...img.parts.map(p => p.x));
  const c = canvas(Math.max(...img.parts.map(p => p.x + p.w)) - x0, Math.max(...img.parts.map(p => p.y + p.h)) - y0), g = c.getContext('2d');
  for (const p of img.parts) { const m = p.bmp(), im = new ImageData(p.w, p.h); m.px.forEach((v, i) => { const q = m.pal[v]; if (q) im.data.set(q, i * 4); }); const t = canvas(p.w, p.h); t.getContext('2d').putImageData(im, 0, 0); g.drawImage(t, p.x - x0, p.y - y0); }
  return c;
}
// Black letters on white, at a size that the reader likes.
export async function forReading(img) {
  const src = await draw(img), w = src.width, h = src.height, d = src.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data, n = w * h;
  const v = new Uint8Array(n);   // how much of a letter each pixel is
  // Group the visible colours by brightness; the outline is the group that touches the empty background most.
  const lum = new Uint8Array(n), a = new Uint8Array(n); let touchD = 0, touchL = 0, dark = 0, light = 0, top = 0;
  for (let i = 0; i < n; i++) { a[i] = d[i * 4 + 3]; lum[i] = .3 * d[i * 4] + .59 * d[i * 4 + 1] + .11 * d[i * 4 + 2]; if (a[i] > 100 && lum[i] > top) top = lum[i]; }
  const mid = Math.max(40, top * .55);
  const clear = i => i < 0 || i >= n || a[i] < 60;
  for (let i = 0; i < n; i++) if (a[i] > 100) { const e = clear(i - 1) || clear(i + 1) || clear(i - w) || clear(i + w); if (lum[i] < mid) { dark++; touchD += e; } else { light++; touchL += e; } }
  const all = dark + light, boxed = all > n * .85;
  if (!dark || !light) for (let i = 0; i < n; i++) v[i] = a[i];                          // one colour
  else if (boxed ? light > dark : touchL / light > touchD / dark && light > dark * .15) for (let i = 0; i < n; i++) v[i] = a[i] * (1 - Math.min(1, lum[i] / top)); // dark letters
  else for (let i = 0; i < n; i++) v[i] = a[i] * Math.min(1, lum[i] / top);                // light letters
  let y0 = h, y1 = 0, x0 = w, x1 = 0, run = 0, runs = [];
  for (let y = 0; y < h; y++) { let any = false; for (let x = 0; x < w; x++) if (v[y * w + x] > 110) { any = true; if (x < x0) x0 = x; if (x > x1) x1 = x; } if (any) { y0 = Math.min(y0, y); y1 = y; run++; } else if (run) { runs.push(run); run = 0; } }
  if (run) runs.push(run); if (!runs.length) return null;
  const tall = Math.max(...runs), k = Math.min(4, Math.max(.6, 44 / Math.min(tall, 90))), cw = x1 - x0 + 1, ch = y1 - y0 + 1, P = 22;
  const cut = canvas(cw, ch), im = new ImageData(cw, ch);
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const o = (y * cw + x) * 4, q = 255 - v[(y + y0) * w + x + x0]; im.data[o] = im.data[o + 1] = im.data[o + 2] = q; im.data[o + 3] = 255; }
  cut.getContext('2d').putImageData(im, 0, 0);
  const out = canvas(Math.round(cw * k) + P * 2, Math.round(ch * k) + P * 2), g = out.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, out.width, out.height); g.imageSmoothingQuality = 'high'; g.drawImage(cut, P, P, cw * k, ch * k);
  return out;
}
