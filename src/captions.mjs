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

// Keeps letters, digits and Arabic marks (harakat); everything else becomes "_"
const hashTag = s => '#' + s.replace(/[^\p{L}\p{M}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '').replace(/_+/g, '_');
const noYear = s => s.replace(/\b(19|20)\d{2}\b/g, '').replace(/[()«»"]/g, '').trim();

// Event-name hashtags only when the name is short enough to be a hashtag people actually use
function nameTags(ev) {
  const ar = noYear(ev.ar), en = noYear(ev.en);
  return {
    ar: ar && [...ar].length <= 32 && ar.split(/\s+/).length <= 5 ? hashTag(ar) : '',
    en: en && en.length <= 28 ? hashTag(en) : '',
  };
}

const BRAND = '#اجندة_العالم #WorldDays';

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

// Category and name tags for the footer. The brand pair is not repeated here.
function footerTags(ev) {
  const [tagAr, tagEn] = CAT_TAGS[ev.cat] || ['#مناسبات', '#Events'];
  const nt = nameTags(ev);
  return {
    x: [nt.ar, tagAr].filter(Boolean),
    long: [nt.ar, tagAr, tagEn, nt.en].filter(Boolean).join(' '),
  };
}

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
// characters: the occasion hashtag first, then the date block. The names and
// the link are never dropped.
export function xCaption(ev, wave, url) {
  const [lblEn, lblAr] = X_LABELS[wave] || X_LABELS.today;
  const d = longDates(ev);
  const nt = nameTags(ev).ar;
  const build = ({ tag, dates }) => [
    [BRAND, tag ? nt : ''].filter(Boolean).join(' '),
    `${lblEn}: ${ev.en}\n${lblAr}: ${ev.ar}`,
    dates ? `${d.en}\n${d.ar}` : '',
    url,
  ].filter(Boolean).join('\n\n');
  for (const o of [{ tag: !!nt, dates: true }, { tag: false, dates: true }, { tag: false, dates: false }]) {
    const out = build(o);
    if (xLen(out) <= 275) return out;
  }
  return build({ tag: false, dates: false });
}

// Shared caption body. Both waves keep the calendar date, separate Arabic and
// English lines, and one link at the end. The label and utm_campaign differ
// so a reader (and site analytics) can tell the waves apart. Instagram still
// points to the bio instead of a clickable occasion link.
function captionsFor(ev, campaign, label, wave) {
  const d = dateLabels(ev);
  const loc = ev.locAr ? `\n📍 ${ev.locAr}` : '';
  const locEn = ev.locEn ? `\n📍 ${ev.locEn}` : '';
  const tags = footerTags(ev);
  const urlX = withUtm(ev.url, 'x', campaign);
  const urlFb = withUtm(ev.url, 'facebook', campaign);
  const urlYt = withUtm(ev.url, 'youtube', campaign);
  const dated = `${d.ar} ${BRAND}\n${d.en}\n${ev.ar}\n${ev.en}`;
  const head = `${label}\n${dated}`;

  // X: no emoji, English first with Arabic under it, brand hashtags (plus the
  // occasion tag when it exists) on the first line only, and one link last.
  const x = xCaption(ev, wave, urlX);

  const credit = photoCreditLine(ev.photoCredit, { withUrl: true });
  const creditSuffix = credit ? `\n\n${credit}` : '';
  const long = (url, lead = '') => `${lead}${d.ar} ${BRAND}\n${d.en}\n${ev.ar}${loc}\n\n${ev.en}${locEn}\n\n` +
    `تعرّف على المناسبة ومصدرها الرسمي والعدّ التنازلي في موقع أجندة العالم 👇\n🔗 ${url}\n\n${tags.long}` + creditSuffix;

  const lead = `${label}\n`;
  const instagram = long(ev.url, lead).replace(`🔗 ${ev.url}`, '🔗 الرابط في البايو · Link in bio: worlddays.info');
  const facebook = long(urlFb, lead);

  const tiktok = `${dated}\n🔗 worlddays.info\n${tags.long} #fyp` + creditSuffix;

  let ytTitle = `${ev.ar} | ${ev.en}`;
  if ([...ytTitle].length > 95) ytTitle = [...ev.ar].slice(0, 95).join('');
  const youtube = `${long(urlYt)}\n\n#Shorts`;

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
