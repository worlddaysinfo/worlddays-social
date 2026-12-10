import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  applyPhotoCredit, backgroundFileName, badgeText, cacheBackground, cardHtml, fitNamesInPage, NAMES_START_PX, NAMES_MIN_PX, NAMES_MAX_H,
  commonsFileTitle, FEED_H, FEED_W, findAiBackground, parseCommonsCredit,
  selectCardBackground, stripHtml,
} from '../src/render.mjs';
import { extractImgMap, indexImagesBySlug, photoUrlFor } from '../src/engine.mjs';

const JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAgAAAQABAAD//gAQTGF2YzYwLjMxLjEwMgD/2wBDAAgGBgcGBwgICAgICAkJCQoKCgkJCQkKCgoKCgoMDAwKCgoKCgoKDAwMDA0ODQ0NDA0ODg8PDxISEREVFRUZGR//xABMAAEBAAAAAAAAAAAAAAAAAAAABgEBAQAAAAAAAAAAAAAAAAAABgcQAQAAAAAAAAAAAAAAAAAAAAARAQAAAAAAAAAAAAAAAAAAAAD/wAARCAAIAAgDASIAAhEAAxEA/9oADAMBAAIRAxEAPwCLAFF/f//Z',
  'base64',
);
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const ev = {
  slug: 'world-computer-literacy-day',
  ar: 'اليوم العالمي لمحو الأمية الحاسوبية',
  en: 'World Computer Literacy Day',
  catAr: 'تعليم',
  catEn: 'Education',
  catColor: '#4f46e5',
  locAr: 'عالمي',
  start: '2026-12-02',
  end: '2026-12-02',
  days: 1,
  photo: 'https://upload.wikimedia.org/wikipedia/commons/c/c8/Students_working_on_class_assignment_in_computer_lab.jpg',
};

function http(body, { status = 200, type = 'application/octet-stream', json } = {}) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(body || '');
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: h => (String(h).toLowerCase() === 'content-type' ? type : null) },
    async arrayBuffer() { return Uint8Array.from(buf).buffer; },
    async json() { return json === undefined ? {} : json; },
  };
}

const CREDIT_API = {
  query: {
    pages: {
      1: {
        title: 'File:Students_working_on_class_assignment_in_computer_lab.jpg',
        imageinfo: [{
          extmetadata: {
            Artist: { value: '<a href="https://www.flickr.com/photos/27315689@N00">Michael Surran</a>' },
            LicenseShortName: { value: 'CC BY-SA 2.0' },
            LicenseUrl: { value: 'https://creativecommons.org/licenses/by-sa/2.0' },
          },
        }],
      },
    },
  },
};

test('Commons file titles drop the thumb prefix and query string', () => {
  assert.equal(
    commonsFileTitle('https://thumb.wikimedia.org/wikipedia/commons/thumb/c/c8/Students_working_on_class_assignment_in_computer_lab.jpg/960px-Students_working_on_class_assignment_in_computer_lab.jpg?utm_source=en.wikipedia.org&utm_campaign=api'),
    'Students_working_on_class_assignment_in_computer_lab.jpg',
  );
  assert.equal(
    commonsFileTitle('https://upload.wikimedia.org/wikipedia/commons/2/21/Biard_Abolition_de_l%27esclavage_1849.jpg'),
    "Biard_Abolition_de_l'esclavage_1849.jpg",
  );
});

test('Commons credit keeps author and license only for CC BY-SA', () => {
  const credit = parseCommonsCredit(CREDIT_API);
  assert.equal(credit.author, 'Michael Surran');
  assert.equal(credit.license, 'CC BY-SA 2.0');
  assert.equal(credit.bySa, true);
  assert.equal(stripHtml('<bdi><a href="https://example.test"><span title="French painter">François-Auguste Biard</span></a></bdi>'), 'François-Auguste Biard');
  const pd = parseCommonsCredit({
    query: { pages: { 1: { title: 'File:A.jpg', imageinfo: [{ extmetadata: {
      Artist: { value: 'François-Auguste Biard' },
      LicenseShortName: { value: 'Public domain' },
    } }] } } },
  });
  assert.equal(pd.bySa, false);
  const target = { ...ev };
  assert.ok(applyPhotoCredit(target, credit));
  assert.equal(target.photoCredit.author, 'Michael Surran');
  assert.match(target.photoCredit.sourceUrl, /commons\.wikimedia\.org\/wiki\/File:/);
  applyPhotoCredit(target, pd);
  assert.equal(target.photoCredit, undefined);
});

test('site IMG map is indexed by occasion slug', () => {
  const src = 'var IMG = { "World Computer Literacy Day": "https://upload.wikimedia.org/wikipedia/commons/c/c8/Students.jpg", "Name {with brace}": "https://upload.wikimedia.org/wikipedia/commons/a/a/x.jpg" };';
  const IMG = extractImgMap(src);
  assert.equal(IMG['World Computer Literacy Day'], 'https://upload.wikimedia.org/wikipedia/commons/c/c8/Students.jpg');
  assert.equal(IMG['Name {with brace}'], 'https://upload.wikimedia.org/wikipedia/commons/a/a/x.jpg');
  const imagesBySlug = indexImagesBySlug(
    [{ en: 'World Computer Literacy Day' }],
    IMG,
    () => 'world-computer-literacy-day',
  );
  assert.equal(
    photoUrlFor({ imagesBySlug, IMG }, { slug: 'world-computer-literacy-day', en: 'World Computer Literacy Day' }),
    'https://upload.wikimedia.org/wikipedia/commons/c/c8/Students.jpg',
  );
  assert.equal(
    photoUrlFor({ IMG: { 'direct-slug': 'https://upload.wikimedia.org/wikipedia/commons/b/b/y.jpg' } }, { slug: 'direct-slug', en: 'Missing' }),
    'https://upload.wikimedia.org/wikipedia/commons/b/b/y.jpg',
  );
  assert.equal(photoUrlFor({ IMG }, { slug: 'nope', en: 'Nope' }), '');
});

test('background download is cached as media/<date>/<slug>-bg.jpg and is not repeated', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wd-bg-'));
  let images = 0;
  let apis = 0;
  const fetchImpl = async (url) => {
    if (String(url).includes('api.php')) {
      apis++;
      return http('', { type: 'application/json', json: CREDIT_API });
    }
    images++;
    return http(JPEG, { type: 'image/jpeg' });
  };
  const first = await cacheBackground(ev, dir, { fetchImpl });
  assert.equal(path.basename(first.path), 'world-computer-literacy-day-bg.jpg');
  assert.equal(first.path, path.join(dir, backgroundFileName(ev.slug)));
  assert.equal(fs.existsSync(first.path), true);
  assert.equal(first.credit.author, 'Michael Surran');
  assert.equal(first.credit.bySa, true);
  const second = await cacheBackground(ev, dir, { fetchImpl });
  assert.equal(images, 1);
  assert.equal(apis, 1);
  assert.equal(second.credit.license, 'CC BY-SA 2.0');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a failed or non-image download falls back without throwing', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wd-bg-fail-'));
  const boom = await cacheBackground(ev, dir, { fetchImpl: async () => { throw new Error('network down'); } });
  assert.equal(boom, null);
  assert.equal(fs.existsSync(path.join(dir, 'world-computer-literacy-day-bg.jpg')), false);

  const html = await cacheBackground(ev, dir, {
    fetchImpl: async () => http('<html>nope</html>', { type: 'text/html' }),
  });
  assert.equal(html, null);

  const missing = await cacheBackground(ev, dir, {
    fetchImpl: async () => http('no', { status: 404, type: 'text/plain' }),
  });
  assert.equal(missing, null);

  const noPhoto = await cacheBackground({ ...ev, photo: '' }, dir, { fetchImpl: async () => { throw new Error('should not fetch'); } });
  assert.equal(noPhoto, null);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a PNG Commons thumb is stored as a JPEG and a later failure still keeps the cache', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wd-bg-png-'));
  let images = 0;
  const saved = await cacheBackground(
    { ...ev, slug: 'laos-national-day', photo: 'https://upload.wikimedia.org/wikipedia/commons/5/56/Flag_of_Laos.svg.png' },
    dir,
    {
      fetchImpl: async (url) => {
        if (String(url).includes('api.php')) throw new Error('credit down');
        images++;
        return http(PNG, { type: 'image/png' });
      },
    },
  );
  assert.ok(saved);
  assert.equal(path.basename(saved.path), 'laos-national-day-bg.jpg');
  const head = fs.readFileSync(saved.path).subarray(0, 3);
  assert.deepEqual([...head], [0xff, 0xd8, 0xff]);
  assert.equal(images, 1);
  const stamp = fs.statSync(saved.path).mtimeMs;
  const again = await cacheBackground(
    { ...ev, slug: 'laos-national-day', photo: 'https://upload.wikimedia.org/wikipedia/commons/5/56/Flag_of_Laos.svg.png' },
    dir,
    { fetchImpl: async () => { throw new Error('offline'); } },
  );
  assert.equal(again.path, saved.path);
  assert.equal(fs.statSync(saved.path).mtimeMs, stamp);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('every card uses the new design: English above Arabic, same size, worlddays above أجندة العالم, no badges', () => {
  assert.equal(FEED_W, 1080);
  assert.equal(FEED_H, 1350);
  assert.equal(badgeText(), '');
  assert.equal(badgeText({ today: true }), '');
  assert.equal(badgeText({ reminder: true }), '');

  const photoCard = cardHtml(ev, FEED_W, FEED_H, { background: 'world-computer-literacy-day-bg.jpg' });
  const fallback = [cardHtml(ev, FEED_W, FEED_H), cardHtml(ev, FEED_W, FEED_H, { today: true }), cardHtml(ev, FEED_W, FEED_H, { reminder: true })];

  for (const html of [photoCard, ...fallback]) {
    assert.match(html, /width:1080px;height:1350px/);
    // brand: «worlddays» above «أجندة العالم», logo mark beside it
    assert.match(html, /class="brandtext"><div class="lat"><b>world<\/b><i>days<\/i><\/div><div class="brandar" lang="ar" dir="rtl">أجندة العالم<\/div>/);
    assert.match(html, /class="m"><svg/);
    // English name above Arabic name, both inside one block with one shared size
    const en = html.indexOf('lang="en" dir="ltr">World Computer Literacy Day<');
    const ar = html.indexOf('lang="ar" dir="rtl">اليوم العالمي لمحو الأمية الحاسوبية<');
    assert.ok(en > 0 && ar > en, 'English name comes before the Arabic name');
    assert.match(html, /\.en,\.ar\{[^}]*font-weight:700;font-size:var\(--name-size\)/);
    assert.doesNotMatch(html, /\n\.ar\{[^}]*font-size/);
    assert.doesNotMatch(html, /\n\.en\{[^}]*font-size/);
    assert.doesNotMatch(html, /\.ar\{[^}]*letter-spacing/);
    // date: English line first, then Arabic
    assert.ok(html.indexOf('class="e" lang="en" dir="ltr">Wed, 2 Dec 2026<') > 0);
    assert.ok(html.indexOf('class="a" lang="ar" dir="rtl">') > html.indexOf('class="e" lang="en"'));
    // no badges, chips, pills, emoji, category, location, or URL strip
    for (const bad of [/class="pill/, /class="chip/, /class="frame"/, /class="loc"/, /class="bot"/, /class="url"/,
      /تذكير/, /REMINDER/, /اليوم · TODAY/, /غداً/, /🗓|📍/, /Education/, /تعليم/, /worlddays\.info</]) {
      assert.doesNotMatch(html, bad);
    }
  }

  assert.match(photoCard, /class="has-photo"/);
  assert.match(photoCard, /class="photo"/);
  assert.match(photoCard, /\.photo\{[^}]*inset:0/);
  assert.match(photoCard, /world-computer-literacy-day-bg\.jpg/);
  assert.match(photoCard, /class="band"/);
  assert.doesNotMatch(photoCard, /\.band\{[^}]*border-radius/);

  for (const html of fallback) {
    assert.match(html, /class="no-photo"/);
    assert.doesNotMatch(html, /-bg\.jpg/);
    assert.match(html, /linear-gradient\(150deg,#4f46e5/);
  }
});

test('the names block shrinks English and Arabic together', () => {
  const box = { style: { set: {} }, h: 600 };
  const sizes = [];
  const fake = {
    document: {
      querySelector: () => ({
        style: { setProperty: (k, v) => { sizes.push(v); box.v = parseInt(v, 10); } },
        getBoundingClientRect: () => ({ height: box.v * 8 }),
      }),
    },
  };
  const prev = globalThis.document;
  globalThis.document = fake.document;
  try {
    const size = fitNamesInPage([NAMES_START_PX, NAMES_MIN_PX, NAMES_MAX_H]);
    assert.ok(size < NAMES_START_PX && size >= NAMES_MIN_PX);
    assert.ok(size * 8 <= NAMES_MAX_H || size === NAMES_MIN_PX);
  } finally {
    globalThis.document = prev;
  }
});

test('an AI background is preferred and drops the Wikimedia credit', async () => {
  const aiDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wd-ai-'));
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'wd-out-'));
  fs.writeFileSync(path.join(aiDir, 'uae-national-day.jpg'), JPEG);
  let fetched = false;
  const occasion = {
    slug: 'uae-national-day',
    photo: 'https://upload.wikimedia.org/wikipedia/commons/a/a/x.jpg',
    photoCredit: { author: 'Someone', license: 'CC BY-SA 4.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:X.jpg' },
  };
  const chosen = await selectCardBackground(occasion, out, {
    aiDir,
    fetchImpl: async () => { fetched = true; throw new Error('should not fetch'); },
  });
  assert.equal(chosen.kind, 'ai');
  assert.match(chosen.cssPath, /uae-national-day\.jpg$/);
  assert.equal(fetched, false);
  assert.equal(occasion.photoCredit, undefined);
  fs.rmSync(aiDir, { recursive: true, force: true });
  fs.rmSync(out, { recursive: true, force: true });
});

test('without an AI background the card uses Commons, then the gradient', async () => {
  const aiDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wd-ai-empty-'));
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'wd-out-'));
  const occasion = {
    ...ev,
    photoCredit: { author: 'Someone', license: 'CC BY-SA 2.0' },
  };
  const commons = await selectCardBackground(occasion, out, {
    aiDir,
    fetchImpl: async (url) => {
      if (String(url).includes('api.php')) return http('', { type: 'application/json', json: CREDIT_API });
      return http(JPEG, { type: 'image/jpeg' });
    },
  });
  assert.equal(commons.kind, 'commons');
  assert.equal(commons.cssPath, 'world-computer-literacy-day-bg.jpg');
  assert.equal(occasion.photoCredit.author, 'Michael Surran');
  assert.equal(occasion.photoCredit.license, 'CC BY-SA 2.0');

  const missing = {
    slug: 'no-such-day',
    photo: 'https://upload.wikimedia.org/wikipedia/commons/a/a/x.jpg',
    photoCredit: { author: 'Someone', license: 'CC BY-SA 2.0' },
  };
  const gradient = await selectCardBackground(missing, out, {
    aiDir,
    fetchImpl: async () => { throw new Error('offline'); },
  });
  assert.equal(gradient.kind, 'gradient');
  assert.equal(gradient.cssPath, '');
  assert.equal(missing.photoCredit, undefined);
  fs.rmSync(aiDir, { recursive: true, force: true });
  fs.rmSync(out, { recursive: true, force: true });
});

test('committed AI backgrounds are used for their slugs and path traversal is ignored', () => {
  for (const slug of ['human-rights-day', 'iraq-victory-day', 'riyadh-international-book-fair']) {
    assert.ok(findAiBackground(slug).endsWith('media/ai-bg/' + slug + '.jpg'), slug);
  }
  assert.match(findAiBackground('uae-national-day'), /media\/ai-bg\/uae-national-day\.jpg$/);
  assert.match(findAiBackground('world-futures-day'), /media\/ai-bg\/world-futures-day\.jpg$/);
  assert.equal(findAiBackground('world-computer-literacy-day'), '');
  assert.equal(findAiBackground('../uae-national-day'), '');
});
