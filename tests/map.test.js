/**
 * Checks what the map and the layers menu do, in a real browser.
 *
 * It relies only on window.app.map, a few element ids, and input[name=basemap] /
 * input[name=overlay] inside the layers panel, so the page can be restyled freely.
 *
 * Nothing leaves the machine: libraries come from vendor/, map tiles are empty and
 * Overpass data is a small stand-in. Live tiles, Overpass and the Guild's database are not tested.
 *
 * Run: npm install && npx playwright install chromium && npm test
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const DENVER = { longitude: -104.99, latitude: 39.74 };
const SIZES = { desktop: { width: 1280, height: 800 }, phone: { width: 390, height: 844 } };
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const CORS = { 'access-control-allow-origin': '*' };

let server, browser, base;

before(async () => {
    server = http.createServer((req, res) => {
        const name = new URL(req.url, 'http://localhost').pathname;
        if (name.startsWith('/supabase-api/')) return api(req, res, name.slice(13));
        const file = path.join(ROOT, name === '/' ? 'index.html' : path.normalize(name));
        fs.readFile(file, (err, body) => {
            res.writeHead(err ? 404 : 200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
            res.end(err ? '' : body);
        });
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${server.address().port}/`;
    browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
});

after(async () => {
    await browser?.close();
    server?.close();
});

// A small stand-in for the Guild's server. server/guild.sql is what really decides.
const db = { reports: [], accounts: {}, expired: false, renewed: 0 };
function api(req, res, name) {
    let body = '';
    req.on('data', part => { body += part; }).on('end', () => {
        const say = (status, data, headers) => { res.writeHead(status, { 'Content-Type': 'application/json', ...headers }); res.end(data ? JSON.stringify(data) : ''); };
        const row = body ? JSON.parse(body) : {}, token = (req.headers.authorization || '').slice(7);
        const session = email => ({ access_token: `in-${++db.renewed}`, refresh_token: email, expires_in: 3600, user: { id: email, email } });
        if (name === '/auth/v1/signup') {
            if (db.accounts[row.email]) return say(422, { error_code: 'user_already_exists' });
            db.accounts[row.email] = row.password;
            return say(200, session(row.email));
        }
        if (name === '/auth/v1/token') {
            if (row.refresh_token) { db.expired = false; return say(200, session(row.refresh_token)); }
            return db.accounts[row.email] === row.password ? say(200, session(row.email)) : say(400, { error_code: 'invalid_credentials' });
        }
        if (name === '/auth/v1/logout') return say(204);
        if (name !== '/rest/v1/guild_reports') return say(200, [], { 'Content-Range': '*/0' });
        if (req.method === 'GET') return say(200, db.reports, { 'Content-Range': `0-0/${db.reports.length}` });
        if (db.expired || !token.startsWith('in-')) return say(401, { code: 'PGRST303' });
        const id = new URL(req.url, base).searchParams.get('id')?.slice(3), mine = db.reports.filter(r => r.id === id);
        if (req.method === 'PATCH') { mine.forEach(r => Object.assign(r, row, { edited_at: '2024-04-09T18:00:00Z' })); return say(200, mine); }
        if (req.method === 'DELETE') { db.reports = db.reports.filter(r => r.id !== id); return say(200, mine); }
        db.reports.unshift({ user_id: 'ana@example.org', status: 'pending_review', created_at: '2024-04-08T18:00:00Z', ...row });
        say(201);
    });
}

const FAKE_OSM = {
    elements: [
        { type: 'node', id: 1, lat: 39.739, lon: -104.991 },
        { type: 'way', id: 3, geometry: [{ lat: 39.739, lon: -104.991 }, { lat: 39.741, lon: -104.989 }] }
    ]
};
const FAKE_TILES = { tilejson: '3.0.0', tiles: ['https://tiles.invalid/{z}/{x}/{y}.pbf'], minzoom: 0, maxzoom: 14 };

// Made-up cases, in the shape tools/cases/build.py writes
const FAKE_CASES = {
    built: '2024-04-08', start: { name: 'Denver', lat: 39.74, lng: -104.99, zoom: 9 },
    cases: [
        ['a-1', 'The humming barn', 'sound_phenomenon', 'explained', 39.74, -104.99, 5],
        ['a-2', 'A light on the hill', 'light_phenomenon', 'unresolved', 39.90, -104.60, 0],
        ['a-3', 'A lamp in the window', 'haunting', 'insufficient_data', 39.90, -104.60, 0],
        ['a-4', 'The lake beast', 'creature', 'folklore', null, null, 0],
    ].map(([id, title, category, status, lat, lng, km]) => ({ id, title, category, status, lat, lng, km, evidence: 2, place: 'Somewhere', from: '1901-03', to: null, who: 'Two people',
        reported: `Said of ${id}`, documented: `Shown for ${id}`, explained: `Cause of ${id}`, open: '', checked: 1,
        sources: [{ title: 'A newspaper', url: 'https://example.org/a', type: 'journalism' }, { title: 'Bad', url: 'javascript:alert(1)', type: '' }] })),
};

async function open(t, { size = 'desktop', tileDelay = 0, cases = 404 } = {}) {
    const context = await browser.newContext({ viewport: SIZES[size], geolocation: DENVER, permissions: ['geolocation'] });
    t.after(() => context.close());
    const state = { errors: [], overpass: 0 };

    await context.route(url => url.hostname !== '127.0.0.1', async route => {
        const url = route.request().url();
        const json = data => route.fulfill({ json: data, headers: CORS });

        if (/overpass/.test(url)) { state.overpass++; return json(FAKE_OSM); }
        if (/openfreemap\.org\/planet$/.test(url)) {
            await new Promise(resolve => setTimeout(resolve, tileDelay));
            return json(FAKE_TILES);
        }
        if (/\.pbf$/.test(url)) return route.fulfill({ body: Buffer.alloc(0), headers: CORS });
        if (/World_Imagery/.test(url)) return route.fulfill({ path: path.join(ROOT, 'tests/tile.png'), contentType: 'image/png', headers: CORS });
        return route.abort();
    });

    // Never the real file, which may be lying here for a preview
    await context.route('**/cases/cases.json', route => cases === 404 || cases === 500 ? route.fulfill({ status: cases, body: '' }) : route.fulfill({ json: cases }));

    context.setDefaultTimeout(10000);
    const page = await context.newPage();
    page.on('pageerror', error => state.errors.push(error.message));
    page.on('dialog', dialog => { state.errors.push(dialog.message()); dialog.dismiss(); });
    await page.goto(base);
    return { page, state };
}

const mapReady = page => page.waitForFunction(() => window.app?.map?.loaded() && window.app.map.getZoom() > 0);
const zoom = page => page.evaluate(() => window.app.map.getZoom());
const goTo = (page, z) => page.evaluate(([c, z]) => window.app.map.jumpTo({ center: [c.longitude, c.latitude], zoom: z }), [DENVER, z]);
const visibleLayers = page => page.evaluate(() => window.app.map.getStyle().layers
    .filter(layer => layer.layout?.visibility !== 'none').map(layer => layer.id).sort());
const overlays = page => page.$$eval('#layer-tree-container input[name=overlay]', els => els.map(el => ({ id: el.value, on: el.checked })));
const overlay = (page, id) => page.locator(`#layer-tree-container input[name=overlay][value="${id}"]`);

// Waits until the visible layers pass a test, so checks do not depend on timing
async function layersWhere(page, message, check) {
    let layers;
    for (let i = 0; i < 50; i++) {
        layers = await visibleLayers(page);
        if (check(layers)) return layers;
        await page.waitForTimeout(100);
    }
    assert.fail(`${message}. Visible layers: ${layers.join(', ')}`);
}

const same = expected => layers => layers.join() === expected.join();

for (const size of Object.keys(SIZES)) {
    test(`${size}: map loads, and the menu and buttons work, also after a reload`, async t => {
        const { page, state } = await open(t, { size });
        for (const visit of ['first visit', 'reload']) {
            if (visit === 'reload') await page.reload();
            await mapReady(page);

            const panel = page.locator('#layer-tree-container');
            assert.equal(await panel.isVisible(), false, `${visit}: menu starts closed`);
            await page.click('#toggle-layers-btn');
            assert.equal(await panel.isVisible(), true, `${visit}: menu opens`);
            const box = await panel.boundingBox();
            assert.ok(box.x >= 0 && box.x + box.width <= SIZES[size].width, `${visit}: menu fits the screen`);
            await page.click('#toggle-layers-btn');
            assert.equal(await panel.isVisible(), false, `${visit}: menu closes`);

            const start = await zoom(page);
            await page.click('#zoom-in');
            await page.waitForFunction(z => window.app.map.getZoom() > z + 0.9, start);
            await page.waitForFunction(() => !window.app.map.isMoving());
            await page.click('#zoom-out');
            await page.waitForFunction(z => window.app.map.getZoom() < z + 0.1, start);

            await page.click('#locate-btn');
            await page.waitForFunction(c => !window.app.map.isMoving()
                && Math.abs(window.app.map.getCenter().lng - c.longitude) < 0.01, DENVER);
        }
        assert.deepEqual(state.errors, []);
    });
}

test('each layer turns on and off', async t => {
    const { page, state } = await open(t);
    await mapReady(page);
    await goTo(page, 15.5);
    await page.click('#toggle-layers-btn');
    const all = await overlays(page);
    assert.ok(all.length > 0, 'the menu lists layers');

    for (const { id, on } of all) {
        const original = await visibleLayers(page);
        const changed = on ? n => n.length < original.length : n => n.length > original.length;
        await overlay(page, id).click();
        await layersWhere(page, `${id} did not turn ${on ? 'off' : 'on'}`, changed);
        await overlay(page, id).click();
        await layersWhere(page, `${id} did not go back`, same(original));
    }
    assert.deepEqual(state.errors, []);
});

test('a layer chosen while the map is loading appears once it has loaded', async t => {
    const { page, state } = await open(t, { tileDelay: 1500 });
    await page.click('#toggle-layers-btn');
    const { id } = (await overlays(page)).find(o => !o.on);
    await overlay(page, id).click();
    await mapReady(page);
    const on = await visibleLayers(page);
    await overlay(page, id).click();
    await layersWhere(page, `${id} was ticked but never drawn`, layers => layers.length < on.length);
    assert.deepEqual(state.errors, []);
});

test('switching basemap keeps the chosen layers and the label setting', async t => {
    const { page, state } = await open(t);
    await mapReady(page);
    await goTo(page, 15.5);
    await page.click('#toggle-layers-btn');
    for (const { id } of await overlays(page)) await overlay(page, id).click(); // flip every layer
    await page.waitForTimeout(300);
    const own = layers => layers.filter(id => /^ov-|^report|^cluster|^cities$/.test(id));
    const chosen = own(await visibleLayers(page));
    assert.ok(chosen.includes('ov-power') && !chosen.includes('cities'));

    const basemaps = page.locator('#layer-tree-container input[name=basemap]');
    for (const i of [1, 0]) {
        const before = await page.evaluate(() => window.app.map.getStyle().name);
        await basemaps.nth(i).click();
        await page.waitForFunction(name => window.app.map.getStyle()?.name !== name, before);
        await layersWhere(page, 'layers changed with the basemap', layers => same(chosen)(own(layers)));
    }
    assert.deepEqual(state.errors, []);
});

test('one pan asks for each layer once, however often it was toggled', async t => {
    const { page, state } = await open(t);
    await mapReady(page);
    await goTo(page, 15.5);
    await page.click('#toggle-layers-btn');
    const id = 'power'; // comes live from Overpass
    for (let i = 0; i < 5; i++) await overlay(page, id).click();
    await page.waitForTimeout(1200);
    const before = state.overpass;
    await page.evaluate(() => window.app.map.panBy([900, 0], { duration: 0 }));
    await page.waitForTimeout(1500);
    assert.equal(state.overpass - before, 1);
});

test('an account can be made, a report sent with an old sign-in, edited and deleted, and signed out', async t => {
    const { page, state } = await open(t);
    await page.goto(`${base}#send?lat=39.74&lng=-104.99`);
    await page.fill('#report-title', 'Lights over the ridge');
    await page.click('#report-form button[type=submit]');
    const dialog = page.locator('dialog[open]');
    const enter = async (email, password) => {
        await page.fill('#auth-email', email);
        await page.fill('#auth-password', password);
        await dialog.locator('button[type=submit]').click();
    };
    await enter('ana@example.org', 'not-made-yet');
    await dialog.getByText('Wrong email or password.').waitFor();
    await dialog.getByText('Create an account').click();
    await enter('ana@example.org', 'secret-words');
    await dialog.waitFor({ state: 'hidden' });

    db.expired = true;      // the server no longer takes the token, so the page has to renew it
    await page.click('#report-form button[type=submit]');
    await page.waitForFunction(() => location.hash === '#reports');
    await page.getByText('Lights over the ridge').click();
    await dialog.getByText('New moon').waitFor();
    assert.equal(db.reports.length, 1);
    assert.equal(db.reports[0].emf, null, 'an empty reading is not zero');

    await page.reload();
    assert.equal(await page.evaluate(() => AG.user.email), 'ana@example.org', 'still signed in after a reload');

    await page.getByText('Lights over the ridge').click();
    await dialog.getByRole('link', { name: 'Edit' }).click();
    assert.equal(await page.inputValue('#report-title'), 'Lights over the ridge');
    await page.fill('#report-title', 'Headlights over the ridge');
    await page.click('#report-form button[type=submit]');
    await page.waitForFunction(() => location.hash === '#reports');
    await page.getByText('Headlights over the ridge').click();
    await dialog.getByText('Changed').waitFor();
    assert.deepEqual([db.reports.length, db.reports[0].lat, db.reports[0].lng], [1, 39.74, -104.99], 'the spot stays when the map is not moved');
    await dialog.getByRole('button', { name: 'Delete' }).click();
    await page.getByRole('button', { name: 'Keep it' }).click();
    assert.equal(db.reports.length, 1);
    await dialog.getByRole('button', { name: 'Delete' }).click();
    await page.getByRole('button', { name: 'Delete report' }).click();
    await page.getByText('No reports yet').waitFor();
    assert.equal(db.reports.length, 0);

    await page.evaluate(() => AG.signOut());
    assert.deepEqual(await page.evaluate(() => [AG.user, localStorage.getItem('aether.session')]), [null, null]);
    assert.deepEqual(state.errors, []);
});

for (const size of Object.keys(SIZES)) {
    test(`${size}: known cases can be found, filtered and read`, async t => {
        const { page, state } = await open(t, { size, cases: FAKE_CASES });
        await mapReady(page);
        await page.click('#cases-btn');
        await page.getByRole('button', { name: 'Go to Denver' }).click();
        const drawer = page.locator('.drawer');
        await drawer.getByText('In this view, 3').waitFor();
        await drawer.getByText('Not on the map, 1').waitFor();
        await drawer.locator('input[name=found][value="5"]').click();
        await drawer.getByText('In this view, 1').waitFor();
        await drawer.locator('input[name=found][value="5"]').click();
        await page.selectOption('#case-kind', 'creatures');
        assert.deepEqual(await drawer.locator('.row b').allTextContents(), ['The lake beast']);
        await page.selectOption('#case-kind', '');
        await page.fill('#case-words', 'barn hum');
        await drawer.getByText('The humming barn').click();
        for (const words of ['What people reported', 'Said of a-1', 'What records show', 'Shown for a-1', 'What may explain it', 'Cause of a-1', 'Mar 1901', 'Not double-checked yet, so a detail may be wrong.', 'Only to within about 3 mi']) await drawer.getByText(words, { exact: true }).waitFor();
        assert.deepEqual(await drawer.locator('.case-links a').evaluateAll(els => els.map(e => e.href)), ['https://example.org/a'], 'only web links');
        await layersWhere(page, 'no ring around a rough place', l => l.includes('area'));
        await drawer.getByRole('button', { name: 'All cases' }).click();
        assert.equal(await page.inputValue('#case-words'), 'barn hum', 'the search is kept');
        assert.deepEqual(state.errors, []);
    });
}

test('cases that share one spot open as a list, and a link opens one case', async t => {
    const { page, state } = await open(t, { cases: FAKE_CASES });
    await page.goto(`${base}#atlas?case=a-2`);
    await page.locator('.drawer').getByText('Said of a-2').waitFor();
    await page.locator('.drawer').getByRole('button', { name: 'Close' }).click();
    await page.evaluate(() => window.app.map.jumpTo({ center: [-104.60, 39.90], zoom: 14 }));
    await page.waitForFunction(() => window.app.map.queryRenderedFeatures({ layers: ['case-clusters'] }).length === 1);
    const at = await page.evaluate(() => { const p = window.app.map.project([-104.60, 39.90]), b = window.app.map.getCanvas().getBoundingClientRect(); return [p.x + b.x, p.y + b.y]; });
    await page.mouse.click(...at);
    await page.locator('.drawer').getByText('2 cases here').waitFor();
    assert.deepEqual(state.errors, []);
});

test('without a catalog there is no sign of it, and a failed read says so', async t => {
    const none = await open(t);
    await mapReady(none.page);
    assert.equal(await none.page.isVisible('#cases-btn'), false);
    await none.page.click('#toggle-layers-btn');
    assert.ok(!(await overlays(none.page)).some(o => o.id === 'cases'));
    assert.equal(await none.page.locator('.notes').textContent(), '');
    const broken = await open(t, { cases: 500 });
    await broken.page.getByText("Couldn't load the known cases.").waitFor();
});

test('the catalog builder blurs, hides and leaves out as ruled', async () => {
    const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'cases-')), at = f => path.join(dir, f);
    const rec = id => ({ id, title: id, category: 'haunting', status: 'explained', evidence: 1, lat: 39.7391, lon: -104.9912, place: '12 Elm Street', date_start: '1901', date_end: null, witnesses: 'One', reported: 'r', documented: 'd', explained: 'e', sources: [], recheck: '', open_question: 'private note', why_changed: 'private note', publish_why: 'private note', publish: id === 'no' ? 'no' : 'yes' });
    fs.writeFileSync(at('c.json'), JSON.stringify(['exact', 'near', 'nopin', 'gone', 'unruled', 'no'].map(rec).map(r => r.id === 'near' ? { ...r, publish: 'blur', sources: [{ title: 'Scan', url: 'https://names.test/1', type: 'scan' }, { title: 'Paper', url: 'https://paper.test/', type: 'news' }] } : r)));
    fs.writeFileSync(at('p.json'), JSON.stringify({ places: { exact: 0, near: { km: 5, place: 'Denver' }, nopin: null, gone: 'off', no: null }, unlinked: ['names.test'] }));
    require('node:child_process').execFileSync('python3', [path.join(ROOT, 'tools/cases/build.py'), at('c.json'), at('p.json'), at('o.json')]);
    const text = fs.readFileSync(at('o.json'), 'utf8'), [exact, near, nopin, ...rest] = JSON.parse(text).cases;
    fs.rmSync(dir, { recursive: true });
    assert.deepEqual(rest, []);
    assert.deepEqual([exact.lat, exact.lng, exact.km, nopin.lat], [39.7391, -104.9912, 0, null]);
    const off = Math.hypot(near.lat - 39.7391, (near.lng + 104.9912) * Math.cos(39.74 * Math.PI / 180)) * 111.32;
    assert.ok(off > 0.01 && off < 5, `the real spot is within the ring, ${off} km away`);
    assert.equal(near.place, 'Denver');
    assert.deepEqual(near.sources.map(s => [s.title, s.url]), [['Scan', ''], ['Paper', 'https://paper.test/']]);
    assert.ok(!text.includes('private note'));
});

test('the moon phase is right on known dates', async t => {
    const { page } = await open(t);
    const phases = await page.evaluate(() => ['2024-04-08T18:21Z', '2024-04-15T19:13Z', '2025-03-14T06:55Z', '2025-03-22T11:29Z'].map(d => AG.moonPhase(Date.parse(d))));
    assert.deepEqual(phases, ['New moon', 'First quarter', 'Full moon', 'Last quarter']);
});
