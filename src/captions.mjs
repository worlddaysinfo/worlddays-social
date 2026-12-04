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
  un: 'ما رأيك في أهمية هذا اليوم؟ 👇', health: 'هل تعرف أحداً يحتاج هذا التذكير؟ شاركه 👇',
  env: 'ماذا تفعل أنت لأجل البيئة؟ 🌱👇', tech: 'ما أكثر ما يشدّك في هذا المجال؟ 👇',
  culture: 'هل تحتفلون بها عندكم؟ 👇', edu: 'ما أثر التعليم في حياتك؟ 👇',
  social: 'كيف نصنع فرقاً في هذه القضية؟ 👇', econ: 'هل تستعد لها؟ 👇', sport: 'من تشجّع؟ 👇',
  media: 'ما مصدرك المفضّل للأخبار؟ 👇', religion: 'كيف تستعدون لها؟ 🤲👇', expo: 'هل ستحضر؟ 👇',
  national: 'هنّئوا أهلها في الردود 🎉👇', astro: 'هل لاحظتم ذلك عندكم؟ 👇',
};
export const questionFor = cat => QUESTIONS[cat] || 'هل كنت تعرف بهذه المناسبة؟ 👇';

// CC BY-SA attribution. No URL here — morning X posts stay link-free; long captions add the file page.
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
const BIO = '📲 التفاصيل في موقعنا: الرابط في البايو';

// X tweet without an external link (X reduces the reach of link posts). Drops optional parts until it fits.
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
const xLen = s => {
  let n = 0;
  for (const part of s.split(/(https?:\/\/\S+)/)) {
    if (/^https?:\/\//.test(part)) { n += 23; continue; }
    for (const ch of part) n += /\p{Extended_Pictographic}/u.test(ch) ? 2 : 1;
  }
  return n;
};

// Brand hashtags live on the opening line only (no hamza in #اجندة_العالم).
function openingLine(lead, name) {
  return `${lead}: ${name} ${BRAND}`;
}

// Category and name tags for the footer. The brand pair is not repeated here.
function footerTags(ev) {
  const [tagAr, tagEn] = CAT_TAGS[ev.cat] || ['#مناسبات', '#Events'];
  const nt = nameTags(ev);
  return {
    x: [nt.ar, tagAr].filter(Boolean),
    long: [nt.ar, tagAr, tagEn, nt.en].filter(Boolean).join(' '),
  };
}

// Evening announcement (20:30 Asia/Riyadh) for the next day's occasions.
// The caption names the occasion's calendar date (dateLabels). It does not say
// غداً or Tomorrow, so the text stays right in every time zone and if read later.
// Arabic date + brand hashtags on the opening line; English date on its own line;
// Arabic and English names on separate lines. X keeps the event-page link.
export function captionsTomorrow(ev) {
  const d = dateLabels(ev);
  const loc = ev.locAr ? `\n📍 ${ev.locAr}` : '';
  const locEn = ev.locEn ? `\n📍 ${ev.locEn}` : '';
  const tags = footerTags(ev);
  const urlX = withUtm(ev.url, 'x', 'evening_announcement');
  const urlFb = withUtm(ev.url, 'facebook', 'evening_announcement');
  const urlYt = withUtm(ev.url, 'youtube', 'evening_announcement');
  const head = `${d.ar} ${BRAND}\n${d.en}\n${ev.ar}\n${ev.en}`;

  let x = fitX(`${head}${loc}`, [questionFor(ev.cat)], tags.x,
    `📲 التفاصيل والعدّ التنازلي:\n🔗 ${urlX}`);
  const xCredit = photoCreditLine(ev.photoCredit);
  if (xCredit && xLen(`${x}\n\n${xCredit}`) <= 275) x = `${x}\n\n${xCredit}`;

  const credit = photoCreditLine(ev.photoCredit, { withUrl: true });
  const creditSuffix = credit ? `\n\n${credit}` : '';
  const long = url => `${d.ar} ${BRAND}\n${d.en}\n${ev.ar}${loc}\n\n${ev.en}${locEn}\n\n` +
    `تعرّف على المناسبة ومصدرها الرسمي والعدّ التنازلي في موقع أجندة العالم 👇\n🔗 ${url}\n\n${tags.long}` + creditSuffix;

  const instagram = long(ev.url).replace(`🔗 ${ev.url}`, '🔗 الرابط في البايو · Link in bio: worlddays.info');
  const facebook = long(urlFb);

  const tiktok = `${head}\n🔗 worlddays.info\n${tags.long} #fyp` + creditSuffix;

  let ytTitle = `${ev.ar} | ${ev.en}`;
  if ([...ytTitle].length > 95) ytTitle = [...ev.ar].slice(0, 95).join('');
  const youtube = `${long(urlYt)}\n\n#Shorts`;

  return { x, facebook, instagram, tiktok, youtube, ytTitle };
}

// Morning reminder (08:00 Asia/Riyadh) of the occasions announced the previous evening.
// X stays link-free for reach. No «غداً» / Tomorrow and no «اليوم» / Today.
export function captionsReminder(ev) {
  const d = dateLabels(ev);
  const loc = ev.locAr ? `\n📍 ${ev.locAr}` : '';
  const tags = footerTags(ev);
  const urlFb = withUtm(ev.url, 'facebook', 'morning_reminder');

  let x = fitX(`${openingLine('تذكير', ev.ar)}\nReminder: ${ev.en}${loc}`, [questionFor(ev.cat)], tags.x, BIO);
  const xCredit = photoCreditLine(ev.photoCredit);
  if (xCredit && xLen(`${x}\n\n${xCredit}`) <= 275) x = `${x}\n\n${xCredit}`;

  const credit = photoCreditLine(ev.photoCredit, { withUrl: true });
  const creditSuffix = credit ? `\n\n${credit}` : '';
  const long = url => `${openingLine('تذكير', ev.ar)}\n🗓️ ${d.ar}${loc}\n\n` +
    `Reminder: ${ev.en}\n🗓️ ${d.en}${ev.locEn ? `\n📍 ${ev.locEn}` : ''}\n\n` +
    `تعرّف على المناسبة ومصدرها الرسمي في موقع أجندة العالم 👇\n🔗 ${url}\n\n${tags.long}` + creditSuffix;

  const instagram = long(ev.url).replace(`🔗 ${ev.url}`, '🔗 الرابط في البايو · Link in bio: worlddays.info');
  const facebook = long(urlFb);
  return { x, facebook, instagram };
}
