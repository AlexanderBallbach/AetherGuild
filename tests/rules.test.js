/** Checks what the database lets people read and do (server/experiences.sql), as a visitor, an owner and a stranger. */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { start, lit, available } = require('./db.js');

const skip = !available && 'needs Postgres on this machine';
let db;
before(() => { if (!skip) db = start(); });
after(() => db?.stop());

const SECRET = { title: 'SECRET title', story: 'SECRET story', feel: 'SECRET feel', scared: 'SECRET scared', people: 'SECRET Maria', place: 'SECRET street', causes: 'SECRET draught' };
const save = async (uid, more = {}) => {
    const row = { id: crypto.randomUUID(), words: SECRET, ...more };
    await db.query(`insert into guild_experiences (${Object.keys(row).join()}) values (${Object.values(row).map(v => lit(v && typeof v === 'object' ? JSON.stringify(v) : v)).join()})`, uid);
    return row.id;
};
const call = (uid, name, ...args) => db.query(`select ${name}(${args.map(lit).join()})`, uid);
const named = async name => { const id = await db.person(); await call(id, 'guild_set_name', name); return id; };
const refused = (promise, code) => assert.rejects(promise, e => { assert.equal(e.code, code, e.message); return true; });
const VIEWS = ['guild_stories', 'guild_talk', 'guild_circle_list', 'guild_gathering_list', 'guild_circle_people', 'guild_reported', 'guild_blocked_people'];
const TABLES = ['guild_people', 'guild_writes', 'guild_circles', 'guild_members', 'guild_experiences_public', 'guild_reactions', 'guild_comments', 'guild_blocks', 'guild_flags', 'guild_gatherings', 'guild_going'];
const ledger = () => db.rows("select kind, subject from merino.ledger where realm = 'aether' order by seq", null, 'postgres');
/** Everything a person can read, as one text. */
const everything = async uid => {
    let all = '';
    for (const v of uid ? [...VIEWS, 'guild_experiences'] : VIEWS.slice(0, 4)) all += JSON.stringify(await db.rows(`select * from ${v}`, uid));
    return all;
};

test('a private record is readable by its owner only, and leaves no trace', { skip }, async () => {
    const ana = await db.person(), eve = await db.person(), before = await ledger();
    const id = await save(ana, { lat: 45.123456, lng: -90.654321 });
    assert.equal((await db.rows('select * from guild_experiences', ana))[0].words.story, 'SECRET story');
    for (const who of [eve, null]) {
        const all = await everything(who);
        assert.ok(!all.includes('SECRET') && !all.includes(id));
    }
    await refused(db.rows('select * from guild_experiences', null), '42501');
    await refused(db.rows('select * from guild_experiences', null, 'service_role'), '42501');
    for (const t of TABLES) for (const who of [eve, null]) await refused(db.rows(`select * from ${t}`, who), '42501');
    // Reaching for it by id changes nothing, and does not say that it exists
    assert.equal(await db.query(`with x as (update guild_experiences set shared = true, pub = '{"title":"x"}' where id = '${id}' returning id) select count(*) from x`, eve), '0');
    assert.equal(await db.query(`with x as (delete from guild_experiences where id = '${id}' returning id) select count(*) from x`, eve), '0');
    await refused(call(eve, 'guild_report', 'story', id, 'spam'), 'PT404');
    await refused(call(eve, 'guild_say', crypto.randomUUID(), id, null, 'hello'), 'PT404');
    await refused(db.query(`update guild_experiences set user_id = '${eve}'`, ana), '42501');
    await refused(db.query(`update guild_experiences set held_back = false`, ana), '42501');
    await db.query(`update guild_experiences set words = '{"title":"SECRET two"}'`, ana);
    await db.query('delete from guild_experiences', ana);
    assert.deepEqual(await ledger(), before, 'the public ledger does not show that a private record was there');
});

test('only chosen parts become public, the place as an area, and taking it back removes it', { skip }, async () => {
    const ana = await db.person(), start = (await ledger()).length;
    const id = await save(ana, { lat: 45.123456, lng: -90.654321, kind: 'voice', sure: 'faint', compared: 'lots', shared: true, pub: { title: 'A voice at night', feel: '  ' } });
    const see = async () => (await db.rows('select * from guild_stories', null)).find(s => s.id === id);
    assert.deepEqual((await see()).body, { title: 'A voice at night' }, 'nothing but the title, and not that other parts exist');
    assert.equal((await see()).name, null);
    let all = await everything(null);
    assert.ok(!all.includes('SECRET') && !all.includes('45.12') && !all.includes(ana));

    await db.query(`update guild_experiences set pub_area = 25000, pub_kind = true, pub_memory = true where id = '${id}'`, ana);
    const { body, hash, nonce } = await see();
    assert.deepEqual([body.kind, body.sure, body.compared, body.geo.prec], ['voice', 'faint', 'lots', 25000]);
    assert.ok(Math.abs(body.geo.p[0] - 45123456) > 1000 && Math.abs(body.geo.p[0] - 45123456) <= 125000, 'the area, not the spot');
    assert.equal(await db.query(`select merino.held_subject('guild.experience', '${id}', '${nonce}', ${lit(JSON.stringify(body))})`, null, 'postgres'), hash);
    await refused(db.query(`update guild_experiences set pub_area = 1 where id = '${id}'`, ana), '23514');

    const n = (await ledger()).length;
    await db.query(`update guild_experiences set words = '{"title":"SECRET changed"}' where id = '${id}'`, ana);
    assert.equal((await ledger()).length, n, 'a private change is not recorded');
    assert.equal((await see()).changed_on, (await see()).shared_on);
    await db.query(`update guild_experiences set pub = '{"title":"A voice"}' where id = '${id}'`, ana);
    await db.query(`update guild_experiences set shared = false where id = '${id}'`, ana);
    assert.equal(await see(), undefined);
    assert.equal((await db.rows('select id from guild_experiences', ana)).length, 1, 'the record stays');
    await db.query(`update guild_experiences set shared = true where id = '${id}'`, ana);
    await db.query(`delete from guild_experiences where id = '${id}'`, ana);
    assert.equal(await see(), undefined);
    // Showing the area moved the public place, so that is a delete and a new report
    assert.deepEqual((await ledger()).slice(start).map(l => l.kind), ['report', 'delete', 'report', 'supersede', 'delete', 'report', 'delete']);
});

test('wrong records are refused, and saving is limited but taking back is not', { skip }, async () => {
    const ana = await db.person();
    await refused(save(ana, { shared: true, pub: { title: ' ' } }), '23514');
    await refused(save(ana, { words: { title: 'x', other: 'y' } }), '23514');
    await refused(save(ana, { words: { title: 'x'.repeat(121) } }), '23514');
    await refused(save(ana, { pub: { story: 5 } }), '23514');
    await refused(save(ana, { signed: true }), 'GU001');
    await refused(save(null), '42501');
    const id = await save(ana, { shared: true, pub: { title: 'One' } });
    await db.query(`do $$ begin for i in 1..59 loop update guild_experiences set sure = 'clear' where id = '${id}'; end loop; end $$`, ana);
    await refused(db.query(`update guild_experiences set sure = 'faint'`, ana), 'PT429');
    await db.query('update guild_experiences set shared = false', ana);
    assert.equal((await db.rows('select * from guild_stories', null)).filter(s => s.id === id).length, 0);
});

test('comments: the owner lets them in, stays unnamed, and can remove or block', { skip }, async () => {
    const ana = await named('Ana Unnamed'), bo = await named('Bo'), cy = await named('Cy'), dee = await db.person();
    const id = await save(ana, { shared: true, pub: { title: 'The hallway' } });
    const say = (who, words, story = id) => { const c = crypto.randomUUID(); return call(who, 'guild_say', c, story, null, words).then(state => ({ c, state })); };
    const talk = who => db.rows(`select * from guild_talk where experience_id = '${id}' order by created_at`, who);
    await refused(say(null, 'hi'), '42501');
    await refused(say(dee, 'hi'), 'GU001');
    const first = await say(bo, 'I had this too');
    assert.equal(first.state, 'waiting');
    assert.deepEqual([(await talk(null)).length, (await talk(cy)).length, (await talk(ana)).length, (await talk(bo)).length], [0, 0, 1, 1]);
    assert.equal(JSON.parse(await call(ana, 'guild_whoami')).waiting, 1);
    await refused(call(cy, 'guild_let_in', first.c), '42501');
    await call(ana, 'guild_let_in', first.c);
    const answer = await say(ana, 'Thank you');
    const seen = await talk(null);
    assert.deepEqual(seen.map(k => [k.name, k.by_owner]), [['Bo', false], [null, true]], 'the owner answers without a name');
    assert.ok(!JSON.stringify(await everything(cy)).includes('Ana Unnamed'));

    // Blocking may not reveal who wrote an unnamed story
    await refused(call(bo, 'guild_block', answer.c), '42501');
    const named_ = await save(ana, { shared: true, signed: true, talk: 'open', pub: { title: 'Signed' } });
    const theirs = await say(ana, 'Mine, with my name', named_);
    await call(bo, 'guild_block', theirs.c);
    const now = await db.rows('select * from guild_stories', bo);
    assert.ok(now.some(s => s.id === id) && !now.some(s => s.id === named_), 'the signed one goes, the unnamed one stays');
    assert.equal((await talk(bo)).length, 2);

    await call(ana, 'guild_block', first.c);
    assert.equal((await talk(null)).length, 1, 'what a blocked person said there is gone');
    assert.equal((await say(bo, 'again')).state, 'waiting', 'and they are told what anyone is told');
    assert.equal((await say(bo, 'again', named_)).state, 'waiting');
    assert.equal((await talk(ana)).length, 1, 'the owner is not shown it');
    await call(bo, 'guild_react', id, 'with', true);
    await call(cy, 'guild_react', id, 'same', true);
    const story = (await db.rows('select * from guild_stories', cy)).find(s => s.id === id);
    assert.deepEqual([story.reactions, story.my_reactions, story.comments], [{ same: 1 }, ['same'], 1]);
    await refused(call(cy, 'guild_unsay', answer.c), '42501');
    assert.deepEqual(await db.rows('select * from guild_blocked_people', ana), [{ name: 'Bo' }]);
    await call(ana, 'guild_unblock', 'Bo');

    await db.query(`update guild_experiences set shared = false where id = '${id}'`, ana);
    assert.equal((await talk(ana)).length, 0, 'taking a story back takes the talk with it');
    const quiet = await save(ana, { shared: true, talk: 'none', pub: { title: 'No comments' } });
    await refused(say(cy, 'hi', quiet), '42501');
});

test('three reports hide a comment but not a story, and only a moderator settles', { skip }, async () => {
    const ana = await named('Ana R'), mean = await named('Mean'), mod = await named('Mod'), people = [await db.person(), await db.person(), await db.person()];
    await db.query(`update guild_people set moderator = true where user_id = '${mod}'`, null, 'postgres');
    await refused(db.query('update guild_people set moderator = true', mean), '42501');
    const id = await save(ana, { shared: true, talk: 'open', pub: { title: 'Lights' } }), c = crypto.randomUUID();
    await call(mean, 'guild_say', c, id, null, 'You are lying');
    const shown = async () => (await db.rows(`select id from guild_talk where id = '${c}'`, null)).length;
    for (const p of [people[0], people[0], people[1]]) await call(p, 'guild_report', 'comment', c, 'unkind');
    assert.equal(await shown(), 1, 'one person counts once');
    await call(people[2], 'guild_report', 'comment', c, 'unkind');
    assert.equal(await shown(), 0);
    for (const p of people) await call(p, 'guild_report', 'story', id, 'closed');
    assert.equal((await db.rows(`select id from guild_stories where id = '${id}'`, null)).length, 1);

    assert.deepEqual(await db.rows('select * from guild_reported', mean), []);
    await refused(call(mean, 'guild_settle', 'story', id, false), '42501');
    const queue = await db.rows('select * from guild_reported', mod);
    assert.deepEqual(queue.map(q => q.what).sort(), ['comment', 'story']);
    assert.ok(!JSON.stringify(queue).includes('SECRET') && !people.some(p => JSON.stringify(queue).includes(p)));
    await call(mod, 'guild_settle', 'comment', c, true);
    assert.equal(await shown(), 1);
    await call(mod, 'guild_settle', 'story', id, false);
    assert.equal((await db.rows(`select id from guild_stories where id = '${id}'`, null)).length, 0);
    assert.equal((await db.rows('select held_back from guild_experiences', ana))[0].held_back, true, 'the record is still the owner\'s');
    await db.query(`update guild_experiences set pub = '{"title":"Again"}'`, ana);
    assert.equal((await db.rows(`select id from guild_stories where id = '${id}'`, null)).length, 0, 'editing does not bring it back');
});

test('circles: talk and meeting places are for members', { skip }, async () => {
    const kay = await named('Kay'), lee = await named('Lee'), mo = await named('Mo'), circle = crypto.randomUUID(), g = crypto.randomUUID();
    await call(kay, 'guild_circle_start', circle, 'Night voices', 'About voices', 'Wisconsin', 'ask');
    await refused(call(lee, 'guild_circle_start', crypto.randomUUID(), 'x', '', '', 'open'), '23514');
    await db.query(`select guild_gather('${g}', '${circle}', 'Coffee', now() + interval '3 days', 'SECRET cafe', 'SECRET details')`, kay);
    await call(kay, 'guild_say', crypto.randomUUID(), null, circle, 'SECRET circle talk');
    assert.equal(await call(lee, 'guild_circle_join', circle), 'asked');
    for (const who of [null, lee, mo]) {
        assert.ok(!(await everything(who)).includes('SECRET'));
        const [row] = await db.rows(`select * from guild_gathering_list where id = '${g}'`, who);
        assert.deepEqual([row.title, row.starts_at, row.place], ['Coffee', null, null]);
    }
    await refused(call(lee, 'guild_say', crypto.randomUUID(), null, circle, 'hi'), '42501');
    await refused(call(lee, 'guild_go', g, true), '42501');
    await refused(call(lee, 'guild_circle_set', circle, 'Lee', 'member'), '42501');
    await refused(save(lee, { circle_id: circle }), '42501');
    await call(kay, 'guild_circle_set', circle, 'Lee', 'member');
    assert.ok((await everything(lee)).includes('SECRET cafe'));
    await call(lee, 'guild_go', g, true);
    const story = await save(lee, { shared: true, circle_id: circle, pub: { title: 'In the circle' } });
    assert.equal((await db.rows(`select circle from guild_stories where id = '${story}'`, null))[0].circle, 'Night voices');
    await call(kay, 'guild_circle_set', circle, 'Lee', 'removed');
    assert.ok(!(await everything(lee)).includes('SECRET cafe'));
    await refused(call(lee, 'guild_circle_join', circle), '42501');
    assert.equal((await db.rows(`select circle from guild_stories where id = '${story}'`, null))[0].circle, null);
    await call(lee, 'guild_circle_leave', circle);
    await refused(call(lee, 'guild_circle_join', circle), '42501');
    await call(mo, 'guild_circle_join', circle);
    await call(kay, 'guild_circle_set', circle, 'Mo', 'member');
    await call(kay, 'guild_circle_leave', circle);
    assert.equal((await db.rows(`select my_role from guild_circle_list where id = '${circle}'`, mo))[0].my_role, 'keeper');
    await call(mo, 'guild_circle_leave', circle);
    assert.equal((await db.rows(`select id from guild_circle_list where id = '${circle}'`, null)).length, 0);
});

test('inner parts cannot be called, and no view gives out an account', { skip }, async () => {
    const ana = await db.person();
    for (const f of [`guild_inner.owner('${ana}')`, `guild_inner.limit('x', 1)`, `guild_inner.blocked('${ana}', '${ana}')`, `guild_inner.circle_out('${ana}', '${ana}', null)`, 'guild_inner.named()'])
        for (const who of [ana, null]) await refused(db.query(`select ${f}`, who), '42501');
    for (const f of ['guild_whoami()', "guild_set_name('Bob')", `guild_settle('story', '${ana}', false)`]) await refused(db.query(`select ${f}`, null), '42501');
    const cols = await db.rows(`select table_name || '.' || column_name as c from information_schema.columns where table_name in (${VIEWS.map(lit).join()}) and (column_name like '%user%' or column_name like '%email%')`, null, 'postgres');
    assert.deepEqual(cols, []);
    await refused(call(ana, 'guild_set_name', 'ana@example.org'), '23514');
});
