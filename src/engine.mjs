// Loads the live World Days event database + date engine straight from the site's bundle.js,
// so reminders always use exactly the same data and date rules (Gregorian, Hijri Umm al-Qura, Easter, Hebrew...).
import vm from 'node:vm';

export const BUNDLE_URL = 'https://worlddays.info/wp-content/themes/worlddays/assets/bundle.js';

export function sliceEngine(src) {
  const dataStart = src.indexOf('const SOURCES');
  const dataEndMarker = src.indexOf('const ALL_EVENTS');
  const dataEnd = src.indexOf(';', dataEndMarker) + 1;
  const engStart = src.indexOf('const MS = 86400000');
  const engEndFn = src.indexOf('function nextOccurrence');
  // end of nextOccurrence = first "\n}\n" after its start
  const engEnd = src.indexOf('\n}', engEndFn) + 2;
  if ([dataStart, dataEndMarker, engStart, engEndFn].some(i => i < 0) || engEnd < 2) {
    throw new Error('bundle.js layout changed: could not locate data/engine blocks');
  }
  return src.slice(dataStart, dataEnd) + '\n' + src.slice(engStart, engEnd);
}

export function loadEngine(src) {
  const code = sliceEngine(src) + `
    const slugOf = e => e.en.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
    globalThis.__wd = { ALL_EVENTS, CATS, SOURCES, nextOccurrence, utc, addDays, slugOf };`;
  const ctx = vm.createContext({ Intl, Date, Math, JSON, String, Number, parseInt, Array, Object });
  vm.runInContext(code, ctx, { timeout: 10000 });
  return ctx.__wd;
}

// Today's date in a given IANA zone, as a UTC-midnight Date (the engine works in UTC dates).
export function todayIn(tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date()).map(x => [x.type, x.value]));
  return new Date(Date.UTC(+p.year, +p.month - 1, +p.day));
}

const ymd = d => d.toISOString().slice(0, 10);

// Events whose (next) start date is exactly `target` (UTC-midnight Date).
export function eventsStartingOn(wd, target, refToday) {
  const out = [];
  const seen = new Set();
  for (const ev of wd.ALL_EVENTS) {
    const o = wd.nextOccurrence(ev, refToday);
    if (!o || !o.s) continue;
    if (ymd(o.s) !== ymd(target)) continue;
    const slug = wd.slugOf(ev);
    if (seen.has(slug)) continue;
    seen.add(slug);
    const cat = wd.CATS[ev.c] || { ar: '', en: '', color: '#4f46e5' };
    const days = Math.round((o.e - o.s) / 86400000) + 1;
    out.push({
      slug, ar: ev.ar, en: ev.en, cat: ev.c, catAr: cat.ar, catEn: cat.en, catColor: cat.color,
      locAr: ev.loc?.ar || '', locEn: ev.loc?.en || '', start: ymd(o.s), end: ymd(o.e), days,
      confirmed: ev.v !== 2, approx: !!o.approx,
      url: `https://worlddays.info/?e=${slug}`,
    });
  }
  return out;
}
