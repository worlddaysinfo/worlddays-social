import test from 'node:test';
import assert from 'node:assert/strict';
import {
  prominence, sortByProminence, planSchedule, localTimeOn, formatInZone,
  FB_MAX_PER_RUN, FB_STAGGER_MIN,
} from '../src/schedule.mjs';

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
  const ev = localTimeOn('2026-12-01', 20, 30, 'Asia/Riyadh');
  const mo = localTimeOn('2026-12-02', 7, 30, 'Asia/Riyadh');
  assert.equal(iso(ev), '2026-12-01T17:30:00.000Z');
  assert.equal(iso(mo), '2026-12-02T04:30:00.000Z');
});

function scheduled(rows, service) {
  return rows.filter(r => r.action === 'schedule' && r.channel.service === service)
    .map(r => ({ slug: r.ev.slug, utc: iso(r.dueAt), riyadh: riyadh(r.dueAt) }));
}
function skipped(rows, service) {
  return rows.filter(r => r.action === 'skip' && r.channel.service === service)
    .map(r => r.ev.slug);
}

test('2 Dec evening reminders: UAE first at 8:30 PM; Facebook only top 2, 60 minutes apart', () => {
  const events = sortByProminence(DEC2);
  const first = localTimeOn('2026-12-01', 20, 30, 'Asia/Riyadh');
  const rows = planSchedule({
    events, channels: CHANNELS, first, gapMin: 20,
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
    'laos-national-day',
  ]);
  assert.deepEqual(ig.map(p => p.slug), x.map(p => p.slug));
  assert.deepEqual(x.map(p => p.utc), [
    '2026-12-01T17:30:00.000Z', // 8:30 PM
    '2026-12-01T17:50:00.000Z', // 8:50 PM
    '2026-12-01T18:10:00.000Z', // 9:10 PM
    '2026-12-01T18:30:00.000Z', // 9:30 PM
  ]);

  assert.deepEqual(fb.map(p => p.slug), ['uae-national-day', 'world-futures-day']);
  assert.deepEqual(fb.map(p => p.utc), [
    '2026-12-01T17:30:00.000Z', // 8:30 PM
    '2026-12-01T18:30:00.000Z', // 9:30 PM, 60 minutes later
  ]);
  assert.deepEqual(skipped(rows, 'facebook'), [
    'international-day-for-the-abolition-of-slavery',
    'laos-national-day',
  ]);
  assert.deepEqual(skipped(rows, 'twitter'), []);
  assert.deepEqual(skipped(rows, 'instagram'), []);
});

test('2 Dec morning today posts: same ranking; Facebook still 2 posts, 60 minutes apart', () => {
  const events = sortByProminence(DEC2);
  const first = localTimeOn('2026-12-02', 7, 30, 'Asia/Riyadh');
  const rows = planSchedule({
    events, channels: CHANNELS, first, gapMin: 20,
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
    'laos-national-day',
  ]);
  assert.deepEqual(ig.map(p => p.slug), x.map(p => p.slug));
  assert.deepEqual(x.map(p => p.utc), [
    '2026-12-02T04:30:00.000Z', // 7:30 AM
    '2026-12-02T04:50:00.000Z', // 7:50 AM
    '2026-12-02T05:10:00.000Z', // 8:10 AM
    '2026-12-02T05:30:00.000Z', // 8:30 AM
  ]);

  assert.deepEqual(fb.map(p => p.slug), ['uae-national-day', 'world-futures-day']);
  assert.deepEqual(fb.map(p => p.utc), [
    '2026-12-02T04:30:00.000Z', // 7:30 AM
    '2026-12-02T05:30:00.000Z', // 8:30 AM
  ]);
  assert.deepEqual(skipped(rows, 'facebook'), [
    'international-day-for-the-abolition-of-slavery',
    'laos-national-day',
  ]);
});

test('Facebook cap and spacing are config constants (defaults 2 and 60)', () => {
  assert.equal(FB_MAX_PER_RUN, 2);
  assert.equal(FB_STAGGER_MIN, 60);
});
