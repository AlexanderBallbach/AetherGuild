// The front site in site/: links resolve, the pages fit a phone, and stories from the server are shown as text only.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..', 'site');
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' };
// The live policy, so a page that breaks it fails here first.
const CSP = /Content-Security-Policy "([^"]+)"/.exec(fs.readFileSync(path.join(__dirname, '..', 'server', 'aetherguild.org.conf'), 'utf8'))[1];
let server, browser, base;

before(async () => {
  server = http.createServer((q, r) => {
    const p = decodeURIComponent(q.url.split('?')[0]);
    const f = [p === '/' ? '/index.html' : p, p + '.html'].map((x) => path.join(ROOT, x)).find((x) => x.startsWith(ROOT) && fs.existsSync(x) && fs.statSync(x).isFile());
    r.writeHead(f ? 200 : 404, { 'content-type': TYPES[path.extname(f || '.html')] || 'text/html', 'content-security-policy': CSP });
    r.end(fs.readFileSync(f || path.join(ROOT, '404.html')));
  }).listen(0);
  await new Promise((ok) => server.once('listening', ok));
  base = 'http://localhost:' + server.address().port;
  browser = await chromium.launch();
});
after(async () => { await browser.close(); server.close(); });

async function open(url, width, stories) {
  const page = await browser.newPage({ viewport: { width, height: 844 } }), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.route('https://guild.aetherguild.org/**', (r) => r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: stories || [] }));
  await page.goto(base + url, { waitUntil: 'networkidle' });
  return { page, errors };
}

for (const url of ['/', '/about']) for (const width of [320, 390, 800, 1280]) {
  test(url + ' at ' + width + ' px', async () => {
    const { page, errors } = await open(url, width);
    assert.deepEqual(errors, []);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'scrolls sideways');
    for (const href of new Set(await page.$$eval('a[href^="/"]', (a) => a.map((x) => x.getAttribute('href'))))) {
      const [p, id] = href.split('#'), r = await page.request.get(base + p);
      assert.equal(r.status(), 200, href);
      if (id) assert.ok((await r.text()).includes('id="' + id + '"'), href);
    }
    await page.close();
  });
}

test('stories are text, and none are shown when there are none', async () => {
  const none = await open('/', 1280);
  assert.equal(await none.page.isVisible('[data-recent]'), false);
  const { page } = await open('/', 1280, [{ id: 'a&b', body: { title: '<img src=x>', feel: 'Made up.' } }, { id: 'c', body: { feel: 'No title.' } }]);
  assert.equal(await page.locator('[data-stories] a').count(), 1);
  assert.equal(await page.locator('[data-stories] img').count(), 0);
  assert.match(await page.locator('[data-stories] a').getAttribute('href'), /#experiences\?id=a%26b$/);
});

test('the example shows only the parts that are ticked', async () => {
  const { page } = await open('/', 390);
  assert.equal(await page.isVisible('[data-part="3"]'), false);
  await page.getByLabel('Where it was').check();
  assert.equal(await page.isVisible('[data-part="3"]'), true);
  for (const n of ['What happened', 'How it felt', 'Where it was']) await page.getByLabel(n).uncheck();
  assert.equal(await page.isVisible('[data-none]'), true);
});

test('the star is whole at the top, then gains a color with each question', async () => {
  const { page } = await open('/', 1280);
  const lit = () => page.$$eval('[data-star] > :not(.off)', (s) => Math.max(...s.map((x) => Number(x.dataset.fill))));
  assert.equal(await lit(), 6);
  const seen = [];
  for (const el of await page.$$('[data-ask]')) {
    await el.evaluate((n) => scrollTo(0, n.getBoundingClientRect().top + scrollY - innerHeight * 0.55));
    await page.waitForTimeout(80);
    seen.push(await lit());
  }
  assert.deepEqual(seen, [1, 2, 3, 4, 5, 6]);
});

test('every star is the logo tool\'s own output', () => {
  const shape = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8').match(/points="[^"]+"/g).join();
  const logo = fs.readFileSync(path.join(__dirname, '..', 'mark.svg'), 'utf8').match(/<polygon[^>]+>/g).join();
  for (const f of ['mark.svg', 'logo/star.svg']) assert.equal(fs.readFileSync(path.join(ROOT, f), 'utf8').match(/<polygon[^>]+>/g).join(), logo, f);
  for (const f of fs.readdirSync(path.join(ROOT, 'logo'))) {
    assert.match(fs.readFileSync(path.join(ROOT, 'logo', f), 'utf8'), /<metadata id="polylogo-spec">/, f);
    assert.equal(shape('logo/' + f), shape('mark.svg'), f);
  }
  for (const f of ['index.html', 'about.html', '404.html']) assert.doesNotMatch(fs.readFileSync(path.join(ROOT, f), 'utf8'), /<(svg|path|polygon)/, f);
});
