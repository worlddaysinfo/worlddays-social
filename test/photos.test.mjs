import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  applyPhotoCredit, backgroundFileName, badgeText, cacheBackground, cardHtml,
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

test('photo cards keep 1080×1350, connected Arabic, and no تذكير pill on the gradient fallback', () => {
  assert.equal(FEED_W, 1080);
  assert.equal(FEED_H, 1350);
  assert.equal(badgeText(), '');
  assert.equal(badgeText({ today: true }), '');
  assert.equal(badgeText({ reminder: true }), '');

  const morning = cardHtml(ev, FEED_W, FEED_H, { background: 'world-computer-literacy-day-bg.jpg' });
  assert.match(morning, /width:1080px;height:1350px/);
  assert.match(morning, /class="has-photo"/);
  assert.match(morning, /class="photo"/);
  assert.match(morning, /\.photo\{[^}]*inset:0/);
  assert.match(morning, /class="band"/);
  assert.doesNotMatch(morning, /class="frame"/);
  assert.doesNotMatch(morning, /\.band\{[^}]*border-radius/);
  assert.match(morning, /world-computer-literacy-day-bg\.jpg/);
  assert.doesNotMatch(morning, /اليوم · TODAY/);
  assert.doesNotMatch(morning, /تذكير · REMINDER/);
  assert.doesNotMatch(morning, /class="pill/);
  assert.match(morning, /class="when small"/);
  assert.match(morning, /lang="ar" dir="rtl">اليوم العالمي لمحو الأمية الحاسوبية</);
  assert.match(morning, /\.ar\{[^}]*direction:rtl[^}]*\}/);
  assert.doesNotMatch(morning, /\.ar\{[^}]*letter-spacing/);

  const evening = cardHtml(ev, FEED_W, FEED_H, { reminder: true, background: 'world-computer-literacy-day-bg.jpg' });
  assert.doesNotMatch(evening, /تذكير · REMINDER/);
  assert.doesNotMatch(evening, /اليوم · TODAY/);
  assert.doesNotMatch(evening, /class="pill/);

  for (const opts of [{}, { today: true }, { reminder: true }]) {
    const fallback = cardHtml(ev, FEED_W, FEED_H, opts);
    assert.doesNotMatch(fallback, /has-photo/);
    assert.doesNotMatch(fallback, /class="frame"/);
    assert.doesNotMatch(fallback, /class="pill"/);
    assert.doesNotMatch(fallback, /-bg\.jpg/);
    assert.doesNotMatch(fallback, /تذكير/);
    assert.doesNotMatch(fallback, /REMINDER/);
    assert.doesNotMatch(fallback, /اليوم · TODAY/);
    assert.match(fallback, /linear-gradient\(150deg,#4f46e5/);
    assert.match(fallback, /lang="ar" dir="rtl">اليوم العالمي لمحو الأمية الحاسوبية</);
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
  assert.match(findAiBackground('uae-national-day'), /media\/ai-bg\/uae-national-day\.jpg$/);
  assert.match(findAiBackground('world-futures-day'), /media\/ai-bg\/world-futures-day\.jpg$/);
  assert.equal(findAiBackground('world-computer-literacy-day'), '');
  assert.equal(findAiBackground('../uae-national-day'), '');
});
