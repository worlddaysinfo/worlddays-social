import test from 'node:test';
import assert from 'node:assert/strict';
import { altTextFor, captionsReminder, captionsToday, photoCreditLine } from '../src/captions.mjs';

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

const TIME_WORDS = /غداً|غدا|Tomorrow|tomorrow|\btoday is\b/i;

test('reminder captions have no relative time words and use تذكير / Reminder', () => {
  const c = captionsReminder(ev);
  for (const [k, text] of Object.entries(c)) {
    assert.equal(TIME_WORDS.test(text), false, `${k} still has a relative time word:\n${text}`);
  }
  assert.match(c.x, /^⏰ تذكير: /);
  assert.match(c.x, /Reminder: /);
  assert.doesNotMatch(c.x, /\bToday:/);
  assert.doesNotMatch(c.x, /اليوم:/);
  assert.match(c.facebook, /utm_campaign=today_reminder/);
  assert.match(c.x, /utm_campaign=today_reminder/);
  assert.match(c.facebook, /⏰ تذكير: /);
  assert.match(c.facebook, /⏰ Reminder: /);
  assert.match(c.instagram, /الرابط في البايو/);
});

test('morning today captions still say اليوم / Today and stay link-free on X', () => {
  const c = captionsToday(ev);
  assert.match(c.x, /📅 اليوم: /);
  assert.match(c.x, /Today: /);
  assert.doesNotMatch(c.x, /غداً|Tomorrow/i);
  assert.doesNotMatch(c.x, /worlddays\.info\/\?e=/);
  assert.match(c.facebook, /utm_campaign=today_post/);
});

const bySa = {
  author: 'Michael Surran',
  license: 'CC BY-SA 2.0',
  licenseUrl: 'https://creativecommons.org/licenses/by-sa/2.0',
  sourceUrl: 'https://commons.wikimedia.org/wiki/File:Students_working_on_class_assignment_in_computer_lab.jpg',
};

test('CC BY-SA photo credit names the author and license', () => {
  const credited = { ...ev, photoCredit: bySa };
  const reminder = captionsReminder(credited);
  const morning = captionsToday(credited);
  for (const c of [reminder, morning]) {
    assert.match(c.facebook, /Michael Surran/);
    assert.match(c.facebook, /CC BY-SA 2\.0/);
    assert.match(c.facebook, /commons\.wikimedia\.org\/wiki\/File:/);
    assert.match(c.instagram, /Michael Surran/);
    assert.match(c.instagram, /CC BY-SA 2\.0/);
    assert.doesNotMatch(c.x, /commons\.wikimedia\.org/);
  }
  assert.doesNotMatch(morning.x, /worlddays\.info\/\?e=/);
  assert.match(reminder.x, /utm_campaign=today_reminder/);
  const alt = altTextFor(credited);
  assert.match(alt, /Michael Surran/);
  assert.match(alt, /CC BY-SA 2\.0/);
  assert.match(alt, /اليوم العالمي لمحو الأمية الحاسوبية/);
  for (const text of Object.values(reminder)) {
    assert.equal(TIME_WORDS.test(text), false);
  }
});

test('photo credit is omitted unless the license is CC BY-SA', () => {
  assert.equal(photoCreditLine({ author: 'Ray Kurzweil', license: 'CC BY 1.0' }), '');
  assert.equal(photoCreditLine({ author: 'François-Auguste Biard', license: 'Public domain' }), '');
  assert.equal(photoCreditLine(null), '');
  assert.equal(altTextFor(ev), `${ev.ar} — ${ev.en}`);
});
