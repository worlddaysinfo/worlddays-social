import test from 'node:test';
import assert from 'node:assert/strict';
import { captionsReminder, captionsToday } from '../src/captions.mjs';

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
