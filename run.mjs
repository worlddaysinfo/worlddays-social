#!/usr/bin/env node
// World Days — daily "tomorrow" reminders for every event, posted to all social accounts via Buffer.
//   node run.mjs build     → compute tomorrow's events, render cards + short videos, write media/<date>/manifest.json
//   node run.mjs publish   → schedule each event on every connected Buffer channel (needs public MEDIA_BASE_URL)
//   node run.mjs channels  → list Buffer channels (to verify the connection)
//   node run.mjs preview [YYYY-MM-DD] → like build, for any date (no publishing)
import fs from 'node:fs';
import path from 'node:path';
import { BUNDLE_URL, loadEngine, todayIn, eventsStartingOn } from './src/engine.mjs';
import { renderCards } from './src/render.mjs';
import { captions, captionsToday } from './src/captions.mjs';
import { listChannels, createPost, countScheduledPosts } from './src/buffer.mjs';

const TZ = process.env.WD_TIMEZONE || 'Asia/Riyadh';
// WD_MODE=today → morning posts on X, Facebook and Instagram for the day's prominent events; otherwise evening reminders
const MODE = process.env.WD_MODE === 'today' ? 'today' : 'tomorrow';
const POST_HOUR = Number(process.env.WD_POST_HOUR || (MODE === 'today' ? 7 : 20));   // 07:30 morning · 20:30 evening
const POST_MINUTE = Number(process.env.WD_POST_MINUTE || 30);
const STAGGER_MIN = Number(process.env.WD_STAGGER_MIN || 20);  // minutes between events on the same evening
const KEY = process.env.BUFFER_API_KEY;
const MEDIA_BASE = (process.env.MEDIA_BASE_URL || '').replace(/\/$/, '');
const DRY = process.env.DRY_RUN === '1';
const NETWORKS = (process.env.WD_NETWORKS || 'twitter,facebook,instagram').split(',').map(x => x.trim().toLowerCase());
const ROOT = path.dirname(new URL(import.meta.url).pathname);
const ymd = d => d.toISOString().slice(0, 10);

// Morning tweets: every event of the day, the ones people search most first
const ARAB = ['السعودية', 'الإمارات', 'الكويت', 'قطر', 'البحرين', 'عُمان', 'عمان', 'اليمن', 'العراق', 'سوريا', 'سورية', 'لبنان',
  'الأردن', 'فلسطين', 'مصر', 'السودان', 'ليبيا', 'تونس', 'الجزائر', 'المغرب', 'موريتانيا', 'الصومال', 'جيبوتي', 'جزر القمر',
  'الجزيرة العربية', 'العالم العربي', 'الخليج', 'الرياض', 'جدة', 'دبي', 'أبوظبي', 'الدوحة', 'القاهرة'];
function prominence(ev) {
  if (!ev.confirmed) return 0;
  const arab = ARAB.some(a => (ev.locAr || '').includes(a));
  const global = /عالمي|دولي/.test(ev.locAr || '') || !ev.locAr;
  if (ev.cat === 'religion') return 5;
  if (arab) return ev.cat === 'national' ? 5 : 4;
  if (ev.cat === 'un') return 3;
  if (global && ['health', 'env', 'edu', 'social', 'tech', 'culture', 'astro'].includes(ev.cat)) return 2;
  return 0;
}
const MAX_TODAY = Number(process.env.WD_MAX_TODAY || 10); // never queue more events than the per-channel scheduled-post cap
const SCHEDULED_LIMIT = Number(process.env.WD_SCHEDULED_LIMIT || 10); // Buffer free plan: 10 queued posts per channel

async function build(dateArg) {
  const src = process.env.BUNDLE_FILE ? fs.readFileSync(process.env.BUNDLE_FILE, 'utf8')
    : await (await fetch(BUNDLE_URL, { headers: { 'User-Agent': 'WorldDaysSocialBot/1.0' } })).text();
  const wd = loadEngine(src);
  const today = todayIn(TZ);
  const target = dateArg ? new Date(dateArg + 'T00:00:00Z') : new Date(today.getTime() + (MODE === 'today' ? 0 : 86400000));
  const ref = new Date(target.getTime() - 86400000);
  let events = eventsStartingOn(wd, target, ref);
  if (MODE === 'today') events = events.map(e => [e, prominence(e)])
    .sort((a, b) => b[1] - a[1]).slice(0, MAX_TODAY).map(([e]) => e);
  const dir = path.join(ROOT, 'media', ymd(target));
  console.log(`[build:${MODE}] ${wd.ALL_EVENTS.length} events in database (${wd.mode}) · ${events.length} selected for ${ymd(target)}`);
  events.forEach(e => console.log('   •', e.ar, '|', e.en));
  const rendered = events.length ? await renderCards(events, dir, { today: MODE === 'today' }) : [];
  const manifest = {
    date: ymd(target), mode: MODE, generatedAt: new Date().toISOString(),
    items: rendered.map(({ ev, files }) => ({
      ev, captions: MODE === 'today' ? captionsToday(ev) : captions(ev),
      files: Object.fromEntries(Object.entries(files).map(([k, f]) => [k, path.relative(ROOT, f)])),
    })),
  };
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, MODE === 'today' ? 'manifest-today.json' : 'manifest.json'), JSON.stringify(manifest, null, 2));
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
  const altText = `${item.ev.ar} — ${item.ev.en}`;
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
  // Late (catch-up) runs: no 20-minute gaps, just 2 minutes, so missed reminders go out right away
  const lateRun = first.getTime() > localTimeToday(POST_HOUR, POST_MINUTE).getTime();
  const gapMin = lateRun ? 2 : STAGGER_MIN;
  const kp = manifest.mode === 'today' ? 'today|' : '';

  // Today posts: fill X first, then Facebook, then Instagram, and never exceed 10 scheduled posts per channel.
  // Tomorrow reminders still go to every connected channel, unchanged.
  const room = new Map();
  if (manifest.mode === 'today' && !DRY) {
    for (const ch of channels) {
      const n = await countScheduledPosts(KEY, ch.organizationId, ch.id);
      room.set(ch.id, Math.max(0, SCHEDULED_LIMIT - n));
      console.log(`   queue ${ch.service}:${ch.name} ${n}/${SCHEDULED_LIMIT} scheduled`);
    }
  } else if (manifest.mode === 'today') {
    for (const ch of channels) room.set(ch.id, SCHEDULED_LIMIT);
  }

  const dueAtFor = new Map();
  let slot = 0; // counts only events that still need posting, so already-posted ones don't leave gaps
  for (const item of manifest.items) {
    const pending = channels.some(ch => !log[`${manifest.date}|${kp}${item.ev.slug}|${ch.id}`]);
    if (!pending) { console.log('   = already scheduled on all channels', item.ev.slug); continue; }
    dueAtFor.set(item.ev.slug, new Date(first.getTime() + slot++ * gapMin * 60000).toISOString());
  }

  const waves = manifest.mode === 'today'
    ? [0, 1, 2, 9].map(pri => channels.filter(ch => channelPriority(ch) === pri)).filter(w => w.length)
    : [channels];

  for (const wave of waves) {
    for (const item of manifest.items) {
      const dueAt = dueAtFor.get(item.ev.slug);
      if (!dueAt) continue;
      for (const ch of wave) {
        const k = `${manifest.date}|${kp}${item.ev.slug}|${ch.id}`;
        if (log[k]) { console.log('   = already scheduled', k); continue; }
        if (manifest.mode === 'today' && (room.get(ch.id) ?? 0) <= 0) {
          const msg = `no scheduled-post slots left on ${ch.service}`;
          if (channelPriority(ch) === 0) { failures++; console.error('   ✗', msg, item.ev.slug); }
          else console.log('   - skip,', msg, item.ev.slug);
          continue;
        }
        const input = inputFor(ch, item, dueAt);
        if (!input) { console.log('   - skip unsupported', ch.service); continue; }
        if (DRY) { console.log('   [dry]', ch.service, dueAt, item.ev.slug); room.set(ch.id, (room.get(ch.id) ?? 1) - 1); continue; }
        try {
          let post;
          try { post = await createPost(KEY, input); }
          catch (e) {
            if (input.metadata && /metadata|field|argument|enum/i.test(e.message)) { const { metadata, ...rest } = input; post = await createPost(KEY, rest); }
            else throw e;
          }
          log[k] = { id: post.id, dueAt: post.dueAt };
          if (manifest.mode === 'today') room.set(ch.id, (room.get(ch.id) ?? 1) - 1);
          console.log('   ✓', ch.service, item.ev.slug, post.dueAt);
        } catch (e) { failures++; console.error('   ✗', ch.service, item.ev.slug, e.message); }
      }
    }
  }
  // keep 60 days of log
  const cutoff = ymd(new Date(Date.now() - 60 * 86400000));
  for (const k of Object.keys(log)) if (k.slice(0, 10) < cutoff) delete log[k];
  fs.writeFileSync(logFile, JSON.stringify(log, null, 2));
  if (failures) { console.error(`[publish] ${failures} post(s) failed`); process.exitCode = 1; }
}

const [cmd, arg] = process.argv.slice(2);
if (cmd === 'build') await build();
else if (cmd === 'preview') await build(arg);
else if (cmd === 'publish') {
  const dir = path.join(ROOT, 'media');
  const date = arg || ymd(new Date(todayIn(TZ).getTime() + (MODE === 'today' ? 0 : 86400000)));
  const mf = path.join(dir, date, MODE === 'today' ? 'manifest-today.json' : 'manifest.json');
  if (!fs.existsSync(mf)) throw new Error('No manifest for ' + date + ' — run build first');
  await publish(JSON.parse(fs.readFileSync(mf, 'utf8')));
}
else if (cmd === 'channels') console.table(await listChannels(KEY));
else console.log('usage: node run.mjs build|publish|channels|preview [date]');
