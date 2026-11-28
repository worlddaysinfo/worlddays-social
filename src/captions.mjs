import { dateLabels } from './render.mjs';

const CAT_TAGS = {
  un: ['#الأمم_المتحدة', '#UN'], health: ['#صحة', '#Health'], env: ['#بيئة', '#Environment'],
  tech: ['#تقنية', '#Tech'], culture: ['#ثقافة', '#Culture'], edu: ['#تعليم', '#Education'],
  social: ['#مجتمع', '#HumanRights'], econ: ['#اقتصاد', '#Business'], sport: ['#رياضة', '#Sports'],
  media: ['#إعلام', '#Media'], religion: ['#مناسبات', '#Holidays'], expo: ['#معارض', '#Events'],
  national: ['#اليوم_الوطني', '#NationalDay'],
};

const hashTag = s => '#' + s.replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_|_$/g, '').slice(0, 40);

export function captions(ev) {
  const d = dateLabels(ev);
  const [tagAr, tagEn] = CAT_TAGS[ev.cat] || ['#مناسبات', '#Events'];
  const nameTagEn = ev.en.length <= 28 ? hashTag(ev.en.replace(/\b(19|20)\d{2}\b/, '').trim()) : '';
  const brand = '#أجندة_العالم #WorldDays';
  const loc = ev.locAr ? `\n📍 ${ev.locAr}` : '';

  // X: compact (Arabic counts as 1 char on X; URL counts as 23)
  let x = `⏰ غداً: ${ev.ar}\n🗓️ ${d.ar}${loc}\n\nTomorrow: ${ev.en}\n\n🔗 ${ev.url}\n${brand}`;
  if ([...x].length > 270) x = `⏰ غداً: ${ev.ar}\n🗓️ ${d.ar}\n\nTomorrow: ${ev.en}\n\n🔗 ${ev.url}`;

  const long = `⏰ تذكير: غداً ${ev.ar}\n🗓️ ${d.ar}${loc}\n\n` +
    `⏰ Reminder: tomorrow is ${ev.en}\n🗓️ ${d.en}${ev.locEn ? `\n📍 ${ev.locEn}` : ''}\n\n` +
    `تعرّف على المناسبة ومصدرها الرسمي والعدّ التنازلي في موقع أجندة العالم 👇\n🔗 ${ev.url}\n\n` +
    `${brand} ${tagAr} ${tagEn}${nameTagEn ? ' ' + nameTagEn : ''}`;

  // Instagram: links are not clickable in captions → point to the bio link
  const instagram = long.replace(`🔗 ${ev.url}`, '🔗 الرابط في البايو · Link in bio: worlddays.info');

  const tiktok = `⏰ غداً: ${ev.ar} | Tomorrow: ${ev.en}\n🗓️ ${d.ar}\n🔗 worlddays.info\n${brand} ${tagAr} ${tagEn} #fyp`;

  let ytTitle = `غداً: ${ev.ar} | ${ev.en}`;
  if ([...ytTitle].length > 95) ytTitle = `غداً: ${ev.ar}`.slice(0, 95);
  const youtube = `${long}\n\n#Shorts`;

  return { x, facebook: long, instagram, tiktok, youtube, ytTitle };
}
