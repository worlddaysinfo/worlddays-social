// Renders branded reminder cards with the site's identity (Alexandria font, globe mark, category colour gradient).
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';

const require = createRequire(import.meta.url);
const fontDir = path.dirname(require.resolve('@fontsource-variable/alexandria/package.json')) + '/files/';

const MARK = `<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="g1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#105172"/><stop offset=".5" stop-color="#331ea0"/><stop offset="1" stop-color="#973ac4"/></linearGradient><linearGradient id="g2" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#331ea0"/><stop offset=".5" stop-color="#e4738c"/><stop offset="1" stop-color="#fa705f"/></linearGradient></defs><circle cx="32" cy="32" r="17" fill="url(#g1)"/><g fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="1.3"><ellipse cx="32" cy="32" rx="7.5" ry="17"/><path d="M16 26h32M16 38h32"/></g><ellipse cx="32" cy="32" rx="28" ry="11" fill="none" stroke="url(#g2)" stroke-width="3" transform="rotate(-25 32 32)"/><circle cx="57" cy="20" r="3.6" fill="#fa705f"/></svg>`;

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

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

function html(ev, W, H, { today = false, reminder = false } = {}) {
  const tall = H / W > 1.5;
  const u = W / 1080;
  const dl = dateLabels(ev);
  const arLen = ev.ar.length;
  const arSize = (arLen > 60 ? 62 : arLen > 40 ? 74 : arLen > 24 ? 88 : 104) * u;
  const enSize = (ev.en.length > 70 ? 32 : ev.en.length > 45 ? 38 : 44) * u;
  return `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:A;src:url(file://${fontDir}alexandria-arabic-wght-normal.woff2);font-weight:100 900;unicode-range:U+0600-06FF,U+0750-077F,U+FB50-FDFF,U+FE70-FEFF}
@font-face{font-family:A;src:url(file://${fontDir}alexandria-latin-wght-normal.woff2);font-weight:100 900}
@font-face{font-family:A;src:url(file://${fontDir}alexandria-latin-ext-wght-normal.woff2);font-weight:100 900;unicode-range:U+0100-024F,U+1E00-1EFF}
*{margin:0;padding:0;box-sizing:border-box}
body{width:${W}px;height:${H}px;font-family:A,sans-serif;color:#fff;overflow:hidden;position:relative;
 background:radial-gradient(ellipse at 85% 8%,rgba(151,58,196,.55),transparent 55%),radial-gradient(ellipse at 8% 100%,rgba(250,112,95,.35),transparent 50%),
 linear-gradient(150deg,${ev.catColor} -20%,#312e81 55%,#171738 105%)}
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
.ar{direction:rtl;text-align:right;font-weight:800;font-size:${arSize}px;line-height:1.28}
.en{direction:ltr;text-align:left;font-weight:600;font-size:${enSize}px;line-height:1.3;color:#d9d4ff}
.when{display:flex;flex-direction:column;gap:${10 * u}px;margin-top:${tall ? 30 * u : 14 * u}px;padding-top:${28 * u}px;border-top:1px solid rgba(255,255,255,.18)}
.when .a{direction:rtl;text-align:right;font-size:${34 * u}px;font-weight:600}
.when .e{direction:ltr;text-align:left;font-size:${28 * u}px;color:#C9C3EE}
.loc{direction:rtl;text-align:right;font-size:${28 * u}px;color:#C9C3EE}
.bot{display:flex;justify-content:space-between;align-items:center;direction:ltr}
.url{font-size:${34 * u}px;font-weight:700;letter-spacing:.5px}
.tm{direction:rtl;font-size:${30 * u}px;color:#C9C3EE}
</style>
<svg class="orb" viewBox="0 0 ${W} ${H}"><g fill="none" stroke="#fff" stroke-width="${2 * u}" transform="rotate(-22 ${W * .2} ${H * .55})"><ellipse cx="${W * .2}" cy="${H * .55}" rx="${W * .9}" ry="${W * .3}"/><ellipse cx="${W * .2}" cy="${H * .55}" rx="${W * 1.2}" ry="${W * .42}"/></g></svg>
<div class="wrap">
 <div class="top">
  <div class="brand"><div class="m">${MARK}</div><div class="lat"><b>world</b><i>days</i></div></div>
  <div class="pill">${reminder ? 'تذكير · REMINDER' : today ? 'اليوم · TODAY' : 'تذكير · REMINDER'}</div>
 </div>
 <div class="mid">
  <div class="chip">${esc(ev.catAr)} · ${esc(ev.catEn)}</div>
  <div class="ar">${esc(ev.ar)}</div>
  <div class="en">${esc(ev.en)}</div>
  <div class="when"><div class="a">🗓️ ${esc(dl.ar)}</div><div class="e">${esc(dl.en)}</div>
  ${ev.locAr ? `<div class="loc">📍 ${esc(ev.locAr)}</div>` : ''}</div>
 </div>
 <div class="bot"><div class="url">worlddays.info</div><div class="tm">أجندة العالم</div></div>
</div>`;
}

export async function renderCards(events, outDir, { today = false, reminder = false } = {}) {
  const sfx = reminder ? '-reminder' : today ? '-today' : '-reminder';
  fs.mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const results = [];
  try {
    for (const ev of events) {
      const files = {};
      for (const [key, W, H] of (process.env.WD_VIDEO === '1' ? [['feed', 1080, 1350], ['tall', 1080, 1920]] : [['feed', 1080, 1350]])) {
        const page = await browser.newPage({ viewport: { width: W, height: H } });
        const tmp = path.join(outDir, `${ev.slug}-${key}${sfx}.html`);
        fs.writeFileSync(tmp, html(ev, W, H, { today, reminder }));
        await page.goto('file://' + path.resolve(tmp));
        await page.evaluate(() => document.fonts.ready);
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
