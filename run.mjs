#!/usr/bin/env node
// World Days — evening announcement (⏰ غداً | Tomorrow) for the next day's occasions, then the morning post (📅 اليوم | Today) at 09:00.
//   node run.mjs build     → render cards for the wave's occasion date (tomorrow, or today when WD_MODE=reminder)
//   node run.mjs publish   → schedule each event on every connected Buffer channel (needs public MEDIA_BASE_URL)
//   node run.mjs channels  → list Buffer channels (to verify the connection)
//   node run.mjs preview [YYYY-MM-DD] → like build, for any occasion date (no publishing)
//   node run.mjs plan [YYYY-MM-DD] → print the 20:30 announcement and the 09:00 reminder (no Buffer, no posting)
//
// Publish time is not the GitHub cron time. The evening cron (18:00 Riyadh) schedules Buffer
// for 20:30 that evening. The morning cron (05:00 Riyadh) schedules Buffer for 09:00.
import fs from 'node:fs';
import path from 'node:path';
import { BUNDLE_URL, loadEngine, todayIn, eventsStartingOn } from './src/engine.mjs';
import { renderCards } from './src/render.mjs';
import { altTextFor, captionsReminder, captionsTomorrow } from './src/captions.mjs';
import { listChannels, createPost, countScheduledPosts } from './src/buffer.mjs';
import { prominence, sortByProminence, planSchedule, FB_MAX_PER_RUN, FB_STAGGER_MIN, localTimeOn, formatInZone, eventDateForMode, postClock } from './src/schedule.mjs';

const TZ = process.env.WD_TIMEZONE || 'Asia/Riyadh';
// WD_MODE=reminder → 09:00 post for today's occasions (📅 اليوم | Today, then the calendar date; utm_campaign=today).
// Otherwise (tomorrow) → 20:30 announcement (⏰ غداً | Tomorrow, then the calendar date).
const MODE = process.env.WD_MODE === 'reminder' ? 'reminder' : 'tomorrow';
const CLOCK = postClock(MODE);
function envNumber(name, fallback) {
  const raw = process.env[name];
  if (raw == null || raw === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}
const POST_HOUR = envNumber('WD_POST_HOUR', CLOCK.hour);       // 09:00 morning · 20:30 evening
const POST_MINUTE = envNumber('WD_POST_MINUTE', CLOCK.minute);  // minute 0 must stay 0 (do not use ||)
const STAGGER_MIN = Number(process.env.WD_STAGGER_MIN || 20);  // minutes between events on the same channel
const KEY = process.env.BUFFER_API_KEY;
const MEDIA_BASE = (process.env.MEDIA_BASE_URL || '').replace(/\/$/, '');
const DRY = process.env.DRY_RUN === '1';
const NETWORKS = (process.env.WD_NETWORKS || 'twitter,facebook,instagram').split(',').map(x => x.trim().toLowerCase());
const ROOT = path.dirname(new URL(import.meta.url).pathname);
const ymd = d => d.toISOString().slice(0, 10);
const manifestName = mode => mode === 'reminder' ? 'manifest-reminder.json'
  : mode === 'today' ? 'manifest-today.json'
  : 'manifest-tomorrow.json';

// Morning and evening: events are ranked by prominence (see src/schedule.mjs).
// Each wave takes the top WD_MAX_PER_WAVE occasions on X and Instagram.
// Facebook stays at FB_MAX_PER_RUN (default 2) and is spaced further apart.
const MAX_PER_WAVE = Number(process.env.WD_MAX_PER_WAVE || process.env.WD_MAX_TODAY || 3);
const SCHEDULED_LIMIT = Number(process.env.WD_SCHEDULED_LIMIT || 10); // Buffer free plan: 10 queued posts per channel

async function build(dateArg) {
  const src = process.env.BUNDLE_FILE ? fs.readFileSync(process.env.BUNDLE_FILE, 'utf8')
    : await (await fetch(BUNDLE_URL, { headers: { 'User-Agent': 'WorldDaysSocialBot/1.0' } })).text();
  const wd = loadEngine(src);
  const today = todayIn(TZ);
  const target = dateArg ? new Date(dateArg + 'T00:00:00Z') : eventDateForMode(today, MODE);
  const ref = new Date(target.getTime() - 86400000);
  let events = sortByProminence(eventsStartingOn(wd, target, ref)).slice(0, MAX_PER_WAVE);
  const dir = path.join(ROOT, 'media', ymd(target));
  console.log(`[build:${MODE}] ${wd.ALL_EVENTS.length} events in database (${wd.mode}) · ${events.length} selected for ${ymd(target)}`);
  events.forEach(e => console.log('   •', e.ar, '|', e.en));
  // Photo cards stay the current design: no «غداً» / «اليوم» / «تذكير» badge. The relative label is caption-only.
  const rendered = events.length ? await renderCards(events, dir, { today: false, reminder: false, suffix: '-' + MODE }) : [];
  const manifest = {
    date: ymd(target), mode: MODE, generatedAt: new Date().toISOString(),
    items: rendered.map(({ ev, files }) => ({
      ev, captions: MODE === 'reminder' ? captionsReminder(ev) : captionsTomorrow(ev),
      files: Object.fromEntries(Object.entries(files).map(([k, f]) => [k, path.relative(ROOT, f)])),
    })),
  };
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, manifestName(MODE)), JSON.stringify(manifest, null, 2));
  pruneOldMedia(14);
  return manifest;
}

function pruneOldMedia(days) {
  const base = path.join(ROOT, 'media');
  if (!fs.existsSync(base)) return;
  const cutoff = Date.now() - days * 86400000;
  for (const d of fs.readdirSync(base)) {
    const t = Date.parse(d + 'T00:00:00Z');
    if (!isNaN(t) && t < cutoff) fs.rmSync(path.join(base, d), { recursive: true, force: true });
  }
}

// Wall-clock HH:00 today in TZ → UTC ISO string
function localTimeToday(hour, minute = 0) {
  const t = todayIn(TZ); // UTC midnight of local date
  // find the UTC offset of TZ at that moment
  const probe = new Date(t.getTime() + hour * 3600000);
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(probe).map(p => [p.type, p.value]));
  const asLocal = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour % 24, +parts.minute);
  const offset = asLocal - probe.getTime();
  return new Date(t.getTime() + hour * 3600000 + minute * 60000 - offset);
}

function channelPriority(ch) {
  const s = ch.service.toLowerCase();
  if (s.includes('twitter') || s === 'x') return 0;
  if (s.includes('facebook')) return 1;
  if (s.includes('instagram')) return 2;
  return 9;
}

function inputFor(ch, item, dueAt) {
  const s = ch.service.toLowerCase();
  const url = f => `${MEDIA_BASE}/${item.files[f]}`;
  const c = item.captions;
  const base = { channelId: ch.id, schedulingType: 'automatic', mode: 'customScheduled', dueAt };
  const altText = altTextFor(item.ev);
  if (s.includes('twitter') || s === 'x') return { ...base, text: c.x, assets: [{ image: { url: url('feed'), metadata: { altText } } }] };
  if (s.includes('facebook')) return { ...base, text: c.facebook, assets: [{ image: { url: url('feed'), metadata: { altText } } }], metadata: { facebook: { type: 'post' } } };
  if (s.includes('instagram')) return { ...base, text: c.instagram, assets: [{ image: { url: url('feed'), metadata: { altText } } }], metadata: { instagram: { type: 'post', shouldShareToFeed: true } } };
  if (s.includes('tiktok') && item.files.short) return { ...base, text: c.tiktok, assets: [{ video: { url: url('short') } }] };
  if (s.includes('youtube') && item.files.short) return { ...base, text: c.youtube, assets: [{ video: { url: url('short') } }], metadata: { youtube: { title: c.ytTitle, categoryId: '27', privacy: 'public', madeForKids: false } } };
  return null; // unsupported channel type
}

async function publish(manifest) {
  if (!KEY) throw new Error('BUFFER_API_KEY is not set');
  if (!MEDIA_BASE) throw new Error('MEDIA_BASE_URL is not set');
  const logFile = path.join(ROOT, 'posted.json');
  const log = fs.existsSync(logFile) ? JSON.parse(fs.readFileSync(logFile, 'utf8')) : {};
  const channels = (await listChannels(KEY)).filter(c => !c.isDisconnected && NETWORKS.some(n => c.service.toLowerCase().includes(n)))
    .sort((a, b) => channelPriority(a) - channelPriority(b));
  console.log(`[publish] ${channels.length} channels: ${channels.map(c => c.service + ':' + c.name).join(', ')}`);
  let first = localTimeToday(POST_HOUR, POST_MINUTE);
  if (first.getTime() < Date.now() + 3 * 60000) first = new Date(Date.now() + 3 * 60000); // late run: start in 3 minutes
  let failures = 0;
  // Late (catch-up) runs: X/Instagram drop to 2-minute gaps so missed reminders go out right away.
  // Facebook keeps FB_STAGGER_MIN even on late runs, so we don't trip Meta's frequency limit.
  const lateRun = first.getTime() > localTimeToday(POST_HOUR, POST_MINUTE).getTime();
  const gapMin = lateRun ? 2 : STAGGER_MIN;

  // Fill X first, then Facebook, then Instagram, and never exceed 10 scheduled posts per channel.
  // Facebook is also capped at FB_MAX_PER_RUN per run and spaced FB_STAGGER_MIN minutes apart.
  const room = new Map();
  if (!DRY) {
    for (const ch of channels) {
      const n = await countScheduledPosts(KEY, ch.organizationId, ch.id);
      room.set(ch.id, Math.max(0, SCHEDULED_LIMIT - n));
      console.log(`   queue ${ch.service}:${ch.name} ${n}/${SCHEDULED_LIMIT} scheduled`);
    }
  } else {
    for (const ch of channels) room.set(ch.id, SCHEDULED_LIMIT);
  }

  const planned = planSchedule({
    events: manifest.items.map(i => i.ev),
    channels,
    first,
    gapMin,
    fbMaxPerRun: FB_MAX_PER_RUN,
    fbStaggerMin: FB_STAGGER_MIN,
    log,
    date: manifest.date,
    mode: manifest.mode,
    room,
  });
  const itemBySlug = new Map(manifest.items.map(i => [i.ev.slug, i]));

  const waves = [0, 1, 2, 9].map(pri => channels.filter(ch => channelPriority(ch) === pri)).filter(w => w.length);

  for (const wave of waves) {
    const waveIds = new Set(wave.map(ch => ch.id));
    for (const row of planned) {
      if (!waveIds.has(row.channel.id)) continue;
      const ch = row.channel;
      const item = itemBySlug.get(row.ev.slug);
      if (row.action === 'already') { console.log('   = already scheduled', row.key); continue; }
      if (row.action === 'skip') {
        if (channelPriority(ch) === 0) { failures++; console.error('   ✗', row.reason, row.ev.slug); }
        else console.log('   - skip,', row.reason, row.ev.slug);
        continue;
      }
      const dueAt = row.dueAt.toISOString();
      const k = row.key;
      const input = inputFor(ch, item, dueAt);
      if (!input) { console.log('   - skip unsupported', ch.service); continue; }
      if (DRY) { console.log('   [dry]', ch.service, dueAt, item.ev.slug); continue; }
      try {
        let post;
        try { post = await createPost(KEY, input); }
        catch (e) {
          if (input.metadata && /metadata|field|argument|enum/i.test(e.message)) { const { metadata, ...rest } = input; post = await createPost(KEY, rest); }
          else throw e;
        }
        log[k] = { id: post.id, dueAt: post.dueAt };
        console.log('   ✓', ch.service, item.ev.slug, post.dueAt);
      } catch (e) { failures++; console.error('   ✗', ch.service, item.ev.slug, e.message); }
    }
  }
  // keep 60 days of log
  const cutoff = ymd(new Date(Date.now() - 60 * 86400000));
  for (const k of Object.keys(log)) if (k.slice(0, 10) < cutoff) delete log[k];
  fs.writeFileSync(logFile, JSON.stringify(log, null, 2));
  if (failures) { console.error(`[publish] ${failures} post(s) failed`); process.exitCode = 1; }
}

function printPlan(title, rows, tz = TZ) {
  console.log('\n=== ' + title + ' ===');
  for (const row of rows) {
    const svc = String(row.channel.service).padEnd(10);
    const slug = row.ev.slug;
    const pr = prominence(row.ev);
    if (row.action === 'schedule') {
      console.log(`  ${svc}  ${formatInZone(row.dueAt, tz)}  ${slug}  (prominence ${pr})`);
    } else if (row.action === 'skip') {
      console.log(`  ${svc}  SKIP  ${slug}  (${row.reason}; prominence ${pr})`);
    } else {
      console.log(`  ${svc}  already scheduled  ${slug}`);
    }
  }
}

function mockChannels() {
  return [
    { id: 'twitter', name: 'worlddaysinfo', service: 'twitter' },
    { id: 'facebook', name: 'أجندة العالم - World Days', service: 'facebook' },
    { id: 'instagram', name: 'worlddaysinfo', service: 'instagram' },
  ].sort((a, b) => channelPriority(a) - channelPriority(b));
}

function loadManifest(date) {
  const dir = path.join(ROOT, 'media', date);
  for (const name of ['manifest-tomorrow.json', 'manifest-reminder.json', 'manifest-today.json', 'manifest.json']) {
    const mfPath = path.join(dir, name);
    if (fs.existsSync(mfPath)) return JSON.parse(fs.readFileSync(mfPath, 'utf8'));
  }
  throw new Error('No manifest for ' + date + ' — run build first (or preview ' + date + ')');
}

/** Print the advance announcement and the next-morning reminder for one occasion date. */
function planForDate(date) {
  const manifest = loadManifest(date);
  const events = sortByProminence(manifest.items.map(i => i.ev)).slice(0, MAX_PER_WAVE);
  const channels = mockChannels();
  // Same occasions: announced at 20:30 the evening before, posted at 09:00 on the day.
  const announceDay = ymd(new Date(Date.parse(date + 'T00:00:00Z') - 86400000));
  const evFirst = localTimeOn(announceDay, 20, 30, TZ);
  const moFirst = localTimeOn(date, 9, 0, TZ);
  const evening = planSchedule({
    events, channels, first: evFirst, gapMin: STAGGER_MIN,
    fbMaxPerRun: FB_MAX_PER_RUN, fbStaggerMin: FB_STAGGER_MIN,
    date, mode: 'tomorrow',
  });
  const morning = planSchedule({
    events, channels, first: moFirst, gapMin: STAGGER_MIN,
    fbMaxPerRun: FB_MAX_PER_RUN, fbStaggerMin: FB_STAGGER_MIN,
    date, mode: 'reminder',
  });
  printPlan(`Evening announcement for ${date}  (start ${formatInZone(evFirst, TZ)})`, evening);
  printPlan(`Morning post for ${date}  (start ${formatInZone(moFirst, TZ)})`, morning);
}

const [cmd, arg] = process.argv.slice(2);
if (cmd === 'build') await build();
else if (cmd === 'preview') await build(arg);
else if (cmd === 'publish') {
  const dir = path.join(ROOT, 'media');
  const date = arg || ymd(eventDateForMode(todayIn(TZ), MODE));
  const mf = path.join(dir, date, manifestName(MODE));
  if (!fs.existsSync(mf)) throw new Error('No manifest for ' + date + ' — run build first');
  await publish(JSON.parse(fs.readFileSync(mf, 'utf8')));
}
else if (cmd === 'plan') planForDate(arg || ymd(eventDateForMode(todayIn(TZ), 'tomorrow')));
else if (cmd === 'channels') console.table(await listChannels(KEY));
else console.log('usage: node run.mjs build|publish|channels|preview|plan [date]');
