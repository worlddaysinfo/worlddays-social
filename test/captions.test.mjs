import test from 'node:test';
import assert from 'node:assert/strict';
import { altTextFor, captionsReminder, captionsTomorrow, photoCreditLine } from '../src/captions.mjs';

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

function openingAndRest(text) {
  const [first, ...rest] = String(text).split('\n');
  return { first, rest: rest.join('\n') };
}

function assertBrandOnOpeningLine(text, lead) {
  const { first, rest } = openingAndRest(text);
  assert.match(first, new RegExp('^' + lead));
  assert.ok(first.includes(BRAND), `opening line is missing the brand hashtags:\n${first}`);
  assert.equal(HAMZA_BRAND.test(text), false);
  assert.equal(rest.includes('#اجندة_العالم') || rest.includes('#WorldDays'), false, `brand hashtag repeated after the opening line:\n${text}`);
}

test('evening announcement captions start with غداً and Tomorrow, hashtags on the opening line', () => {
  const c = captionsTomorrow(ev);
  for (const key of ['x', 'facebook', 'instagram']) {
    assertBrandOnOpeningLine(c[key], 'غداً');
    assert.match(c[key], /\nTomorrow: /);
    assert.doesNotMatch(c[key], /^تذكير/);
    assert.doesNotMatch(c[key], /📅 اليوم|Today:/);
  }
  assert.match(c.x, /Tomorrow: World Computer Literacy Day/);
  assert.match(c.facebook, /utm_campaign=tomorrow_reminder/);
  assert.match(c.x, /utm_campaign=tomorrow_reminder/);
  assert.match(c.instagram, /الرابط في البايو/);
  assert.notEqual(c.x.split('\n')[0], c.x.split('\n').find(l => l.startsWith('Tomorrow:')));
});

test('morning reminder captions start with تذكير and Reminder at the 08:00 wave, and X stays link-free', () => {
  const c = captionsReminder(ev);
  for (const key of ['x', 'facebook', 'instagram']) {
    assertBrandOnOpeningLine(c[key], 'تذكير');
    assert.match(c[key], /\nReminder: /);
    assert.doesNotMatch(c[key], /غداً|Tomorrow/i);
    assert.doesNotMatch(c[key], /📅 اليوم|Today:/);
  }
  assert.match(c.x, /Reminder: World Computer Literacy Day/);
  assert.doesNotMatch(c.x, /worlddays\.info\/\?e=/);
  assert.match(c.facebook, /utm_campaign=morning_reminder/);
  assert.match(c.instagram, /الرابط في البايو/);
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
  assert.doesNotMatch(morning.x, /worlddays\.info\/\?e=/);
  assert.match(evening.x, /utm_campaign=tomorrow_reminder/);
  assert.match(evening.x, /^غداً/);
  assert.match(morning.x, /^تذكير/);
  const alt = altTextFor(credited);
  assert.match(alt, /Michael Surran/);
  assert.match(alt, /CC BY-SA 2\.0/);
  assert.match(alt, /اليوم العالمي لمحو الأمية الحاسوبية/);
  for (const text of [morning.x, morning.facebook, morning.instagram]) {
    assert.doesNotMatch(text, /غداً|Tomorrow/i);
    assertBrandOnOpeningLine(text, 'تذكير');
  }
});

test('photo credit is omitted unless the license is CC BY-SA', () => {
  assert.equal(photoCreditLine({ author: 'Ray Kurzweil', license: 'CC BY 1.0' }), '');
  assert.equal(photoCreditLine({ author: 'François-Auguste Biard', license: 'Public domain' }), '');
  assert.equal(photoCreditLine(null), '');
  assert.equal(altTextFor(ev), `${ev.ar} — ${ev.en}`);
});
