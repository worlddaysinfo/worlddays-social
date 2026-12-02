import test from 'node:test';
import assert from 'node:assert/strict';
import {
  prominence, sortByProminence, planSchedule, localTimeOn, formatInZone,
  FB_MAX_PER_RUN, FB_STAGGER_MIN,
} from '../src/schedule.mjs';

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

test('localTimeOn yields 20:30 and 07:30 Asia/Riyadh', () => {
  const ev = localTimeOn('2026-12-02', 20, 30, 'Asia/Riyadh');
  const mo = localTimeOn('2026-12-02', 7, 30, 'Asia/Riyadh');
  assert.equal(iso(ev), '2026-12-02T17:30:00.000Z');
  assert.equal(iso(mo), '2026-12-02T04:30:00.000Z');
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

test('2 Dec same-day evening reminders: UAE first at 8:30 PM; X/IG top 3; Facebook only top 2, 60 minutes apart', () => {
  const first = localTimeOn('2026-12-02', 20, 30, 'Asia/Riyadh');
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
    '2026-12-02T17:30:00.000Z', // 8:30 PM
    '2026-12-02T17:50:00.000Z', // 8:50 PM
    '2026-12-02T18:10:00.000Z', // 9:10 PM
  ]);
  assert.ok(x.every(p => p.key.startsWith('2026-12-02|reminder|')));

  assert.deepEqual(fb.map(p => p.slug), ['uae-national-day', 'world-futures-day']);
  assert.deepEqual(fb.map(p => p.utc), [
    '2026-12-02T17:30:00.000Z', // 8:30 PM
    '2026-12-02T18:30:00.000Z', // 9:30 PM, 60 minutes later
  ]);
  assert.deepEqual(skipped(rows, 'facebook'), [
    'international-day-for-the-abolition-of-slavery',
  ]);
  assert.deepEqual(skipped(rows, 'twitter'), []);
  assert.deepEqual(skipped(rows, 'instagram'), []);
});

test('2 Dec morning today posts: same ranking and cap; Facebook still 2 posts, 60 minutes apart', () => {
  const first = localTimeOn('2026-12-02', 7, 30, 'Asia/Riyadh');
  const rows = planSchedule({
    events: TOP3, channels: CHANNELS, first, gapMin: 20,
    fbMaxPerRun: FB_MAX_PER_RUN, fbStaggerMin: FB_STAGGER_MIN,
    date: '2026-12-02', mode: 'today',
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
    '2026-12-02T04:30:00.000Z', // 7:30 AM
    '2026-12-02T04:50:00.000Z', // 7:50 AM
    '2026-12-02T05:10:00.000Z', // 8:10 AM
  ]);
  assert.ok(x.every(p => p.key.startsWith('2026-12-02|today|')));

  assert.deepEqual(fb.map(p => p.slug), ['uae-national-day', 'world-futures-day']);
  assert.deepEqual(fb.map(p => p.utc), [
    '2026-12-02T04:30:00.000Z', // 7:30 AM
    '2026-12-02T05:30:00.000Z', // 8:30 AM
  ]);
  assert.deepEqual(skipped(rows, 'facebook'), [
    'international-day-for-the-abolition-of-slavery',
  ]);
});

test('morning today keys and evening reminder keys do not collide', () => {
  const ev = TOP3[0];
  const morning = planSchedule({
    events: [ev], channels: CHANNELS, first: localTimeOn('2026-12-02', 7, 30, 'Asia/Riyadh'),
    gapMin: 20, date: '2026-12-02', mode: 'today',
  });
  const evening = planSchedule({
    events: [ev], channels: CHANNELS, first: localTimeOn('2026-12-02', 20, 30, 'Asia/Riyadh'),
    gapMin: 20, date: '2026-12-02', mode: 'reminder',
  });
  const mk = morning.find(r => r.channel.service === 'twitter').key;
  const ek = evening.find(r => r.channel.service === 'twitter').key;
  assert.equal(mk, '2026-12-02|today|uae-national-day|tw');
  assert.equal(ek, '2026-12-02|reminder|uae-national-day|tw');
  assert.notEqual(mk, ek);
});

test('Facebook cap and spacing are config constants (defaults 2 and 60)', () => {
  assert.equal(FB_MAX_PER_RUN, 2);
  assert.equal(FB_STAGGER_MIN, 60);
});
