// Loads the live World Days event database + date engine straight from the site's bundle.js,
// so reminders always use exactly the same data and date rules (Gregorian, Hijri Umm al-Qura, Easter, Hebrew...).
//
// The bundle builds ALL_EVENTS in stages: a base list, then many later blocks that push more events
// (national days, expos, seasons...). So we run the WHOLE bundle in a sandbox where every browser API
// (document, window, DOM, timers...) is a harmless stub. UI code never runs (its event listeners never fire),
// but every data block does, giving exactly the list the site shows. Links come from the site's own compute().
import vm from 'node:vm';

export const BUNDLE_URL = 'https://worlddays.info/wp-content/themes/worlddays/assets/bundle.js';

// Old method (base list only) kept as a fallback if the full run ever fails.
export function sliceEngine(src) {
  const dataStart = src.indexOf('const SOURCES');
  const dataEndMarker = src.indexOf('const ALL_EVENTS');
  const dataEnd = src.indexOf(';', dataEndMarker) + 1;
  const engStart = src.indexOf('const MS = 86400000');
  const engEndFn = src.indexOf('function nextOccurrence');
  const engEnd = src.indexOf('\n}', engEndFn) + 2;
  if ([dataStart, dataEndMarker, engStart, engEndFn].some(i => i < 0) || engEnd < 2) {
    throw new Error('bundle.js layout changed: could not locate data/engine blocks');
  }
  return src.slice(dataStart, dataEnd) + '\n' + src.slice(engStart, engEnd);
}

const slugOfFn = e => e.en.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

function makeStub() {
  let p;
  p = new Proxy(function () {}, {
    get(t, k) {
      if (k === Symbol.toPrimitive) return () => '';
      if (k === Symbol.iterator) return function* () {};
      if (typeof k === 'symbol') return undefined;
      if (k === 'then') return undefined;
      if (k === 'length') return 0;
      if (k === 'valueOf') return () => 0;
      if (k === 'toString') return () => '';
      return p;
    },
    apply: () => p, construct: () => p, set: () => true, has: () => true,
  });
  return p;
}

// Names that must be stubbed even if the runtime happens to define them
const BROWSER = new Set(['window', 'self', 'document', 'localStorage', 'sessionStorage', 'location', 'navigator',
  'history', 'fetch', 'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'requestAnimationFrame',
  'addEventListener', 'removeEventListener', 'IntersectionObserver', 'MutationObserver', 'ResizeObserver',
  'matchMedia', 'alert', 'scrollTo', 'getComputedStyle', 'HTMLElement', 'Element', 'Node', 'CustomEvent', 'Event',
  'globalThis', 'process', 'require', 'module', 'console']);

function loadFull(src) {
  const stub = makeStub();
  const store = new Map();
  const ls = { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
  const special = {
    localStorage: ls, sessionStorage: ls,
    location: { search: '', hash: '', pathname: '/', origin: 'https://worlddays.info', href: 'https://worlddays.info/' },
    console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
  };
  const ctx = vm.createContext({});
  const ctxHas = k => vm.runInContext(`typeof globalThis[${JSON.stringify(k)}] !== 'undefined' || ${JSON.stringify(k)} in globalThis`, ctx);
  const known = new Map();
  const scope = new Proxy({}, {
    has(t, k) {
      if (typeof k !== 'string') return false;
      if (BROWSER.has(k)) return true;
      if (!known.has(k)) known.set(k, !ctxHas(k));
      return known.get(k);
    },
    get(t, k) { if (k === Symbol.unscopables) return undefined; return k in special ? special[k] : stub; },
    set(t, k, v) { special[k] = v; return true; },
  });
  ctx.__scope = scope;
  const code = `(function (__scope) { with (__scope) {\n${src}\n;\n` +
    `try { compute(); } catch (e) {}\n` +
    `return { ALL_EVENTS, CATS, SOURCES: typeof SOURCES !== 'undefined' ? SOURCES : {}, nextOccurrence, utc, addDays,\n` +
    `  DATA: typeof DATA !== 'undefined' ? DATA : [] };\n} })(__scope)`;
  const r = vm.runInContext(code, ctx, { timeout: 20000 });
  if (!r || !Array.isArray(r.ALL_EVENTS) || !r.ALL_EVENTS.length) throw new Error('full bundle run returned no events');
  // Site's own slugs (index in ALL_EVENTS → slug), so links match the site exactly
  const slugByIndex = new Map();
  for (const d of r.DATA || []) if (d && typeof d.i === 'number' && d.slug) slugByIndex.set(d.i, d.slug);
  const indexOf = new Map(r.ALL_EVENTS.map((e, i) => [e, i]));
  const slugOf = e => slugByIndex.get(indexOf.get(e)) || slugOfFn(e);
  return { ALL_EVENTS: r.ALL_EVENTS, CATS: r.CATS, SOURCES: r.SOURCES, nextOccurrence: r.nextOccurrence, utc: r.utc, addDays: r.addDays, slugOf, mode: 'full' };
}

function loadSliced(src) {
  const code = sliceEngine(src) + `
    globalThis.__wd = { ALL_EVENTS, CATS, SOURCES, nextOccurrence, utc, addDays };`;
  const ctx = vm.createContext({ Intl, Date, Math, JSON, String, Number, parseInt, Array, Object });
  vm.runInContext(code, ctx, { timeout: 10000 });
  return { ...ctx.__wd, slugOf: slugOfFn, mode: 'base-only' };
}

// The site keeps occasion photos in `var IMG = { "<English name>": "https://upload.wikimedia.org/..." }`.
// Keys are English names (not slugs). We index them by the same slug the site uses for links.
function matchBrace(src, openIdx) {
  let depth = 0;
  let i = openIdx;
  while (i < src.length) {
    const c = src[i];
    if (c === '"' || c === "'") {
      const q = c;
      i++;
      while (i < src.length) {
        if (src[i] === '\\') { i += 2; continue; }
        if (src[i] === q) { i++; break; }
        i++;
      }
      continue;
    }
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return i + 1;
    }
    i++;
  }
  return -1;
}

export function extractImgMap(src) {
  const marker = 'var IMG =';
  const at = String(src || '').indexOf(marker);
  if (at < 0) return {};
  const start = src.indexOf('{', at);
  if (start < 0) return {};
  const end = matchBrace(src, start);
  if (end < 0) return {};
  try {
    const obj = vm.runInNewContext('(' + src.slice(start, end) + ')', {}, { timeout: 5000 });
    return obj && typeof obj === 'object' ? obj : {};
  } catch (e) {
    console.warn('[engine] could not read IMG map:', e.message);
    return {};
  }
}

export function indexImagesBySlug(events, IMG, slugOf) {
  const imagesBySlug = {};
  for (const e of events || []) {
    let slug = '';
    try { slug = slugOf ? slugOf(e) : (e.slug || ''); } catch { continue; }
    const url = (IMG && e.en && typeof IMG[e.en] === 'string' && IMG[e.en])
      || (IMG && slug && typeof IMG[slug] === 'string' && IMG[slug])
      || '';
    if (slug && url) imagesBySlug[slug] = url;
  }
  if (IMG) {
    for (const [k, url] of Object.entries(IMG)) {
      if (typeof url === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(k) && !imagesBySlug[k]) imagesBySlug[k] = url;
    }
  }
  return imagesBySlug;
}

/** Commons URL for an occasion: slug index first, then IMG[slug], then IMG[English name]. */
export function photoUrlFor(wd, { slug, en } = {}) {
  if (!wd) return '';
  if (slug && wd.imagesBySlug && typeof wd.imagesBySlug[slug] === 'string' && wd.imagesBySlug[slug]) return wd.imagesBySlug[slug];
  const IMG = wd.IMG;
  if (IMG && slug && typeof IMG[slug] === 'string' && IMG[slug]) return IMG[slug];
  if (IMG && en && typeof IMG[en] === 'string' && IMG[en]) return IMG[en];
  return '';
}

function attachImages(wd, src) {
  let IMG = {};
  try { IMG = extractImgMap(src) || {}; }
  catch (e) { console.warn('[engine] IMG map skipped:', e.message); }
  wd.IMG = IMG;
  wd.imagesBySlug = indexImagesBySlug(wd.ALL_EVENTS, IMG, wd.slugOf);
  return wd;
}

export function loadEngine(src) {
  let wd;
  try { wd = loadFull(src); }
  catch (e) {
    console.warn('[engine] full bundle run failed, falling back to base list only:', e.message);
    wd = loadSliced(src);
  }
  return attachImages(wd, src);
}

// Today's date in a given IANA zone, as a UTC-midnight Date (the engine works in UTC dates).
export function todayIn(tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date()).map(x => [x.type, x.value]));
  return new Date(Date.UTC(+p.year, +p.month - 1, +p.day));
}

const ymd = d => d.toISOString().slice(0, 10);

// Optional official hashtags from the occasion record. Absent on today's bundle;
// captions generate a tag from the name when these are missing.
function optionalHashtags(raw) {
  if (!raw || typeof raw !== 'object') return {};
  const out = {};
  if (typeof raw.hashtagEn === 'string' && raw.hashtagEn.trim()) out.hashtagEn = raw.hashtagEn;
  if (typeof raw.hashtagAr === 'string' && raw.hashtagAr.trim()) out.hashtagAr = raw.hashtagAr;
  const bag = raw.hashtags;
  if (Array.isArray(bag) && bag.length) out.hashtags = bag;
  else if (bag && typeof bag === 'object' && !Array.isArray(bag) && (bag.en || bag.ar)) out.hashtags = bag;
  return out;
}

// Events whose (next) start date is exactly `target` (UTC-midnight Date).
export function eventsStartingOn(wd, target, refToday) {
  const out = [];
  const seen = new Set();
  for (const ev of wd.ALL_EVENTS) {
    let o;
    try { o = wd.nextOccurrence(ev, refToday); } catch { continue; }
    if (!o || !o.s) continue;
    if (ymd(o.s) !== ymd(target)) continue;
    const slug = wd.slugOf(ev);
    if (seen.has(slug)) continue;
    seen.add(slug);
    const cat = (wd.CATS && wd.CATS[ev.c]) || { ar: '', en: '', color: '#4f46e5' };
    const days = Math.round((o.e - o.s) / 86400000) + 1;
    const photo = photoUrlFor(wd, { slug, en: ev.en });
    out.push({
      slug, ar: ev.ar, en: ev.en, cat: ev.c, catAr: cat.ar, catEn: cat.en, catColor: cat.color,
      locAr: ev.loc?.ar || '', locEn: ev.loc?.en || '', start: ymd(o.s), end: ymd(o.e), days,
      confirmed: ev.v !== 2, approx: !!o.approx,
      url: `https://worlddays.info/?e=${slug}`,
      ...(photo ? { photo } : {}),
      ...optionalHashtags(ev),
    });
  }
  return out;
}
