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

export function badgeText({ today = false, reminder = false } = {}) {
  if (reminder) return 'تذكير · REMINDER';
  if (today) return 'اليوم · TODAY';
  return 'تذكير · REMINDER';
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

function looksLikeImage(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 8) return false;
  if (buf[0] === 0xff && buf[1] === 0xd8) return true;
  if (buf[0] === 0x89 && buf.toString('ascii', 1, 4) === 'PNG') return true;
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return true;
  if (buf.toString('ascii', 0, 3) === 'GIF') return true;
  const head = buf.subarray(0, Math.min(buf.length, 240)).toString('utf8').trimStart().toLowerCase();
  return head.startsWith('<svg') || head.startsWith('<?xml');
}

function toJpeg(buf) {
  if (isJpeg(buf)) return buf;
  if (!looksLikeImage(buf)) return null;
  const id = crypto.randomBytes(8).toString('hex');
  const tmpIn = path.join(os.tmpdir(), `wd-bg-${id}`);
  const tmpOut = tmpIn + '.jpg';
  try {
    fs.writeFileSync(tmpIn, buf);
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', tmpIn, '-frames:v', '1', '-q:v', '3', tmpOut], { timeout: 20000 });
    const out = fs.readFileSync(tmpOut);
    return isJpeg(out) ? out : null;
  } catch {
    return null;
  } finally {
    fs.rmSync(tmpIn, { force: true });
    fs.rmSync(tmpOut, { force: true });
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
    const jpeg = toJpeg(raw);
    if (!jpeg) return null;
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

export function cardHtml(ev, W, H, { today = false, reminder = false, background = '' } = {}) {
  const tall = H / W > 1.5;
  const u = W / 1080;
  const dl = dateLabels(ev);
  const arLen = ev.ar.length;
  const arSize = (arLen > 60 ? 62 : arLen > 40 ? 74 : arLen > 24 ? 88 : 104) * u;
  const enSize = (ev.en.length > 70 ? 32 : ev.en.length > 45 ? 38 : 44) * u;
  const photo = Boolean(background);
  const badge = badgeText({ today, reminder });
  const photoAr = (arLen > 60 ? 52 : arLen > 40 ? 60 : arLen > 24 ? 72 : 84) * u;
  const photoEn = (ev.en.length > 70 ? 28 : ev.en.length > 45 ? 32 : 36) * u;
  // Full-bleed photo with a light edge-to-edge brand band (no boxed panel).
  const photoCss = photo ? `
.photo{position:absolute;inset:0;z-index:0;background:#171738 url("${cssUrl(background)}") center/cover no-repeat}
.band{position:absolute;z-index:2;left:0;right:0;bottom:0;display:flex;flex-direction:column;justify-content:flex-end;gap:${12 * u}px;
 padding:${220 * u}px ${64 * u}px ${52 * u}px;
 background:linear-gradient(180deg,rgba(16,81,114,0) 0%,rgba(16,81,114,.16) 24%,rgba(49,30,160,.5) 62%,rgba(49,30,160,.72) 100%),
 linear-gradient(100deg,rgba(16,81,114,.18),rgba(151,58,196,.1) 62%,rgba(250,112,95,.16))}
.band .ar{font-size:${photoAr}px;text-shadow:0 ${2 * u}px ${18 * u}px rgba(16,23,56,.4)}
.band .en{font-size:${photoEn}px;color:#f3efff;text-shadow:0 ${1 * u}px ${12 * u}px rgba(16,23,56,.35)}
.band .when.small{display:flex;flex-direction:row;justify-content:space-between;align-items:baseline;gap:${18 * u}px;margin:0;padding:${6 * u}px 0 0;border-top:0}
.band .when.small .a{font-size:${22 * u}px;font-weight:600}
.band .when.small .e{font-size:${20 * u}px}` : '';
  return `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:A;src:url(file://${fontDir}alexandria-arabic-wght-normal.woff2);font-weight:100 900;unicode-range:U+0600-06FF,U+0750-077F,U+FB50-FDFF,U+FE70-FEFF}
@font-face{font-family:A;src:url(file://${fontDir}alexandria-latin-wght-normal.woff2);font-weight:100 900}
@font-face{font-family:A;src:url(file://${fontDir}alexandria-latin-ext-wght-normal.woff2);font-weight:100 900;unicode-range:U+0100-024F,U+1E00-1EFF}
*{margin:0;padding:0;box-sizing:border-box}
body{width:${W}px;height:${H}px;font-family:A,sans-serif;color:#fff;overflow:hidden;position:relative;
 background:${photo ? '#171738' : `radial-gradient(ellipse at 85% 8%,rgba(151,58,196,.55),transparent 55%),radial-gradient(ellipse at 8% 100%,rgba(250,112,95,.35),transparent 50%),
 linear-gradient(150deg,${ev.catColor} -20%,#312e81 55%,#171738 105%)`}}
.orb{position:absolute;inset:0;opacity:.12}
.wrap{position:absolute;inset:${70 * u}px ${72 * u}px;display:flex;flex-direction:column}
.top{display:flex;align-items:center;justify-content:space-between;direction:ltr}
.brand{display:flex;align-items:center;gap:${14 * u}px}
.brand .m{width:${88 * u}px;height:${88 * u}px;border-radius:50%;background:radial-gradient(circle,#fff,#EEEBFA);display:flex;align-items:center;justify-content:center}
.brand .m svg{width:${70 * u}px}
.lat{font-size:${40 * u}px;font-weight:800;line-height:1}
.lat i{font-style:normal;background:linear-gradient(90deg,#c08af0,#e4738c,#fa705f);-webkit-background-clip:text;color:transparent}
.pill{background:linear-gradient(135deg,#F26A1B,#FF8A3D);border-radius:999px;padding:${14 * u}px ${30 * u}px;font-weight:800;font-size:${32 * u}px;box-shadow:0 ${10 * u}px ${30 * u}px rgba(242,106,27,.35)}
.mid{flex:1;display:flex;flex-direction:column;justify-content:center;gap:${tall ? 34 * u : 24 * u}px}
.chip{align-self:flex-end;direction:rtl;border:1.5px solid rgba(255,255,255,.35);background:rgba(255,255,255,.10);border-radius:999px;padding:${8 * u}px ${22 * u}px;font-size:${26 * u}px;font-weight:600}
.ar{direction:rtl;text-align:right;font-weight:800;font-size:${arSize}px;line-height:1.35;font-family:A,sans-serif}
.en{direction:ltr;text-align:left;font-weight:600;font-size:${enSize}px;line-height:1.3;color:#d9d4ff}
.when{display:flex;flex-direction:column;gap:${10 * u}px;margin-top:${tall ? 30 * u : 14 * u}px;padding-top:${28 * u}px;border-top:1px solid rgba(255,255,255,.18)}
.when .a{direction:rtl;text-align:right;font-size:${34 * u}px;font-weight:600}
.when .e{direction:ltr;text-align:left;font-size:${28 * u}px;color:#C9C3EE}
.loc{direction:rtl;text-align:right;font-size:${28 * u}px;color:#C9C3EE}
.bot{display:flex;justify-content:space-between;align-items:center;direction:ltr}
.url{font-size:${34 * u}px;font-weight:700;letter-spacing:.5px}
.tm{direction:rtl;font-size:${30 * u}px;color:#C9C3EE}
${photoCss}
</style>
<body class="${photo ? 'has-photo' : ''}">
${photo
    ? `<div class="photo"></div>
<div class="band">
 <div class="brand"><div class="m">${MARK}</div><div class="lat"><b>world</b><i>days</i></div></div>
 <div class="ar" lang="ar" dir="rtl">${esc(ev.ar)}</div>
 <div class="en" lang="en" dir="ltr">${esc(ev.en)}</div>
 <div class="when small"><div class="a">${esc(dl.ar)}</div><div class="e">${esc(dl.en)}</div></div>
</div>`
    : `<svg class="orb" viewBox="0 0 ${W} ${H}"><g fill="none" stroke="#fff" stroke-width="${2 * u}" transform="rotate(-22 ${W * .2} ${H * .55})"><ellipse cx="${W * .2}" cy="${H * .55}" rx="${W * .9}" ry="${W * .3}"/><ellipse cx="${W * .2}" cy="${H * .55}" rx="${W * 1.2}" ry="${W * .42}"/></g></svg>
<div class="wrap">
 <div class="top">
  <div class="brand"><div class="m">${MARK}</div><div class="lat"><b>world</b><i>days</i></div></div>
  <div class="pill">${badge}</div>
 </div>
 <div class="mid">
  <div class="chip">${esc(ev.catAr)} · ${esc(ev.catEn)}</div>
  <div class="ar" lang="ar" dir="rtl">${esc(ev.ar)}</div>
  <div class="en" lang="en" dir="ltr">${esc(ev.en)}</div>
  <div class="when"><div class="a">🗓️ ${esc(dl.ar)}</div><div class="e">${esc(dl.en)}</div>
  ${ev.locAr ? `<div class="loc">📍 ${esc(ev.locAr)}</div>` : ''}</div>
 </div>
 <div class="bot"><div class="url">worlddays.info</div><div class="tm">أجندة العالم</div></div>
</div>`}
</body>`;
}

export async function renderCards(events, outDir, { today = false, reminder = false } = {}) {
  const sfx = reminder ? '-reminder' : today ? '-today' : '-reminder';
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
