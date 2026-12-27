/** The app served from this folder, with the real rules in a throwaway Postgres behind it, and a browser to go through it. */
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');
const { start, rest } = require('./db.js');

const ROOT = path.join(__dirname, '..'), SHOTS = process.env.SHOTS;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const SIZES = { desktop: { width: 1280, height: 860 }, phone: { width: 390, height: 844 } };
let db, server, browser, base;
const accounts = {};

exports.start = async function () {
    db = start();
    server = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://localhost');
        let text = '';
        for await (const part of req) text += part;
        const body = text ? JSON.parse(text) : null;
        const say = (status, data) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(data === undefined ? '' : JSON.stringify(data)); };
        if (url.pathname.startsWith('/supabase-api/auth/')) {
            if (url.pathname.endsWith('logout')) return say(200);
            const id = accounts[body.email] = accounts[body.email] || await db.person();
            return say(200, { access_token: 'in-' + id, refresh_token: body.email, expires_in: 3600, user: { id, email: body.email } });
        }
        if (url.pathname.startsWith('/supabase-api/rest/')) {
            const token = (req.headers.authorization || '').slice(7);
            const [status, data] = await rest(db, req.method, url, body, token.startsWith('in-') ? token.slice(3) : null).catch(e => { console.error(e); return [500, {}]; });
            return say(status, data);
        }
        const file = path.join(ROOT, url.pathname === '/' ? 'index.html' : path.normalize(url.pathname));
        fs.readFile(file, (err, data) => { res.writeHead(err ? 404 : 200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' }); res.end(err ? '' : data); });
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${server.address().port}/`;
    browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
    return { db, base, accounts, person, shot, fits, seg, async stop() { await browser?.close(); server?.close(); server?.closeAllConnections(); db?.stop(); } };
};

async function person(t, email, { size = 'desktop', theme = 'light' } = {}) {
    const context = await browser.newContext({ viewport: SIZES[size], deviceScaleFactor: SHOTS ? 2 : 1, colorScheme: theme });
    t.after(() => context.close());
    context.setDefaultTimeout(10000);
    await context.route(url => url.hostname !== '127.0.0.1', route => route.abort());
    const page = await context.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('dialog', d => d.accept());
    await page.goto(base + '#experiences');
    async function signIn(as) {
        await page.evaluate(() => AG.signIn());
        await page.fill('#auth-email', as);
        await page.fill('#auth-password', 'secret-words');
        await page.locator('dialog button[type=submit]').click();
        await page.locator('dialog').waitFor({ state: 'detached' });
    }
    if (email) await signIn(email);
    return { page, errors, signIn };
}
const shot = async (page, name) => { if (SHOTS) { await page.locator('.toast').waitFor({ state: 'detached' }).catch(() => {}); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } };
const fits = page => page.evaluate(() => [...document.querySelectorAll('.view:not([hidden]), .view:not([hidden]) *, .tabs a')].filter(n => n.scrollWidth > n.clientWidth + 1 && getComputedStyle(n).overflowX === 'visible' && n.clientWidth && getComputedStyle(n).display !== 'inline').map(n => n.className || n.tagName).slice(0, 5));
const seg = (page, group, name) => page.getByRole('group', { name: group, exact: true }).getByRole('button', { name, exact: true }).click();
