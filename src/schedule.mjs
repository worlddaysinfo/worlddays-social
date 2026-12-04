// Shared scheduling helpers: prominence ranking and per-channel post plans.
// Facebook is capped and spaced further apart to stay under Meta frequency limits.

export const FB_MAX_PER_RUN = Number(process.env.WD_FB_MAX_PER_RUN || 2);
export const FB_STAGGER_MIN = Number(process.env.WD_FB_STAGGER_MIN || 60);

// Places people search most first (same ranking for the evening غداً announcement and the morning تذكير)
export const ARAB = ['السعودية', 'الإمارات', 'الكويت', 'قطر', 'البحرين', 'عُمان', 'عمان', 'اليمن', 'العراق', 'سوريا', 'سورية', 'لبنان',
  'الأردن', 'فلسطين', 'مصر', 'السودان', 'ليبيا', 'تونس', 'الجزائر', 'المغرب', 'موريتانيا', 'الصومال', 'جيبوتي', 'جزر القمر',
  'الجزيرة العربية', 'العالم العربي', 'الخليج', 'الرياض', 'جدة', 'دبي', 'أبوظبي', 'الدوحة', 'القاهرة'];

export function prominence(ev) {
  if (!ev.confirmed) return 0;
  const arab = ARAB.some(a => (ev.locAr || '').includes(a));
  const global = /عالمي|دولي/.test(ev.locAr || '') || !ev.locAr;
  if (ev.cat === 'religion') return 5;
  if (arab) return ev.cat === 'national' ? 5 : 4;
  if (ev.cat === 'un') return 3;
  if (global && ['health', 'env', 'edu', 'social', 'tech', 'culture', 'astro'].includes(ev.cat)) return 2;
  return 0;
}

export function sortByProminence(events) {
  return events
    .map(e => [e, prominence(e)])
    .sort((a, b) => b[1] - a[1])
    .map(([e]) => e);
}

export function isFacebook(ch) {
  return String(ch.service || '').toLowerCase().includes('facebook');
}

function logKey(date, mode, slug, channelId) {
  // Evening غداً announcements keep the historical unprefixed key
  // (`date|slug|channelId`, through 2 Dec 2026). A date already announced
  // is not announced again. Morning تذكير uses `date|reminder|slug|channelId`,
  // which does not match the evening key or the legacy `date|today|...` posts,
  // so neither the advance announcement nor an old «اليوم» post blocks the
  // reminder. Same-day evening تذكير rows from 2–3 Dec 2026 already use the
  // reminder key and are treated as sent.
  if (mode === 'tomorrow') return `${date}|${slug}|${channelId}`;
  const kp = mode === 'today' ? 'today' : 'reminder';
  return `${date}|${kp}|${slug}|${channelId}`;
}

/**
 * Occasion date a wave covers. `todayUtcMidnight` is UTC midnight of the
 * local calendar day the workflow is running.
 * - tomorrow: the next local day (evening غداً announcement, published 20:30).
 * - reminder: that same local day (morning تذكير at 08:00 of what was announced
 *   the previous evening).
 */
export function eventDateForMode(todayUtcMidnight, mode) {
  const base = todayUtcMidnight instanceof Date ? todayUtcMidnight : new Date(todayUtcMidnight);
  if (mode === 'tomorrow') return new Date(base.getTime() + 86400000);
  return new Date(base.getTime());
}

/** Publish clock in Asia/Riyadh. Morning reminder is 08:00, evening announcement is 20:30. */
export function postClock(mode) {
  return mode === 'reminder' ? { hour: 8, minute: 0 } : { hour: 20, minute: 30 };
}

/**
 * Build the per-channel post plan for one run (evening غداً announcement or morning تذكير).
 * X and Instagram keep the regular stagger. Facebook only gets the top
 * FB_MAX_PER_RUN occasions, at least FB_STAGGER_MIN minutes apart.
 * Does not mutate `room`.
 */
export function planSchedule({
  events,
  channels,
  first,
  gapMin,
  fbMaxPerRun = FB_MAX_PER_RUN,
  fbStaggerMin = FB_STAGGER_MIN,
  log = {},
  date,
  mode,
  room,
}) {
  const roomLeft = room ? new Map(room) : null;
  const fbUsed = new Map();
  const slot = new Map();
  for (const ch of channels) {
    fbUsed.set(ch.id, events.filter(ev => log[logKey(date, mode, ev.slug, ch.id)]).length);
    slot.set(ch.id, 0);
  }

  const rows = [];
  for (const ev of events) {
    for (const ch of channels) {
      const key = logKey(date, mode, ev.slug, ch.id);
      if (log[key]) {
        rows.push({ channel: ch, ev, action: 'already', key });
        continue;
      }
      if (roomLeft && (roomLeft.get(ch.id) ?? 0) <= 0) {
        rows.push({ channel: ch, ev, action: 'skip', reason: `no scheduled-post slots left on ${ch.service}`, key });
        continue;
      }
      if (isFacebook(ch) && (fbUsed.get(ch.id) ?? 0) >= fbMaxPerRun) {
        rows.push({ channel: ch, ev, action: 'skip', reason: `Facebook cap ${fbMaxPerRun} per run`, key });
        continue;
      }
      const gap = isFacebook(ch) ? fbStaggerMin : gapMin;
      const dueAt = new Date(first.getTime() + (slot.get(ch.id) ?? 0) * gap * 60000);
      slot.set(ch.id, (slot.get(ch.id) ?? 0) + 1);
      if (isFacebook(ch)) fbUsed.set(ch.id, (fbUsed.get(ch.id) ?? 0) + 1);
      if (roomLeft) roomLeft.set(ch.id, (roomLeft.get(ch.id) ?? 1) - 1);
      rows.push({ channel: ch, ev, action: 'schedule', dueAt, key });
    }
  }
  return rows;
}

/** Wall-clock time on YYYY-MM-DD in `tz` → Date (UTC instant). */
export function localTimeOn(ymd, hour, minute = 0, tz = 'Asia/Riyadh') {
  const t = new Date(`${ymd}T00:00:00Z`);
  const probe = new Date(t.getTime() + hour * 3600000);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit',
    }).formatToParts(probe).map(p => [p.type, p.value]),
  );
  const asLocal = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour % 24, +parts.minute);
  const offset = asLocal - probe.getTime();
  return new Date(t.getTime() + hour * 3600000 + minute * 60000 - offset);
}

export function formatInZone(date, tz = 'Asia/Riyadh') {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: tz, hour12: true, weekday: 'short', year: 'numeric', month: 'short',
      day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h12',
    }).formatToParts(date).map(p => [p.type, p.value]),
  );
  const day = `${parts.day} ${parts.month} ${parts.year}`;
  const time = `${parts.hour}:${parts.minute} ${parts.dayPeriod}`;
  return `${parts.weekday}, ${day}, ${time} (${tz})`;
}
