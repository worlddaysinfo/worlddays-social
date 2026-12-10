import test from 'node:test';
import assert from 'node:assert/strict';
import {
  prominence, sortByProminence, planSchedule, localTimeOn, formatInZone,
  FB_MAX_PER_RUN, FB_STAGGER_MIN, eventDateForMode, postClock,
} from '../src/schedule.mjs';
import { captionsReminder, captionsTomorrow } from '../src/captions.mjs';

const MAX_PER_WAVE = 3;

// Real 2 Dec 2026 occasions, in the order the old (unsorted) build emitted them
const DEC2 = [
  { slug: 'world-futures-day', ar: 'اليوم العالمي للمستقبل', en: 'World Futures Day', cat: 'tech', locAr: 'عالمي', confirmed: true },
  { slug: 'international-day-for-the-abolition-of-slavery', ar: 'اليوم الدولي لإلغاء الرق', en: 'International Day for the Abolition of Slavery', cat: 'social', locAr: 'عالمي', confirmed: true },
  { slug: 'uae-national-day', ar: 'اليوم الوطني لدولة الإمارات', en: 'UAE National Day', cat: 'national', locAr: 'الإمارات', confirmed: true },
  { slug: 'laos-national-day', ar: 'اليوم الوطني للاوس', en: 'Laos National Day', cat: 'national', locAr: 'لاوس', confirmed: true },
];

const CHANNELS = [
  { id: 'tw', name: 'worlddaysinfo', service: 'twitter' },
  { id: 'fb', name: 'أجندة العالم - World Days', service: 'facebook' },
  { id: 'ig', name: 'worlddaysinfo', service: 'instagram' },
];

const riyadh = d => formatInZone(d, 'Asia/Riyadh');
const iso = d => d.toISOString();

test('prominence ranks UAE National Day first', () => {
  assert.equal(prominence(DEC2.find(e => e.slug === 'uae-national-day')), 5);
  assert.equal(prominence(DEC2.find(e => e.slug === 'world-futures-day')), 2);
  assert.equal(prominence(DEC2.find(e => e.slug === 'international-day-for-the-abolition-of-slavery')), 2);
  assert.equal(prominence(DEC2.find(e => e.slug === 'laos-national-day')), 0);
  assert.deepEqual(sortByProminence(DEC2).map(e => e.slug), [
    'uae-national-day',
    'world-futures-day',
    'international-day-for-the-abolition-of-slavery',
    'laos-national-day',
  ]);
});

test('localTimeOn yields 20:30 and 09:00 Asia/Riyadh', () => {
  const ev = localTimeOn('2026-12-02', 20, 30, 'Asia/Riyadh');
  const mo = localTimeOn('2026-12-02', 9, 0, 'Asia/Riyadh');
  assert.equal(iso(ev), '2026-12-02T17:30:00.000Z');
  assert.equal(iso(mo), '2026-12-02T06:00:00.000Z');
  assert.deepEqual(postClock('tomorrow'), { hour: 20, minute: 30 });
  assert.deepEqual(postClock('reminder'), { hour: 9, minute: 0 });
});

test('evening wave selects tomorrow’s occasions and morning reminder selects that same day', () => {
  const today = new Date('2026-12-04T00:00:00Z');
  const tomorrow = eventDateForMode(today, 'tomorrow');
  const morning = eventDateForMode(new Date('2026-12-05T00:00:00Z'), 'reminder');
  assert.equal(iso(tomorrow).slice(0, 10), '2026-12-05');
  assert.equal(iso(morning).slice(0, 10), '2026-12-05');
  assert.notEqual(iso(eventDateForMode(today, 'reminder')).slice(0, 10), '2026-12-05');
});

function scheduled(rows, service) {
  return rows.filter(r => r.action === 'schedule' && r.channel.service === service)
    .map(r => ({ slug: r.ev.slug, utc: iso(r.dueAt), riyadh: riyadh(r.dueAt), key: r.key }));
}
function skipped(rows, service) {
  return rows.filter(r => r.action === 'skip' && r.channel.service === service)
    .map(r => r.ev.slug);
}

const TOP3 = sortByProminence(DEC2).slice(0, MAX_PER_WAVE);

test('2 Dec evening غداً announcement: previous evening 8:30 PM; X/IG top 3; Facebook only top 2, 60 minutes apart', () => {
  const first = localTimeOn('2026-12-01', 20, 30, 'Asia/Riyadh');
  const rows = planSchedule({
    events: TOP3, channels: CHANNELS, first, gapMin: 20,
    fbMaxPerRun: FB_MAX_PER_RUN, fbStaggerMin: FB_STAGGER_MIN,
    date: '2026-12-02', mode: 'tomorrow',
  });

  const x = scheduled(rows, 'twitter');
  const ig = scheduled(rows, 'instagram');
  const fb = scheduled(rows, 'facebook');

  assert.deepEqual(x.map(p => p.slug), [
    'uae-national-day',
    'world-futures-day',
    'international-day-for-the-abolition-of-slavery',
  ]);
  assert.deepEqual(ig.map(p => p.slug), x.map(p => p.slug));
  assert.deepEqual(x.map(p => p.utc), [
    '2026-12-01T17:30:00.000Z', // 8:30 PM the evening before
    '2026-12-01T17:50:00.000Z', // 8:50 PM
    '2026-12-01T18:10:00.000Z', // 9:10 PM
  ]);
  assert.deepEqual(x.map(p => p.key), [
    '2026-12-02|uae-national-day|tw',
    '2026-12-02|world-futures-day|tw',
    '2026-12-02|international-day-for-the-abolition-of-slavery|tw',
  ]);

  assert.deepEqual(fb.map(p => p.slug), ['uae-national-day', 'world-futures-day']);
  assert.deepEqual(fb.map(p => p.utc), [
    '2026-12-01T17:30:00.000Z', // 8:30 PM
    '2026-12-01T18:30:00.000Z', // 9:30 PM, 60 minutes later
  ]);
  assert.deepEqual(skipped(rows, 'facebook'), [
    'international-day-for-the-abolition-of-slavery',
  ]);
  assert.deepEqual(skipped(rows, 'twitter'), []);
  assert.deepEqual(skipped(rows, 'instagram'), []);
});

test('2 Dec morning reminder is 09:00, not 08:00; same ranking and cap; Facebook still 2 posts, 60 minutes apart', () => {
  const first = localTimeOn('2026-12-02', postClock('reminder').hour, postClock('reminder').minute, 'Asia/Riyadh');
  const rows = planSchedule({
    events: TOP3, channels: CHANNELS, first, gapMin: 20,
    fbMaxPerRun: FB_MAX_PER_RUN, fbStaggerMin: FB_STAGGER_MIN,
    date: '2026-12-02', mode: 'reminder',
  });

  const x = scheduled(rows, 'twitter');
  const ig = scheduled(rows, 'instagram');
  const fb = scheduled(rows, 'facebook');

  assert.deepEqual(x.map(p => p.slug), [
    'uae-national-day',
    'world-futures-day',
    'international-day-for-the-abolition-of-slavery',
  ]);
  assert.deepEqual(ig.map(p => p.slug), x.map(p => p.slug));
  assert.deepEqual(x.map(p => p.utc), [
    '2026-12-02T06:00:00.000Z', // 9:00 AM
    '2026-12-02T06:20:00.000Z', // 9:20 AM
    '2026-12-02T06:40:00.000Z', // 9:40 AM
  ]);
  assert.ok(x.every(p => p.key.startsWith('2026-12-02|reminder|')));

  assert.deepEqual(fb.map(p => p.slug), ['uae-national-day', 'world-futures-day']);
  assert.deepEqual(fb.map(p => p.utc), [
    '2026-12-02T06:00:00.000Z', // 9:00 AM
    '2026-12-02T07:00:00.000Z', // 10:00 AM, 60 minutes later
  ]);
  assert.deepEqual(skipped(rows, 'facebook'), [
    'international-day-for-the-abolition-of-slavery',
  ]);
});

test('evening غداً keys and morning تذكير keys do not collide, and legacy logs do not skip the other wave', () => {
  const ev = TOP3[0];
  const evening = planSchedule({
    events: [ev], channels: CHANNELS, first: localTimeOn('2026-12-01', 20, 30, 'Asia/Riyadh'),
    gapMin: 20, date: '2026-12-02', mode: 'tomorrow',
  });
  const morning = planSchedule({
    events: [ev], channels: CHANNELS, first: localTimeOn('2026-12-02', 9, 0, 'Asia/Riyadh'),
    gapMin: 20, date: '2026-12-02', mode: 'reminder',
  });
  const ek = evening.find(r => r.channel.service === 'twitter').key;
  const mk = morning.find(r => r.channel.service === 'twitter').key;
  assert.equal(ek, '2026-12-02|uae-national-day|tw');
  assert.equal(mk, '2026-12-02|reminder|uae-national-day|tw');
  assert.notEqual(mk, ek);

  const announced = { [ek]: { id: 'evening-post' } };
  const todayLog = { '2026-12-02|today|uae-national-day|tw': { id: 'old-today' } };
  const morningAfterAnnounce = planSchedule({
    events: [ev], channels: CHANNELS, first: localTimeOn('2026-12-02', 9, 0, 'Asia/Riyadh'),
    gapMin: 20, date: '2026-12-02', mode: 'reminder', log: { ...announced, ...todayLog },
  }).find(r => r.channel.service === 'twitter');
  assert.equal(morningAfterAnnounce.action, 'schedule');

  const eveningAgain = planSchedule({
    events: [ev], channels: CHANNELS, first: localTimeOn('2026-12-01', 20, 30, 'Asia/Riyadh'),
    gapMin: 20, date: '2026-12-02', mode: 'tomorrow', log: announced,
  }).find(r => r.channel.service === 'twitter');
  assert.equal(eveningAgain.action, 'already');

  const morningAgain = planSchedule({
    events: [ev], channels: CHANNELS, first: localTimeOn('2026-12-02', 9, 0, 'Asia/Riyadh'),
    gapMin: 20, date: '2026-12-02', mode: 'reminder', log: { [mk]: { id: 'morning-post' } },
  }).find(r => r.channel.service === 'twitter');
  assert.equal(morningAgain.action, 'already');
});

test('morning and evening captions both use 2 Dec 2026; evening says غداً, morning says اليوم, neither says تذكير', () => {
  const occasion = {
    ...TOP3[0],
    start: '2026-12-02',
    end: '2026-12-02',
    days: 1,
    url: 'https://worlddays.info/?e=uae-national-day',
  };
  const evening = captionsTomorrow(occasion);
  const morning = captionsReminder(occasion);
  const forbidden = /تذكير|Reminder/;
  assert.ok(morning.x.startsWith('#اجندة_العالم #WorldDays'));
  assert.match(morning.x, /Today: .+\nاليوم: /);
  assert.match(evening.x, /Tomorrow: .+\nغداً: /);
  assert.match(morning.x, /Wednesday, 2 December 2026\nالأربعاء، 2 ديسمبر 2026/);
  assert.equal(forbidden.test(morning.x + evening.x), false);
  for (const key of ['facebook']) {
    assert.equal(morning[key].split('\n')[0], '📅 اليوم | Today');
    assert.equal(evening[key].split('\n')[0], '⏰ غداً | Tomorrow');
    assert.equal(
      morning[key].split('\n').slice(1).join('\n').replaceAll('utm_campaign=today', 'utm_campaign=evening_announcement'),
      evening[key].split('\n').slice(1).join('\n'),
    );
    assert.match(morning[key], /utm_campaign=today/);
    assert.match(evening[key], /utm_campaign=evening_announcement/);
    assert.match(morning[key], /^📅 اليوم \| Today\nالأربعاء، 2 ديسمبر 2026 /);
    assert.equal(morning[key].split('\n')[2], 'Wed, 2 Dec 2026');
    assert.equal(forbidden.test(morning[key]), false, morning[key]);
    assert.equal(forbidden.test(evening[key]), false, evening[key]);
  }
  assert.equal(
    morning.instagram.split('\n').slice(1).join('\n'),
    evening.instagram.split('\n').slice(1).join('\n'),
  );
  assert.match(morning.instagram, /^📅 اليوم \| Today\nالأربعاء، 2 ديسمبر 2026 /);
  assert.match(evening.instagram, /^⏰ غداً \| Tomorrow\nالأربعاء، 2 ديسمبر 2026 /);
  assert.equal(forbidden.test(morning.instagram), false, morning.instagram);
  assert.equal(forbidden.test(evening.instagram), false, evening.instagram);
});

test('Facebook cap and spacing are config constants (defaults 2 and 60)', () => {
  assert.equal(FB_MAX_PER_RUN, 2);
  assert.equal(FB_STAGGER_MIN, 60);
});
