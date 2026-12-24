/**
 * Checks what the map and the layers menu do, in a real browser.
 *
 * It relies only on window.app.map, a few element ids, and input[name=basemap] /
 * input[name=overlay] inside the layers panel, so the page can be restyled freely.
 *
 * Nothing leaves the machine: libraries come from node_modules, and basemaps and
 * Overpass data are small stand-ins. Live tile, Overpass and Firebase services are not tested.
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
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const CORS = { 'access-control-allow-origin': '*' };

let server, browser, base;

before(async () => {
    server = http.createServer((req, res) => {
        const name = new URL(req.url, 'http://localhost').pathname;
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

// A basemap with one background and one label layer. Each has its own glyphs, as the real ones do.
function fakeStyle(url) {
    const name = new URL(url).pathname.replace(/\W+/g, '-');
    return {
        version: 8,
        name,
        glyphs: `https://glyphs.invalid/${name}/{fontstack}/{range}.pbf`,
        sources: { places: { type: 'geojson', data: { type: 'Point', coordinates: [DENVER.longitude, DENVER.latitude] } } },
        layers: [
            { id: 'background', type: 'background', paint: { 'background-color': '#222' } },
            { id: 'place', type: 'symbol', source: 'places', layout: { 'text-field': 'Denver', 'text-font': ['Open Sans Bold'] } }
        ]
    };
}

const FAKE_OSM = {
    elements: [
        { type: 'node', id: 1, lat: 39.739, lon: -104.991, tags: { name: 'A' } },
        { type: 'node', id: 2, lat: 39.741, lon: -104.989 },
        { type: 'way', id: 3, nodes: [1, 2], tags: { power: 'line' } }
    ]
};

async function open(t, { size = 'desktop', styleDelay = 0 } = {}) {
    const context = await browser.newContext({ viewport: SIZES[size], geolocation: DENVER, permissions: ['geolocation'] });
    t.after(() => context.close());
    const state = { errors: [], overpass: 0 };

    await context.route(url => url.hostname !== '127.0.0.1', async route => {
        const url = route.request().url();
        const lib = (file, contentType) => route.fulfill({ path: path.join(ROOT, 'node_modules', file), contentType, headers: CORS });
        const json = data => route.fulfill({ json: data, headers: CORS });
        const firebase = url.match(/firebase-(\w+)-compat\.js/);

        if (/maplibre-gl[^/]*\.js/.test(url)) return lib('maplibre-gl/dist/maplibre-gl.js', 'text/javascript');
        if (/maplibre-gl[^/]*\.css/.test(url)) return lib('maplibre-gl/dist/maplibre-gl.css', 'text/css');
        if (/feather/.test(url)) return lib('feather-icons/dist/feather.min.js', 'text/javascript');
        if (firebase) return lib(`firebase/firebase-${firebase[1]}-compat.js`, 'text/javascript');
        if (/overpass/.test(url)) { state.overpass++; return json(FAKE_OSM); }
        if (/glyphs\.invalid/.test(url)) return route.fulfill({ body: Buffer.alloc(0), headers: CORS });
        if (/style\.json/.test(url)) {
            await new Promise(resolve => setTimeout(resolve, styleDelay));
            return json(fakeStyle(url));
        }
        return route.abort();
    });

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
    const { page, state } = await open(t, { styleDelay: 1500 });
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
    const chosen = await visibleLayers(page);

    const basemaps = page.locator('#layer-tree-container input[name=basemap]');
    for (const i of [1, 0]) {
        const before = await page.evaluate(() => window.app.map.getStyle().name);
        await basemaps.nth(i).click();
        await page.waitForFunction(name => window.app.map.getStyle()?.name !== name, before);
        await layersWhere(page, 'layers changed with the basemap', same(chosen));
    }
    assert.deepEqual(state.errors, []);
});

test('one pan asks for each layer once, however often it was toggled', async t => {
    const { page, state } = await open(t);
    await mapReady(page);
    await goTo(page, 15.5);
    await page.click('#toggle-layers-btn');
    const { id } = (await overlays(page)).find(o => !o.on);
    for (let i = 0; i < 5; i++) await overlay(page, id).click();
    await page.waitForTimeout(500);
    const before = state.overpass;
    await page.evaluate(() => window.app.map.panBy([50, 0], { duration: 0 }));
    await page.waitForTimeout(1000);
    assert.equal(state.overpass - before, 1);
});
