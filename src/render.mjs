// Renders branded reminder cards with the site's identity (Alexandria font, globe mark).
// Photo order: media/ai-bg/<slug>.jpg, then a Wikimedia Commons photo, then the gradient card.
// AI backgrounds carry no credit. A failed Commons download never fails the run.
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const FEED_W = 1080;
export const FEED_H = 1350;
export const AI_BG_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../media/ai-bg');

const require = createRequire(import.meta.url);
const fontDir = path.dirname(require.resolve('@fontsource-variable/alexandria/package.json')) + '/files/';

const MARK = `<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="g1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#105172"/><stop offset=".5" stop-color="#331ea0"/><stop offset="1" stop-color="#973ac4"/></linearGradient><linearGradient id="g2" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#331ea0"/><stop offset=".5" stop-color="#e4738c"/><stop offset="1" stop-color="#fa705f"/></linearGradient></defs><circle cx="32" cy="32" r="17" fill="url(#g1)"/><g fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="1.3"><ellipse cx="32" cy="32" rx="7.5" ry="17"/><path d="M16 26h32M16 38h32"/></g><ellipse cx="32" cy="32" rx="28" ry="11" fill="none" stroke="url(#g2)" stroke-width="3" transform="rotate(-25 32 32)"/><circle cx="57" cy="20" r="3.6" fill="#fa705f"/></svg>`;

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const UA = 'WorldDaysSocialBot/1.0 (https://worlddays.info; social@worlddays.info)';

// No relative label on the card: no «غداً» / «اليوم» / «تذكير» badge on any card. The label is caption-only.
export function badgeText() {
  return '';
}

export function backgroundFileName(slug) {
  const s = String(slug || '');
  if (!/^[a-z0-9-]{1,80}$/.test(s)) return '';
  return `${s}-bg.jpg`;
}

export function commonsFileTitle(url) {
  try {
    const pathName = String(url).split('?')[0].split('#')[0];
    let file = decodeURIComponent(pathName.split('/').pop() || '');
    file = file.replace(/^\d+px-/, '');
    return file;
  } catch {
    return '';
  }
}

export function stripHtml(s) {
  return String(s || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_, n) => {
      const c = Number(n);
      return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => {
      const c = parseInt(h, 16);
      return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : '';
    })
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isCcBySa(license) {
  return /CC\s*BY-SA/i.test(String(license || ''));
}

export function parseCommonsCredit(data) {
  const pages = data?.query?.pages || {};
  const page = Object.values(pages)[0];
  if (!page || page.missing !== undefined) return null;
  const meta = page.imageinfo?.[0]?.extmetadata;
  if (!meta) return null;
  let author = stripHtml(meta.Artist?.value || '');
  if (!author) author = stripHtml(meta.Credit?.value || '');
  if (author.length > 160) author = author.slice(0, 157) + '…';
  const license = stripHtml(meta.LicenseShortName?.value || '');
  const licenseUrl = stripHtml(meta.LicenseUrl?.value || '');
  const file = stripHtml(page.title || '').replace(/^File:/, '');
  if (!author && !license) return null;
  return { author, license, licenseUrl, file, bySa: isCcBySa(license) };
}

function commonsFilePage(file) {
  if (!file) return '';
  return 'https://commons.wikimedia.org/wiki/File:' + encodeURIComponent(file);
}

export function applyPhotoCredit(ev, credit) {
  if (credit && credit.bySa && credit.author && credit.license) {
    ev.photoCredit = {
      author: credit.author,
      license: credit.license,
      licenseUrl: credit.licenseUrl || '',
      sourceUrl: commonsFilePage(credit.file),
    };
  } else {
    delete ev.photoCredit;
  }
  return ev.photoCredit || null;
}

function isCommonsUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && /(^|\.)(?:wikimedia|wikipedia)\.org$/.test(u.hostname);
  } catch {
    return false;
  }
}

function isJpeg(buf) {
  return Buffer.isBuffer(buf) && buf.length > 100 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
}

function fileIsJpeg(p) {
  try {
    const st = fs.statSync(p);
    if (st.size < 100) return false;
    const fd = fs.openSync(p, 'r');
    const b = Buffer.alloc(3);
    fs.readSync(fd, b, 0, 3, 0);
    fs.closeSync(fd);
    return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  } catch {
    return false;
  }
}

/** media/ai-bg/<slug>.jpg when that file is a real JPEG. */
export function findAiBackground(slug, dir = AI_BG_DIR) {
  if (!/^[a-z0-9-]{1,80}$/.test(String(slug || ''))) return '';
  const file = path.join(dir, `${slug}.jpg`);
  return fileIsJpeg(file) ? file : '';
}

function cssFileUrl(absPath) {
  const resolved = path.resolve(absPath);
  return 'file://' + resolved.split('/').map((seg, i) => (i === 0 ? '' : encodeURIComponent(seg))).join('/');
}

/**
 * AI background first, then a cached Commons photo, then no photo (gradient card).
 * An AI background clears any Wikimedia credit. Never throws.
 */
export async function selectCardBackground(ev, outDir, opts = {}) {
  const ai = findAiBackground(ev?.slug, opts.aiDir || AI_BG_DIR);
  if (ai) {
    if (ev) delete ev.photoCredit;
    return { kind: 'ai', cssPath: cssFileUrl(ai) };
  }
  try {
    const cached = await cacheBackground(ev, outDir, opts);
    if (cached?.path) {
      applyPhotoCredit(ev, cached.credit);
      return { kind: 'commons', cssPath: path.basename(cached.path) };
    }
  } catch (e) {
    console.warn(`[render] background skipped for ${ev?.slug || '?'}: ${e.message}`);
  }
  if (ev) delete ev.photoCredit;
  return { kind: 'gradient', cssPath: '' };
}

function shortErr(e) {
  const stderr = e && e.stderr ? String(e.stderr).trim() : '';
  const msg = stderr || (e && e.message) || String(e || 'unknown error');
  return msg.replace(/\s+/g, ' ').trim().slice(0, 300);
}

function imageMime(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 8) return '';
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
  if (buf[0] === 0x89 && buf.toString('ascii', 1, 4) === 'PNG') return 'image/png';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (buf.toString('ascii', 0, 3) === 'GIF') return 'image/gif';
  const head = buf.subarray(0, Math.min(buf.length, 240)).toString('utf8').trimStart().toLowerCase();
  if (head.startsWith('<svg') || head.startsWith('<?xml')) return 'image/svg+xml';
  return '';
}

function looksLikeImage(buf) {
  return Boolean(imageMime(buf));
}

// The GitHub Ubuntu runner does not ship ffmpeg, so non-JPEG photos were dropped.
// Chromium rasterizes PNG, WebP, GIF, and SVG when ffmpeg cannot.
async function chromiumToJpeg(buf) {
  const mime = imageMime(buf);
  if (!mime) throw new Error('unsupported image');
  const launchOpts = {};
  if (process.env.CHROMIUM_PATH) launchOpts.executablePath = process.env.CHROMIUM_PATH;
  if (process.env.WD_CHROMIUM_NO_SANDBOX === '1') launchOpts.args = ['--no-sandbox', '--disable-dev-shm-usage'];
  const browser = await chromium.launch(launchOpts);
  try {
    const page = await browser.newPage();
    const dataUrl = `data:${mime};base64,${buf.toString('base64')}`;
    const b64 = await page.evaluate(async (src) => {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('could not decode image'));
        el.src = src;
      });
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      if (!w || !h) throw new Error('image has no pixel size');
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0);
      const url = canvas.toDataURL('image/jpeg', 0.92);
      const comma = url.indexOf(',');
      if (comma < 0) throw new Error('canvas did not return a JPEG data URL');
      return url.slice(comma + 1);
    }, dataUrl);
    const out = Buffer.from(b64, 'base64');
    if (!isJpeg(out)) throw new Error('Chromium output is not a JPEG');
    return out;
  } finally {
    await browser.close();
  }
}

async function toJpeg(buf, label = '?') {
  if (isJpeg(buf)) return buf;
  if (!looksLikeImage(buf)) {
    console.warn(`[render] ${label}: downloaded bytes are not a supported image`);
    return null;
  }
  const id = crypto.randomBytes(8).toString('hex');
  const tmpIn = path.join(os.tmpdir(), `wd-bg-${id}`);
  const tmpOut = tmpIn + '.jpg';
  let ffmpegReason = '';
  try {
    fs.writeFileSync(tmpIn, buf);
    const ffmpeg = process.env.WD_FFMPEG || 'ffmpeg';
    execFileSync(ffmpeg, ['-y', '-loglevel', 'error', '-i', tmpIn, '-frames:v', '1', '-q:v', '3', tmpOut], {
      timeout: 20000,
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    const out = fs.readFileSync(tmpOut);
    if (isJpeg(out)) return out;
    ffmpegReason = 'output is not a JPEG';
  } catch (e) {
    ffmpegReason = shortErr(e);
  } finally {
    fs.rmSync(tmpIn, { force: true });
    fs.rmSync(tmpOut, { force: true });
  }
  console.warn(`[render] ${label}: ffmpeg photo conversion failed (${ffmpegReason}); falling back to Chromium`);
  try {
    const jpeg = await chromiumToJpeg(buf);
    if (isJpeg(jpeg)) return jpeg;
    console.warn(`[render] ${label}: Chromium photo conversion failed (output is not a JPEG)`);
    return null;
  } catch (e) {
    console.warn(`[render] ${label}: Chromium photo conversion failed (${shortErr(e)})`);
    return null;
  }
}

function readSidecar(p) {
  try {
    const data = JSON.parse(fs.readFileSync(p, 'utf8'));
    if (!data || typeof data !== 'object') return null;
    return data;
  } catch {
    return null;
  }
}

async function fetchCredit(url, fetchImpl) {
  const title = commonsFileTitle(url);
  if (!title) return null;
  const api = 'https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=extmetadata&titles='
    + encodeURIComponent('File:' + title);
  const res = await fetchImpl(api, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) return null;
  const data = await res.json();
  const credit = parseCommonsCredit(data);
  if (credit && !credit.file) credit.file = title;
  return credit;
}

/**
 * Download the occasion's Commons photo once and cache it as media/<date>/<slug>-bg.jpg.
 * Returns null when there is no photo or the download fails. Never throws.
 */
export async function cacheBackground(ev, outDir, opts = {}) {
  try {
    const name = backgroundFileName(ev?.slug);
    const url = ev?.photo || ev?.image || '';
    if (!name) return null;
    fs.mkdirSync(outDir, { recursive: true });
    const dest = path.join(outDir, name);
    const side = dest + '.credit.json';
    const fetchImpl = opts.fetchImpl || fetch;

    if (fileIsJpeg(dest)) {
      let credit = readSidecar(side);
      if (!credit && isCommonsUrl(url)) {
        try { credit = await fetchCredit(url, fetchImpl); } catch (e) { console.warn('[render] photo credit skipped:', e.message); }
        if (credit) fs.writeFileSync(side, JSON.stringify(credit));
      }
      return { path: dest, credit: credit || null };
    }

    if (!isCommonsUrl(url)) return null;
    const res = await fetchImpl(url, {
      headers: { 'User-Agent': UA, Accept: 'image/*' },
      signal: AbortSignal.timeout(20000),
      redirect: 'follow',
    });
    if (!res.ok) return null;
    const raw = Buffer.from(await res.arrayBuffer());
    if (raw.length > 12 * 1024 * 1024) return null;
    const jpeg = await toJpeg(raw, ev?.slug || '?');
    if (!jpeg) {
      console.warn(`[render] ${ev?.slug || '?'}: photo could not be converted to JPEG; card will fall back to the gradient`);
      return null;
    }
    const tmp = dest + '.part';
    fs.writeFileSync(tmp, jpeg);
    fs.renameSync(tmp, dest);
    let credit = null;
    try { credit = await fetchCredit(url, fetchImpl); } catch (e) { console.warn('[render] photo credit skipped:', e.message); }
    if (credit) fs.writeFileSync(side, JSON.stringify(credit));
    return { path: dest, credit };
  } catch (e) {
    console.warn(`[render] background skipped for ${ev?.slug || '?'}: ${e.message}`);
    try { fs.rmSync(path.join(outDir, (backgroundFileName(ev?.slug) || 'x') + '.part'), { force: true }); } catch { /* ignore */ }
    return null;
  }
}

export function dateLabels(ev) {
  const d = new Date(ev.start + 'T12:00:00Z');
  const ar = new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d);
  const en = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(d);
  let arR = ar, enR = en;
  if (ev.days > 1) {
    const e = new Date(ev.end + 'T12:00:00Z');
    arR = ar + ' – ' + new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(e);
    enR = en + ' – ' + new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(e);
  }
  return { ar: arR, en: enR };
}

function cssUrl(rel) {
  return String(rel).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

// Card design (the current World Days look), used for EVERY card, with or without a photo:
//   - full-bleed photo (AI background first) or, when there is none, the brand gradient
//   - globe mark with «worlddays» ABOVE «أجندة العالم» at the top left
//   - bottom band in the brand gradient: English name ABOVE Arabic name, SAME size and weight
//   - date: English line, then Arabic line
//   - no badge, chip, pill, emoji, location line or URL strip on the card
export const NAMES_START_PX = 52;
export const NAMES_MIN_PX = 30;
export const NAMES_MAX_H = 380;

/** Runs in the page: shrinks the English and Arabic names together until the block fits. */
export function fitNamesInPage([startPx, minPx, maxH]) {
  const box = document.querySelector('.names');
  if (!box) return 0;
  let size = startPx;
  const apply = () => box.style.setProperty('--name-size', size + 'px');
  apply();
  while (size > minPx && box.getBoundingClientRect().height > maxH) { size -= 2; apply(); }
  return size;
}

export function cardHtml(ev, W, H, { background = '' } = {}) {
  const u = W / 1080;
  const dl = dateLabels(ev);
  const photo = Boolean(background);
  const bodyBg = photo
    ? '#171738'
    : `radial-gradient(ellipse at 85% 8%,rgba(151,58,196,.55),transparent 55%),radial-gradient(ellipse at 8% 100%,rgba(250,112,95,.35),transparent 50%),
 linear-gradient(150deg,${ev.catColor || '#4f46e5'} -20%,#312e81 55%,#171738 105%)`;
  const photoCss = photo ? `
.photo{position:absolute;inset:0;z-index:0;background:#171738 url("${cssUrl(background)}") 50% 45%/cover no-repeat;filter:saturate(1.12) contrast(1.06) brightness(1.03)}
.headshade{position:absolute;left:0;right:0;top:0;height:${260 * u}px;z-index:2;pointer-events:none;background:linear-gradient(180deg,rgba(12,8,32,.46) 0%,rgba(12,8,32,.16) 58%,transparent 100%)}` : `
.orb{position:absolute;inset:0;opacity:.12;z-index:0}`;
  const orb = photo ? '' : `<svg class="orb" viewBox="0 0 ${W} ${H}"><g fill="none" stroke="#fff" stroke-width="${2 * u}" transform="rotate(-22 ${W * .2} ${H * .55})"><ellipse cx="${W * .2}" cy="${H * .55}" rx="${W * .9}" ry="${W * .3}"/><ellipse cx="${W * .2}" cy="${H * .55}" rx="${W * 1.2}" ry="${W * .42}"/></g></svg>`;
  return `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:A;src:url(file://${fontDir}alexandria-arabic-wght-normal.woff2);font-weight:100 900;unicode-range:U+0600-06FF,U+0750-077F,U+FB50-FDFF,U+FE70-FEFF}
@font-face{font-family:A;src:url(file://${fontDir}alexandria-latin-wght-normal.woff2);font-weight:100 900}
@font-face{font-family:A;src:url(file://${fontDir}alexandria-latin-ext-wght-normal.woff2);font-weight:100 900;unicode-range:U+0100-024F,U+1E00-1EFF}
*{margin:0;padding:0;box-sizing:border-box}
body{width:${W}px;height:${H}px;font-family:A,sans-serif;color:#fff;overflow:hidden;position:relative;background:${bodyBg}}
${photoCss}
.brand{position:absolute;left:${48 * u}px;top:${36 * u}px;display:flex;align-items:center;gap:${14 * u}px;direction:ltr;z-index:5}
.brand .m{width:${56 * u}px;height:${56 * u}px;border-radius:50%;background:radial-gradient(circle,#fff,#EEEBFA);display:flex;align-items:center;justify-content:center;box-shadow:0 ${8 * u}px ${24 * u}px rgba(0,0,0,.4)}
.brand .m svg{width:${44 * u}px}
.brandtext{display:flex;flex-direction:column;align-items:flex-start;gap:${4 * u}px}
.lat,.brandar{font-size:${22 * u}px;font-weight:700;line-height:1.05;color:#fff;text-shadow:0 ${2 * u}px ${12 * u}px rgba(0,0,0,.55)}
.brandar{direction:rtl}
.lat i{font-style:normal;background:linear-gradient(90deg,#c08af0,#e4738c,#fa705f);-webkit-background-clip:text;background-clip:text;color:transparent}
.band{position:absolute;z-index:3;left:0;right:0;bottom:0;padding:${240 * u}px ${56 * u}px ${52 * u}px;
 background:linear-gradient(180deg,rgba(16,81,114,0) 0%,rgba(16,81,114,.14) 22%,rgba(49,30,160,.52) 62%,rgba(49,30,160,.78) 100%)}
.band::before{content:"";position:absolute;inset:0;z-index:-1;pointer-events:none;background:linear-gradient(100deg,rgba(16,81,114,.16),rgba(151,58,196,.1) 62%,rgba(250,112,95,.14));-webkit-mask-image:linear-gradient(180deg,transparent 0%,#000 55%);mask-image:linear-gradient(180deg,transparent 0%,#000 55%)}
.names{--name-size:${NAMES_START_PX * u}px;display:flex;flex-direction:column;gap:${8 * u}px;text-shadow:0 ${2 * u}px ${16 * u}px rgba(0,0,0,.75),0 ${1 * u}px ${3 * u}px rgba(0,0,0,.85)}
.en,.ar{font-weight:700;font-size:var(--name-size);line-height:1.2;color:#fff}
.en{direction:ltr;text-align:left}
.ar{direction:rtl;text-align:right}
.when{margin-top:${18 * u}px;padding-top:${14 * u}px;display:flex;flex-direction:column;gap:${4 * u}px;text-shadow:0 ${2 * u}px ${10 * u}px rgba(0,0,0,.75)}
.when .e,.when .a{font-size:${24 * u}px;font-weight:700;color:#fff;line-height:1.25}
.when .e{direction:ltr;text-align:left}
.when .a{direction:rtl;text-align:right}
</style>
<body class="${photo ? 'has-photo' : 'no-photo'}">
${photo ? '<div class="photo"></div>\n<div class="headshade"></div>' : orb}
<div class="brand"><div class="m">${MARK}</div><div class="brandtext"><div class="lat"><b>world</b><i>days</i></div><div class="brandar" lang="ar" dir="rtl">أجندة العالم</div></div></div>
<div class="band">
  <div class="names">
    <div class="en" lang="en" dir="ltr">${esc(ev.en)}</div>
    <div class="ar" lang="ar" dir="rtl">${esc(ev.ar)}</div>
  </div>
  <div class="when">
    <div class="e" lang="en" dir="ltr">${esc(dl.en)}</div>
    <div class="a" lang="ar" dir="rtl">${esc(dl.ar)}</div>
  </div>
</div>
</body>`;
}

export async function renderCards(events, outDir, { today = false, reminder = false, suffix } = {}) {
  // suffix names the wave (-tomorrow / -reminder) so the evening and morning files never share a URL.
  // Buffer keeps the first image it fetched for a URL, so a reused name publishes the stale card.
  const sfx = suffix ?? (reminder ? '-reminder' : today ? '-today' : '-reminder');
  fs.mkdirSync(outDir, { recursive: true });
  const launchOpts = {};
  if (process.env.CHROMIUM_PATH) launchOpts.executablePath = process.env.CHROMIUM_PATH;
  if (process.env.WD_CHROMIUM_NO_SANDBOX === '1') launchOpts.args = ['--no-sandbox', '--disable-dev-shm-usage'];
  const browser = await chromium.launch(launchOpts);
  const results = [];
  try {
    for (const ev of events) {
      const chosen = await selectCardBackground(ev, outDir);
      const background = chosen.cssPath;
      console.log(`   • ${chosen.kind} ${ev.slug}`);
      const files = {};
      for (const [key, W, H] of (process.env.WD_VIDEO === '1' ? [['feed', FEED_W, FEED_H], ['tall', 1080, 1920]] : [['feed', FEED_W, FEED_H]])) {
        const page = await browser.newPage({ viewport: { width: W, height: H } });
        const tmp = path.join(outDir, `${ev.slug}-${key}${sfx}.html`);
        fs.writeFileSync(tmp, cardHtml(ev, W, H, { today, reminder, background }));
        await page.goto('file://' + path.resolve(tmp));
        await page.evaluate(() => document.fonts.ready);
        if (background) {
          try {
            await page.evaluate(async () => {
              const el = document.querySelector('.photo');
              if (!el) return;
              const raw = getComputedStyle(el).backgroundImage;
              const m = raw && raw.match(/url\(["']?(.*?)["']?\)/);
              if (!m) return;
              await new Promise(resolve => {
                const img = new Image();
                const t = setTimeout(resolve, 8000);
                img.onload = img.onerror = () => { clearTimeout(t); resolve(); };
                img.src = m[1];
              });
            });
          } catch (e) { console.warn(`[render] photo wait skipped for ${ev.slug}: ${e.message}`); }
        }
        await page.evaluate(fitNamesInPage, [NAMES_START_PX, NAMES_MIN_PX, NAMES_MAX_H]).catch(() => {});
        await page.waitForTimeout(300);
        const out = path.join(outDir, `${ev.slug}-${key}${sfx}.jpg`);
        await page.screenshot({ path: out, type: 'jpeg', quality: 92 });
        await page.close(); fs.unlinkSync(tmp);
        files[key] = out;
      }
      // 6-second vertical video (slow zoom) for TikTok and YouTube Shorts — only when enabled
      if (process.env.WD_VIDEO === '1') {
      const mp4 = path.join(outDir, `${ev.slug}-short.mp4`);
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-loop', '1', '-i', files.tall,
        '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100',
        '-vf', "scale=1188:2112,zoompan=z='min(zoom+0.0008,1.08)':d=180:s=1080x1920:fps=30,format=yuv420p",
        '-t', '6', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-c:a', 'aac', '-shortest', '-movflags', '+faststart', mp4]);
      files.short = mp4;
      }
      results.push({ ev, files });
    }
  } finally { await browser.close(); }
  return results;
}
