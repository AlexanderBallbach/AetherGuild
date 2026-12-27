// Experiences: writing one down, choosing what others may read, and reading, answering and reacting to what people shared.
// server/experiences.sql decides who may read what. This page never holds a private part of somebody else's record.
(function () {
  'use strict';
  const { h, icon } = AG;
  const PAGE = 30;
  // The parts of a record, in reading order: the key, the question asked, the heading readers see.
  const PROMPTS = [
    ['feel', 'How did it make you feel?', 'How it felt'],
    ['scared', 'What scared you?', 'What was frightening'],
    ['curious', 'What are you still curious about?', 'What they wonder about'],
    ['mean', 'What do you think it might mean?', 'What it might mean'],
    ['hope', 'What do you hope it means?', 'What they hope it means'],
    ['dread', "What do you hope it doesn't mean?", "What they hope it doesn't mean"],
    ['more', 'Anything else?', 'And also'],
  ];
  const DETAILS = [['happened', 'When it happened', 'When'], ['place', 'Where it was', 'Where'], ['people', 'Who was there', 'Who was there'], ['causes', 'Ordinary explanations you thought of', 'Ordinary explanations they weighed']];
  const NAMES = Object.fromEntries([['story', 'What happened']].concat(PROMPTS.map(([k, q]) => [k, q]), DETAILS.map(([k, q]) => [k, q])));
  const KINDS = { presence: 'A presence or figure', dream: 'A dream or vision', voice: 'A voice or sound', object: 'Something moved', creature: 'A creature', sky: 'Something in the sky', healing: 'A healing', knowing: 'A knowing or coincidence', other: 'Something else' };
  const SURE = { clear: 'Clear', partly: 'Clear in parts', faint: 'Faint' };
  const COMPARED = { no: 'Not yet', some: 'A little', lots: 'A lot' };
  const REACT = { with: "I'm with you", same: 'This happened to me too', thanks: 'Thank you for telling it', wonder: 'I wonder too' };
  const TALK = { first: 'I read them first', open: 'Show them at once', none: 'No comments' };
  const WHY = { unkind: 'It is unkind', private: 'It names someone or gives away something private', closed: 'It shares a closed practice', danger: 'Someone may be in danger', spam: 'It is spam or an advertisement' };

  // ---- small parts the circle pages use too ----
  const own = (path) => (AG.user ? AG.mine(path) : AG.read(path)).then((r) => r.data || []);
  const say = (x) => (x.code === 'signed-out' ? 'You were signed out. Sign in again, then try once more.'
    : x.status === 429 ? 'That is a lot in a short time. Wait a while, then try again.'
      : x.code === 'PT404' ? 'It is no longer here. It may have been taken back.'
        : x.code === '42501' ? "This account can't do that."
          : x.code === 'offline' ? "Couldn't connect. Check your connection and try again." : "Couldn't do that just now. Try again in a minute.");
  /** Runs [work] once at a time for a button, and shows what went wrong beside it. */
  async function doing(button, err, work) {
    button.disabled = true;
    err.textContent = '';
    try { await work(); } catch (x) { console.error('Guild:', x); err.textContent = say(x); }
    button.disabled = false;
  }
  const errorLine = () => h('p.error', { role: 'alert' });
  const failed = (what, again) => h('div.card.empty', h('b', "Couldn't load " + what), h('p', 'Check your connection, then try again.'), h('button.btn', { onclick: again }, 'Try again'));
  const day = (d) => AG.date(Date.parse(d + 'T12:00:00'));

  // Who the Guild knows this account as. Asked once per sign-in, and again after something here changes it.
  let me = null;
  async function whoami(again) {
    if (!AG.user) return { name: null, moderator: false, waiting: 0, reported: 0 };
    const uid = AG.user.uid;
    if (again || !me || me.uid !== uid) me = Object.assign({ uid }, (await AG.call('guild_whoami')).data);
    return me;
  }
  /** Signs in and picks a name if either is missing, then runs [next]. */
  async function named(why, next) {
    if (!AG.user) { AG.signIn(why); return; }
    let who;
    try { who = await whoami(); } catch (x) { AG.toast(say(x)); return; }
    if (who.name) next(); else askName(next);
  }
  function askName(next) {
    const name = h('input.field', { id: 'guild-name', required: true, minlength: 2, maxlength: 40, autocomplete: 'off', placeholder: 'Night Heron' }), err = errorLine(), go = h('button.btn', { type: 'submit' }, 'Use this name');
    if (me && me.name) name.value = me.name;
    const d = AG.dialog('Choose a name', h('form.form', { onsubmit: (e) => {
      e.preventDefault();
      doing(go, err, async () => {
        try { await AG.call('guild_set_name', { name_: name.value.trim() }); } catch (x) {
          if (x.code === '23505') { err.textContent = 'Somebody has that name. Try another.'; return; }
          if (x.code === '23514') { err.textContent = 'Use 2 to 40 letters, and no email address.'; return; }
          throw x;
        }
        await whoami(true);
        d.close();
        if (next) next();
      });
    } }, h('p.dim', "Others see this name on your comments and in circles. It doesn't have to be your real one. Experiences you share stay unnamed unless you sign them."),
      h('div.pair', h('label', { for: 'guild-name' }, 'Name'), name), err, go));
    name.focus();
  }
  function report(what, id) {
    if (!AG.user) { AG.signIn('Sign in to report this.'); return; }
    let why = null;
    const err = errorLine(), go = h('button.btn', { onclick: () => {
      if (!why) { err.textContent = 'Choose a reason.'; return; }
      doing(go, err, async () => { await AG.call('guild_report', { what_: what, id_: id, why_: why }); d.close(); AG.toast('Thank you. A moderator will look at it.'); });
    } }, 'Send report');
    const d = AG.dialog('Report this', h('div.form', h('div.options', { role: 'radiogroup', 'aria-label': 'Reason' }, Object.entries(WHY).map(([k, t]) => h('label.option', h('input', { type: 'radio', name: 'why', value: k, onchange: () => { why = k; } }), t))),
      h('p.dim', "The person isn't told who reported it."), help(), err, go));
  }
  const help = () => h('p.dim', 'If you or someone else needs a person to talk to now, ', h('a', { href: 'https://findahelpline.com', target: '_blank', rel: 'noopener' }, 'findahelpline.com'), ' lists free lines by country.');

  /** Comments on a story, or the talk of a circle. [on] is { story } or { circle }. */
  function talkPart(on, { closed, mine } = {}) {
    const box = h('section.card.talk'), list = h('div.said'), err = errorLine(), waits = h('p.dim', { role: 'status' });
    const field = on.story ? 'experience_id=eq.' + on.story : 'circle_id=eq.' + on.circle;
    let id = crypto.randomUUID();
    const words = h('textarea.field', { id: 'talk-words', rows: 3, maxlength: 4000, 'aria-label': on.story ? 'Your comment' : 'Your message', placeholder: on.story ? (mine ? 'Answer, or add something' : 'Something kind, a question, or what happened to you') : 'Say something to the circle' });
    const go = h('button.btn', { type: 'submit' }, on.story ? 'Comment' : 'Send');
    const write = () => { if (!words.value.trim()) return; doing(go, err, async () => {
      const { data } = await AG.call('guild_say', { id_: id, story: on.story || null, circle: on.circle || null, words_: words.value });
      id = crypto.randomUUID();
      words.value = '';
      waits.textContent = data === 'waiting' ? 'Sent. It shows here once the person who shared this has read it.' : '';
      await load();
    }); };
    const form = h('form.form', { onsubmit: (e) => { e.preventDefault(); if (mine) write(); else named('Sign in to comment. What you wrote stays here.', write); } }, words, err, waits, h('div.actions', go));
    function one(k) {
      const act = (text, work) => { const b = h('button.link', { onclick: () => doing(b, err, async () => { await work(); await load(); }) }, text); return b; };
      const block = () => { const e2 = errorLine(), yes = h('button.btn', { onclick: () => doing(yes, e2, async () => { await AG.call('guild_block', { comment: k.id }); d.close(); await load(); AG.toast(k.name + ' is blocked.'); }) }, 'Block'); const d = AG.dialog('Block ' + k.name + '?', h('div.form', h('p', "You won't see their comments, and nobody will see what they say on your experiences. They aren't told. You can undo this in Settings, Account."), e2, h('div.actions', yes, h('button.btn.plain', { onclick: () => d.close() }, 'Cancel')))); };
      return h('article.say' + (k.state === 'waiting' ? '.waiting' : ''),
        h('p.who', h('b', k.by_owner ? (k.name ? k.name + ', who shared this' : k.mine ? 'You, unnamed' : 'The person who shared this') : k.name), h('span.dim', AG.ago(Date.parse(k.created_at)))),
        k.state === 'waiting' ? h('p.dim', k.my_story ? 'Only you can see this until you let it in.' : 'Waiting to be read by the person who shared this.') : k.state === 'down' ? h('p.dim', 'Taken down after reports. Only you can see it.') : null,
        h('p.words', k.words),
        h('div.links', k.my_story && k.state === 'waiting' ? act('Let it in', () => AG.call('guild_let_in', { comment: k.id })) : null,
          k.mine || k.my_story || on.keeper ? act('Remove', () => AG.call('guild_unsay', { comment: k.id })) : null,
          !k.mine && AG.user && !(k.by_owner && !k.name) ? h('button.link', { onclick: block }, 'Block') : null,
          !k.mine ? h('button.link', { onclick: () => report('comment', k.id) }, 'Report') : null));
    }
    async function load() {
      let said;
      try { said = await own('guild_talk?' + field + '&order=created_at.desc&limit=200'); } catch (x) { console.error('Comments:', x); AG.fill(list, h('p.dim', "Couldn't load what people said. ", h('button.link', { onclick: load }, 'Try again'))); return; }
      said.reverse();
      AG.fill(list, said.length ? said.map(one) : h('p.dim', closed ? 'Comments are off for this one.' : 'Nobody has said anything yet.'));
    }
    AG.fill(box, h('div.card-head', h('h2', on.story ? 'Comments' : 'Talk'), on.story ? AG.info('Comments', 'The person who shared this may read a comment before others see it, and can remove it. Nobody here can prove or disprove what someone lived through, so ask and share instead of judging.', 'Three reports hide a comment until a moderator has looked at it.') : h('span.dim.end', 'Members only')), list, closed ? null : form);
    load();
    return box;
  }

  // ---- reading ----
  /** The public body of a story, or a private record drawn the same way. */
  function bodyParts(b, extra) {
    const fact = (k, v) => (v ? h('div', h('dt', k), h('dd', v)) : null);
    const where = b.geo && b.geo.prec ? 'Within an area about ' + b.geo.prec / 1000 + ' km across, near ' + (b.geo.p[0] / 1e6).toFixed(1) + ', ' + (b.geo.p[1] / 1e6).toFixed(1) : null;
    const facts = [fact('Kind', KINDS[b.kind]), DETAILS.map(([k, , t]) => fact(t, b[k])), fact('Area', where), fact('How clear the memory is', SURE[b.sure]), fact('Talked over with others who were there', COMPARED[b.compared]), extra].flat().filter(Boolean);
    return [b.story ? h('p.words', b.story) : null, PROMPTS.map(([k, , t]) => (b[k] ? h('section', h('h2', t), h('p.words', b[k])) : null)), facts.length ? h('dl.facts', facts) : null];
  }
  const first = (b) => b.story || PROMPTS.map(([k]) => b[k]).find(Boolean) || '';
  /** One story in a list. */
  const storyRow = (s) => h('li', h('a.story-row', { href: '#experiences?id=' + s.id }, h('b', s.body.title), first(s.body) ? h('span.taste', first(s.body)) : null,
    h('span.dim', [KINDS[s.body.kind], s.name, s.circle, day(s.shared_on), s.comments ? AG.count(s.comments, 'comment') : null, s.reactions.same ? s.reactions.same.toLocaleString('en-US') + ' had something like it' : null].filter(Boolean).join(' · '))));
  const stories = (more) => own('guild_stories?order=shared_on.desc,id' + (more || ''));

  const tabs = (now) => h('nav.seg', { 'aria-label': 'Experiences' }, [['#experiences', 'Shared'], ['#experiences?mine', 'Mine'], ['#circles', 'Circles'], ['#witness', 'Witnesses']].map(([u, t]) => h('a', { href: u, 'aria-current': t === now ? 'page' : null }, t)));

  AG.views.experiences = function (root, query) {
    let open = true;
    const alive = (f) => (...a) => { if (open) f(...a); };
    const draw = () => (query.get('id') ? story(root, query.get('id'), alive) : query.has('mine') ? (query.get('mine') ? record(root, query.get('mine'), alive) : mineList(root, alive)) : query.has('reported') ? reported(root, alive) : shared(root, alive));
    draw();
    const off = AG.onUser(draw);
    return () => { open = false; off(); root.replaceChildren(); };       // what was private does not stay behind in the page
  };

  function shared(root, alive) {
    const out = h('div.stack'), extra = h('div.stack');
    AG.fill(root, h('div.page', h('div.page-head', h('div', h('h1.title', 'Experiences'), h('p.sub', 'What people lived through, in their own words.')), h('a.btn', { href: '#write' }, icon('add'), 'Write yours')), tabs('Shared'), extra, out));
    let list = [], more = false;
    async function load(on) {
      if (!on) AG.fill(out, h('div.card.empty', h('p', 'Loading experiences.')));
      try { const got = await stories('&limit=' + (PAGE + 1) + '&offset=' + (on ? list.length : 0)); more = got.length > PAGE; list = (on ? list : []).concat(got.slice(0, PAGE)); } catch (x) { console.error('Experiences:', x); alive(() => AG.fill(out, failed('the experiences', () => load())))(); return; }
      alive(() => AG.fill(out, list.length ? [h('ul.card.rows', list.map(storyRow)), more ? h('button.btn.plain', { onclick: () => load(true) }, 'Show more') : null]
        : h('div.card.empty', h('b', 'Nobody has shared one yet'), h('p', "Writing yours down doesn't share it. You decide that afterwards, part by part."), h('a.btn', { href: '#write' }, 'Write yours'))))();
    }
    load();
    whoami(true).then(alive((w) => AG.fill(extra, w.waiting ? h('a.card.note', { href: '#experiences?mine' }, AG.count(w.waiting, 'comment') + ' on your experiences ' + (w.waiting === 1 ? 'waits' : 'wait') + ' for you') : null, w.moderator && w.reported ? h('a.card.note', { href: '#experiences?reported' }, AG.count(w.reported, 'thing') + ' reported') : null)), () => {});
  }

  async function story(root, id, alive) {
    const page = (...kids) => AG.fill(root, h('div.page.narrow', h('div', h('a.btn.plain', { href: '#experiences' }, icon('back'), 'Experiences')), kids));
    page(h('div.card.empty', h('p', 'Loading.')));
    let s, mine;
    try { s = (await stories('&id=eq.' + encodeURIComponent(id)))[0]; mine = s && AG.user ? (await AG.mine('guild_experiences?select=id&id=eq.' + encodeURIComponent(id))).data.length > 0 : false; } catch (x) { console.error('Experience:', x); alive(() => page(x.status === 400 ? gone() : failed('it', () => story(root, id, alive))))(); return; }
    alive(() => {
      if (!s) { page(gone()); return; }
      document.title = s.body.title + ', Aether Guild';
      page(h('article.card.story', h('h1.title', s.body.title), h('p.sub', [s.name ? 'Shared by ' + s.name : 'Shared without a name', day(s.shared_on), s.changed_on ? 'changed ' + day(s.changed_on) : null].filter(Boolean).join(' · ')), bodyParts(s.body),
        s.circle ? h('p.dim', 'In the circle ', h('a', { href: '#circles?id=' + s.circle_id }, s.circle)) : null,
        reactions(s), h('div.links', mine ? h('a.link', { href: '#experiences?mine=' + s.id }, 'Open your own record') : h('button.link', { onclick: () => report('story', s.id) }, 'Report'))),
      talkPart({ story: s.id }, { closed: !s.talk && !mine, mine }));
    })();
  }
  const gone = () => h('div.card.empty', h('b', 'This one is not here'), h('p', 'The person who shared it may have taken it back.'));
  function reactions(s) {
    const box = h('div.reactions', { role: 'group', 'aria-label': 'Reactions' }), on = new Set(s.my_reactions), n = Object.assign({}, s.reactions);
    const draw = () => AG.fill(box, Object.entries(REACT).map(([k, t]) => h('button.react', { 'aria-pressed': String(on.has(k)), onclick: () => press(k) }, t, n[k] ? h('b.num', String(n[k])) : null)));
    async function press(k) {
      if (!AG.user) { AG.signIn('Sign in to answer. The person sees how many, never who.'); return; }
      const now = !on.has(k), turn = (to) => { if (to) on.add(k); else on.delete(k); n[k] = Math.max(0, (n[k] || 0) + (to ? 1 : -1)); draw(); };
      turn(now);
      try { await AG.call('guild_react', { story: s.id, kind_: k, on_: now }); } catch (x) { turn(!now); AG.toast(say(x)); }
    }
    draw();
    return box;
  }

  // ---- the person's own ----
  const signInCard = (what) => h('div.card.empty', h('b', 'Sign in to see ' + what), h('p', 'They are kept on your account, so only you can open them.'), h('button.btn', { onclick: () => AG.signIn() }, 'Sign in'));
  async function mineList(root, alive) {
    const out = h('div.stack');
    AG.fill(root, h('div.page', h('div.page-head', h('div', h('h1.title', 'Experiences'), h('p.sub', 'Yours. Only you see this list.')), h('a.btn', { href: '#write' }, icon('add'), 'Write')), tabs('Mine'), out));
    if (!AG.user) { AG.fill(out, signInCard('your experiences')); return; }
    AG.fill(out, h('div.card.empty', h('p', 'Loading your experiences.')));
    let list, waiting;
    try {
      list = (await AG.mine('guild_experiences?select=id,words,shared,held_back,created_at&order=created_at.desc&limit=500')).data;
      waiting = (await AG.mine('guild_talk?select=experience_id&my_story=eq.true&state=eq.waiting')).data;
    } catch (x) { console.error('Mine:', x); alive(() => AG.fill(out, failed('your experiences', () => mineList(root, alive))))(); return; }
    alive(() => AG.fill(out, list.length ? h('ul.card.rows', list.map((r) => {
      const n = waiting.filter((w) => w.experience_id === r.id).length;
      return h('li', h('a.story-row', { href: '#experiences?mine=' + r.id }, h('b', r.words.title), first(r.words) ? h('span.taste', first(r.words)) : null, h('span.dim', [r.held_back ? 'Taken down by a moderator' : r.shared ? 'Parts are shared' : 'Only you', AG.date(Date.parse(r.created_at)), n ? AG.count(n, 'comment') + ' to read' : null].filter(Boolean).join(' · '))));
    })) : h('div.card.empty', h('b', 'Nothing written yet'), h('p', 'It can be one line. You can come back and add to it.'), h('a.btn', { href: '#write' }, 'Write the first one'))))();
  }
  async function record(root, id, alive) {
    const page = (...kids) => AG.fill(root, h('div.page.narrow', h('div', h('a.btn.plain', { href: '#experiences?mine' }, icon('back'), 'Mine')), kids));
    if (!AG.user) { page(signInCard('this')); return; }
    page(h('div.card.empty', h('p', 'Loading.')));
    let r, s;
    try { r = (await AG.mine('guild_experiences?id=eq.' + encodeURIComponent(id))).data[0]; s = r && (await stories('&id=eq.' + encodeURIComponent(id)))[0]; } catch (x) { console.error('Record:', x); alive(() => page(failed('it', () => record(root, id, alive))))(); return; }
    alive(() => {
      if (!r) { page(gone()); return; }
      const err = errorLine(), stop = h('button.btn.plain', { onclick: () => doing(stop, err, async () => { await AG.change('guild_experiences', r.id, { shared: false }); AG.toast('Taken back. Only you can read it now.'); record(root, id, alive); }) }, 'Stop sharing');
      page(h('article.card.story', h('h1.title', r.words.title), h('p.sub', ['Only you can read this page', 'written ' + AG.date(Date.parse(r.created_at)), r.edited_at ? 'changed ' + AG.date(Date.parse(r.edited_at)) : null].filter(Boolean).join(' · ')),
        bodyParts(Object.assign({}, r.words, { kind: r.kind, sure: r.sure, compared: r.compared }), r.lat == null ? null : h('div', h('dt', 'Exact spot'), h('dd.num', AG.coords(r.lat, r.lng)))),
        err, h('div.actions', h('a.btn', { href: '#write?edit=' + r.id }, 'Edit, or change what is shared'), r.shared ? stop : null, h('button.btn.plain', { onclick: () => askDelete(r) }, 'Delete'))),
      r.held_back ? h('div.card.empty', h('b', 'A moderator took the shared part down'), h('p', 'Your own record is untouched, and only you can read it.')) : null,
      s ? [h('section.card.story.seen', h('div.card-head', h('h2', 'What everyone can read')), h('h3.title', s.body.title), h('p.sub', s.name ? 'Shared by ' + s.name : 'Shared without a name'), bodyParts(s.body), h('div.links', h('a.link', { href: '#experiences?id=' + s.id }, 'See it as others do'))), talkPart({ story: s.id }, { mine: true })] : null);
    })();
  }
  function askDelete(r) {
    const err = errorLine(), go = h('button.btn', { onclick: () => doing(go, err, async () => { await AG.remove('guild_experiences', r.id); d.close(); AG.toast('Deleted.'); location.hash = '#experiences?mine'; }) }, 'Delete it');
    const d = AG.dialog('Delete this experience?', h('div.form', h('p', h('b', r.words.title)), h('p', 'Your record, its shared part and every comment on it go away now. Nightly backups keep a copy for up to 14 days, then it is gone from those too.'), err, h('div.actions', go, h('button.btn.plain', { onclick: () => d.close() }, 'Keep it'))));
  }
  async function reported(root, alive) {
    const out = h('div.stack'), err = errorLine();
    AG.fill(root, h('div.page', h('div.page-head', h('div', h('h1.title', 'Reported'), h('p.sub', 'What people asked a moderator to look at.')), h('a.btn.plain', { href: '#experiences' }, icon('back'), 'Experiences')), err, out));
    if (!AG.user) { AG.fill(out, signInCard('reports')); return; }
    let list;
    try { list = (await AG.mine('guild_reported?order=since')).data; } catch (x) { console.error('Reported:', x); alive(() => AG.fill(out, failed('the reports', () => reported(root, alive))))(); return; }
    const settle = (r, keep, text) => { const b = h('button.btn' + (keep ? '.plain' : ''), { onclick: () => doing(b, err, async () => { await AG.call('guild_settle', { what_: r.what, id_: r.id, keep }); reported(root, alive); }) }, text); return b; };
    alive(() => AG.fill(out, list.length ? list.map((r) => h('article.card.story', h('h2', r.title), h('p.dim', AG.count(r.reports, 'report') + ': ' + r.why.map((w) => WHY[w]).join('; ')), h('p.words', r.words), h('div.actions', settle(r, false, 'Take it down'), settle(r, true, 'Keep it')))) : h('div.card.empty', h('b', 'Nothing to look at'))))();
  }

  // ---- writing ----
  // Kept in this tab's memory only: not in storage, where the next person at this computer could find it.
  const blank = () => ({ id: crypto.randomUUID(), fresh: true, words: {}, how: {}, other: {}, kind: null, sure: null, compared: null, at: null, shared: false, pub_kind: false, pub_memory: false, pub_area: null, signed: false, talk: 'first', circle_id: null, dirty: false });
  let unsent = blank(), change = null;
  AG.onSignOut(() => { unsent = blank(); change = null; me = null; });
  AG.onUser((u) => { if (u && change && change.uid !== u.uid) change = null; });
  addEventListener('beforeunload', (e) => { if (unsent.dirty || (change && change.dirty)) e.preventDefault(); });
  function fromRow(r) {
    const d = Object.assign(blank(), { id: r.id, uid: r.user_id, fresh: false, edited: r.edited_at, words: Object.assign({}, r.words), at: r.lat == null ? null : { lat: r.lat, lng: r.lng } });
    for (const k of ['kind', 'sure', 'compared', 'shared', 'pub_kind', 'pub_memory', 'pub_area', 'signed', 'talk', 'circle_id']) d[k] = r[k];
    for (const [k, v] of Object.entries(r.pub)) if (v) { d.how[k] = v === r.words[k] ? 'same' : 'other'; d.other[k] = v; }
    return d;
  }
  /** What the draft would publish, by part. The server makes the public row from exactly this. */
  function pubOf(d) {
    const out = {};
    for (const k of Object.keys(NAMES)) { const v = ((d.how[k] === 'same' ? d.words[k] : d.how[k] === 'other' ? d.other[k] : '') || '').trim(); if (v) out[k] = v; }
    const t = (d.other.title || '').trim();
    if (t) out.title = t;
    return out;
  }

  AG.views.write = function (root, query) {
    const id = query.get('edit');
    if (!id) { document.title = 'Write, Aether Guild'; return write(root, unsent); }
    let open = true, leave = null;
    const card = (...kids) => AG.fill(root, h('div.page.narrow', h('div', h('a.btn.plain', { href: '#experiences?mine' }, icon('back'), 'Mine')), h('div.card.empty', kids)));
    async function start() {
      if (!AG.user) { card(h('b', 'Sign in to edit this'), h('button.btn', { onclick: () => AG.signIn() }, 'Sign in')); return; }
      card(h('p', 'Loading.'));
      let r;
      try { r = (await AG.mine('guild_experiences?id=eq.' + encodeURIComponent(id))).data[0]; } catch (x) { console.error('Edit:', x); if (open) card(h('b', "Couldn't load it"), h('p', 'Check your connection, then try again.'), h('button.btn', { onclick: start }, 'Try again')); return; }
      if (!open) return;
      if (!r) { card(h('b', 'This one is not here'), h('p', 'It may have been deleted, or belong to another account.')); return; }
      if (!change || change.id !== id || !change.dirty || change.edited !== r.edited_at) change = fromRow(r);
      leave = write(root, change);
    }
    const off = AG.onUser(() => { if (!leave) start(); });
    start();
    return () => { open = false; off(); if (leave) leave(); root.replaceChildren(); };
  };

  function write(root, d) {
    let map = null, open = true, circles = [];
    const touch = () => { d.dirty = true; };
    const grow = (n) => { n.style.height = 'auto'; n.style.height = Math.min(n.scrollHeight + 2, innerHeight * 0.7) + 'px'; };
    /** A field bound to a part of the draft. */
    function field(store, key, attrs, tag, after) {
      const n = h((tag || 'input') + '.field', Object.assign({ oninput: () => { store[key] = n.value; touch(); if (tag) grow(n); if (after) after(); } }, attrs));
      n.value = store[key] || '';
      if (tag) requestAnimationFrame(() => grow(n));
      return n;
    }
    const pair = (id, label, n, hint) => h('div.pair', h('label', { for: id }, label), n, hint ? h('p.dim', hint) : null);
    const segment = (label, map_, get, set) => { const box = h('div'); const draw = () => AG.fill(box, AG.seg(label, Object.entries(map_), get(), (v) => { set(get() === v ? null : v); touch(); draw(); sharing(); })); draw(); return box; };

    // What happened, then the questions. A question opens its box when pressed, so nobody faces a wall of empty boxes.
    const title = field(d.words, 'title', { id: 'x-title', required: true, maxlength: 120, autocomplete: 'off', placeholder: 'What you would call it' }, null, () => sharing());
    const telling = field(d.words, 'story', { id: 'x-story', rows: 9, maxlength: 20000, placeholder: 'Start anywhere. It can be out of order, unfinished, or one line.' }, 'textarea', () => sharing());
    const asked = h('div.asks'), opened = new Set(PROMPTS.map(([k]) => k).filter((k) => d.words[k]));
    function drawAsks(focus) {
      AG.fill(asked, PROMPTS.map(([k, q]) => (opened.has(k) ? pair('x-' + k, q, field(d.words, k, { id: 'x-' + k, rows: 3, maxlength: k === 'more' ? 10000 : 5000 }, 'textarea', () => sharing())) : null)),
        h('div.chips', PROMPTS.filter(([k]) => !opened.has(k)).map(([k, q]) => h('button.chip', { onclick: () => { opened.add(k); drawAsks(k); } }, icon('add'), q))));
      if (focus) asked.querySelector('#x-' + focus).focus();
    }
    drawAsks();

    // Details
    const spotBox = h('div');
    function drawSpot() {
      if (map) { map.remove(); map = null; }
      if (!d.at) { AG.fill(spotBox, h('button.btn.plain', { onclick: () => { d.at = AG.mapCenter(); d.at = { lat: d.at.lat, lng: d.at.lng }; touch(); drawSpot(); sharing(); } }, icon('place'), 'Mark the spot on a map')); return; }
      const holder = h('div.spot-map'), where = h('span.num', AG.coords(d.at.lat, d.at.lng));
      AG.fill(spotBox, h('div.spot', holder, h('span.pin')), h('div.spot-end', where, h('button.btn.plain', { onclick: () => { d.at = null; d.pub_area = null; touch(); drawSpot(); sharing(); } }, 'Remove the spot')), h('p.dim', 'Move the map until the pin is on the spot. The exact spot is never shared.'));
      map = AG.pinMap(holder, d.at, d.fresh && !d.dirtySpot ? AG.mapCenter().zoom : 13, (p) => { d.at = p; d.dirtySpot = true; touch(); where.textContent = AG.coords(p.lat, p.lng); });
    }
    const kind = h('select.field', { id: 'x-kind', onchange: () => { d.kind = kind.value || null; touch(); sharing(); } }, h('option', { value: '' }, 'Choose, if one fits'), Object.entries(KINDS).map(([k, t]) => h('option', { value: k, selected: d.kind === k }, t)));
    const details = h('section.card.form', h('div.card-head', h('h2', 'Details'), AG.info('Details', 'These make a memory easier to come back to, and easier to compare with others. Leave out whatever you like.', 'If other people were there, use Witnesses on the Experiences page: each of you writes alone, and the accounts open together.'), h('span.dim.end', 'Optional')),
      pair('x-happened', 'When did it happen?', field(d.words, 'happened', { id: 'x-happened', maxlength: 200, autocomplete: 'off', placeholder: 'A date, or as near as you know' }, null, () => sharing())),
      pair('x-place', 'Where were you?', field(d.words, 'place', { id: 'x-place', maxlength: 200, autocomplete: 'off' }, null, () => sharing())), spotBox,
      pair('x-people', 'Who else was there?', field(d.words, 'people', { id: 'x-people', maxlength: 1000, autocomplete: 'off' }, null, () => sharing())),
      pair('x-kind', 'What was it closest to?', kind),
      pair('x-causes', 'Did you think of an ordinary explanation?', field(d.words, 'causes', { id: 'x-causes', rows: 2, maxlength: 2000 }, 'textarea', () => sharing())),
      h('div.pair', h('span.label', 'How clear is the memory?'), segment('How clear is the memory?', SURE, () => d.sure, (v) => { d.sure = v; })),
      h('div.pair', h('span.label', 'Have you talked it over with others who were there?'), segment('Have you talked it over?', COMPARED, () => d.compared, (v) => { d.compared = v; })));

    // Who can read it
    const share = h('section.card.form'), seen = h('div'), err = errorLine(), go = h('button.btn', { type: 'submit' });
    const pubTitle = field(d.other, 'title', { id: 'x-pub-title', maxlength: 120, autocomplete: 'off' }, null, () => preview());
    const boxes = {};       // the box for other words, kept so that typing in it is not interrupted
    let drawn = '';
    function sharing() {
      const has = Object.keys(NAMES).filter((k) => (d.words[k] || '').trim());
      const now = JSON.stringify([d.shared, has, d.how, d.kind, d.sure, d.compared, !!d.at, d.pub_area, d.pub_kind, d.pub_memory, d.signed, d.talk, d.circle_id, circles.length, AG.user && AG.user.uid]);
      if (now !== drawn) { drawn = now; drawShare(has); }
      preview();
      go.textContent = !AG.user ? 'Sign in to save' : d.shared ? 'Save and share' : 'Save, only for me';
    }
    const set = (patch) => { Object.assign(d, patch); touch(); sharing(); };
    const line = (name, sub, control) => h('div.set', h('div.set-text', h('b', name), sub ? h('span.dim', sub) : null), control);
    const yes = (label, key) => AG.seg(label, [[false, 'Only me'], [true, 'Share']], d[key], (v) => set({ [key]: v }));
    function drawShare(has) {
      AG.fill(share, h('div.card-head', h('h2', 'Who can read it'), AG.info('Who can read it', 'What you keep to yourself stays on your account. The server gives it to nobody else, and it is not on the public page in any hidden form.', "It is not encrypted, so whoever runs the Guild's server could read it. Nightly backups keep deleted text for up to 14 days.", 'What you share can be read and copied by anyone. You can take it back at any time, but not out of a copy someone made.')),
        AG.seg('Who can read it', [[false, 'Only me'], [true, 'Share parts of it']], d.shared, (v) => set({ shared: v })),
        d.shared ? [
          h('p.dim', 'Nothing is shared until you say so below. Think of the people in it: names, places and health are theirs too. Some teachings and ceremonies belong to a community and are not for strangers, so please leave those with "Only me".'),
          pair('x-pub-title', 'Title everyone sees', pubTitle),
          h('div.parts', has.map((k) => {
            const how = d.how[k] || 'me';
            if (how === 'other' && !boxes[k]) { if (d.other[k] == null) d.other[k] = ''; boxes[k] = field(d.other, k, { id: 'x-pub-' + k, 'aria-label': NAMES[k] + ', in other words', rows: 3, maxlength: 5000, placeholder: 'How you would tell it to a stranger' }, 'textarea', () => preview()); }
            return h('div.part', h('div.set', h('div.set-text', h('b', NAMES[k]), h('span.dim.clip', d.words[k])), AG.seg(NAMES[k], [['me', 'Only me'], ['same', 'As written'], ['other', 'In other words']], how, (v) => { d.how[k] = v; set({}); })), how === 'other' ? boxes[k] : null);
          }),
          d.kind ? line('What it was closest to', KINDS[d.kind], yes('What it was closest to', 'pub_kind')) : null,
          d.sure || d.compared ? line('How clear the memory is, and if you talked it over', null, yes('How clear the memory is', 'pub_memory')) : null,
          d.at ? line('The area', 'Never the spot itself', AG.seg('The area', [[null, 'Only me'], [25000, '25 km across'], [5000, '5 km across']], d.pub_area, (v) => set({ pub_area: v }))) : null,
          line('Your name', 'You can answer comments either way', AG.seg('Your name', [[false, 'Leave it off'], [true, 'Sign it']], d.signed, (v) => (v ? named('Sign in to choose a name.', () => set({ signed: true })) : set({ signed: false })))),
          line('Comments', null, AG.seg('Comments', Object.entries(TALK), d.talk, (v) => set({ talk: v }))),
          circles.length ? line('Circle', 'It also shows on the circle’s page', (() => { const n = h('select.field', { 'aria-label': 'Circle', onchange: () => set({ circle_id: n.value || null }) }, h('option', { value: '' }, 'None'), circles.map((c) => h('option', { value: c.id, selected: c.id === d.circle_id }, c.name))); return n; })()) : null),
          seen] : null);
    }
    function preview() {
      if (!d.shared) return;
      const p = pubOf(d);
      AG.fill(seen, h('div.preview', h('p.label', 'What everyone will read'), h('h3.title', p.title || 'Needs a title'),
        bodyParts(Object.assign({}, p, d.pub_kind ? { kind: d.kind } : null, d.pub_memory ? { sure: d.sure, compared: d.compared } : null), d.at && d.pub_area ? h('div', h('dt', 'Area'), h('dd', 'Within an area about ' + d.pub_area / 1000 + ' km across')) : null)));
    }

    async function submit(e) {
      e.preventDefault();
      err.textContent = '';
      if (!(d.words.title || '').trim()) { err.textContent = 'Give it a title, so you can find it again.'; title.focus(); return; }
      const pub = pubOf(d);
      if (d.shared && !pub.title) { err.textContent = 'Write the title everyone sees, or keep it to yourself.'; pubTitle.focus(); return; }
      if (!AG.user) { AG.signIn('Sign in to save this. What you wrote stays here.'); return; }
      const words = {};
      for (const k of ['title', ...Object.keys(NAMES)]) { const v = (d.words[k] || '').trim(); if (v) words[k] = v; }
      const row = { words, pub, kind: d.kind, sure: d.sure, compared: d.compared, lat: d.at && d.at.lat, lng: d.at && d.at.lng, shared: d.shared, pub_kind: d.pub_kind, pub_memory: d.pub_memory, pub_area: d.at ? d.pub_area : null, signed: d.signed, talk: d.talk, circle_id: d.circle_id };
      go.disabled = true;
      go.textContent = 'Saving';
      try {
        if (d.fresh) {
          // A lost answer can mean it did arrive. Then this is a change to it, so nothing written since is dropped.
          try { await AG.add('guild_experiences', Object.assign({ id: d.id }, row)); } catch (x) { if (x.code !== '23505') throw x; await AG.change('guild_experiences', d.id, row); }
          unsent = blank();
        } else { await AG.change('guild_experiences', d.id, row); change = null; }
        d.dirty = false;
        AG.toast(d.shared ? 'Saved and shared.' : 'Saved. Only you can read it.');
        if (open) location.hash = '#experiences?mine=' + d.id;
      } catch (x) {
        console.error('Save:', x);
        err.textContent = x.code === 'not-yours' ? 'This is gone, or it belongs to another account. Copy what you wrote before you leave this page.' : x.code === '42501' ? 'You are no longer in that circle. Choose another, then save.' : say(x) + ' What you wrote is still here.';
        go.disabled = false;
        drawn = '';
        sharing();
      }
    }
    AG.fill(root, h('div.page.narrow', h('div.page-head', h('div', h('h1.title', d.fresh ? 'Write it down' : 'Edit'), h('p.sub', 'Only you can read this until you choose otherwise.')), h('a.btn.plain', { href: d.fresh ? '#experiences' : '#experiences?mine=' + d.id }, icon('back'), d.fresh ? 'Experiences' : 'Back')),
      h('form.stack', { id: 'write-form', onsubmit: submit },
        h('section.card.form.telling', pair('x-title', 'Title', title), pair('x-story', 'What happened?', telling)),
        h('section.card.form', h('div.card-head', h('h2', 'What it was like for you'), h('span.dim.end', 'Answer any, or none')), asked, help()),
        details, share, err, h('div.actions', go))));
    drawSpot();
    sharing();
    const getCircles = () => { if (AG.user) own('guild_circle_list?order=name').then((l) => { circles = l.filter((c) => c.my_role === 'member' || c.my_role === 'keeper'); if (open) sharing(); }, () => {}); };
    getCircles();
    const off = AG.onUser(() => { getCircles(); sharing(); });
    return () => { open = false; off(); if (map) map.remove(); root.replaceChildren(); };
  }

  AG.guild = { own, say, doing, errorLine, failed, day, named, askName, whoami, report, talkPart, storyRow, stories, tabs };
})();
