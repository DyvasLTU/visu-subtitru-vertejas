// Reads the text in picture subtitles on this computer (Tesseract).
import Tesseract from '/tess/tesseract.esm.min.js';
import { forReading } from '/images.js';

// Program language → Tesseract language.
export const OCR = Object.fromEntries('en:eng lt:lit af:afr sq:sqi am:amh ar:ara hy:hye as:asm az:aze eu:eus be:bel bn:ben bs:bos br:bre bg:bul ca:cat ceb:ceb zh-CN:chi_sim zh-TW:chi_tra yue:chi_tra co:cos hr:hrv cs:ces da:dan dv:div nl:nld eo:epo et:est fo:fao fil:fil fi:fin fr:fra fy:fry gl:glg ka:kat de:deu el:ell gu:guj ht:hat he:heb hi:hin hu:hun is:isl id:ind ga:gle it:ita ja:jpn jv:jav kn:kan kk:kaz km:khm ko:kor ku:kmr ky:kir lo:lao la:lat lv:lav lb:ltz mk:mkd ms:msa ml:mal mt:mlt mi:mri mr:mar mn:mon my:mya ne:nep no:nor oc:oci or:ori pa:pan ps:pus fa:fas pl:pol pt:por pt-BR:por qu:que ro:ron ru:rus sa:san gd:gla sr:srp sd:snd si:sin sk:slk sl:slv es:spa su:sun sw:swa sv:swe tg:tgk ta:tam tt:tat te:tel th:tha bo:bod ti:tir to:ton tr:tur uk:ukr ur:urd ug:uig uz:uzb vi:vie cy:cym yi:yid yo:yor'.split(' ').map(x => x.split(':')));

const LATIN = /^(eng|lit|lav|est|pol|deu|fra|spa|ita|por|nld|swe|nor|dan|fin|ces|slk|slv|hrv|hun|ron|tur)$/;
export function fix(s, lang) {
  s = s.split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(l => /[\p{L}\p{N}♪]/u.test(l)).join('\n');
  if (LATIN.test(lang)) s = s.replace(/\|/g, 'I').replace(/^[_~=«»](?= )/gm, '-').replace(/^([-–—])(?=\p{L})/gmu, '$1 ').replace(/(?<=\p{Ll})0(?=\p{Ll})/gu, 'o').replace(/ ([,.!?;:])(?=\s|$)/g, '$1');
  // Two speakers: the small second dash is easily lost.
  const l = s.split('\n'); if (l.length === 2 && /^- /.test(l[0]) && /[.?!…"]$/.test(l[0]) && /^\p{Lu}/u.test(l[1])) s = `${l[0]}\n- ${l[1]}`;
  if (lang === 'eng') s = s.replace(/\b[l1](?='(?:m|ll|ve|d)\b)/g, 'I').replace(/(^|[\s"-])[l1](?= [a-z])/gm, '$1I').replace(/’/g, "'");
  return s;
}

export async function read(cues, lang, token, onStep, signal) {
  const code = OCR[lang], many = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1, Math.ceil(cues.length / 8)));
  const list = [];
  const close = () => list.splice(0).forEach(w => w.terminate());
  signal.addEventListener('abort', close);
  try {
    const make = async () => {
      const w = await Tesseract.createWorker(code, 1, { workerPath: '/tess/worker.min.js', corePath: '/tess/tesseract-core-simd-lstm.wasm.js', langPath: `${location.origin}/tess/lang/${token}`, workerBlobURL: false, cacheMethod: 'none', errorHandler: () => {} });
      if (signal.aborted) { w.terminate(); signal.throwIfAborted(); }
      await w.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '0', user_defined_dpi: '150' });
      list.push(w); return w;
    };
    const first = await make(), rest = await Promise.all(Array.from({ length: many - 1 }, make));
    let next = 0, done = 0;
    await Promise.all([first, ...rest].map(async w => {
      while (next < cues.length && !signal.aborted) {
        const c = cues[next++], pic = await forReading(c.image);
        if (pic) { const job = w.recognize(pic); c.text = fix((await Promise.race([job, new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason), { once: true }))])).data.text, code); }
        onStep(++done, c);
      }
    }));
    signal.throwIfAborted();
  } finally { close(); }
}
