import test from 'node:test';
import assert from 'node:assert/strict';
import { altTextFor, captionsReminder, captionsTomorrow, photoCreditLine } from '../src/captions.mjs';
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
const RELATIVE_TIME = /غداً|غدا|Tomorrow|tomorrow/;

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

test('evening announcement uses the calendar date, not غداً or Tomorrow', () => {
  const d = dateLabels(ev);
  assert.equal(d.ar, 'الأربعاء، 2 ديسمبر 2026');
  assert.equal(d.en, 'Wed, 2 Dec 2026');
  const dec5 = dateLabels({ start: '2026-12-05', end: '2026-12-05', days: 1 });
  assert.equal(dec5.ar, 'السبت، 5 ديسمبر 2026');
  assert.equal(dec5.en, 'Sat, 5 Dec 2026');
  const c = captionsTomorrow(ev);
  for (const key of ['x', 'facebook', 'instagram', 'tiktok', 'youtube', 'ytTitle']) {
    assert.equal(RELATIVE_TIME.test(c[key]), false, `${key} still has a relative time word:\n${c[key]}`);
  }
  for (const key of ['x', 'facebook', 'instagram']) {
    const lines = c[key].split('\n');
    assert.equal(lines[0], `${d.ar} ${BRAND}`);
    assert.equal(lines[1], d.en);
    assert.ok(lines.includes(ev.ar), `${key} is missing the Arabic name`);
    assert.ok(lines.includes(ev.en) || lines.some(l => l.startsWith(ev.en)), `${key} is missing the English name`);
    assertBrandOnOpeningLine(c[key], d.ar);
    assert.doesNotMatch(c[key], /^تذكير/);
    assert.doesNotMatch(c[key], /📅 اليوم|Today:/);
  }
  assert.match(c.facebook, /utm_campaign=evening_announcement/);
  assert.match(c.x, /utm_campaign=evening_announcement/);
  assert.match(c.instagram, /الرابط في البايو/);
});

test('morning reminder captions start with تذكير and Reminder at the 08:00 wave, and X stays link-free', () => {
  const c = captionsReminder(ev);
  for (const key of ['x', 'facebook', 'instagram']) {
    assertBrandOnOpeningLine(c[key], 'تذكير');
    assert.match(c[key], /\nReminder: /);
    assert.equal(RELATIVE_TIME.test(c[key]), false, `${key} still has a relative time word:\n${c[key]}`);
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
  assert.match(evening.x, /utm_campaign=evening_announcement/);
  assert.match(evening.x, /^الأربعاء، 2 ديسمبر 2026 /);
  assert.equal(evening.x.split('\n')[1], 'Wed, 2 Dec 2026');
  assert.equal(RELATIVE_TIME.test(evening.x + evening.facebook + evening.instagram), false);
  assert.match(morning.x, /^تذكير/);
  const alt = altTextFor(credited);
  assert.match(alt, /Michael Surran/);
  assert.match(alt, /CC BY-SA 2\.0/);
  assert.match(alt, /اليوم العالمي لمحو الأمية الحاسوبية/);
  for (const text of [morning.x, morning.facebook, morning.instagram]) {
    assert.equal(RELATIVE_TIME.test(text), false);
    assertBrandOnOpeningLine(text, 'تذكير');
  }
});

test('photo credit is omitted unless the license is CC BY-SA', () => {
  assert.equal(photoCreditLine({ author: 'Ray Kurzweil', license: 'CC BY 1.0' }), '');
  assert.equal(photoCreditLine({ author: 'François-Auguste Biard', license: 'Public domain' }), '');
  assert.equal(photoCreditLine(null), '');
  assert.equal(altTextFor(ev), `${ev.ar} — ${ev.en}`);
});
