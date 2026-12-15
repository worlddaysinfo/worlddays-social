import test from 'node:test';
import assert from 'node:assert/strict';
import { altTextFor, captionsReminder, captionsTomorrow, occasionHashtags, photoCreditLine, questionFor, xLen } from '../src/captions.mjs';
import { eventsStartingOn } from '../src/engine.mjs';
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

function countTag(text, tag) {
  const body = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return (String(text).match(new RegExp(body + '(?![\\p{L}\\p{N}_])', 'gu')) || []).length;
}

test('occasion hashtags are CamelCase in English and underscored in Arabic', () => {
  assert.deepEqual(
    occasionHashtags({ en: 'World Soil Day', ar: 'اليوم العالمي للتربة' }),
    ['#اليوم_العالمي_للتربة', '#WorldSoilDay'],
  );
  assert.deepEqual(
    occasionHashtags({ en: 'International Day of Neutrality', ar: 'اليوم الدولي للحياد' }),
    ['#اليوم_الدولي_للحياد', '#InternationalDayOfNeutrality'],
  );
  assert.deepEqual(
    occasionHashtags({ en: 'Arabic Language Day', ar: 'اليوم العالمي للغة العربية' }),
    ['#اليوم_العالمي_للغة_العربية', '#ArabicLanguageDay'],
  );
  assert.equal(occasionHashtags({ en: 'World AIDS Day', ar: 'اليوم العالمي للإيدز' })[1], '#WorldAIDSDay');
  assert.equal(occasionHashtags({ en: "Saint Lucy's Day", ar: 'عيد القديسة لوسيا' })[1], '#SaintLucysDay');
  assert.equal(occasionHashtags({ en: "Côte d'Ivoire Independence", ar: 'استقلال ساحل العاج' })[1], '#CoteDIvoireIndependence');
});

test('generated hashtags drop diacritics, punctuation, emoji and years', () => {
  assert.deepEqual(
    occasionHashtags({
      en: 'São Tomé Independence Day! 🌱',
      ar: 'اليَومُ العَالَمِيُّ لِلتُّربَةِ',
    }),
    ['#اليوم_العالمي_للتربة', '#SaoTomeIndependenceDay'],
  );
  assert.deepEqual(
    occasionHashtags({ en: '«World Soil Day»', ar: '«اليوم العالمي للتربة»' }),
    ['#اليوم_العالمي_للتربة', '#WorldSoilDay'],
  );
  assert.deepEqual(occasionHashtags({ en: 'Expo 2025', ar: 'إكسبو ٢٠٢٥' }), ['#إكسبو', '#Expo']);
  assert.deepEqual(occasionHashtags({ en: '!!!', ar: '...' }), []);
  assert.deepEqual(occasionHashtags({ en: '---', ar: '؟؟' }), []);
  assert.deepEqual(occasionHashtags({ en: '12345', ar: '...' }), []);
  assert.deepEqual(occasionHashtags({ en: '', ar: null }), []);
});

test('hashtags longer than 40 characters are skipped, not truncated', () => {
  const slavery = occasionHashtags({
    en: 'International Day for the Abolition of Slavery',
    ar: 'اليوم الدولي لإلغاء الرق',
  });
  assert.deepEqual(slavery, ['#اليوم_الدولي_لإلغاء_الرق']);
  assert.equal(slavery.some(t => t.includes('Abolition')), false);
  const bothLong = occasionHashtags({
    en: 'World Alzheimer and Cognitive Disability Awareness Day',
    ar: 'اليوم العالمي للتوعية بمرض الزهايمر والخرف وأنواع الإعاقة الإدراكية',
  });
  assert.deepEqual(bothLong, []);
  const kept = '#' + 'A'.repeat(39);
  const dropped = '#' + 'B'.repeat(40);
  assert.equal([...kept].length, 40);
  assert.equal([...dropped].length, 41);
  assert.deepEqual(
    occasionHashtags({ en: 'World Soil Day', ar: 'لا', hashtagEn: kept, hashtagAr: '#لا' }),
    ['#لا', kept],
  );
  assert.deepEqual(
    occasionHashtags({ en: 'World Soil Day', ar: 'اليوم العالمي للتربة', hashtagEn: dropped, hashtagAr: '#___' }),
    ['#اليوم_العالمي_للتربة', '#WorldSoilDay'],
  );
  for (const tag of [kept, ...slavery]) assert.ok([...tag].length <= 40, tag);
});

test('a curated hashtag is preferred over the generated one', () => {
  assert.deepEqual(
    occasionHashtags({
      en: 'World AIDS Day',
      ar: 'اليوم العالمي للإيدز',
      hashtagEn: '#WAD',
      hashtags: { ar: '#اليوم_العالمي_للإيدز' },
    }),
    ['#اليوم_العالمي_للإيدز', '#WAD'],
  );
  assert.deepEqual(
    occasionHashtags({
      en: 'World Soil Day',
      ar: 'اليوم العالمي للتربة',
      hashtags: ['#WorldSoilDay', '#اليوم_العالمي_للتربة'],
    }),
    ['#اليوم_العالمي_للتربة', '#WorldSoilDay'],
  );
  assert.deepEqual(
    occasionHashtags({ en: 'Culture', ar: 'ثقافة', hashtagEn: '#Culture', hashtagAr: '#Culture' }),
    ['#Culture'],
  );
  assert.deepEqual(
    occasionHashtags({ en: 'World Soil Day 🌱', ar: 'التربة', hashtagEn: '#World🌱Soil' }),
    ['#التربة', '#WorldSoil'],
  );
});

test('occasion records can carry official hashtags through to the caption input', () => {
  const target = new Date('2026-12-18T00:00:00Z');
  const rows = eventsStartingOn({
    ALL_EVENTS: [
      {
        ar: 'اليوم العالمي للغة العربية', en: 'Arabic Language Day', c: 'culture', v: 1,
        hashtagEn: '#ArabicLanguageDay', hashtagAr: '#اليوم_العالمي_للغة_العربية',
        loc: { ar: 'عالمي', en: 'Worldwide' },
      },
      {
        ar: 'يوم بلا وسم', en: 'Day Without A Tag', c: 'culture', v: 1,
        loc: { ar: 'عالمي', en: 'Worldwide' },
      },
    ],
    CATS: { culture: { ar: 'ثقافة', en: 'Culture', color: '#000' } },
    nextOccurrence: () => ({ s: target, e: target }),
    slugOf: e => e.en === 'Arabic Language Day' ? 'arabic-language-day' : 'day-without-a-tag',
  }, target, new Date('2026-12-17T00:00:00Z'));
  const arabic = rows.find(r => r.slug === 'arabic-language-day');
  const plain = rows.find(r => r.slug === 'day-without-a-tag');
  assert.equal(arabic.hashtagEn, '#ArabicLanguageDay');
  assert.equal(arabic.hashtagAr, '#اليوم_العالمي_للغة_العربية');
  assert.equal(plain.hashtagEn, undefined);
  assert.equal(plain.hashtagAr, undefined);
  assert.equal(plain.hashtags, undefined);
});

const SOIL = {
  ...ev,
  ar: 'اليوم العالمي للتربة',
  en: 'World Soil Day',
  cat: 'env',
  start: '2026-12-05',
  end: '2026-12-05',
  url: 'https://worlddays.info/?e=world-soil-day',
};
const SOIL_AR = '#اليوم_العالمي_للتربة';
const SOIL_EN = '#WorldSoilDay';

test('Facebook puts occasion hashtags on one line and Instagram on their own line', () => {
  const c = captionsTomorrow(SOIL);
  const d = dateLabels(SOIL);
  assert.equal(c.facebook.split('\n')[1], `${d.ar} ${BRAND}`);
  assert.equal(c.instagram.split('\n')[1], `${d.ar} ${BRAND}`);
  const fbLine = c.facebook.split('\n').find(l => l.includes(SOIL_EN));
  assert.equal(fbLine, `${SOIL_AR} ${SOIL_EN} #بيئة #Environment`);
  assert.equal(c.facebook.split('\n').filter(l => l.includes(SOIL_EN) || l.includes(SOIL_AR)).length, 1);
  assert.equal(c.facebook.trimEnd().split('\n').at(-1), fbLine);

  const ig = c.instagram.split('\n');
  const catAt = ig.indexOf('#بيئة #Environment');
  const occAt = ig.indexOf(`${SOIL_AR} ${SOIL_EN}`);
  assert.ok(catAt > ig.indexOf('الرابط في البايو'));
  assert.ok(occAt === catAt + 1, ig.join('\n'));
  assert.equal(ig.at(-1), `${SOIL_AR} ${SOIL_EN}`);
  assert.equal(ig[occAt].includes('#بيئة'), false);
  assert.equal(ig[occAt].includes('#Environment'), false);

  const tags = c.instagram.match(/#[\p{L}\p{N}_]+/gu);
  assert.ok(tags.length >= 6 && tags.length <= 10, tags.join(' '));
  for (const text of [c.x, c.facebook, c.instagram]) {
    assert.equal(countTag(text, '#اجندة_العالم'), 1);
    assert.equal(countTag(text, '#WorldDays'), 1);
    assert.equal(countTag(text, SOIL_AR), 1);
    assert.equal(countTag(text, SOIL_EN), 1);
    assert.equal(HAMZA_BRAND.test(text), false);
  }
  assert.match(c.instagram, /الرابط في البايو/);
  assert.doesNotMatch(c.instagram, /https:\/\/worlddays\.info\/\?e=/);
  assert.match(c.facebook, /utm_source=facebook&utm_medium=social&utm_campaign=evening_announcement/);
  assert.equal((c.facebook.match(/https?:\/\/\S+/g) || []).length, 1);
});

test('category tags that repeat an occasion hashtag are not duplicated', () => {
  const national = captionsReminder({
    ...ev,
    ar: 'اليوم الوطني',
    en: 'National Day',
    cat: 'national',
    url: 'https://worlddays.info/?e=national-day',
  });
  for (const text of [national.facebook, national.instagram]) {
    assert.equal(countTag(text, '#اليوم_الوطني'), 1);
    assert.equal(countTag(text, '#NationalDay'), 1);
  }
  const branded = captionsReminder({
    ...ev,
    hashtagEn: '#WorldDays',
    hashtagAr: '#اجندة_العالم',
  });
  for (const key of ['x', 'facebook', 'instagram']) {
    assert.equal(countTag(branded[key], '#WorldDays'), 1, branded[key]);
    assert.equal(countTag(branded[key], '#اجندة_العالم'), 1, branded[key]);
  }
});

test('computer literacy captions keep brand hashtags and add the occasion pair', () => {
  const c = captionsReminder(ev);
  const occAr = '#اليوم_العالمي_لمحو_الأمية_الحاسوبية';
  const occEn = '#WorldComputerLiteracyDay';
  assert.ok([...occAr].length <= 40 && [...occEn].length <= 40);
  assert.ok(c.x.startsWith(`${BRAND} ${occAr} ${occEn}`), c.x);
  assert.equal(c.facebook.split('\n').at(-1), `${occAr} ${occEn} #تعليم #Education`);
  const ig = c.instagram.split('\n');
  assert.ok(ig.includes('#تعليم #Education'));
  assert.equal(ig.at(-1), `${occAr} ${occEn}`);
  assert.ok(ig.indexOf(`${occAr} ${occEn}`) > ig.indexOf('الرابط في البايو'));
  assertBrandOnDateLine(c.facebook, 'الأربعاء، 2 ديسمبر 2026');
  assertBrandOnDateLine(c.instagram, 'الأربعاء، 2 ديسمبر 2026');
});

test('a photo credit still follows the hashtag line', () => {
  const c = captionsReminder({ ...SOIL, photoCredit: bySa });
  for (const text of [c.facebook, c.instagram]) {
    const tagAt = text.indexOf(SOIL_EN);
    const creditAt = text.indexOf('📷 Michael Surran');
    assert.ok(tagAt > 0 && creditAt > tagAt, text);
  }
  assert.equal(c.instagram.split('\n').filter(l => l === `${SOIL_AR} ${SOIL_EN}`).length, 1);
  assert.doesNotMatch(c.x, /Michael Surran/);
});

test('X keeps occasion hashtags when they fit and drops them before the date', () => {
  const roomy = captionsReminder(SOIL);
  assert.match(roomy.x, new RegExp(`^${BRAND} ${SOIL_AR} ${SOIL_EN}\\n`));
  assert.match(roomy.x, /Saturday, 5 December 2026\nالسبت، 5 ديسمبر 2026/);
  assert.ok(xLen(roomy.x) <= 275);
  assert.equal(/\p{Extended_Pictographic}/u.test(roomy.x), false);

  const tagEn = '#SoilDay';
  const tagAr = '#التربة_العالمية_واليوم_الطويل';
  assert.ok([...tagAr].length > [...tagEn].length);
  let foundPartial = false;
  let foundNone = false;
  for (let n = 0; n < 220; n++) {
    const text = captionsReminder({
      ...SOIL,
      en: 'World Soil Day ' + 'x'.repeat(n),
      ar: 'اليوم العالمي للتربة ' + 'ا'.repeat(n),
      hashtagEn: tagEn,
      hashtagAr: tagAr,
    }).x;
    const hasEn = text.includes(tagEn);
    const hasAr = text.includes(tagAr);
    const hasDate = text.includes('Saturday, 5 December 2026');
    assert.ok(text.includes('World Soil Day'));
    assert.match(text.split('\n').at(-1), /^https:\/\/worlddays\.info\/\?e=world-soil-day&utm_source=x&utm_medium=social&utm_campaign=today$/);
    assert.equal(text.slice(text.split('\n\n')[0].length).includes('#'), false, text);
    assert.ok(text.startsWith(BRAND));
    if (xLen(text) > 275) {
      assert.equal(hasEn || hasAr || hasDate, false, text);
      break;
    }
    if (hasEn || hasAr) assert.equal(hasDate, true, 'dates stay while an occasion hashtag remains:\n' + text);
    if (hasEn !== hasAr) {
      assert.equal(hasEn, true, text);
      assert.equal(hasAr, false, text);
      foundPartial = true;
    }
    if (hasDate && !hasEn && !hasAr) foundNone = true;
  }
  assert.equal(foundPartial, true);
  assert.equal(foundNone, true);
});
