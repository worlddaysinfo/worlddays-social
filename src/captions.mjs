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

// Traffic source tags, so the site's analytics show which platform each visitor came from
const withUtm = (url, source, campaign = 'tomorrow_reminder') =>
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

export function captions(ev) {
  const d = dateLabels(ev);
  const [tagAr, tagEn] = CAT_TAGS[ev.cat] || ['#مناسبات', '#Events'];
  const nt = nameTags(ev);
  const brand = '#اجندة_العالم #WorldDays';
  const loc = ev.locAr ? `\n📍 ${ev.locAr}` : '';
  const urlX = withUtm(ev.url, 'x'), urlFb = withUtm(ev.url, 'facebook'), urlYt = withUtm(ev.url, 'youtube');

  // X evening tweet (20:30): WITH the link to the event page + a question; the morning tweet is the no-link one
  const xTags = [nt.ar, '#اجندة_العالم', '#WorldDays', tagAr].filter(Boolean);
  const x = fitX(`⏰ غداً: ${ev.ar}\n🗓️ ${d.ar}${loc}\n\nTomorrow: ${ev.en}`, [questionFor(ev.cat)], xTags,
    `📲 التفاصيل والعدّ التنازلي:\n🔗 ${urlX}`);

  const tags = [nt.ar, brand, tagAr, tagEn, nt.en].filter(Boolean).join(' ');
  const long = url => `⏰ تذكير: غداً ${ev.ar}\n🗓️ ${d.ar}${loc}\n\n` +
    `⏰ Reminder: tomorrow is ${ev.en}\n🗓️ ${d.en}${ev.locEn ? `\n📍 ${ev.locEn}` : ''}\n\n` +
    `تعرّف على المناسبة ومصدرها الرسمي والعدّ التنازلي في موقع أجندة العالم 👇\n🔗 ${url}\n\n${tags}`;

  // Instagram: links are not clickable in captions → point to the bio link
  const instagram = long(ev.url).replace(`🔗 ${ev.url}`, '🔗 الرابط في البايو · Link in bio: worlddays.info');
  const facebook = long(urlFb);

  const tiktok = `⏰ غداً: ${ev.ar} | Tomorrow: ${ev.en}\n🗓️ ${d.ar}\n🔗 worlddays.info\n${tags} #fyp`;

  let ytTitle = `غداً: ${ev.ar} | ${ev.en}`;
  if ([...ytTitle].length > 95) ytTitle = `غداً: ${ev.ar}`.slice(0, 95);
  const youtube = `${long(urlYt)}\n\n#Shorts`;

  return { x, facebook, instagram, tiktok, youtube, ytTitle };
}

// Morning posts on the day itself (X, Facebook, Instagram; 07:30). X stays link-free for reach.
export function captionsToday(ev) {
  const d = dateLabels(ev);
  const [tagAr, tagEn] = CAT_TAGS[ev.cat] || ['#مناسبات', '#Events'];
  const nt = nameTags(ev);
  const loc = ev.locAr ? `\n📍 ${ev.locAr}` : '';
  const brand = '#اجندة_العالم #WorldDays';
  const xTags = [nt.ar, '#اجندة_العالم', '#WorldDays', tagAr].filter(Boolean);
  const x = fitX(`📅 اليوم: ${ev.ar}\nToday: ${ev.en}${loc}`, [questionFor(ev.cat)], xTags, BIO);

  const urlFb = withUtm(ev.url, 'facebook', 'today_post');
  const tags = [nt.ar, brand, tagAr, tagEn, nt.en].filter(Boolean).join(' ');
  const long = url => `📅 اليوم: ${ev.ar}\n🗓️ ${d.ar}${loc}\n\n` +
    `📅 Today: ${ev.en}\n🗓️ ${d.en}${ev.locEn ? `\n📍 ${ev.locEn}` : ''}\n\n` +
    `تعرّف على المناسبة ومصدرها الرسمي في موقع أجندة العالم 👇\n🔗 ${url}\n\n${tags}`;

  const instagram = long(ev.url).replace(`🔗 ${ev.url}`, '🔗 الرابط في البايو · Link in bio: worlddays.info');
  const facebook = long(urlFb);
  return { x, facebook, instagram };
}
