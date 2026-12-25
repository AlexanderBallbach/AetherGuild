/** Checks the Many paths page in a real browser, under the live site's Content-Security-Policy. Nothing leaves the machine. */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2' };
const CSP = /Content-Security-Policy "([^"]+)"/.exec(fs.readFileSync(path.join(ROOT, 'server/guild.aetherguild.org.conf'), 'utf8'))[1];
const DATA = JSON.parse(fs.readFileSync(path.join(ROOT, 'paths/data.json'), 'utf8'));
let server, browser, base;

before(async () => {
    server = http.createServer((req, res) => {
        const name = new URL(req.url, 'http://localhost').pathname;
        const file = path.join(ROOT, path.normalize(name.endsWith('/') ? name + 'index.html' : name));
        fs.readFile(file, (err, body) => {
            res.writeHead(err ? 404 : 200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Content-Security-Policy': CSP });
            res.end(err ? '' : body);
        });
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${server.address().port}/paths/`;
    browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.close(); });

async function open(width, height, theme) {
    const page = await browser.newPage({ viewport: { width, height } });
    page.wrong = [];
    page.on('pageerror', e => page.wrong.push(e.message));
    page.on('console', m => m.type() === 'error' && page.wrong.push(m.text()));
    if (theme) await page.addInitScript(t => localStorage.setItem('aether.v3', JSON.stringify({ theme: t })), theme);
    await page.goto(base);
    await page.waitForSelector('#grid button');
    return page;
}

for (const [name, w, h] of [['desktop', 1280, 800], ['phone', 390, 844]]) test(`${name}: loads, fits, and opens a square`, async () => {
    const page = await open(w, h);
    assert.equal(await page.locator('#grid button').count(), DATA.cells.length);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the page scrolls sideways');
    await page.click('[data-k="catholic|rebirth"]');
    assert.match(await page.textContent('#cell'), /Catholic Christianity.*other earthly lives/s);
    if (name === 'phone') { await page.click('#x'); assert.equal(await page.locator('#cell.open').count(), 0); }
    assert.deepEqual(page.wrong, []);
    await page.close();
});

test('comparing two traditions works, and the choice is kept', async () => {
    const page = await open(1280, 800);
    await page.selectOption('#a', 'catholic');
    await page.selectOption('#b', 'theravada');
    assert.match(await page.textContent('.sum'), /5 of 10 questions get the same answer\. 3 get opposite/);
    await page.selectOption('#b', 'zen');
    await page.reload();
    await page.waitForSelector('.sum');
    assert.equal(await page.inputValue('#b'), 'zen');
    await page.close();
});

test('it uses the theme chosen in the app', async () => {
    const page = await open(1280, 800, 'night');
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(0, 0, 0)');
    await page.close();
});

test('every entry points at things that exist', () => {
    const t = new Set(DATA.traditions.map(x => x.id)), q = new Set(DATA.questions.map(x => x.id));
    for (const c of DATA.cells) assert.ok(t.has(c.t) && q.has(c.q) && DATA.sources[c.src] && c.quote, JSON.stringify(c));
});
