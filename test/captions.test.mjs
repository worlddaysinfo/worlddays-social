import test from 'node:test';
import assert from 'node:assert/strict';
import { altTextFor, captionsReminder, captionsTomorrow, photoCreditLine, questionFor, xLen } from '../src/captions.mjs';
import { dateLabels } from '../src/render.mjs';

const ev = {
  ar: 'اليوم العالمي لمحو الأمية الحاسوبية',
  en: 'World Computer Literacy Day',
  cat: 'edu',
  locAr: 'عالمي',
  locEn: 'Worldwide',
  start: '2026-12-02',
  end: '2026-12-02',
  days: 1,
  url: 'https://worlddays.info/?e=world-computer-literacy-day',
};

const BRAND = '#اجندة_العالم #WorldDays';
const HAMZA_BRAND = /#أجندة_العالم/;
const EVENING_LABEL = '⏰ غداً | Tomorrow';
const MORNING_LABEL = '📅 اليوم | Today';
const NO_REMINDER = /تذكير|Reminder/;

// X organic format: no emoji, English first with Arabic under it, brand hashtags on the
// first line only, blank lines between sections, one link last.
function assertXFormat(text, { wave, d }) {
  const [lblEn, lblAr] = wave === 'tomorrow' ? ['Tomorrow', 'غداً'] : ['Today', 'اليوم'];
  const blocks = text.split('\n\n');
  assert.equal(/\p{Extended_Pictographic}/u.test(text), false, 'X caption has an emoji:\n' + text);
  assert.ok(blocks[0].startsWith(BRAND), 'first line starts with the brand hashtags');
  assert.equal(blocks[0].includes('\n'), false);
  assert.equal(text.slice(blocks[0].length).includes('#'), false, 'hashtags only on the first line');
  assert.equal((text.match(/#اجندة_العالم/g) || []).length, 1);
  assert.equal((text.match(/#WorldDays/g) || []).length, 1);
  const [en, ar] = blocks[1].split('\n');
  assert.equal(en, lblEn + ': ' + ev.en);
  assert.equal(ar, lblAr + ': ' + ev.ar);
  assert.equal(HAMZA_BRAND.test(text), false);
  assert.doesNotMatch(text, /هنّئوا|الردود|📲|🔗|📍|🎉|👇|تذكير|Reminder/);
  const lines = text.split('\n');
  assert.match(lines[lines.length - 1], /^https:\/\/worlddays\.info\/\?e=/);
  assert.equal((text.match(/https?:\/\/\S+/g) || []).length, 1);
  assert.ok(xLen(text) <= 275, 'X length ' + xLen(text));
  if (d) assert.ok(text.includes('\n\n' + d.ar.replace('الأربعاء، ', 'الأربعاء، ')) || /\n\n.+, \d+ \w+ \d{4}\n.+\d{4}\n\nhttps/.test(text));
}

function assertBrandOnDateLine(text, arabicDate) {
  const lines = String(text).split('\n');
  assert.equal(lines[0].includes('#'), false, `label line must not carry hashtags:\n${lines[0]}`);
  assert.equal(lines[1], `${arabicDate} ${BRAND}`);
  assert.equal(HAMZA_BRAND.test(text), false);
  const after = lines.slice(2).join('\n');
  assert.equal(after.includes('#اجندة_العالم') || after.includes('#WorldDays'), false, `brand hashtag repeated after the date line:\n${text}`);
}

function bodyAfterLabel(text) {
  return String(text).split('\n').slice(1).join('\n');
}

function sameWording(morning, evening) {
  return bodyAfterLabel(morning).replaceAll('utm_campaign=today', 'utm_campaign=evening_announcement');
}

test('evening announcement leads with غداً | Tomorrow, then the calendar date', () => {
  const d = dateLabels(ev);
  assert.equal(d.ar, 'الأربعاء، 2 ديسمبر 2026');
  assert.equal(d.en, 'Wed, 2 Dec 2026');
  const dec5 = dateLabels({ start: '2026-12-05', end: '2026-12-05', days: 1 });
  assert.equal(dec5.ar, 'السبت، 5 ديسمبر 2026');
  assert.equal(dec5.en, 'Sat, 5 Dec 2026');
  const c = captionsTomorrow(ev);
  for (const key of ['tiktok', 'youtube', 'ytTitle']) {
    assert.doesNotMatch(c[key], /غداً|Tomorrow|تذكير|Reminder|📅 اليوم/);
  }
  assertXFormat(c.x, { wave: 'tomorrow', d });
  for (const key of ['facebook', 'instagram']) {
    const lines = c[key].split('\n');
    assert.equal(lines[0], EVENING_LABEL);
    assert.equal(lines[1], `${d.ar} ${BRAND}`);
    assert.equal(lines[2], d.en);
    assert.ok(lines.includes(ev.ar), `${key} is missing the Arabic name`);
    assert.ok(lines.includes(ev.en) || lines.some(l => l.startsWith(ev.en)), `${key} is missing the English name`);
    assertBrandOnDateLine(c[key], d.ar);
    assert.doesNotMatch(c[key], NO_REMINDER);
    assert.doesNotMatch(c[key], /📅 اليوم \| Today/);
  }
  assert.match(c.facebook, /utm_campaign=evening_announcement/);
  assert.match(c.x, /utm_campaign=evening_announcement/);
  assert.match(c.instagram, /الرابط في البايو/);
});

test('morning captions lead with اليوم | Today and use utm_campaign=today', () => {
  const evening = captionsTomorrow(ev);
  const morning = captionsReminder(ev);
  const d = dateLabels(ev);
  assertXFormat(morning.x, { wave: 'today', d });
  assert.equal(morning.x.replaceAll('utm_campaign=today', 'utm_campaign=evening_announcement').replace('Today: ', 'Tomorrow: ').replace('اليوم: ', 'غداً: '), evening.x);
  assert.match(morning.x, /utm_campaign=today/);
  assert.match(evening.x, /utm_campaign=evening_announcement/);
  for (const key of ['facebook']) {
    assert.equal(sameWording(morning[key], evening[key]), bodyAfterLabel(evening[key]));
    const lines = morning[key].split('\n');
    assert.equal(lines[0], MORNING_LABEL);
    assert.equal(lines[1], `${d.ar} ${BRAND}`);
    assert.equal(lines[2], d.en);
    assert.doesNotMatch(morning[key], NO_REMINDER);
    assert.doesNotMatch(morning[key], /غداً|Tomorrow/);
    assert.match(morning[key], /utm_campaign=today/);
    assert.doesNotMatch(morning[key], /utm_campaign=evening_announcement/);
    assert.match(evening[key], /utm_campaign=evening_announcement/);
    assert.match(morning[key], /https:\/\/worlddays\.info\/\?e=/);
    assert.doesNotMatch(morning[key], /الرابط في البايو/);
    assert.equal((morning[key].match(/https?:\/\/\S+/g) || []).length, 1);
  }
  // Instagram has no clickable occasion URL; only the label line differs.
  assert.equal(bodyAfterLabel(morning.instagram), bodyAfterLabel(evening.instagram));
  assert.match(morning.instagram, /^📅 اليوم \| Today\n/);
  assert.match(evening.instagram, /^⏰ غداً \| Tomorrow\n/);
  assert.match(morning.instagram, /الرابط في البايو/);
  assert.doesNotMatch(morning.instagram, NO_REMINDER);
  assert.doesNotMatch(evening.instagram, NO_REMINDER);
});

test('the health question no longer says تذكير', () => {
  const q = questionFor('health');
  assert.equal(q, 'هل تعرف أحداً يهمه هذا اليوم؟ شاركه 👇');
  assert.equal(/تذكير/.test(q), false);
  const health = captionsReminder({
    ...ev,
    ar: 'يوم الصحة',
    en: 'Health Day',
    cat: 'health',
    url: 'https://worlddays.info/?e=health-day',
  });
  for (const key of ['x', 'facebook', 'instagram']) {
    assert.equal(/تذكير|Reminder/.test(health[key]), false, health[key]);
  }
});

const bySa = {
  author: 'Michael Surran',
  license: 'CC BY-SA 2.0',
  licenseUrl: 'https://creativecommons.org/licenses/by-sa/2.0',
  sourceUrl: 'https://commons.wikimedia.org/wiki/File:Students_working_on_class_assignment_in_computer_lab.jpg',
};

test('CC BY-SA photo credit names the author and license', () => {
  const credited = { ...ev, photoCredit: bySa };
  const evening = captionsTomorrow(credited);
  const morning = captionsReminder(credited);
  for (const c of [evening, morning]) {
    assert.match(c.facebook, /Michael Surran/);
    assert.match(c.facebook, /CC BY-SA 2\.0/);
    assert.match(c.facebook, /commons\.wikimedia\.org\/wiki\/File:/);
    assert.match(c.instagram, /Michael Surran/);
    assert.match(c.instagram, /CC BY-SA 2\.0/);
    assert.doesNotMatch(c.x, /commons\.wikimedia\.org/);
  }
  assertXFormat(morning.x, { wave: 'today' });
  assertXFormat(evening.x, { wave: 'tomorrow' });
  assert.match(morning.x, /utm_campaign=today/);
  assert.match(evening.x, /utm_campaign=evening_announcement/);
  assert.match(evening.x, /Wednesday, 2 December 2026\nالأربعاء، 2 ديسمبر 2026/);
  assert.doesNotMatch(evening.x + evening.facebook + evening.instagram, NO_REMINDER);
  const alt = altTextFor(credited);
  assert.match(alt, /Michael Surran/);
  assert.match(alt, /CC BY-SA 2\.0/);
  assert.match(alt, /اليوم العالمي لمحو الأمية الحاسوبية/);
  for (const text of [morning.facebook, morning.instagram]) {
    assert.match(text, /^📅 اليوم \| Today\n/);
    assert.doesNotMatch(text, NO_REMINDER);
    assert.doesNotMatch(text, /غداً|Tomorrow/);
    assertBrandOnDateLine(text, 'الأربعاء، 2 ديسمبر 2026');
  }
});

test('photo credit is omitted unless the license is CC BY-SA', () => {
  assert.equal(photoCreditLine({ author: 'Ray Kurzweil', license: 'CC BY 1.0' }), '');
  assert.equal(photoCreditLine({ author: 'François-Auguste Biard', license: 'Public domain' }), '');
  assert.equal(photoCreditLine(null), '');
  assert.equal(altTextFor(ev), `${ev.ar} — ${ev.en}`);
});

const LONG_OCCASIONS = [
  ev,
  {
    ar: 'اليوم الدولي لإلغاء الرق',
    en: 'International Day for the Abolition of Slavery',
    cat: 'social',
    locAr: 'عالمي',
    locEn: 'Worldwide',
    start: '2026-12-02',
    end: '2026-12-02',
    days: 1,
    url: 'https://worlddays.info/?e=international-day-for-the-abolition-of-slavery',
  },
  {
    ar: 'اليوم العالمي للتوعية بمرض الزهايمر والخرف وأنواع الإعاقة الإدراكية',
    en: 'World Alzheimer and Cognitive Disability Awareness Day',
    cat: 'health',
    locAr: 'عالمي',
    locEn: 'Worldwide',
    start: '2026-12-01',
    end: '2026-12-01',
    days: 1,
    url: 'https://worlddays.info/?e=world-alzheimer-and-cognitive-disability-awareness-day',
  },
  {
    ar: 'اليوم الوطني للمملكة العربية السعودية',
    en: 'Saudi Arabia National Day',
    cat: 'national',
    locAr: 'السعودية',
    locEn: 'Saudi Arabia',
    start: '2026-09-23',
    end: '2026-09-23',
    days: 1,
    url: 'https://worlddays.info/?e=saudi-national-day',
    photoCredit: bySa,
  },
];

test('morning and evening X captions stay at or under 275 weighted characters, including long names', () => {
  for (const occasion of LONG_OCCASIONS) {
    const morning = captionsReminder(occasion);
    const evening = captionsTomorrow(occasion);
    const mLen = xLen(morning.x);
    const eLen = xLen(evening.x);
    assert.ok(mLen <= 275, `morning X is ${mLen} for ${occasion.en}:\n${morning.x}`);
    assert.ok(eLen <= 275, `evening X is ${eLen} for ${occasion.en}:\n${evening.x}`);
    assert.ok(mLen <= 280);
    assert.ok(eLen <= 280);
    assert.ok(morning.x.startsWith(BRAND) && evening.x.startsWith(BRAND));
    assert.equal(/\p{Extended_Pictographic}/u.test(morning.x + evening.x), false);
    assert.match(morning.x, /utm_campaign=today/);
    assert.match(evening.x, /utm_campaign=evening_announcement/);
    assert.equal((morning.x.match(/https?:\/\/\S+/g) || []).length, 1);
    assert.equal((evening.x.match(/https?:\/\/\S+/g) || []).length, 1);
    assert.ok(morning.x.includes(occasion.en) && morning.x.includes(occasion.ar));
  }
});

test('X caption for a multi-day occasion shows the range and stays within 275', () => {
  const fair = { ...ev, ar: 'معرض الرياض الدولي للكتاب', en: 'Riyadh International Book Fair', cat: 'culture', start: '2026-12-10', end: '2026-12-19', days: 10, url: 'https://worlddays.info/?e=riyadh-international-book-fair' };
  const x = captionsReminder(fair).x;
  assert.match(x, /Thursday, 10 December 2026 – 19 December/);
  assert.ok(xLen(x) <= 275, x);
  assert.equal(/\p{Extended_Pictographic}/u.test(x), false);
});
