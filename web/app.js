import { LANGS, RTL } from '/langs.js';
import { KEYS, table } from '/i18n.js';
import { build, stamp, plain, plan, needs, join } from '/srt.js';
import { readText, finish, isEbu, ebu } from '/formats.js';
import { sup, idx, vobsub, isDvdSup, dvdSup, draw } from '/images.js';
import { container, tracksOf, supFile, VIDEO } from '/video.js';
import { OCR, read } from '/ocr.js';

const APP = 'Visų subtitrų vertėjas';

const $ = id => document.getElementById(id);
const token = new URLSearchParams(location.search).get('t');
const engines = await (await fetch('/providers.json')).json();
const engineOf = id => engines.find(e => e.id === id);

async function api(path, body = {}, signal) {
  const r = await fetch('/api/' + path, { method: 'POST', headers: { 'X-Token': token }, body: JSON.stringify(body), signal });
  if (path === 'zip' && r.ok) return r.blob();
  const v = await r.json();
  if (!r.ok) throw new Error(v.error);
  return v;
}

const st = await api('state');
let ui = 'en', T = table.en;
let engine = engineOf(st.engine) || engineOf('google');
let mode = engine.modes.some(m => m.id === st.mode) ? st.mode : engine.modes[0].id;
let creds = st.creds || {};
let doc = null;            // { name, format, files, cues, plans, segs:[{c,i,text}] }
let results = new Map();   // language → { status, seg:[], texts:[], err, key }
let active = null, cur = 0, running = null;
let film = null;           // the last film: { name, format, tracks }
let allowed = null;        // Set of languages the translator supports, or null when all
const chosen = new Set();

const t = (k, v = {}) => T[k].replace(/\{(\w+)\}/g, (_, x) => v[x] ?? '');
function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') e.className = v; else if (k.startsWith('on') || k in e) e[k] = v; else e.setAttribute(k, v);
  }
  e.append(...kids.filter(k => k != null));
  return e;
}
let toastTimer;
function toast(s, ms = 3500) { $('toast').textContent = s; $('toast').classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.remove('on'), ms); }

// ---- Language names and order ---------------------------------------------
const intlCode = { 'zh-CN': 'zh-Hans', 'zh-TW': 'zh-Hant', pt: 'pt-PT', no: 'nb', ku: 'kmr' };
const nameCache = {};
function langName(code, inLang = ui) {
  const id = inLang + '/' + code;
  if (nameCache[id]) return nameCache[id];
  let n;
  try {
    const d = new Intl.DisplayNames([inLang], { type: 'language', fallback: 'none' });
    n = d.of(code === 'no' ? 'no' : intlCode[code] || code);
  } catch { /* unknown code */ }
  n = n || LANGS[code];
  return nameCache[id] = n.charAt(0).toLocaleUpperCase() + n.slice(1);
}
// English first, Lithuanian second, the rest in alphabetical order.
function ordered() {
  const c = new Intl.Collator(ui);
  return ['en', 'lt', ...Object.keys(LANGS).filter(l => l !== 'en' && l !== 'lt').sort((a, b) => c.compare(langName(a), langName(b)))];
}

// The computer's language; an English system set to a region such as Lithuania follows the region.
function autoLang() {
  const raw = (st.locale || '').replace('_', '-').split(/[.@]/)[0];
  const first = /^[a-z]{2,3}/i.test(raw) && raw !== 'C' ? raw : navigator.language || 'en';
  let loc; try { loc = new Intl.Locale(first); } catch { loc = new Intl.Locale('en'); }
  let lang = loc.language;
  const region = st.region || loc.region;
  if (lang === 'en' && region && !['IN', 'PH', 'HK', 'PK', 'KE', 'MT', 'MY', 'SG'].includes(region)) {
    try { lang = new Intl.Locale('und-' + region).maximize().language; } catch { /* keep */ }
  }
  if (lang === 'zh') return loc.maximize().script === 'Hant' ? 'zh-TW' : 'zh-CN';
  if (lang === 'pt') return region === 'BR' ? 'pt-BR' : 'pt';
  if (lang === 'nb' || lang === 'nn') return 'no';
  return LANGS[lang] ? lang : 'en';
}

async function setUI(lang, remember) {
  const real = lang || autoLang();
  let data = table[real] || st.ui?.[real];
  let fresh = null;
  if (data && KEYS.some(k => !(k in data))) data = null;
  if (!data) {
    toast(table[ui].uiLoading, 60000);
    try { data = fresh = await translateUI(real); toast(''); $('toast').classList.remove('on'); }
    catch { toast(T.uiFail, 6000); if (!remember) { applyUI('en', table.en); } return; }
    st.ui = { ...st.ui, [real]: data };
  }
  applyUI(real, data);
  if (remember) st.uiLang = lang;
  if (remember || fresh) await api('settings', { uiLang: st.uiLang || '', uiName: real, uiData: fresh || undefined });
}

async function translateUI(lang) {
  const src = KEYS.map(k => table.en[k]);
  // Placeholders become symbols that a translator leaves alone.
  const mask = s => s.replace(/\{(\w+)\}/g, (_, x) => `[${{ n: 1, name: 2, a: 3, b: 4 }[x]}]`);
  const open = s => s.replace(/[\[［【]\s*(\d)\s*[\]］】]/g, (_, d) => `{${['', 'n', 'name', 'a', 'b'][d]}}`);
  const out = [];
  for (let i = 0; i < src.length; i += 32) {
    const r = await api('translate', { engine: 'google', mode: 'nokey', from: 'en', to: lang, texts: src.slice(i, i + 32).map(mask) });
    out.push(...r.texts.map(open));
  }
  return Object.fromEntries(KEYS.map((k, i) => {
    const want = (src[i].match(/\{\w+\}/g) || []).every(p => out[i].includes(p));
    return [k, want && out[i] ? out[i] : src[i]];
  }));
}

function applyUI(lang, data) {
  ui = lang; T = data;
  document.documentElement.lang = lang;
  document.documentElement.dir = RTL.has(lang) ? 'rtl' : 'ltr';
  for (const e of document.querySelectorAll('[data-t]')) e.textContent = T[e.dataset.t];
  $('find').placeholder = T.search;
  const from = $('from').value || 'auto';
  $('from').replaceChildren(new Option(T.detect, 'auto'), ...ordered().map(l => new Option(langName(l), l)));
  $('from').value = from;
  const enc = $('enc').value || 'auto';
  $('enc').replaceChildren(new Option(T.auto, 'auto'), ...['utf-8', 'utf-16le', 'windows-1257', 'windows-1250', 'windows-1251', 'windows-1252', 'windows-1253', 'windows-1254', 'windows-1255', 'windows-1256', 'windows-1258', 'windows-874', 'shift_jis', 'gbk', 'big5', 'euc-kr'].map(e => new Option(e, e)));
  $('enc').value = enc;
  const fps = $('fps').value || 'auto';
  $('fps').replaceChildren(new Option(T.auto, 'auto'), ...['23.976', '24', '25', '29.97', '30', '50', '59.94', '60'].map(x => new Option(x, x)));
  $('fps').value = fps;
  drawMenu(); drawEngine(); drawLangs(); drawGo(); drawTabs(); drawTable(); drawScreen();
}

// ---- Menu bar --------------------------------------------------------------
function drawMenu() {
  const item = (label, fn, o = {}) => el('button', { role: 'menuitem', disabled: !!o.off, class: o.on ? 'on' : '', onclick: () => { closeMenus(); fn(); } }, el('span', {}, label), o.note ? el('small', {}, o.note) : null);
  const hr = () => el('hr');
  const ready = () => active && results.get(active)?.texts.some(Boolean);
  const menus = {
    file: () => [item(T.open, () => $('file').click(), { note: 'Ctrl+O' }), item(T.filmGet + '…', () => $('film').click()), hr(), item(T.save, saveOne, { off: !ready(), note: 'Ctrl+S' }), item(T.saveAll, saveAll, { off: !finished().length }), item(T.saveSrc, saveSrc, { off: !doc || unread().length > 0 }), hr(), item(T.quit, quit)],
    translator: () => ['mt', 'ai', 'local'].flatMap(g => [el('h4', {}, T[{ mt: 'groupMt', ai: 'groupAi', local: 'groupLocal' }[g]]),
      ...engines.filter(e => e.group === g).map(e => item(e.name, () => engineDialog(e), { on: e === engine, note: [...new Set(e.modes.map(m => m.id === 'pro' ? T.pro : T.free))].join(' / ') }))]),
    language: () => {
      const find = el('input', { type: 'search', placeholder: T.search });
      const list = el('div');
      const draw = () => list.replaceChildren(...(find.value ? [] : [item(T.autoLang, () => setUI('', true), { on: !st.uiLang, note: langName(autoLang()) }), hr()]),
        ...ordered().filter(l => match(l, find.value)).map(l => item(langName(l), () => setUI(l, true), { on: st.uiLang === l, note: langName(l, l) === langName(l) ? '' : langName(l, l) })));
      find.oninput = draw; draw();
      return [find, list];
    },
    view: () => [['', 'themeAuto'], ['light', 'themeLight'], ['dark', 'themeDark']].map(([v, k]) => item(T[k], () => { st.theme = v; theme(); api('settings', { theme: v }); }, { on: (st.theme || '') === v })),
    help: () => [item(T.formats, formats), hr(), item(T.upCheck, () => checkUpdate(true), { note: update ? update.version : '' }), hr(), item(T.about, about)],
  };
  $('menubar').replaceChildren(...Object.entries(menus).map(([k, fill]) => {
    const box = el('div', { class: 'menu' });
    const show = () => {
      closeMenus();
      box.classList.add('open'); btn.setAttribute('aria-expanded', 'true');
      box.append(el('div', { class: 'pop' + (k === 'language' || k === 'translator' ? ' wide' : ''), role: 'menu' }, ...fill()));
      box.querySelector('.pop input')?.focus();
    };
    const btn = el('button', { role: 'menuitem', 'aria-haspopup': 'true', 'aria-expanded': 'false',
      onclick: e => { e.stopPropagation(); box.classList.contains('open') ? closeMenus() : show(); },
      onmouseenter: () => { if (document.querySelector('.menu.open') && !box.classList.contains('open')) show(); } }, T[k]);
    box.append(btn); box.onclick = e => e.stopPropagation();
    return box;
  }));
}
function closeMenus() { document.querySelectorAll('.menu.open').forEach(m => { m.classList.remove('open'); m.firstChild.setAttribute('aria-expanded', 'false'); m.querySelector('.pop').remove(); }); }
document.addEventListener('click', closeMenus);
document.addEventListener('keydown', e => {
  const box = document.querySelector('.menu.open');
  if (box && ['Escape', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
    if (e.key === 'Escape') { const b = box.firstChild; closeMenus(); b.focus(); return; }
    if (e.target.matches('input') && /Left|Right/.test(e.key)) return;
    e.preventDefault();
    if (/Left|Right/.test(e.key)) {
      const all = [...document.querySelectorAll('.menu')], d = (e.key === 'ArrowRight') === (document.documentElement.dir !== 'rtl') ? 1 : -1;
      const n = all[(all.indexOf(box) + d + all.length) % all.length].firstChild; n.focus(); n.click(); return;
    }
    const items = [...box.querySelectorAll('.pop button:not(:disabled)')], i = items.indexOf(document.activeElement);
    items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !$('dlg').open) {
    if (e.code === 'KeyO') { e.preventDefault(); $('file').click(); }
    if (e.code === 'KeyS') { e.preventDefault(); if (active) saveOne(); }
  }
});
const dark = matchMedia('(prefers-color-scheme: dark)');
function theme() { document.documentElement.dataset.theme = st.theme || (dark.matches ? 'dark' : 'light'); }
dark.onchange = theme;

function dialog(...kids) {
  const d = $('dlg');
  d.className = ''; d.onclose = null; d.oncancel = null;
  d.replaceChildren(...kids); if (!d.open) d.showModal(); d.scrollTop = 0;
  return d;
}
function about() {
  dialog(el('img', { src: '/icon.png', alt: '' }), el('h2', {}, APP), el('p', { class: 'hint' }, `${T.version} ${st.version}`), el('p', {}, T.aboutText),
    el('p', { class: 'by' }, `${T.createdBy} Dovilis Malinauskas`), el('div', { class: 'acts' }, el('button', { class: 'btn main', onclick: () => $('dlg').close() }, T.close))).className = 'about';
}
function formats() {
  const list = [['SubRip', '.srt'], ['WebVTT', '.vtt'], ['SubStation Alpha', '.ass .ssa'], ['MicroDVD', '.sub .txt'], ['MPL2', '.txt .mpl'], ['SubViewer 1 / 2', '.sub .sbv'], ['TMPlayer', '.txt'], ['SAMI', '.smi .sami'], ['TTML / DFXP / iTunes', '.ttml .dfxp .itt .xml'], ['D-Cinema', '.xml'], ['Universal Subtitle Format', '.usf'], ['YouTube', '.srv1 .srv3 .json3 .sbv'], ['JSON / Whisper', '.json .tsv'], ['EBU STL', '.stl'], ['Spruce / DVD Studio Pro', '.stl'], ['Scenarist / MacCaption', '.scc .mcc'], ['MPlayer', '.sub .mpl'], ['AQTitle', '.aqt'], ['Phoenix', '.pjs'], ['PowerDivX', '.psb'], ['JACOsub', '.jss'], ['ZeroG / TurboTitler', '.zeg .tts'], ['DKS', '.dks'], ['QuickTime / RealText', '.txt .rt'], ['Adobe Encore / CSV', '.txt .csv'], ['Lyrics', '.lrc'], ['Matroska', '.mkv .mks .webm'], ['MP4 / QuickTime', '.mp4 .m4v .mov .3gp'], ['MPEG-TS / Blu-ray / DVB', '.ts .m2ts .mts'], ['DVD / MPEG', '.vob .mpg'], ['AVI / DivX', '.avi .divx'], ['Blu-ray PGS', '.sup'], ['DVD VobSub', '.idx + .sub'], ['DVD SUP', '.sup'], ['BDN', '.xml + .png']];
  dialog(el('h2', {}, T.formats), el('dl', { class: 'formats' }, ...list.flatMap(([a, b]) => [el('dt', {}, a), el('dd', { dir: 'ltr' }, b)])), el('div', { class: 'acts' }, el('button', { class: 'btn main', onclick: () => $('dlg').close() }, T.close)));
}
async function quit() {
  if (phone) return phone.quit();
  await api('quit').catch(() => {});
  document.body.replaceChildren(el('p', { class: 'bye' }, T.closed));
  window.close();
}

// ---- Translator dialog -----------------------------------------------------
const LABEL = { key: 'f_key', region: 'f_region', folder: 'f_folder', model: 'f_model', url: 'f_url', accessId: 'f_accessId', email: 'f_email' };
const NOT_CHAT = /embed|audio|realtime|image|tts|whisper|moderation|transcri|codex|live|veo|imagen|guard|rerank|ocr|vision-ocr|robotics|computer|dall|sora|lyria|aqa|video|instruct$/i;

function engineDialog(e, wanted) {
  let m = wanted || (e === engine ? mode : e.modes[0].id);
  const form = el('div', { class: 'form' });
  const short = e.short || e.name;
  const useBtn = el('button', { class: 'btn main', onclick: use }, T.use);
  const forget = el('button', { class: 'link', onclick: async () => { creds = (await api('settings', { engine: e.id, mode: m, forget: true })).creds; draw(); } }, T.forget);
  let inputs = {}, result;
  const values = () => Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.value.trim()]));
  const complete = () => Object.entries(inputs).every(([k, i]) => i.value.trim() || (k === 'key' && (creds[e.id + '/' + m]?.key || ['custom', 'libre'].includes(e.id))) || ['email', 'region'].includes(k) && e.id !== 'amazon');
  function say(s, cls) { result.textContent = s; result.className = 'result ' + (cls || ''); }

  async function loadModels() {
    say('…');
    try {
      let list = (await api('models', { engine: e.id, mode: m, creds: values() })).models.filter(x => !NOT_CHAT.test(x.id));
      if (m === 'freekey' && e.freeModels) list = list.filter(x => new RegExp(e.freeModels).test(x.id));
      const pick = () => {
        const good = e.prefer ? list.filter(x => new RegExp(e.prefer, 'i').test(x.id)) : list;
        const from = good.length ? good : list;
        return [...from].sort((a, b) => b.created - a.created || -a.id.localeCompare(b.id, 'en', { numeric: true }))[0]?.id || '';
      };
      const sel = el('select', { id: 'f_model' }, ...list.map(x => x.id).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).map(x => new Option(x, x)));
      if (!list.length) throw new Error(T.noFound);
      const old = inputs.model.value;
      sel.value = list.some(x => x.id === old) ? old : pick();
      sel.onchange = sync;
      inputs.model.replaceWith(sel); inputs.model = sel;
      say(T.checkOk, 'good'); sync();
    } catch (x) { say(x.message, 'bad'); }
  }
  async function check() {
    if (inputs.model && !inputs.model.value.trim()) return loadModels();
    say('…');
    try {
      const r = await api('translate', { engine: e.id, mode: m, creds: values(), from: 'en', to: 'fr', fromName: 'English', toName: 'French', texts: ['Good morning'] });
      say(`${T.checkOk}: Good morning → ${r.texts[0]}`, 'good');
    } catch (x) { say(x.message, 'bad'); }
  }
  function sync() { useBtn.disabled = !complete(); }
  async function use() {
    creds = (await api('settings', { engine: e.id, mode: m, creds: values() })).creds;
    engine = e; mode = m; $('dlg').close();
    drawEngine(); drawMenu(); loadAllowed();
  }
  function draw() {
    const md = e.modes.find(x => x.id === m), saved = creds[e.id + '/' + m] || {};
    const fields = m === 'manual' ? [] : md.fields || (m === 'nokey' ? [] : e.fields);
    inputs = {}; result = el('p', { class: 'result', role: 'status' });
    form.replaceChildren(...fields.map(f => {
      const i = el('input', { id: 'f_' + f, type: f === 'key' ? 'password' : 'text', autocomplete: 'off', spellcheck: false, oninput: sync });
      if (f === 'key') i.placeholder = saved.key ? `${saved.key}  ${T.keepKey}` : ''; else i.value = saved[f] ?? md.defaults?.[f] ?? '';
      inputs[f] = i;
      const label = e.id === 'amazon' && f === 'key' || e.id === 'papago' && f === 'key' || e.id === 'baidu' && f === 'key' ? T.f_secret : T[LABEL[f]];
      return el('div', { class: 'field' }, el('label', { htmlFor: 'f_' + f }, label), f === 'model' ? el('div', { class: 'inline' }, i, el('button', { class: 'btn', onclick: loadModels }, T.loadModels)) : i);
    }));
    const site = md.url && m !== 'manual' ? el('button', { class: 'btn', onclick: () => visit(md.url) }, m === 'local' ? T.getProgram : T.getKey) : null;
    if (md.limit) form.append(el('p', { class: 'hint' }, `${T.limit}: ${md.limit[0].toLocaleString(ui)} / ${new Intl.NumberFormat(ui, { style: 'unit', unit: 'day', unitDisplay: 'long' }).format(md.limit[1])}`));
    if (fields.length) {
      form.append(el('div', { class: 'inline' }, site, el('button', { class: 'btn', onclick: check }, T.check)), result);
      if (fields.includes('key')) form.append(el('p', { class: 'hint' }, T.keyNote));
      if (m === 'pro' && ['openai', 'claude', 'gemini', 'mistral', 'grok'].includes(e.id)) form.append(el('p', { class: 'hint' }, T.planNote));
    } else if (m === 'nokey') form.append(el('div', { class: 'inline' }, el('button', { class: 'btn', onclick: check }, T.check)), result);
    forget.hidden = !saved.key;
    sync();
  }
  const modes = el('div', { class: 'modes', role: 'radiogroup' }, ...e.modes.map(x => el('label', { class: 'mode' },
    el('input', { type: 'radio', name: 'mode', checked: x.id === m, onchange: () => { m = x.id; draw(); } }), el('b', {}, t(`m_${x.id}_t`)),
    el('span', { class: 'badge' + (x.id === 'pro' ? ' pro' : '') }, x.id === 'pro' ? T.pro : T.free), el('p', {}, t(`m_${x.id}_d`, { name: short })))));
  draw();
  dialog(el('h2', {}, t('modeQ', { name: short })), modes, form, el('div', { class: 'acts' }, forget, el('button', { class: 'btn', onclick: () => $('dlg').close() }, T.cancel), useBtn));
}
function drawEngine() {
  $('engineName').textContent = engine.short || engine.name;
  $('engineMode').textContent = mode === 'pro' ? T.pro : T.free;
  $('engineMode').className = 'badge' + (mode === 'pro' ? ' pro' : '');
}
$('engineBtn').onclick = e => { e.stopPropagation(); document.querySelectorAll('.menu')[2].firstChild.click(); };

async function loadAllowed() {
  allowed = engine.only ? new Set(engine.only) : null;
  drawLangs(); drawGo();
  if (!engine.langs) return;
  const id = engine.id;
  try {
    const r = await api('langs', { engine: id, mode, langs: Object.keys(LANGS) });
    if (id === engine.id && r.langs) { allowed = new Set(r.langs); drawLangs(); drawGo(); }
  } catch { /* the translation itself will show the error */ }
}

// ---- Target languages ------------------------------------------------------
const flat = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const match = (l, q) => !q.trim() || [langName(l), langName(l, l), LANGS[l], l].some(n => flat(n).includes(flat(q.trim())));
const can = l => !allowed || allowed.has(l);
const picked = () => ordered().filter(l => chosen.has(l) && can(l) && l !== $('from').value);
function drawLangs() {
  const list = ordered().filter(l => match(l, $('find').value));
  $('langs').replaceChildren(...list.map(l => el('label', { class: (can(l) ? '' : 'off') + (l === 'lt' && !$('find').value ? ' mark' : ''), title: can(l) ? '' : T.notSupported },
    el('input', { type: 'checkbox', checked: chosen.has(l) && can(l), disabled: !can(l), onchange: e => { e.target.checked ? chosen.add(l) : chosen.delete(l); drawGo(); } }), el('span', {}, langName(l)))));
  if (!list.length) $('langs').append(el('p', { class: 'none' }, T.noFound));
}
$('find').oninput = drawLangs;
$('selAll').onclick = () => { ordered().filter(l => match(l, $('find').value) && can(l)).forEach(l => chosen.add(l)); drawLangs(); drawGo(); };
$('selNone').onclick = () => { chosen.clear(); drawLangs(); drawGo(); };
$('from').onchange = drawGo;
function drawGo() {
  const n = picked().length;
  $('count').textContent = `${n} / ${Object.keys(LANGS).filter(can).length}`;
  $('go').textContent = running ? T.stop : n > 1 ? `${T.start} (${n})` : T.start;
  $('go').classList.toggle('stop', !!running);
}

// ---- Opening a file --------------------------------------------------------
function decode(bytes) {
  const pick = $('enc').value || 'auto';
  if (pick !== 'auto') return new TextDecoder(pick).decode(bytes);
  if (bytes[0] === 0xFF && bytes[1] === 0xFE) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xFE && bytes[1] === 0xFF) return new TextDecoder('utf-16be').decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { /* an older encoding */ }
  const src = $('from').value === 'auto' ? autoLang() : $('from').value;
  const old = { 'windows-1257': 'lt lv et', 'windows-1250': 'pl cs sk hu sl hr bs ro sq', 'windows-1251': 'ru uk be bg mk sr', 'windows-1253': 'el', 'windows-1254': 'tr az', 'windows-1255': 'he', 'windows-1256': 'ar fa ur', 'windows-1258': 'vi', 'windows-874': 'th', shift_jis: 'ja', gbk: 'zh-CN', big5: 'zh-TW', 'euc-kr': 'ko' };
  return new TextDecoder(Object.keys(old).find(k => old[k].split(' ').includes(src)) || 'windows-1252').decode(bytes);
}
const ext = f => (/\.([^.]+)$/.exec(f.name) || [, ''])[1].toLowerCase();
const stem = f => f.name.replace(/\.[^.]+$/, '').toLowerCase();
const PICS = /^(png|bmp|jpe?g|gif|webp|tiff?)$/;

// Finds out what the files are. Gives { format, cues } or { format, tracks }.
async function inspect(files) {
  const order = f => ext(f) === 'idx' ? 0 : ext(f) === 'xml' ? 1 : PICS.test(ext(f)) ? 9 : 2;
  const main = [...files].sort((a, b) => order(a) - order(b))[0], out = { main };
  const head = new Uint8Array(await main.slice(0, 2048).arrayBuffer());
  if (main.size > 700 << 20 || PICS.test(ext(main))) return out;
  const b = new Uint8Array(await main.arrayBuffer());
  const vob = (data, info) => ({ ...out, format: 'VobSub', tracks: Object.entries(vobsub(data, info)).map(([k, cues]) => ({ label: '', lang: info.tracks?.[k]?.lang || '', image: true, cues })) });
  if (ext(main) === 'idx') {
    const pair = files.find(f => ext(f) === 'sub' && stem(f) === stem(main)) || files.find(f => ext(f) === 'sub');
    if (!pair) throw new Error(t('needPair', { name: `${main.name} + ${main.name.replace(/idx$/i, 'sub')}` }));
    return vob(new Uint8Array(await pair.arrayBuffer()), idx(new TextDecoder('windows-1252').decode(b)));
  }
  if (b[0] === 0x50 && b[1] === 0x47 && b[2] < 0x80 && ext(main) === 'sup') return { ...out, format: 'Blu-ray PGS', image: true, cues: sup(b) };
  if (isDvdSup(b) && ext(main) === 'sup') return { ...out, format: 'DVD SUP', image: true, cues: dvdSup(b) };
  if (isEbu(b)) return { ...out, format: 'EBU STL', cues: ebu(b) };
  const r = readText(decode(b), main.name, parseFloat($('fps').value) || 0);
  if (!r) return out;
  if (r.images) {
    const need = r.images.flatMap(c => c.files), has = new Map(files.map(f => [f.name.toLowerCase(), f]));
    need.forEach(p => p.blob = has.get(p.name.split(/[\\/]/).pop().toLowerCase()));
    if (need.some(p => !p.blob)) throw new Error(t('needPair', { name: `${main.name} + ${need.find(p => !p.blob).name}…` }));
    return { ...out, format: r.format, image: true, lang: r.lang, cues: r.images.map(c => ({ start: c.start, end: c.end, text: '', image: { files: c.files } })) };
  }
  return { ...out, text: true, ...r };
}
const OLD = { ger: 'de', fre: 'fr', dut: 'nl', cze: 'cs', gre: 'el', rum: 'ro', chi: 'zh-CN', zh: 'zh-CN', zho: 'zh-CN', per: 'fa', slo: 'sk', ice: 'is', alb: 'sq', arm: 'hy', baq: 'eu', geo: 'ka', may: 'ms', mac: 'mk', wel: 'cy', bur: 'my', nb: 'no', nn: 'no', nob: 'no', iw: 'he', tl: 'fil', in: 'id' };
function toLang(c) {
  if (!c) return ''; c = c.toLowerCase();
  if (OLD[c]) return OLD[c];
  try { const l = new Intl.Locale(c).language; return LANGS[OLD[l] || l] ? OLD[l] || l : ''; } catch { return ''; }
}
// Asks for the track and, for picture subtitles, for the language in the pictures.
function choose(r) {
  const tracks = r.tracks, need = tr => tr?.image || r.image;
  if (!need(tracks?.[0]) && !(tracks?.length > 1)) return Promise.resolve({ track: tracks?.[0] || r, lang: '' });
  return new Promise(ok => {
    const all = tracks || [r];
    const tr = el('select', { id: 'pickTrack' }, ...all.map((x, i) => new Option([`${i + 1}.`, toLang(x.lang) ? langName(toLang(x.lang)) : x.lang, x.label, `(${[x.kind, x.cues.length].filter(Boolean).join(', ')})`].filter(Boolean).join(' '), i)));
    const lang = el('select', { id: 'pickLang' }, ...ordered().filter(l => OCR[l]).map(l => new Option(langName(l), l)));
    const box = el('div', { class: 'form' }, el('p', { class: 'hint' }, T.picInfo), el('div', { class: 'field' }, el('label', { htmlFor: 'pickLang' }, T.picLang), lang));
    const sync = () => { const x = all[tr.value]; box.hidden = !need(x); const f = $('from').value; lang.value = [toLang(x.lang), f, 'en'].find(l => OCR[l]); };
    tr.onchange = sync; sync();
    const best = all.findIndex(x => ['en', autoLang()].includes(toLang(x.lang))); if (best > 0) { tr.value = best; sync(); }
    let done = null;
    dialog(el('h2', {}, T.pickTitle), el('div', { class: 'form' }, all.length > 1 ? el('div', { class: 'field' }, el('label', { htmlFor: 'pickTrack' }, T.track), tr) : null, box),
      el('div', { class: 'acts' }, el('button', { class: 'btn', onclick: () => $('dlg').close() }, T.cancel), el('button', { class: 'btn main', onclick: () => { const x = all[tr.value]; done = { track: x, lang: need(x) ? lang.value : '' }; $('dlg').close(); } }, T.next))).onclose = () => ok(done);
  });
}
let opening = 0;

// ---- Subtitles inside a film -------------------------------------------------
async function loadFilm(files, kind, mine) {
  const parts = files.filter(f => /\.vob$/i.test(f.name)).sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
  const main = kind === 'MPEG' && parts.length > 1 ? new File(parts, parts[0].name) : files.find(f => VIDEO.test(ext(f))) || files[0];
  const bar = el('i'), d = dialog(el('h2', {}, T.filmReading), el('p', { class: 'film-name', dir: 'auto' }, main.name), el('div', { class: 'bar' }, bar),
    el('div', { class: 'acts' }, el('button', { class: 'btn', onclick: () => d.close() }, T.cancel)));
  let stop = false; d.onclose = () => { stop = true; }; bar.style.width = '0%';
  let tracks;
  try {
    tracks = await tracksOf(main, kind, p => { if (stop || mine !== opening) throw new DOMException('', 'AbortError'); bar.style.width = Math.min(100, p * 100) + '%'; });
  } catch (x) { if (x.name === 'AbortError') return; d.onclose = null; d.close(); return toast(x.message, 8000); }
  if (stop || mine !== opening) return;
  film = { name: main.name, format: kind, tracks: tracks.map(x => ({ ...x, cues: finish(x.cues) })).filter(x => x.cues.length || x.unknown) };
  $('filmList').hidden = false; $('filmList').title = film.name;
  filmDialog();
}
const trackLang = x => toLang(x.lang) ? langName(toLang(x.lang)) : '';
function trackFile(x, end) {
  const same = film.tracks.filter(y => y.lang === x.lang), s = film.name.replace(/\.[^.]{1,5}$/, '');
  return [s, toLang(x.lang) || x.lang, same.length > 1 ? same.indexOf(x) + 1 : ''].filter(Boolean).join('.') + end;
}
function filmDialog() {
  const d = dialog(el('h2', {}, T.filmTitle), el('p', { class: 'film-name', dir: 'auto' }, film.name),
    film.tracks.length ? el('ol', { class: 'tracks' }, ...film.tracks.map((x, i) => {
      const acts = el('span', { class: 'do' });
      const save = (end, blob, type) => el('button', { class: 'btn', onclick: async e => { const b = e.currentTarget, n = await saveBlob(blob(), trackFile(x, end), type, end); if (n) b.textContent = `✓ ${t('download', { name: end })}`; } }, t('download', { name: end }));
      let pic = null;
      if (x.image) {
        pic = el('select', { 'aria-label': T.picLang }, ...ordered().filter(l => OCR[l]).map(l => new Option(langName(l), l)));
        pic.value = [toLang(x.lang), $('from').value, 'en'].find(l => OCR[l]);
        if (x.raw) acts.append(save('.sup', () => supFile(x.raw), 'application/octet-stream'));
      } else if (!x.unknown) acts.append(save('.srt', () => new Blob([build(x.cues, x.cues.map(c => c.text))], { type: 'application/x-subrip' }), 'application/x-subrip'));
      if (pic) acts.append(pic);
      if (!x.unknown) acts.append(el('button', { class: 'btn main', onclick: () => { const l = pic?.value || ''; $('dlg').close(); openDoc({ name: film.name, format: `${film.format} ${x.kind}`, files: null, cues: x.cues.map(c => ({ ...c })), lang: l }, x.lang); } }, pic ? T.filmRead : T.start));
      return el('li', {}, el('span', { class: 'what' }, el('b', {}, `${i + 1}. ${trackLang(x) || x.lang || T.filmLang}`),
        el('small', {}, [x.label, x.kind, x.unknown ? T.filmUnknown : t('cues', { n: x.cues.length }), pic ? T.filmPic : ''].filter(Boolean).join(' · '))), acts);
    })) : el('p', {}, T.filmNone),
    el('div', { class: 'acts' }, el('button', { class: 'btn', onclick: () => $('film').click() }, T.filmOther), el('button', { class: 'btn', onclick: () => d.close() }, T.close)));
  d.className = 'film';
}
$('filmBtn').onclick = $('filmGet').onclick = () => $('film').click();
$('filmList').onclick = filmDialog;
$('film').onchange = e => { const l = [...e.target.files]; e.target.value = ''; loadFiles(l); };

async function loadFiles(list, again) {
  const files = [...list]; if (!files.length) return;
  const mine = ++opening;
  if (!again) { $('enc').value = 'auto'; $('fps').value = 'auto'; }
  const kinds = await Promise.all(files.map(async f => container(new Uint8Array(await f.slice(0, 2048).arrayBuffer())))), k = kinds.findIndex(Boolean);
  if (mine !== opening) return;
  if (k >= 0 && !files.some(f => ext(f) === 'idx')) return loadFilm([files[k], ...files.filter((_, i) => i !== k && kinds[i])], kinds[k], mine);
  const slow = setTimeout(() => toast(T.opening, 60000), 400);
  let r;
  try { r = await inspect(files); } catch (x) { clearTimeout(slow); return toast(x.message, 8000); }
  clearTimeout(slow); $('toast').classList.remove('on');
  if (mine !== opening) return;
  r.tracks = r.tracks?.map(x => ({ ...x, cues: finish(x.cues) })).filter(x => x.cues.length); if (r.cues) r.cues = finish(r.cues);
  if (!(r.tracks?.length || r.cues?.length)) return VIDEO.test(ext(r.main)) ? loadFilm(files, 'other', mine) : toast(T.badFile);
  const c = await choose(r); if (!c || mine !== opening) return;
  openDoc({ name: r.main.name, format: r.format, files, cues: c.track.cues, lang: c.lang }, again ? '' : c.track.lang, r);
}
function openDoc(d, lang, r = {}) {
  running?.abort(); doc = d;
  if (d.lang) $('from').value = d.lang; else if (toLang(lang)) $('from').value = toLang(lang);
  results = new Map(); active = null; cur = 0; makePlans();
  $('empty').hidden = true; $('show').hidden = false; $('encBox').hidden = !r.text; $('fpsBox').hidden = !r.fps;
  $('fname').textContent = `${d.name}  ·  ${d.format}`;
  drawTabs(); drawTable(); drawScreen(); drawGo();
  if (unread().length) readPictures();
}
function makePlans() {
  doc.plans = doc.cues.map(plan); doc.segs = [];
  doc.plans.forEach((p, c) => p.parts.forEach((text, i) => doc.segs.push({ c, i, text })));
}
// After a correction in the original only the corrected lines are translated again.
function replan() {
  const fresh = doc.changed; doc.changed = null; if (!fresh?.size) return;
  const before = doc.segs; makePlans();
  for (const [l, r] of results) {
    const n = newResult(r.key), have = new Map(before.map((s, k) => [s.c + '/' + s.i, r.seg[k]]));
    doc.segs.forEach((s, k) => { if (!fresh.has(s.c)) n.seg[k] = have.get(s.c + '/' + s.i) ?? null; });
    r.texts.forEach((x, c) => { if (!fresh.has(c)) n.texts[c] = x; });
    n.err = r.err; n.status = r.status === 'done' && n.seg.some(x => x == null) ? 'stopped' : r.status;
    results.set(l, n);
  }
  drawTabs(); if (active) paint([...fresh]);
}
const unread = () => doc ? doc.cues.filter(c => c.image && !c.read) : [];
async function readPictures() {
  const d = doc, ctl = running = new AbortController(), total = d.cues.length;
  d.readErr = ''; d.reading = total - unread().length; drawGo(); drawTabs();
  try {
    await read(unread(), d.lang, token, (n, c) => {
      c.read = true; if (doc !== d) return;
      d.reading++; const i = d.cues.indexOf(c), cell = $('table').children[i + 1]?.children[1];
      if (cell) cell.textContent = plain(c.text);
      drawTabs(); if (i === cur) drawScreen();
    }, ctl.signal);
    if (doc === d) {
      const keep = d.cues.filter(c => c.text.trim()); if (keep.length) d.cues = keep;
      cur = 0; makePlans(); toast(T.readDone, 6000);
    }
  } catch (x) { if (doc === d) { makePlans(); d.readErr = ctl.signal.aborted ? T.stopped : x?.message || String(x); } }
  finally { d.reading = null; if (running === ctl) running = null; if (doc === d) { drawTable(); drawScreen(); } drawGo(); drawTabs(); drawMenu(); }
}
$('enc').onchange = $('fps').onchange = () => doc?.files && loadFiles(doc.files, true);
$('choose').onclick = () => $('file').click();
$('file').onchange = e => { const l = [...e.target.files]; e.target.value = ''; loadFiles(l); };
let depth = 0;
addEventListener('dragenter', e => { e.preventDefault(); depth++; $('dropveil').hidden = false; });
addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; $('dropveil').hidden = true; } });
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); depth = 0; $('dropveil').hidden = true; loadFiles(e.dataTransfer.files); });

// ---- Translating -----------------------------------------------------------
const LIMIT = { google: [60, 1800, 2], mymemory: [1, 480, 2], deepl: [50, 8000, 2], microsoft: [80, 9000, 2], libre: [20, 3000, 1], yandex: [80, 9000, 2], amazon: [10, 5000, 3], modernmt: [50, 8000, 2], papago: [10, 4000, 2], baidu: [30, 1500, 1], openai: [40, 4000, 3], claude: [40, 4000, 3] };
const promptName = l => l === 'auto' ? '' : LANGS[l];

function batches(todo, segs, [maxN, maxC]) {
  const out = []; let b = [], n = 0;
  for (const k of todo) {
    const len = segs[k].text.length;
    if (b.length && (b.length >= maxN || n + len > maxC)) { out.push(b); b = []; n = 0; }
    b.push(k); n += len + 1;
  }
  if (b.length) out.push(b);
  return out;
}
function refresh(r, ks) {
  for (const c of new Set(ks.map(k => doc.segs[k].c))) {
    const own = r.byCue[c];
    if (own.every(k => r.seg[k] != null)) r.texts[c] = join(doc.plans[c], own.map(k => r.seg[k]));
  }
}
function newResult(key) {
  const byCue = doc.cues.map(() => []); doc.segs.forEach((s, k) => byCue[s.c].push(k));
  const r = { status: 'waiting', seg: doc.segs.map(s => needs(s.text) ? null : s.text), texts: doc.cues.map(c => c.text ? null : ''), byCue, err: '', key };
  refresh(r, [...doc.segs.keys()]);
  return r;
}
const share = r => r.seg.length ? r.seg.filter(x => x != null).length / r.seg.length : 1;

async function start(only) {
  if (running) return running.abort();
  if (!doc) { toast(T.needFile); return $('file').click(); }
  if (unread().length) return readPictures();
  replan();
  const list = only ? [only] : picked();
  if (!list.length) return toast(T.needLang);
  const from = $('from').value, key = `${engine.id}/${mode}/${from}`, d = doc;
  const work = list.filter(l => { const r = results.get(l); return !(r && r.status === 'done' && r.key === key); });
  for (const l of work) {
    const old = results.get(l);
    if (old && old.status !== 'done') { old.status = 'waiting'; old.err = ''; old.key = key; } else results.set(l, newResult(key));
  }
  if (!results.has(active) || work.length && !work.includes(active)) active = (work[0] || list[0]);
  drawTabs(); drawTable(); drawScreen();
  const ctl = running = new AbortController(); drawGo();
  try {
    for (const l of work) {
      const r = results.get(l);
      r.status = 'working'; drawTabs();
      try {
        if (mode === 'manual') await byHand(l, r, from, ctl.signal);
        else await byApi(l, r, from, ctl.signal);
        r.status = 'done';
      } catch (x) {
        if (ctl.signal.aborted) break;
        r.status = 'error'; r.err = x.message;
        // A wrong key or used-up limit would fail in every language: stop and show it.
        if (/HTTP (401|402|403|429)|MyMemory (403|429)|no model/.test(x.message)) { drawTabs(); break; }
      }
      if (doc === d) drawTabs();
    }
  } finally {
    if (running === ctl) running = null;
    if (doc === d) for (const l of work) { const r = results.get(l); if (['waiting', 'working'].includes(r.status)) r.status = 'stopped'; }
    drawGo(); drawTabs(); drawMenu();
    if (doc === d && list.every(l => results.get(l).status === 'done')) toast(T.doneAll);
  }
}
async function byApi(l, r, from, signal) {
  const lim = engine.group === 'local' ? [15, 1500, 1] : LIMIT[engine.kind];
  const e = engine, m = mode, segs = doc.segs;
  const todo = batches(r.seg.map((x, k) => x == null ? k : -1).filter(k => k >= 0), segs, lim);
  let bad = null;
  await Promise.all(Array.from({ length: lim[2] }, async () => {
    while (todo.length && !bad) {
      const b = todo.shift();
      try {
        const a = await api('translate', { engine: e.id, mode: m, from, to: l, fromName: promptName(from), toName: LANGS[l], texts: b.map(k => segs[k].text) }, signal);
        signal.throwIfAborted();
        b.forEach((k, i) => r.seg[k] = a.texts[i]);
        refresh(r, b); drawTabs(); if (l === active) paint(b.map(k => segs[k].c));
      } catch (x) { bad ||= x; }
    }
  }));
  if (bad) throw bad;
}
function byHand(l, r, from, signal) {
  const segs = doc.segs, name = engine.short || engine.name, url = engine.modes.find(x => x.id === 'manual').url;
  const parts = batches(r.seg.map((x, k) => x == null ? k : -1).filter(k => k >= 0), segs, [120, 7000]);
  return new Promise(async (ok, no) => {
    const stop = () => { running?.abort(); no(new Error('stopped')); };
    signal.addEventListener('abort', () => { if ($('dlg').open) $('dlg').close(); no(new Error('stopped')); });
    for (let p = 0; p < parts.length; p++) {
      const b = parts[p];
      const { text } = await api('prompt', { engine: engine.id, mode, to: l, fromName: promptName(from), toName: LANGS[l], texts: b.map(k => segs[k].text) });
      await new Promise(next => {
        const area = el('textarea', { id: 'answer', dir: 'auto', spellcheck: false }), msg = el('p', { class: 'result bad', role: 'status' });
        const copy = el('button', { class: 'btn main', onclick: async () => { await navigator.clipboard.writeText(text); copy.textContent = T.copied; setTimeout(() => copy.textContent = T.copy, 1800); } }, T.copy);
        const go = () => {
          const got = numbered(area.value, b.length);
          b.forEach((k, i) => { if (got[i]) r.seg[k] = got[i]; });
          refresh(r, b); drawTabs(); if (l === active) paint(b.map(k => segs[k].c));
          const miss = b.filter(k => r.seg[k] == null).length;
          if (miss) msg.textContent = t('manMissing', { n: miss }); else next();
        };
        const d = dialog(el('h2', {}, t('manTitle', { name })), el('p', { class: 'hint' }, [langName(l), parts.length > 1 ? t('part', { a: p + 1, b: parts.length }) : ''].filter(Boolean).join(' · ')), el('br'),
          el('ol', { class: 'steps' }, el('li', {}, T.man1, el('div', { class: 'inline' }, copy, el('button', { class: 'btn', onclick: () => visit(url) }, t('openSite', { name })))), el('li', {}, T.man2),
            el('li', {}, el('label', { htmlFor: 'answer' }, T.man3), area, msg)),
          el('div', { class: 'acts' }, el('button', { class: 'btn', onclick: stop }, T.stop), el('button', { class: 'btn main', onclick: go }, T.next)));
        d.oncancel = e => { e.preventDefault(); stop(); };
      });
      if (signal.aborted) return;
    }
    $('dlg').close(); ok();
  });
}
function numbered(s, n) {
  const got = []; let last = -1;
  for (const line of s.replace(/\r/g, '').split('\n')) {
    const m = /^\s*\**\\?\[(\d+)\\?\]\**\s?(.*)$/.exec(line);
    if (m && +m[1] >= 1 && +m[1] <= n) { last = m[1] - 1; got[last] = m[2].trim(); }
    else if (last >= 0 && line.trim() && !line.trim().startsWith('```')) got[last] += ' ' + line.trim();
  }
  return got;
}
$('go').onclick = () => { start(); if (innerWidth <= 760 && doc) document.querySelector('.work').scrollIntoView({ behavior: 'smooth' }); };

// ---- Results ---------------------------------------------------------------
function drawTabs() {
  const box = $('tabs'), have = new Map([...box.children].map(b => [b.dataset.l, b]));
  for (const [l, b] of have) if (!results.has(l)) b.remove();
  for (const [l, r] of results) {
    let b = have.get(l);
    if (!b) { b = el('button', { role: 'tab', onclick: () => { active = l; drawTabs(); drawTable(); drawScreen(); drawMenu(); } }, el('span'), el('small'), el('i')); b.dataset.l = l; box.append(b); }
    b.className = r.status; b.setAttribute('aria-selected', l === active);
    b.children[0].textContent = langName(l);
    b.children[1].textContent = r.status === 'working' ? Math.floor(share(r) * 100) + ' %' : T[r.status];
    b.children[2].style.width = share(r) * 100 + '%';
  }
  const r = results.get(active), n = $('notice');
  n.className = 'notice';
  if (doc?.reading != null) {
    n.hidden = false; n.className = 'notice info';
    const p = el('i'); p.style.width = doc.reading / doc.cues.length * 100 + '%';
    n.replaceChildren(el('span', {}, t('reading', { a: doc.reading, b: doc.cues.length })), el('div', { class: 'bar' }, p));
  } else if (doc?.readErr && unread().length) {
    n.hidden = false; n.replaceChildren(el('span', {}, doc.readErr), el('button', { class: 'btn', onclick: readPictures }, T.retry));
  } else n.hidden = !(r && ['error', 'stopped'].includes(r.status));
  if (!n.hidden && doc?.reading == null && !(doc?.readErr && unread().length)) n.replaceChildren(el('span', {}, r.err || T.stopped), el('button', { class: 'btn', disabled: !!running, onclick: () => start(active) }, T.retry));
  $('saveOne').hidden = !(r && r.texts.some(Boolean)); $('saveAll').hidden = finished().length < 2;
  $('saveSrc').hidden = !doc || doc.format.startsWith('SubRip') || unread().length > 0;
  $('cues').textContent = doc ? t('cues', { n: doc.cues.length }) : '';
}
function drawTable() {
  const box = $('table'); box.replaceChildren(); if (!doc) return;
  const r = results.get(active);
  const f = document.createDocumentFragment();
  f.append(el('div', { class: 'th' }, el('span'), el('span', {}, T.original), el('span', {}, active ? `${T.translation}: ${langName(active)}` : T.translation)));
  doc.cues.forEach((c, i) => {
    const row = el('div', { class: 'cue' + (i === cur ? ' on' : '') }, el('time', {}, stamp(c.start, '.')), el('div', { dir: 'auto' }, plain(c.text)), el('div', { dir: 'auto' }));
    row.dataset.i = i; f.append(row);
  });
  box.append(f);
  if (!unread().length) for (const e of box.querySelectorAll('.cue')) e.children[1].contentEditable = 'plaintext-only';
  if (r) paint([...doc.cues.keys()]);
}
function paint(list) {
  const r = results.get(active), rows = $('table').children;
  for (const c of list) {
    const cell = rows[c + 1]?.lastChild; if (!cell || cell === document.activeElement) continue;
    cell.textContent = r.texts[c] ?? '';
    if (r.texts[c] != null) cell.contentEditable = 'plaintext-only';
  }
  if (list.includes(cur)) drawScreen();
}
$('table').onclick = e => { const row = e.target.closest('.cue'); if (row) select(+row.dataset.i); };
$('table').addEventListener('focusin', e => { const row = e.target.closest('.cue'); if (row) select(+row.dataset.i); });
$('table').oninput = e => { const row = e.target.closest('.cue'); const i = +row.dataset.i, x = e.target.innerText.replace(/\n+$/, '');
  if (e.target === row.children[1]) { doc.cues[i].text = x; (doc.changed ||= new Set()).add(i); } else results.get(active).texts[i] = x;
  drawScreen(); };
$('table').addEventListener('focusout', () => { if (!running && doc) replan(); });
function select(i, scroll) {
  const rows = $('table').children;
  rows[cur + 1]?.classList.remove('on'); cur = i; rows[cur + 1]?.classList.add('on');
  if (scroll) rows[cur + 1]?.scrollIntoView({ block: 'center' });
  drawScreen();
}
function drawScreen() {
  if (!doc) return;
  const c = doc.cues[cur], tr = results.get(active)?.texts[cur];
  showPicture(c);
  $('s1').textContent = tr && !c.image ? plain(c.text) : ''; $('s2').textContent = plain(tr || c.text);
  $('ftime').textContent = `${stamp(c.start, '.')} → ${stamp(c.end, '.')}`;
  const cv = $('line'), w = cv.clientWidth, h = cv.clientHeight, k = devicePixelRatio;
  cv.width = w * k; cv.height = h * k;
  const g = cv.getContext('2d'); g.scale(k, k);
  g.fillStyle = '#00000059'; g.fillRect(0, 0, w, h);
  const total = Math.max(...doc.cues.map(x => x.end)) || 1, x = ms => ms / total * w, r = results.get(active);
  doc.cues.forEach((q, i) => { g.fillStyle = r?.texts[i] ? '#ffd84a99' : '#ffffff4d'; g.fillRect(x(q.start), 11, Math.max(1, x(q.end - q.start) - .5), h - 20); });
  g.fillStyle = '#fff'; g.fillRect(x(c.start) - 1, 5, Math.max(3, x(c.end - c.start) + 2), h - 10);
}
let shownPic = null;
async function showPicture(c) {
  const p = $('pic'); if (!c.image) { p.hidden = true; shownPic = null; return; }
  if (shownPic === c) return; shownPic = c;
  const x = await draw(c.image); if (shownPic !== c) return;
  p.width = x.width; p.height = x.height; p.getContext('2d').drawImage(x, 0, 0); p.hidden = false;
}
$('line').onpointerdown = e => { $('line').setPointerCapture(e.pointerId); seek(e); };
$('line').onpointermove = e => { if (e.buttons) seek(e); };
function seek(e) {
  const total = Math.max(...doc.cues.map(x => x.end)), at = e.offsetX / $('line').clientWidth * total;
  let best = 0; doc.cues.forEach((c, i) => { if (Math.abs((c.start + c.end) / 2 - at) < Math.abs((doc.cues[best].start + doc.cues[best].end) / 2 - at)) best = i; });
  select(best, true);
}
$('line').onkeydown = e => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d && doc.cues[cur + d]) { e.preventDefault(); select(cur + d, true); } };
new ResizeObserver(() => drawScreen()).observe($('screen'));

// ---- Saving ----------------------------------------------------------------
const finished = () => [...results].filter(([, r]) => r.status === 'done').map(([l]) => l);
const base = () => { const s = doc.name.replace(/\.[^.]{1,5}$/, ''), m = /^(.*)\.([a-z]{2,3}(-[A-Za-z]{2,4})?)$/.exec(s); return m && LANGS[m[2]] ? m[1] : s; };
const fileName = l => `${base()}.${l}.srt`;
// The Android app opens web pages and saves files through its own window.
const phone = window.Android;
const visit = url => phone ? phone.open(url) : api('open', { url });
async function saveBlob(blob, name, type, ext) {
  if (phone) {
    const data = await new Promise(f => { const r = new FileReader(); r.onload = () => f(r.result.slice(r.result.indexOf(',') + 1)); r.readAsDataURL(blob); });
    const saved = await new Promise(f => { window.androidSaved = f; phone.save(name, data); });
    if (saved) toast(t('savedAs', { name: saved })); return saved;
  }
  if (window.showSaveFilePicker) {
    try {
      const h = await showSaveFilePicker({ suggestedName: name, types: [{ accept: { [type]: [ext] } }] });
      const w = await h.createWritable(); await w.write(blob); await w.close();
      toast(t('savedAs', { name: h.name })); return h.name;
    } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = el('a', { href: URL.createObjectURL(blob), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  toast(t('savedAs', { name })); return name;
}
const output = l => build(doc.cues, results.get(l).texts);
function saveOne() { const r = results.get(active); if (r?.texts.some(Boolean)) saveBlob(new Blob([output(active)], { type: 'application/x-subrip' }), fileName(active), 'application/x-subrip', '.srt'); }
function saveSrc() { saveBlob(new Blob([build(doc.cues, doc.cues.map(c => c.text))], { type: 'application/x-subrip' }), `${base()}.srt`, 'application/x-subrip', '.srt'); }
async function saveAll() {
  const list = finished(); if (!list.length) return;
  const files = list.map(l => ({ name: fileName(l), text: output(l) }));
  saveBlob(await api('zip', files), `${base()}.zip`, 'application/zip', '.zip');
}
$('saveSrc').onclick = saveSrc; $('saveOne').onclick = saveOne; $('saveAll').onclick = saveAll;

// ---- Updates ---------------------------------------------------------------
// The program only looks for a new version; nothing is downloaded until the user agrees.
let update = null;
async function checkUpdate(asked) {
  let r;
  try { r = await api('update/check'); } catch { if (asked) toast(T.upFail, 6000); return; }
  update = r.version ? r : null; drawMenu();
  if (!update) { if (asked) toast(T.upNone, 5000); return; }
  if (!asked && ($('dlg').open || running)) { setTimeout(checkUpdate, 60e3, false); return; }   // busy: tell a little later
  const close = () => $('dlg').close(), page = el('button', { class: 'btn' + (r.auto ? '' : ' main'), onclick: () => { visit('https://github.com/DyvasLTU/visu-subtitru-vertejas/releases'); close(); } }, T.upPage);
  const notes = r.notes.replace(/\r/g, '').replace(/^#+\s*/gm, '').replace(/\*\*/g, '').replace(/^\s*[-*]\s+/gm, '• ').trim();
  dialog(el('h2', {}, t('upTitle', { name: r.version })), el('p', { class: 'hint' }, t('upHave', { name: st.version })), notes ? el('div', { class: 'notes', dir: 'auto' }, notes) : null, el('p', {}, r.auto ? T.upAsk : T.upManual),
    el('div', { class: 'acts' }, el('button', { class: 'btn', onclick: close }, T.upLater), r.auto ? el('button', { class: 'btn main', onclick: installUpdate }, T.upYes) : page));
}
async function installUpdate() {
  const text = el('p', {}, T.upGet.replace(/:.*$/, '…')), bar = el('i'), d = dialog(el('h2', {}, t('upTitle', { name: update.version })), text, el('div', { class: 'bar' }, bar));
  d.oncancel = e => e.preventDefault();
  const mb = n => (n / 1e6).toLocaleString(ui, { maximumFractionDigits: 1, minimumFractionDigits: 1 });
  try {
    await api('update/start');
    for (;;) {
      const s = await api('update/state');
      if (s.step === 'error') throw new Error(s.error);
      if (s.step === 'ready') break;
      text.textContent = s.step === 'install' ? T.upInstall : t('upGet', { a: mb(s.got), b: mb(s.size) }); bar.style.width = s.got / s.size * 100 + '%';
      await new Promise(f => setTimeout(f, 250));
    }
    if (phone) { // the phone asks once more, then closes the app and installs the new one
      await new Promise((ok, no) => { window.androidInstall = e => e ? no(new Error(e)) : ok(); phone.install(); });
      return $('dlg').close();
    }
    text.textContent = T.upReady; bar.style.width = '100%';
    await api('update/restart');
    setTimeout(() => { document.body.replaceChildren(el('p', { class: 'bye' }, T.closed)); window.close(); }, 1200);
  } catch (x) {
    dialog(el('h2', {}, T.upCheck.replace('…', '')), el('p', {}, t('upError', { name: x.message })), el('div', { class: 'acts' }, el('button', { class: 'btn', onclick: () => $('dlg').close() }, T.close),
      el('button', { class: 'btn main', onclick: () => visit('https://github.com/DyvasLTU/visu-subtitru-vertejas/releases') }, T.upPage)));
  }
}

// ---- Start -----------------------------------------------------------------
new EventSource('/api/alive?t=' + token);   // tells the program that its window is open
theme();
applyUI('en', table.en);
chosen.add(autoLang() === 'en' ? 'lt' : autoLang());
loadAllowed();
await setUI(st.uiLang || '', false);
document.title = APP;
if (st.files) loadFiles(st.files.map(f => new File([Uint8Array.from(atob(f.data), c => c.charCodeAt(0))], f.name)));
document.body.dataset.ready = '1';
setTimeout(checkUpdate, 1500, false); setInterval(checkUpdate, 24 * 3600e3, false);
