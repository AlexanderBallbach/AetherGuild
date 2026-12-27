/**
 * Goes through the experience and circle pages in a real browser, against a throwaway Postgres with the real rules.
 * SHOTS=folder saves pictures of the pages there.
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { lit, available } = require('./db.js');
const site = require('./site-server.js');

const skip = !available && 'needs Postgres on this machine';
let s, db, base, accounts, person, shot, fits, seg;
before(async () => { if (!skip) { s = await site.start(); ({ db, base, accounts, person, shot, fits, seg } = s); } });
after(() => s?.stop());

test('write privately, share some of it, answer comments, take it back', { skip }, async t => {
    // Started before signing in, and still there afterwards
    const { page, errors } = await person(t);
    await page.goto(base + '#write');
    await page.fill('#x-title', 'PRIVATE the hallway at 12 Elm Street');
    await page.fill('#x-story', 'PRIVATE I woke up and the lamp in the hallway was swinging. Rosa saw it too.');
    await page.getByRole('button', { name: 'How did it make you feel?' }).click();
    await page.fill('#x-feel', 'Small, and then oddly calm. I sat on the stairs until it was light.');
    await page.getByRole('button', { name: "What do you hope it doesn't mean?" }).click();
    await page.fill('#x-dread', 'PRIVATE that Rosa is ill again');
    await page.fill('#x-people', 'PRIVATE Rosa');
    await page.selectOption('#x-kind', 'object');
    await seg(page, 'How clear is the memory?', 'Clear in parts');
    assert.equal(await page.locator('#x-pub-title').count(), 0, 'nothing about sharing until it is asked for');
    await shot(page, 'write-desktop');
    await page.locator('#write-form button[type=submit]').click();
    await page.fill('#auth-email', 'ana@example.org');
    await page.fill('#auth-password', 'secret-words');
    await page.locator('dialog button[type=submit]').click();
    await page.locator('dialog').waitFor({ state: 'detached' });
    await page.getByRole('button', { name: 'Save, only for me' }).click();
    await page.getByText('Only you can read this page').waitFor();
    await page.getByText('PRIVATE that Rosa is ill again').waitFor();
    assert.equal((await db.rows('select * from guild_stories', null)).length, 0);

    await page.getByRole('link', { name: 'Edit, or change what is shared' }).click();
    await page.locator('#x-title').waitFor();
    await seg(page, 'Who can read it', 'Share parts of it');
    await page.locator('#write-form button[type=submit]').click();
    await page.getByText('Write the title everyone sees').waitFor();
    await page.fill('#x-pub-title', 'A lamp that would not stop');
    await seg(page, 'How did it make you feel?', 'As written');
    await seg(page, 'What happened', 'In other words');
    await page.fill('#x-pub-story', 'A lamp in our hallway was swinging, with no draught. Two of us saw it.');
    await seg(page, 'What it was closest to', 'Share');
    const preview = await page.locator('.preview').innerText();
    assert.ok(/A lamp that would not stop[\s\S]*Two of us saw it[\s\S]*Small, and then oddly calm/.test(preview) && !preview.includes('PRIVATE'));
    await page.locator('.preview').scrollIntoViewIfNeeded();
    await shot(page, 'share-desktop');
    await page.getByRole('button', { name: 'Save and share' }).click();
    await page.getByText('What everyone can read').waitFor();
    const [story] = await db.rows('select * from guild_stories', null);
    assert.deepEqual(story.body, { title: 'A lamp that would not stop', story: 'A lamp in our hallway was swinging, with no draught. Two of us saw it.', feel: 'Small, and then oddly calm. I sat on the stairs until it was light.', kind: 'object' });

    // Somebody else, on a phone
    const bo = await person(t, 'bo@example.org', { size: 'phone', theme: 'dark' });
    await bo.page.getByText('A lamp that would not stop').click();
    await bo.page.getByRole('button', { name: 'This happened to me too' }).click();
    assert.equal(await bo.page.getByRole('button', { name: 'This happened to me too' }).getAttribute('aria-pressed'), 'true');
    assert.ok(!(await bo.page.content()).includes('PRIVATE'));
    await bo.page.fill('#talk-words', 'Ours was a picture frame. <b>Same</b> feeling, too.');
    await bo.page.getByRole('button', { name: 'Comment', exact: true }).click();
    await bo.page.fill('#guild-name', 'Night Heron');
    await bo.page.getByRole('button', { name: 'Use this name' }).click();
    await bo.page.getByText('It shows here once the person who shared this has read it').waitFor();
    await bo.page.getByText('<b>Same</b> feeling').waitFor();
    await bo.page.locator('.view:not([hidden])').evaluate(n => { n.scrollTop = 0; });
    await shot(bo.page, 'read-phone');
    assert.deepEqual(await fits(bo.page), []);

    await page.goto(base + '#experiences');
    await page.getByText('1 comment on your experiences waits for you').click();
    await page.getByText('1 comment to read').click();
    await page.getByRole('button', { name: 'Let it in' }).click();
    await page.getByRole('button', { name: 'Let it in' }).waitFor({ state: 'detached' });
    await page.fill('#talk-words', 'Thank you. I had not told anyone.');
    await page.getByRole('button', { name: 'Comment', exact: true }).click();
    await page.getByText('You, unnamed').waitFor();

    const visitor = await person(t);
    await visitor.page.goto(`${base}#experiences?id=${story.id}`);
    await visitor.page.getByText('I had not told anyone').waitFor();
    assert.equal(await visitor.page.locator('.say .who b').last().innerText(), 'The person who shared this');
    await shot(visitor.page, 'story-desktop');

    // Changing the private words changes what is shared "as written", and nothing else
    await page.goto(`${base}#write?edit=${story.id}`);
    await page.locator('#x-feel').waitFor();
    assert.equal(await page.inputValue('#x-pub-story'), 'A lamp in our hallway was swinging, with no draught. Two of us saw it.');
    await page.fill('#x-feel', 'Small.');
    await page.fill('#x-story', 'PRIVATE changed');
    await page.getByRole('button', { name: 'Save and share' }).click();
    await page.getByRole('button', { name: 'Stop sharing' }).waitFor();
    const changed = (await db.rows('select body from guild_stories', null))[0].body;
    assert.deepEqual([changed.feel, changed.story], ['Small.', 'A lamp in our hallway was swinging, with no draught. Two of us saw it.']);
    await page.getByRole('button', { name: 'Stop sharing' }).click();
    await page.getByText('Only you can read it now').waitFor();
    await visitor.page.reload();
    await visitor.page.getByText('may have taken it back').waitFor();

    // Signing out leaves nothing behind in the page
    await page.goto(base + '#write');
    await page.fill('#x-title', 'PRIVATE unsent');
    await page.goto(base + '#experiences?mine');
    await page.getByText('PRIVATE the hallway').waitFor();
    await page.evaluate(() => AG.signOut());
    await page.getByText('Sign in to see your experiences').waitFor();
    assert.ok(!(await page.content()).includes('PRIVATE'));
    await page.goto(base + '#write');
    assert.equal(await page.inputValue('#x-title'), '');
    assert.ok(!(await page.evaluate(() => JSON.stringify(localStorage) + JSON.stringify(sessionStorage))).includes('PRIVATE'));
    assert.deepEqual([errors, bo.errors, visitor.errors], [[], [], []]);
});

test('start a circle, let someone in, plan a gathering, talk', { skip }, async t => {
    const kay = await person(t, 'kay@example.org'), lee = await person(t, 'lee@example.org', { size: 'phone' });
    const name = async (p, n) => { await p.page.fill('#guild-name', n); await p.page.getByRole('button', { name: 'Use this name' }).click(); };
    await kay.page.goto(base + '#circles');
    await kay.page.getByRole('button', { name: 'Start a circle' }).click();
    await name(kay, 'Kay');
    await kay.page.fill('#c-name', 'Moved by nothing');
    await kay.page.fill('#c-about', 'For people who saw something move and could not find out why.');
    await kay.page.fill('#c-area', 'Upper Midwest');
    await kay.page.getByRole('button', { name: 'Start the circle' }).click();
    await kay.page.getByRole('button', { name: 'Plan one' }).click();
    await kay.page.fill('#g-title', 'Coffee and stories');
    await kay.page.fill('#g-when', new Date(Date.now() + 9 * 864e5).toISOString().slice(0, 11) + '18:30');
    await kay.page.fill('#g-place', 'The library cafe');
    await kay.page.getByRole('button', { name: 'Plan it' }).click();
    await kay.page.getByText('The library cafe').waitFor();
    await kay.page.fill('#talk-words', 'Welcome, everyone.');
    await kay.page.getByRole('button', { name: 'Send', exact: true }).click();
    await kay.page.getByText('Welcome, everyone.').waitFor();

    await lee.page.goto(base + '#circles');
    await lee.page.getByText('Moved by nothing', { exact: true }).click();
    await lee.page.getByText('Members see the time and the place.').waitFor();
    assert.ok(!(await lee.page.content()).includes('library cafe'));
    await lee.page.getByRole('button', { name: 'Ask to join' }).click();
    await name(lee, 'Lee');
    await lee.page.getByText('A keeper will let you in').waitFor();
    await kay.page.reload();
    await kay.page.getByRole('button', { name: 'Let in' }).click();
    await kay.page.getByRole('button', { name: 'Make keeper' }).waitFor();
    await lee.page.reload();
    await lee.page.getByRole('button', { name: "I'm coming" }).click();
    await lee.page.getByText('2 going').waitFor();
    await lee.page.fill('#talk-words', 'Glad to be here.');
    await lee.page.getByRole('button', { name: 'Send', exact: true }).click();
    await lee.page.getByText('Glad to be here.').waitFor();
    await lee.page.locator('.view:not([hidden])').evaluate(n => { n.scrollTop = 0; });
    await shot(lee.page, 'circle-phone');
    assert.deepEqual(await fits(lee.page), []);

    // A circle can be chosen while writing, and blocking can be undone in settings
    await lee.page.goto(base + '#write');
    await lee.page.fill('#x-title', 'The door');
    await seg(lee.page, 'Who can read it', 'Share parts of it');
    await lee.page.fill('#x-pub-title', 'The door');
    await lee.page.getByLabel('Circle', { exact: true }).selectOption({ label: 'Moved by nothing' });
    await lee.page.locator('.view:not([hidden])').evaluate(n => { n.scrollTop = 0; });
    await shot(lee.page, 'write-phone');
    assert.deepEqual(await fits(lee.page), []);
    await lee.page.getByRole('button', { name: 'Save and share' }).click();
    await lee.page.getByText('What everyone can read').waitFor();
    await kay.page.reload();
    await kay.page.getByText('The door').waitFor();
    await shot(kay.page, 'circle-desktop');
    await kay.page.getByRole('button', { name: 'Block' }).click();
    await kay.page.locator('dialog').getByRole('button', { name: 'Block' }).click();
    await kay.page.getByText('Glad to be here.').waitFor({ state: 'detached' });
    await kay.page.evaluate(() => AG.settings('account'));
    await kay.page.getByRole('button', { name: 'Unblock' }).click();
    await kay.page.getByRole('button', { name: 'Unblock' }).waitFor({ state: 'detached' });
    assert.deepEqual([kay.errors, lee.errors], [[], []]);
});

test('a moderator sees reports and settles them', { skip }, async t => {
    const mod = await person(t, 'mod@example.org'), ivy = await person(t, 'ivy@example.org');
    await db.query(`select guild_set_name('Mod')`, accounts['mod@example.org']);
    await db.query(`update guild_people set moderator = true where user_id = '${accounts['mod@example.org']}'`, null, 'postgres');
    await db.query(`insert into guild_experiences (words, pub, shared) values (${lit('{"title":"x"}')}, ${lit('{"title":"Buy lamps here"}')}, true)`, await db.person());
    await ivy.page.reload();
    await ivy.page.getByText('Buy lamps here').click();
    await ivy.page.getByRole('button', { name: 'Report' }).click();
    await ivy.page.getByText('It is spam or an advertisement').click();
    await ivy.page.getByRole('button', { name: 'Send report' }).click();
    await ivy.page.getByText('A moderator will look at it').waitFor();
    await mod.page.reload();
    await mod.page.getByText('1 thing reported').click();
    await mod.page.getByRole('button', { name: 'Take it down' }).click();
    await mod.page.getByText('Nothing to look at').waitFor();
    assert.ok(!(await db.rows('select body from guild_stories', null)).some(s => s.body.title === 'Buy lamps here'));
    assert.deepEqual([mod.errors, ivy.errors], [[], []]);
});
