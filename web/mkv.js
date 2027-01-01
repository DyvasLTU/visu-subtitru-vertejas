// Takes the subtitle tracks out of a Matroska file (.mks, .mkv) without loading it whole.
import { Pgs, idx, spu } from '/images.js';
import { assLine, readText } from '/formats.js';
import { Dvb } from '/dvb.js';

const STEP = 4 << 20;
export class Reader {
  constructor(f) { this.f = f; this.at = -1; this.b = new Uint8Array(0); }
  async bytes(o, n) {
    if (o < this.at || o + n > this.at + this.b.length || this.at < 0) { this.b = new Uint8Array(await this.f.slice(o, o + Math.max(n, STEP)).arrayBuffer()); this.at = o; }
    return this.b.subarray(o - this.at, o - this.at + n);
  }
}
const vint = (b, o, keep) => { let n = 1, m = 0x80; while (n <= 8 && !(b[o] & m)) { n++; m >>= 1; } let v = keep ? b[o] : b[o] & (m - 1), full = (b[o] & (m - 1)) === m - 1; for (let i = 1; i < n; i++) { v = v * 256 + b[o + i]; full &&= b[o + i] === 255; } return [v, n, full]; };
const num = b => b.reduce((v, x) => v * 256 + x, 0);
const str = b => new TextDecoder().decode(b).replace(/\0+$/, '');
function* tree(b) { for (let o = 0; o < b.length;) { const [id, a] = vint(b, o, true), [n, c] = vint(b, o + a); yield [id, b.subarray(o + a + c, o + a + c + n)]; o += a + c + n; } }
const inflate = async b => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());

// The text of one WebVTT or SRT line group, with only simple tags kept.
export const vttText = s => readText(`WEBVTT\n\n00:00.000 --> 00:01.000\n${s.replace(/\n\s*\n/g, '\n')}\n`, '')?.cues[0]?.text || '';
export const vttCue = (start, dur, s) => ({ start, end: dur == null ? null : start + dur, text: vttText(s) });

export async function mkv(file, tick) {
  const r = new Reader(file), tracks = new Map(); let scale = 1e6, time = 0, o = 0, told = 0;
  const OPEN = new Set([0x18538067, 0x1f43b675]);
  while (o < file.size) {
    const h = await r.bytes(o, 16); if (!h.length) break;
    const [id, a] = vint(h, 0, true), [n, c, unknown] = vint(h, a), body = o + a + c;
    if (o - told > STEP * 8) { told = o; tick(o / file.size); await new Promise(f => setTimeout(f)); }
    if (OPEN.has(id)) { o = body; continue; }
    if (unknown || a > 4) break;
    if (id === 0x1549a966) for (const [i, d] of tree(await r.bytes(body, n))) { if (i === 0x2ad7b1) scale = num(d); }
    if (id === 0xe7) time = num(await r.bytes(body, n));
    if (id === 0x1654ae6b) for (const [i, e] of tree((await r.bytes(body, n)).slice())) if (i === 0xae) {
      const t = { cues: [], lang: '', label: '' }; let type = 0;
      for (const [k, d] of tree(e)) {
        if (k === 0xd7) t.id = num(d); else if (k === 0x83) type = num(d); else if (k === 0x86) t.codec = str(d); else if (k === 0x22b59c && !t.lang || k === 0x22b59d) t.lang = str(d); else if (k === 0x536e) t.label = str(d); else if (k === 0x63a2) t.priv = d;
        else if (k === 0x6d80) for (const [, x] of tree(d)) for (const [y, z] of tree(x)) if (y === 0x5034) { t.zip = 0; for (const [p, q] of tree(z)) { if (p === 0x4254) t.zip = num(q); if (p === 0x4255) t.head = q; } }
      }
      if (type === 17) { t.codec ||= ''; t.kind = /PGS/.test(t.codec) ? 'pgs' : /VOBSUB/.test(t.codec) ? 'vob' : /ASS|SSA/.test(t.codec) ? 'ass' : /DVBSUB/.test(t.codec) ? 'dvb' : t.codec === 'D_WEBVTT/SUBTITLES' ? 'web' : /TEXT\/(UTF8|ASCII|WEBVTT)/.test(t.codec) ? 'text' : ''; tracks.set(t.id, t); }
    }
    if (id === 0xa3 || id === 0xa0) {
      let head = await r.bytes(body, Math.min(n, 24)), track;
      if (id === 0xa3) track = vint(head, 0)[0];
      else { const [k, x] = vint(head, 0, true), [, y] = vint(head, x); track = k === 0xa1 ? vint(head, x + y)[0] : -1; }
      if (tracks.has(track) || track === -1) {
        const d = (await r.bytes(body, n)).slice(); let block = id === 0xa3 ? d : null, dur = null;
        if (id === 0xa0) for (const [k, e] of tree(d)) { if (k === 0xa1) block = e; if (k === 0x9b) dur = num(e) * scale / 1e6; }
        const [no, x] = vint(block, 0), t = tracks.get(no);
        if (t) {
          let p = block.subarray(x + 3); if (t.zip === 0) p = await inflate(p); else if (t.zip === 3 && t.head) { const q = new Uint8Array(t.head.length + p.length); q.set(t.head); q.set(p, t.head.length); p = q; }
          t.cues.push([(time + (block[x] << 24 >> 16 | block[x + 1])) * scale / 1e6, dur, p]);
        }
      }
    }
    o = body + n;
  }
  return [...tracks.values()].map(t => {
    if (!t.kind) return { label: t.label, lang: t.lang === 'und' ? '' : t.lang, kind: t.codec.replace(/^S_/, ''), cues: [], unknown: true };
    let cues, raw;
    if (t.kind === 'pgs') { const g = new Pgs(); raw = []; for (const [ms, , d] of t.cues) for (let i = 0; i + 3 <= d.length;) { const n = d[i + 1] << 8 | d[i + 2]; g.segment(d[i], d.subarray(i + 3, i + 3 + n), ms); raw.push([ms, d.subarray(i, i + 3 + n)]); i += 3 + n; } cues = g.result(); }
    else if (t.kind === 'vob') { const info = idx(str(t.priv || new Uint8Array(0))); cues = t.cues.map(([ms, dur, d]) => { const c = spu(d, ms, info); if (c && dur) c.end = ms + dur; return c; }).filter(Boolean); }
    else if (t.kind === 'dvb') { const g = new Dvb(t.priv ? t.priv[0] << 8 | t.priv[1] : null); for (const [ms, , d] of t.cues) g.packet(d, ms); cues = g.result(); }
    else if (t.kind === 'web') cues = t.cues.map(([ms, dur, d]) => vttCue(ms, dur, str(d).split('\n').slice(2).join('\n')));
    else cues = t.cues.map(([ms, dur, d]) => ({ start: ms, end: dur == null ? null : ms + dur, text: t.kind === 'ass' ? assLine(str(d), 8) : vttText(str(d)) }));
    return { label: t.label, lang: t.lang === 'und' ? '' : t.lang, kind: { pgs: 'PGS', vob: 'VobSub', dvb: 'DVB', ass: 'ASS', text: 'SRT', web: 'WebVTT' }[t.kind], image: ['pgs', 'vob', 'dvb'].includes(t.kind), cues, raw };
  });
}
