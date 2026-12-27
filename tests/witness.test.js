/** Witness accounts: what the database gives out and when, then the pages in a real browser. SHOTS=folder saves pictures. */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { lit, available } = require('./db.js');
const site = require('./site-server.js');

const skip = !available && 'needs Postgres on this machine';
let s, db;
before(async () => { if (!skip) { s = await site.start(); db = s.db; } });
after(() => s?.stop());

const call = (uid, name, ...args) => db.query(`select guild_witness_${name}(${args.map(a => (a !== null && typeof a === 'object' ? lit(JSON.stringify(a)) : lit(a))).join()})`, uid);
const refused = (promise, code) => assert.rejects(promise, e => { assert.equal(e.code, code, e.message); return true; });
const words = who => ({ story: `SECRET ${who} saw a light`, talked: 'no', feel: `SECRET ${who} was calm` });
const see = async uid => JSON.stringify([await db.rows('select * from guild_witness_list', uid), await db.rows('select * from guild_witness_accounts', uid)]);
const seats = (uid, id) => db.rows(`select * from guild_witness_accounts where event_id = '${id}' order by added_at`, uid);
const list = async (uid, id) => (await db.rows(`select * from guild_witness_list where id = '${id}'`, uid))[0];
/** An event run by a new person; gives its id, link code, and accounts for each name, all joined. */
async function make(names, there = true) {
    const id = crypto.randomUUID(), run = await db.person(), who = { Run: run };
    await call(run, 'start', id, 'The storm', '2019', 'The cabin', 'Run', there, names);
    const { code } = await list(run, id);
    for (const n of names) {
        who[n] = await db.person();
        await call(who[n], 'join', id, code, (await seats(run, id)).find(x => x.name === n).id);
    }
    return { id, code, who, seat: async n => (await seats(run, id)).find(x => x.name === n).id };
}

test('nobody can read an account before all are sealed, and then everyone in it can', { skip }, async () => {
    const { id, code, who } = await make(['Bo', 'Cy']), eve = await db.person();
    await call(who.Run, 'save', id, words('Run'), true);
    await call(who.Bo, 'save', id, words('Bo'), true);
    await call(who.Cy, 'save', id, words('Cy'), false);                 // a draft
    for (const [me, uid] of Object.entries(who)) {
        const all = await see(uid);
        for (const other of Object.keys(who)) assert.equal(all.includes('SECRET ' + other), me === other, `${me} reading ${other}`);
        for (const u of Object.values(who)) assert.ok(!all.includes(u), 'no account ids');
    }
    assert.ok(!(await see(who.Bo)).includes(code), 'only the one who runs it has the link');
    assert.equal(await see(eve), '[[],[]]');
    assert.ok(!(await call(eve, 'peek', id, code)).includes('SECRET'));
    await refused(call(eve, 'peek', id, 'wrong'), 'PT404');
    for (const t of ['guild_witness_events', 'guild_witness_seats']) for (const u of [eve, who.Run, null]) { await refused(db.rows(`select * from ${t}`, u), '42501'); await refused(db.query(`delete from ${t}`, u), '42501'); }
    for (const v of ['guild_witness_list', 'guild_witness_accounts']) await refused(db.rows(`select * from ${v}`, null), '42501');
    await refused(call(null, 'peek', id, code), '42501');
    // A sealed account stays as it is
    await refused(call(who.Bo, 'save', id, words('changed'), true), 'GU005');
    await refused(call(who.Bo, 'save', id, words('changed'), false), 'GU005');

    assert.equal(await call(who.Cy, 'save', id, words('Cy'), true), 't');
    for (const uid of Object.values(who)) for (const n of Object.keys(who)) assert.ok((await see(uid)).includes('SECRET ' + n));
    assert.equal(await see(eve), '[[],[]]');
    // And nothing can be added afterwards
    await refused(call(who.Run, 'add', id, 'Dee'), 'GU002');
    await refused(call(eve, 'join', id, code, crypto.randomUUID()), 'GU002');
    await refused(call(who.Cy, 'save', id, words('changed'), true), 'GU005');
    // Taking it back removes the words for everyone, and the person from the readers
    await call(who.Bo, 'leave', id);
    assert.ok(!(await see(who.Cy)).includes('SECRET Bo'));
    assert.equal((await seats(who.Cy, id)).find(x => x.name === 'Bo').state, 'gone');
    assert.equal(await see(who.Bo), '[[],[]]');
    await call(who.Run, 'leave', id);
    await call(who.Cy, 'leave', id);
    assert.equal(await db.query(`select count(*) from guild_witness_events where id = '${id}'`, null, 'postgres'), '0', 'the last one out deletes it');
});

test('the list: taking off, freeing a name, calling off, and one that only collects', { skip }, async () => {
    const { id, code, who, seat } = await make(['Bo', 'Cy', 'Dee'], false), eve = await db.person();
    assert.equal((await list(who.Bo, id)).run_there, false);
    await refused(call(who.Run, 'save', id, words('Run'), true), '42501');
    await refused(call(who.Bo, 'save', id, { story: ' ', talked: 'no' }, true), '22023');
    await refused(call(who.Bo, 'save', id, { story: 'x' }, true), '22023');
    await refused(call(who.Bo, 'save', id, { other: 'x' }, false), '23514');
    await call(who.Bo, 'save', id, words('Bo'), true);
    for (const [fn, ...args] of [['add', 'Eve'], ['drop', await seat('Cy')], ['free', await seat('Cy')], ['call_off']]) for (const u of [who.Bo, eve]) await refused(call(u, fn, id, ...args), 'PT404');
    await refused(call(who.Run, 'drop', id, await seat('Bo')), '42501');           // sealed
    await refused(call(who.Run, 'add', id, 'bo'), '23505');
    await refused(call(who.Run, 'leave', id), '42501');
    // The wrong person took a name
    await call(who.Run, 'free', id, await seat('Cy'));
    assert.equal(await see(who.Cy), '[[],[]]');
    await refused(call(who.Cy, 'join', id, code, await seat('Cy')), 'PT404');      // the old link
    const now = (await list(who.Run, id)).code;
    await refused(call(eve, 'join', id, now, await seat('Bo')), 'GU004');
    await call(who.Cy, 'join', id, now, await seat('Cy'));
    await call(who.Cy, 'join', id, now, await seat('Dee'));                        // one account, one name: nothing happens
    assert.equal((await seats(who.Run, id)).filter(x => x.state !== 'asked').length, 3);
    await call(who.Cy, 'save', id, words('Cy'), true);
    assert.ok(!(await see(who.Run)).includes('SECRET'));
    // Without the last one, it opens, also for the one who collects
    await call(who.Run, 'drop', id, await seat('Dee'));
    assert.ok((await see(who.Run)).includes('SECRET Bo') && (await see(who.Bo)).includes('SECRET Cy'));
    assert.equal(await see(who.Dee), '[[],[]]');

    const off = await make(['Bo']);
    await call(off.who.Bo, 'save', off.id, words('Bo'), true);
    await call(off.who.Run, 'call_off', off.id);
    await refused(call(off.who.Run, 'save', off.id, words('Run'), true), 'GU003');
    assert.ok(!(await see(off.who.Run)).includes('SECRET') && (await see(off.who.Bo)).includes('SECRET Bo'));

    // One account alone never opens
    const two = await make(['Bo']);
    await call(two.who.Run, 'save', two.id, words('Run'), true);
    await call(two.who.Bo, 'leave', two.id);
    assert.equal((await list(two.who.Run, two.id)).opened_at, null);
    await refused(call(eve, 'start', crypto.randomUUID(), 'The storm', '', '', 'Eve', true, []), '22023');
});

test('two who seal at the same moment still open it', { skip }, async () => {
    for (let i = 0; i < 5; i++) {
        const { id, who } = await make(['Bo', 'Cy']);
        await Promise.all(Object.entries(who).map(([n, u]) => call(u, 'save', id, words(n), true)));
        assert.ok((await list(who.Bo, id)).opened_at);
    }
});

test('the pages: start, invite, write alone, seal, read together', { skip }, async t => {
    const { base, person, shot, fits, seg } = s;
    const ana = await person(t, 'w-ana@example.org');
    await ana.page.goto(base + '#witness');
    await ana.page.getByRole('link', { name: 'Start one' }).first().click();
    await ana.page.fill('#w-title', 'The evening the power went out');
    await ana.page.fill('#w-when', 'October 2021');
    await ana.page.fill('#w-where', 'The lake house');
    await ana.page.fill('#w-me', 'Ana');
    await ana.page.fill('#w-names', 'Ben\nana');
    await ana.page.getByRole('button', { name: 'Make the invitation' }).click();
    await ana.page.getByText('Two people have the same name').waitFor();
    await ana.page.fill('#w-names', 'Ben\n\nCleo\n');
    await shot(ana.page, 'witness-start');
    await ana.page.getByRole('button', { name: 'Make the invitation' }).click();
    const link = await ana.page.locator('#w-link').inputValue();
    await ana.page.fill('#w-story', 'All the lights went off and I heard three knocks from the porch. <b>Three</b>.');
    await ana.page.getByRole('button', { name: 'Seal it' }).click();
    await ana.page.getByText('Say if you have talked it over').waitFor();
    await ana.page.fill('#w-spot', 'At the kitchen table. I could see the porch door.');
    await seg(ana.page, 'Have you talked it over with the others who were there?', 'A little');
    await shot(ana.page, 'witness-write');
    // Leaving the page and coming back keeps what was typed
    await ana.page.goto(base + '#witness');
    await ana.page.getByText('The evening the power went out').click();
    assert.match(await ana.page.locator('#w-story').inputValue(), /three knocks/);
    const seal = async p => { await p.page.getByRole('button', { name: 'Seal it' }).click(); await p.page.locator('dialog').getByRole('button', { name: 'Seal it' }).click(); };
    await seal(ana);
    await ana.page.getByText('1 of 3 sealed').waitFor();

    // Ben opens the link signed out, on a phone
    const ben = await person(t, null, { size: 'phone', theme: 'dark' });
    await ben.page.goto(link);
    await ben.page.getByRole('button', { name: 'Sign in or create an account' }).waitFor();
    await shot(ben.page, 'witness-invited-phone');
    assert.deepEqual(await fits(ben.page), []);
    await ben.signIn('w-ben@example.org');
    await ben.page.getByRole('button', { name: 'Ben', exact: true }).click();
    await ben.page.fill('#w-story', 'The power went out. There was one loud bang from outside.');
    await ben.page.getByRole('button', { name: 'Save for later' }).click();
    await ben.page.getByText('Saved. Only you can read it').waitFor();
    await ben.page.reload();
    assert.match(await ben.page.locator('#w-story').inputValue(), /one loud bang/);
    assert.ok(!(await ben.page.content()).includes('knocks'));
    assert.deepEqual(await fits(ben.page), []);
    await shot(ben.page, 'witness-write-phone');
    await seg(ben.page, 'Have you talked it over with the others who were there?', 'No');
    await seal(ben);
    await ben.page.getByText('2 of 3 sealed').waitFor();
    assert.ok(!(await ben.page.content()).includes('knocks'));

    // Cleo never writes, so Ana goes on without them
    await ana.page.reload();
    assert.ok(!(await ana.page.content()).includes('loud bang'));
    await shot(ana.page, 'witness-waiting');
    await ana.page.getByRole('button', { name: 'Take off: Cleo' }).click();
    await ana.page.getByRole('button', { name: 'Take off and open' }).click();
    await ana.page.getByText('one loud bang').waitFor();
    await ana.page.getByText('<b>Three</b>').waitFor();
    await ana.page.getByRole('button', { name: 'Side by side' }).click();
    await ana.page.getByText('Did not say').waitFor();
    await shot(ana.page, 'witness-read');
    await ben.page.reload();
    await ben.page.getByText('three knocks').waitFor();
    await shot(ben.page, 'witness-read-phone');
    assert.deepEqual(await fits(ben.page), []);

    // Late on the old link; then Ben takes his account back
    const eve = await person(t, 'w-eve@example.org');
    await eve.page.goto(link);
    await eve.page.getByText('nobody can be added').waitFor();
    await ben.page.getByRole('button', { name: 'Take my account back' }).click();
    await ben.page.getByRole('button', { name: 'Delete it' }).click();
    await ben.page.getByText('None yet').waitFor();
    await shot(ben.page, 'witness-list-phone');
    assert.deepEqual(await fits(ben.page), []);
    await ana.page.reload();
    await ana.page.getByText('Ben took their account back').waitFor();
    assert.ok(!(await ana.page.content()).includes('loud bang'));
    await ana.page.evaluate(() => AG.signOut());
    await ana.page.getByText('Sign in to see this').waitFor();
    assert.ok(!(await ana.page.content()).includes('knocks'));
    assert.deepEqual([ana.errors, ben.errors, eve.errors], [[], [], []]);
});
