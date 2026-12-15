import { dateLabels } from './render.mjs';

const CAT_TAGS = {
  un: ['#الأمم_المتحدة', '#UN'], health: ['#صحة', '#Health'], env: ['#بيئة', '#Environment'],
  tech: ['#تقنية', '#Tech'], culture: ['#ثقافة', '#Culture'], edu: ['#تعليم', '#Education'],
  social: ['#مجتمع', '#HumanRights'], econ: ['#اقتصاد', '#Business'], sport: ['#رياضة', '#Sports'],
  media: ['#إعلام', '#Media'], religion: ['#مناسبات', '#Holidays'], expo: ['#معارض', '#Events'],
  national: ['#اليوم_الوطني', '#NationalDay'], astro: ['#فلك', '#Astronomy'],
};

// One short question per category: replies are what X rewards most
const QUESTIONS = {
  un: 'ما رأيك في أهمية هذا اليوم؟ 👇', health: 'هل تعرف أحداً يهمه هذا اليوم؟ شاركه 👇',
  env: 'ماذا تفعل أنت لأجل البيئة؟ 🌱👇', tech: 'ما أكثر ما يشدّك في هذا المجال؟ 👇',
  culture: 'هل تحتفلون بها عندكم؟ 👇', edu: 'ما أثر التعليم في حياتك؟ 👇',
  social: 'كيف نصنع فرقاً في هذه القضية؟ 👇', econ: 'هل تستعد لها؟ 👇', sport: 'من تشجّع؟ 👇',
  media: 'ما مصدرك المفضّل للأخبار؟ 👇', religion: 'كيف تستعدون لها؟ 🤲👇', expo: 'هل ستحضر؟ 👇',
  national: 'هنّئوا أهلها في الردود 🎉👇', astro: 'هل لاحظتم ذلك عندكم؟ 👇',
};
export const questionFor = cat => QUESTIONS[cat] || 'هل كنت تعرف بهذه المناسبة؟ 👇';

export function photoCreditLine(credit, { withUrl = false } = {}) {
  if (!credit || typeof credit !== 'object') return '';
  const author = String(credit.author || '').trim();
  const license = String(credit.license || '').trim();
  if (!author || !license || !/CC\s*BY-SA/i.test(license)) return '';
  const base = `📷 ${author} · ${license} · Wikimedia Commons`;
  if (withUrl && credit.sourceUrl) return `${base}\n${credit.sourceUrl}`;
  return base;
}

export function altTextFor(ev) {
  const base = `${ev.ar} — ${ev.en}`;
  const line = photoCreditLine(ev.photoCredit);
  return line ? `${base}. ${line}` : base;
}

// X tweet. Drops optional parts until it fits. The link in the tail is kept.
function fitX(head, opt, tags, tail = '') {
  const parts = [...opt];
  for (;;) {
    const body = [head, ...parts, tail].filter(Boolean).join('\n\n');
    const used = [];
    for (const t of tags) if (xLen(`${body}\n${[...used, t].join(' ')}`) <= 275) used.push(t);
    const out = used.length ? `${body}\n${used.join(' ')}` : body;
    if (xLen(out) <= 275 || !parts.length) return out;
    parts.shift();
  }
}

const BRAND = '#اجندة_العالم #WorldDays';
const BRAND_KEYS = new Set(['اجندة_العالم', 'worlddays']);
// The brand pair already sits on the date line (and on X's first line). Extra tags
// stay modest: Instagram allows 30, and a caption should land around 6–10 total.
const MAX_HASHTAG_CHARS = 40;
const MAX_EXTRA_TAGS = 8;

const normTag = tag => String(tag || '').replace(/^#/, '').normalize('NFC').toLocaleLowerCase('en');
const isBrand = tag => BRAND_KEYS.has(normTag(tag));

function dedupeTags(tags) {
  const seen = new Set();
  const out = [];
  for (const tag of tags) {
    if (!tag) continue;
    const key = normTag(tag);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
  }
  return out;
}

function stripEmoji(s) {
  return String(s).replace(/\p{Extended_Pictographic}/gu, '').replace(/[\u200D\uFE0E\uFE0F\u20E3]/g, '');
}

// Harakat and tatweel only. Hamza stays: أ إ آ are letters, and NFD would peel them apart.
const ARABIC_DIACRITICS = /[\u0640\u064B-\u0652\u0656-\u065F\u0670\u06D6-\u06ED]/g;

function stripDiacritics(s) {
  let out = '';
  for (const ch of s.normalize('NFC')) {
    if (/\p{Script=Arabic}/u.test(ch)) out += ch;
    else out += ch.normalize('NFD').replace(/\p{M}/gu, '');
  }
  return out.replace(ARABIC_DIACRITICS, '').normalize('NFC');
}

function stripYears(s) {
  const western = s
    .replace(/[٠-٩]/g, ch => String('٠١٢٣٤٥٦٧٨٩'.indexOf(ch)))
    .replace(/[۰-۹]/g, ch => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(ch)));
  return western.replace(/\b(19|20)\d{2}\b/g, ' ');
}

function tokenize(name) {
  if (name == null) return [];
  const prepared = stripYears(stripDiacritics(stripEmoji(name)))
    .replace(/(\p{L})['’ʼ]s\b/giu, '$1s');
  return prepared.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

function camelWord(w) {
  if (w.length > 1 && /^\p{L}+$/u.test(w) && w === w.toLocaleUpperCase('en')) return w;
  const chars = [...w];
  return chars[0].toLocaleUpperCase('en') + chars.slice(1).join('').toLocaleLowerCase('en');
}

// Skip a tag that is only punctuation, has no letter, or is longer than ~40 characters.
function acceptHashtag(body) {
  const clean = String(body || '').replace(/_+/g, '_').replace(/^_+|_+$/g, '');
  if (!clean || !/[\p{L}]/u.test(clean)) return '';
  const tag = '#' + clean;
  if ([...tag].length > MAX_HASHTAG_CHARS) return '';
  return tag;
}

function hashtagFromName(name, style) {
  const words = tokenize(name);
  if (!words.length) return '';
  const body = style === 'camel' ? words.map(camelWord).join('') : words.join('_');
  return acceptHashtag(body);
}

function sanitizeHashtag(raw) {
  if (raw == null || raw === '') return '';
  let s = stripEmoji(String(raw)).trim();
  if (!s) return '';
  s = s.split(/\s+/)[0];
  if (s.startsWith('#')) s = s.slice(1);
  s = stripDiacritics(s);
  if (!/^[\p{L}\p{N}_]+$/u.test(s)) return '';
  return acceptHashtag(s);
}

function scriptOf(tag) {
  const body = tag.slice(1);
  const ar = (body.match(/\p{Script=Arabic}/gu) || []).length;
  const lat = (body.match(/\p{Script=Latin}/gu) || []).length;
  if (ar > lat) return 'ar';
  if (lat > ar) return 'en';
  return '';
}

// Curated tags win when they are usable. Accepted shapes:
//   hashtagEn / hashtagAr, hashtags: { en, ar }, or hashtags: ['#Tag', '#وسم']
function explicitTag(ev, lang) {
  if (!ev || typeof ev !== 'object') return '';
  const direct = sanitizeHashtag(lang === 'en' ? ev.hashtagEn : ev.hashtagAr);
  if (direct) return direct;
  const bag = ev.hashtags;
  if (bag && typeof bag === 'object' && !Array.isArray(bag)) {
    const fromBag = sanitizeHashtag(lang === 'en' ? bag.en : bag.ar);
    if (fromBag) return fromBag;
  }
  if (Array.isArray(bag)) {
    for (const item of bag) {
      const tag = sanitizeHashtag(item);
      if (tag && scriptOf(tag) === lang) return tag;
    }
  }
  return '';
}

/**
 * One Arabic hashtag and one English hashtag for an occasion.
 * Uses a curated tag when the occasion carries one; otherwise builds it from the name:
 * English CamelCase (#WorldSoilDay), Arabic words joined by underscores (#اليوم_العالمي_للتربة).
 * Punctuation, diacritics and emoji are stripped. A tag that is only punctuation,
 * or longer than 40 characters, is left out rather than truncated.
 */
export function occasionHashtags(ev) {
  if (!ev || typeof ev !== 'object') return [];
  const ar = explicitTag(ev, 'ar') || hashtagFromName(ev.ar, 'underscore');
  const en = explicitTag(ev, 'en') || hashtagFromName(ev.en, 'camel');
  return dedupeTags([ar, en]);
}

function categoryTags(ev) {
  return CAT_TAGS[ev?.cat] || ['#مناسبات', '#Events'];
}

// Occasion tags first, then the category pair, with brand and duplicates removed.
function captionTags(ev) {
  const occ = dedupeTags(occasionHashtags(ev).filter(t => !isBrand(t))).slice(0, MAX_EXTRA_TAGS);
  const seen = new Set(occ.map(normTag));
  const cat = [];
  for (const tag of categoryTags(ev)) {
    if (occ.length + cat.length >= MAX_EXTRA_TAGS) break;
    const key = normTag(tag);
    if (!key || seen.has(key) || isBrand(tag)) continue;
    seen.add(key);
    cat.push(tag);
  }
  return {
    occ,
    line: [...occ, ...cat].join(' '),
    ig: [cat.join(' '), occ.join(' ')].filter(Boolean).join('\n'),
  };
}

// Traffic source tags, so the site's analytics show which platform each visitor came from
const withUtm = (url, source, campaign = 'evening_announcement') =>
  `${url}${url.includes('?') ? '&' : '?'}utm_source=${source}&utm_medium=social&utm_campaign=${campaign}`;

// Tweet length as X counts it: every URL = 23, emoji = 2, other characters = 1
export const xLen = s => {
  let n = 0;
  for (const part of s.split(/(https?:\/\/\S+)/)) {
    if (/^https?:\/\//.test(part)) { n += 23; continue; }
    for (const ch of part) n += /\p{Extended_Pictographic}/u.test(ch) ? 2 : 1;
  }
  return n;
};

// Relative label above the calendar date. Hashtags stay on the date line.
// X, Facebook, and Instagram only — card images get no badge, and the caption
// never says تذكير / Reminder.
const EVENING_LABEL = '⏰ غداً | Tomorrow';
const MORNING_LABEL = '📅 اليوم | Today';

// Full dates for the X caption: "Thursday, 10 December 2026" / "الخميس، 10 ديسمبر 2026".
function longDates(ev) {
  const fmt = (loc, o) => new Intl.DateTimeFormat(loc, { ...o, timeZone: 'UTC' });
  const at = iso => new Date(iso + 'T12:00:00Z');
  const part = (parts, t) => parts.find(p => p.type === t)?.value || '';
  const p = fmt('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).formatToParts(at(ev.start));
  let en = `${part(p, 'weekday')}, ${part(p, 'day')} ${part(p, 'month')} ${part(p, 'year')}`;
  let ar = dateLabels({ ...ev, days: 1 }).ar;
  if (ev.days > 1 && ev.end) {
    en += ' – ' + fmt('en-GB', { day: 'numeric', month: 'long' }).format(at(ev.end));
    ar += ' – ' + fmt('ar-SA-u-ca-gregory-nu-latn', { day: 'numeric', month: 'long' }).format(at(ev.end));
  }
  return { en, ar };
}

const X_LABELS = { today: ['Today', 'اليوم'], tomorrow: ['Tomorrow', 'غداً'] };

// X caption, no emoji. Optional parts are dropped until it fits 275 weighted
// characters: occasion hashtags first (longest first), then the date block.
// The names, the brand hashtags and the link are never dropped.
export function xCaption(ev, wave, url) {
  const [lblEn, lblAr] = X_LABELS[wave] || X_LABELS.today;
  const d = longDates(ev);
  const tags = dedupeTags(occasionHashtags(ev).filter(t => !isBrand(t)));
  const build = (used, dates) => [
    [BRAND, ...used].join(' '),
    `${lblEn}: ${ev.en}\n${lblAr}: ${ev.ar}`,
    dates ? `${d.en}\n${d.ar}` : '',
    url,
  ].filter(Boolean).join('\n\n');

  const pool = [...tags];
  const fits = (used, dates) => xLen(build(used, dates)) <= 275;
  while (pool.length && !fits(pool, true)) {
    let drop = 0;
    for (let i = 1; i < pool.length; i++) {
      if ([...pool[i]].length >= [...pool[drop]].length) drop = i;
    }
    pool.splice(drop, 1);
  }
  if (fits(pool, true)) return build(pool, true);
  return build([], false);
}

// Shared caption body. Both waves keep the calendar date, separate Arabic and
// English lines, and one link at the end. The label and utm_campaign differ
// so a reader (and site analytics) can tell the waves apart. Instagram still
// points to the bio instead of a clickable occasion link.
function captionsFor(ev, campaign, label, wave) {
  const d = dateLabels(ev);
  const loc = ev.locAr ? `\n📍 ${ev.locAr}` : '';
  const locEn = ev.locEn ? `\n📍 ${ev.locEn}` : '';
  const tags = captionTags(ev);
  const urlX = withUtm(ev.url, 'x', campaign);
  const urlFb = withUtm(ev.url, 'facebook', campaign);
  const urlYt = withUtm(ev.url, 'youtube', campaign);
  const dated = `${d.ar} ${BRAND}\n${d.en}\n${ev.ar}\n${ev.en}`;

  // X: no emoji, English first with Arabic under it, brand hashtags on the first
  // line (occasion tags join them only when the post still fits), one link last.
  const x = xCaption(ev, wave, urlX);

  const credit = photoCreditLine(ev.photoCredit, { withUrl: true });
  const creditSuffix = credit ? `\n\n${credit}` : '';
  // Facebook keeps every extra hashtag on one line. Instagram puts the occasion
  // pair on its own line, after the category line, so it sits near the end.
  const long = (url, lead, footer) => `${lead}${d.ar} ${BRAND}\n${d.en}\n${ev.ar}${loc}\n\n${ev.en}${locEn}\n\n` +
    `تعرّف على المناسبة ومصدرها الرسمي والعدّ التنازلي في موقع أجندة العالم 👇\n🔗 ${url}` +
    (footer ? `\n\n${footer}` : '') + creditSuffix;

  const lead = `${label}\n`;
  const instagram = long('الرابط في البايو · Link in bio: worlddays.info', lead, tags.ig);
  const facebook = long(urlFb, lead, tags.line);

  const tiktok = `${dated}\n🔗 worlddays.info\n${[tags.line, '#fyp'].filter(Boolean).join(' ')}` + creditSuffix;

  let ytTitle = `${ev.ar} | ${ev.en}`;
  if ([...ytTitle].length > 95) ytTitle = [...ev.ar].slice(0, 95).join('');
  const youtube = `${long(urlYt, '', tags.line)}\n\n#Shorts`;

  return { x, facebook, instagram, tiktok, youtube, ytTitle };
}

// Evening announcement (20:30 Asia/Riyadh) for the next day's occasions.
// First line is ⏰ غداً | Tomorrow, then the calendar date (dateLabels) with
// the brand hashtags. English date on its own line; Arabic and English names
// on separate lines. X keeps the event-page link (utm_campaign=evening_announcement).
export function captionsTomorrow(ev) {
  return captionsFor(ev, 'evening_announcement', EVENING_LABEL, 'tomorrow');
}

// Morning 09:00 Asia/Riyadh post. First line is 📅 اليوم | Today, then the
// same calendar date and wording. utm_campaign is `today`. No «تذكير» / Reminder.
export function captionsReminder(ev) {
  return captionsFor(ev, 'today', MORNING_LABEL, 'today');
}
