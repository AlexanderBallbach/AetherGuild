// Witness accounts: people who were at the same event each write alone, and the accounts open together.
// server/witness.sql decides who may read what and when. This page is never sent another person's words before then.
(function () {
  'use strict';
  const { h, icon } = AG;
  const { own, say, doing, errorLine, failed, tabs } = AG.guild;
  // The key, the question, a hint, the heading readers see. Open question first: asking for details first shapes the memory.
  const ASK = [
    ['story', 'What do you remember?', 'Write all of it, in the order it comes to you, also what seems small. Leave gaps where you have gaps, and do not guess.', 'What they remember'],
    ['spot', 'Where were you, and what could you see and hear from there?', null, 'Where they were'],
    ['others', 'Where was everyone else, and what were they doing?', null, 'Where the others were'],
    ['details', 'Which details are you sure of?', 'Times, sounds, light, smells, weather, how long it lasted.', 'Details they are sure of'],
    ['unsure', 'What are you unsure about?', null, 'What they are unsure about'],
    ['told', 'What do you know only because somebody told you?', null, 'What they know from others'],
    ['causes', 'Did you think of an ordinary explanation?', null, 'Ordinary explanations'],
    ['feel', 'How did it make you feel?', null, 'How it felt'],
  ];
  const MOST = { story: 20000, details: 5000, told: 5000, feel: 5000 };
  const SURE = { clear: 'Clear', partly: 'Clear in parts', faint: 'Faint' };
  const TALKED = { no: 'No', some: 'A little', lots: 'A lot' };
  const STATE = { asked: 'Has not opened the link yet', writing: 'Has not sealed yet', sealed: 'Sealed', gone: 'Took their account back' };
  const time = (t) => new Date(t).toLocaleString('en-US', { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const facts = (e) => [e.happened, e.place].filter(Boolean).join(' · ');
  const says = (x) => ({ GU002: 'The accounts have already opened, so nothing can be added.', GU003: 'This was called off.', GU004: 'Somebody has just taken that name. Choose another, or ask the person who invited you.', GU005: 'You already sealed this account.', 23505: 'That name is already on the list.', PT404: 'It is not here. The link may be old, or it may have been deleted.' }[x.code] || say(x));
  const act = (button, err, work) => doing(button, err, async () => { try { await work(); } catch (x) { console.error('Witness:', x); err.textContent = says(x); } });

  // Kept in this tab's memory only, by event. "Save for later" keeps a draft on the account.
  let drafts = {};
  AG.onSignOut(() => { drafts = {}; });
  addEventListener('beforeunload', (e) => { if (Object.values(drafts).some((d) => d.dirty)) e.preventDefault(); });

  AG.views.witness = function (root, query) {
    let open = true, stop = null;
    const alive = (f) => (...a) => { if (open) return f(...a); };
    const draw = () => {
      if (stop) { stop(); stop = null; }
      const id = query.get('id'), join = query.get('join');
      if (query.has('new')) begin(root);
      else if (join) invited(root, join, alive);
      else if (id) stop = event(root, id, alive);
      else list(root, alive);
    };
    draw();
    const off = AG.onUser(draw);
    return () => { open = false; if (stop) stop(); off(); root.replaceChildren(); };
  };

  const back = (href, text) => h('div', h('a.btn.plain', { href }, icon('back'), text));
  const about = () => AG.info('Witness accounts', 'People who talk about something they saw begin to remember it the same way. When each person writes first, what they agree on means more, and what they disagree on is not lost.',
    'Each person writes alone and seals their account. Until everyone has sealed, nobody can read another account, and that includes the person who started it. Then all of them open at once. A sealed account cannot be changed, but anyone can take theirs back.',
    "Only the people in it can read the accounts. They are not encrypted, so whoever runs the Guild's server could read them. Nightly backups keep deleted text for up to 14 days.");

  async function list(root, alive) {
    const out = h('div.stack');
    AG.fill(root, h('div.page', h('div.page-head', h('div', h('h1.title', 'Witness accounts'), h('p.sub', 'Were several of you there? Each writes alone, then you read them together.')), h('a.btn', { href: '#witness?new' }, icon('add'), 'Start one'), about()), tabs('Witnesses'), out));
    if (!AG.user) { AG.fill(out, h('div.card.empty', h('b', 'Sign in to see yours'), h('p', 'Only the people who were there can open them. If somebody sent you a link, open that link.'), h('button.btn', { onclick: () => AG.signIn() }, 'Sign in'))); return; }
    AG.fill(out, h('div.card.empty', h('p', 'Loading.')));
    let all;
    try { all = await own('guild_witness_list?order=created_at.desc&limit=200'); } catch (x) { console.error('Witness list:', x); alive(() => AG.fill(out, failed('them', () => list(root, alive))))(); return; }
    const now = (e) => (e.called_off ? 'Called off' : e.opened_at ? 'Open to read' : (e.i_write && !e.i_sealed ? 'Yours is not sealed yet · ' : '') + e.sealed + ' of ' + e.people + ' sealed');
    alive(() => AG.fill(out, all.length ? h('ul.card.rows', all.map((e) => h('li', h('a.story-row', { href: '#witness?id=' + e.id }, h('b', e.title), h('span.dim', [now(e), facts(e)].filter(Boolean).join(' · '))))))
      : h('div.card.empty', h('b', 'None yet'), h('p', 'Think of something several of you were there for, even years ago. You name the event, list who was there, and send them a link.'), h('a.btn', { href: '#witness?new' }, 'Start one'))))();
  }

  const field = (id, attrs, tag) => h((tag || 'input') + '.field', Object.assign({ id, autocomplete: 'off' }, attrs));
  const pair = (label, n, hint) => h('div.pair', h('label', { for: n.id }, label), n, hint ? h('p.dim', hint) : null);
  const asked = (label, n, hint) => h('div.pair', h('label', { for: n.id }, label), hint ? h('p.dim', hint) : null, n);       // the hint is read before writing

  // ---- starting one ----
  function begin(root) {
    document.title = 'Start witness accounts, Aether Guild';
    const id = crypto.randomUUID(), err = errorLine(), go = h('button.btn', { type: 'submit' }, 'Make the invitation');
    const title = field('w-title', { required: true, minlength: 3, maxlength: 120, placeholder: 'The night of the storm at the cabin' }), when = field('w-when', { maxlength: 200, placeholder: 'A date, or as near as you know' }), where = field('w-where', { maxlength: 200 });
    const me = field('w-me', { required: true, maxlength: 60, placeholder: 'What the others call you' }), names = field('w-names', { rows: 4, placeholder: 'One name on each line' }, 'textarea');
    const pick = h('div');
    let there = true;
    const draw = () => AG.fill(pick, AG.seg('Were you there?', [[true, 'Yes, I was there'], [false, 'No, I only collect them']], there, (v) => { there = v; draw(); }), there ? null : h('p.dim', 'Everyone will see that you were not there and that you can read the accounts once they open.'));
    draw();
    function send(e) {
      if (e) e.preventDefault();
      const others = names.value.split('\n').map((n) => n.trim()).filter(Boolean), low = (there ? [me.value.trim()] : []).concat(others).map((n) => n.toLowerCase());
      err.textContent = '';
      if (low.length < 2 || low.length > 30) { err.textContent = low.length < 2 ? 'List at least two people who were there' + (there ? ', counting you.' : '.') : 'List at most 30 people.'; names.focus(); return; }
      if (new Set(low).size < low.length) { err.textContent = 'Two people have the same name. Make them different, so each knows which one to choose.'; names.focus(); return; }
      if (others.some((n) => n.length > 60)) { err.textContent = 'Keep each name under 60 letters.'; names.focus(); return; }
      if (!AG.user) { AG.signIn('Sign in to start this. Nothing is lost.'); return; }
      act(go, err, async () => {
        await AG.call('guild_witness_start', { id_: id, title_: title.value, happened_: when.value, place_: where.value, me_: me.value, there, names: others });
        location.hash = '#witness?id=' + id;
      });
    }
    AG.fill(root, h('div.page.narrow', back('#witness', 'Witness accounts'), h('div.page-head', h('div', h('h1.title', 'Start witness accounts'), h('p.sub', 'You name the event. Each person who was there tells it alone.')), about()),
      h('form.stack', { onsubmit: send },
        h('section.card.form', pair('Name the event', title, 'Everyone sees this before they write. Say which event it was, not what was seen or what you think it was, so you do not put it in their heads.'), pair('When was it?', when), pair('Where was it?', where)),
        h('section.card.form', h('div.pair', h('span.label', 'Were you there?'), pick), pair('Your name', me), pair('Who else was there?', names, 'List everyone you hope will write. The accounts open when all of them have sealed. You can change the list until then.')),
        err, h('div.actions', go))));
  }

  // ---- opening an invitation ----
  async function invited(root, join, alive) {
    const [id, code] = join.split('.');
    const page = (...kids) => AG.fill(root, h('div.page.narrow', h('section.card.story', kids)));
    document.title = 'Witness account, Aether Guild';
    const alone = h('p', 'Please do not talk it over with the others first. Nobody can read what you write until everyone has finished, and then you all read together.');
    if (!AG.user) { page(h('h1.title', 'Tell what you remember'), h('p', 'Somebody who was at the same event as you asked for your account of it.'), alone, h('p.dim', 'You need an account on this site, so that only you can open what you write. An email address and a password are enough.'), h('div.actions', h('button.btn', { onclick: () => AG.signIn('Sign in, or create an account, to write yours.') }, 'Sign in or create an account'))); return; }
    page(h('p', 'Loading.'));
    let e;
    try { e = (await AG.call('guild_witness_peek', { event: id, code_: code || '' })).data; } catch (x) {
      console.error('Invitation:', x);
      alive(() => (x.status === 404 || x.status === 400 || x.code === 'PT404' ? page(h('b', 'This link does not work'), h('p', 'It may have been replaced by a newer one. Ask the person who sent it.')) : AG.fill(root, h('div.page.narrow', failed('the invitation', () => invited(root, join, alive))))))();
      return;
    }
    alive(() => {
      if (e.in) { location.replace('#witness?id=' + id); return; }
      const err = errorLine();
      const take = (s) => { const b = h('button.chip', { onclick: () => act(b, err, async () => { await AG.call('guild_witness_join', { event: id, code_: code, seat: s.id }); location.replace('#witness?id=' + id); }) }, s.name); return b; };
      page(h('h1.title', e.title), facts(e) ? h('p.sub', facts(e)) : null,
        e.closed ? h('p', 'This is finished, so nobody can be added.') : [
          h('p', e.run_name + ' asked for your account of this' + (e.run_there ? '.' : '. They were not there, and can read the accounts once they open.')), alone,
          e.free.length ? h('div.pair', h('span.label', 'Which one are you?'), h('div.chips', e.free.map(take))) : h('p', 'Every name on the list is taken. Ask ' + e.run_name + ' to add you.'),
          e.free.length ? h('p.dim', 'If your name is missing, ask ' + e.run_name + ' to add it.') : null, err]);
    })();
  }

  // ---- one event ----
  function event(root, id, alive) {
    const at = encodeURIComponent(id);
    let key = '', busy = false;
    async function load(quiet) {
      const page = (...kids) => AG.fill(root, h('div.page.narrow', back('#witness', 'Witness accounts'), kids));
      if (!AG.user) { page(h('div.card.empty', h('b', 'Sign in to see this'), h('button.btn', { onclick: () => AG.signIn() }, 'Sign in'))); return; }
      if (!quiet) page(h('div.card.empty', h('p', 'Loading.')));
      if (busy) return;
      busy = true;
      let e, seats;
      try { [[e], seats] = await Promise.all([own('guild_witness_list?id=eq.' + at), own('guild_witness_accounts?event_id=eq.' + at + '&order=added_at')]); } catch (x) {
        console.error('Witness:', x);
        if (!quiet) alive(() => page(failed('it', () => load())))();
        return;
      } finally { busy = false; }
      alive(() => {
        const now = JSON.stringify([e, seats]);
        if (quiet && now === key) return;
        key = now;
        if (!e) { page(h('div.card.empty', h('b', 'This is not here'), h('p', 'It may have been deleted, or your name may have been taken off. If you have a link, open it again.'))); return; }
        document.title = e.title + ', Aether Guild';
        if (e.opened_at) reading(root, e, seats, load); else waiting(page, e, seats, load);
      })();
    }
    load();
    // Somebody else may have sealed while this tab was in the background.
    const look = () => { const d = drafts[id]; if (document.visibilityState === 'visible' && AG.user && !(d && d.dirty) && !document.querySelector('dialog[open]')) load(true); };
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }

  function ask(title, text, yes, work) {
    const err = errorLine(), go = h('button.btn', { onclick: () => act(go, err, async () => { await work(); d.close(); }) }, yes);
    const d = AG.dialog(title, h('div.form', [].concat(text).map((t) => h('p', t)), err, h('div.actions', go, h('button.btn.plain', { onclick: () => d.close() }, 'Cancel'))));
  }
  const takeBack = (e, load, sealed = true) => h('button.link', { onclick: () => ask(sealed ? 'Take your account back?' : 'Leave without writing?', ['What you wrote is deleted' + (e.opened_at ? ', and the others can no longer read it here' : '') + '. You cannot undo this or write a new one, and you will not see the other accounts here.', 'The list will say that you took yours back.'], 'Delete it',
    async () => { await AG.call('guild_witness_leave', { event: e.id }); delete drafts[e.id]; AG.toast('Deleted.'); if (e.i_run && !e.opened_at && !e.called_off) load(); else location.hash = '#witness'; }) }, sealed ? 'Take my account back' : 'Leave without writing');

  function waiting(page, e, seats, load) {
    const mine = seats.find((s) => s.mine), err = errorLine();
    const head = h('section.card.story', h('h1.title', e.title), facts(e) ? h('p.sub', facts(e)) : null,
      h('p', e.called_off ? 'This was called off. The accounts will not open, and each person can still read and delete their own.' : e.sealed + ' of ' + e.people + ' sealed. All of them open when everyone on the list has sealed.'),
      e.run_there ? null : h('p.dim', e.run_name + ' was not there, and can read the accounts once they open.'));
    const people = h('section.card', h('div.card-head', h('h2', 'Who was there'), h('span.end'), e.i_run && !e.called_off ? h('button.btn.plain', { onclick: () => addOne(e, load) }, icon('add'), 'Add') : null),
      seats.map((s) => h('div.set', h('div.set-text', h('b', s.name + (s.mine ? ' (you)' : '')), h('span.dim', STATE[s.state])), e.i_run && !e.called_off && !s.mine ? manage(e, s, seats, load) : null)));
    const link = e.code ? location.origin + location.pathname + '#witness?join=' + e.id + '.' + e.code : null;
    const invite = link && seats.some((s) => s.state === 'asked') ? h('section.card.form', h('div.card-head', h('h2', 'Invite them')), h('p', 'Send everyone this same link. Each person opens it and chooses their name.'), (() => { const n = field('w-link', { readonly: true, 'aria-label': 'Invitation link', onfocus: () => n.select() }); n.value = link; return h('div.join', n, h('button.btn', { onclick: () => navigator.clipboard.writeText(link).then(() => AG.toast('Link copied.'), () => { n.focus(); AG.toast('Copy the link from the box.'); }) }, 'Copy')); })(), h('p.dim', 'Send only the link. Anything you add about what happened could change what they remember.')) : null;
    const end = e.i_run ? h('div.links', e.called_off ? (mine ? null : h('button.link', { onclick: (ev) => act(ev.currentTarget, err, async () => { await AG.call('guild_witness_leave', { event: e.id }); location.hash = '#witness'; }) }, 'Remove it from my list'))
      : h('button.link', { onclick: () => ask('Call this off?', 'The accounts will never open. Each person keeps their own and can delete it. You cannot undo this.', 'Call it off', async () => { await AG.call('guild_witness_call_off', { event: e.id }); load(); }) }, 'Call it off')) : null;
    page(head, invite, mine && mine.state === 'writing' && !e.called_off ? write(e, mine, load) : null, people,
      mine && (mine.state === 'sealed' || e.called_off) ? h('section.card.story', h('div.card-head', h('h2', 'Your account')), h('p.dim', mine.sealed_at ? 'Sealed ' + time(mine.sealed_at) + '. ' + (e.called_off ? 'Only you can read it.' : 'Only you can read it for now. Please do not talk about it with the others until everyone has finished.') : 'Not sealed. Only you can read it.'), body(mine.words, true), h('div.links', takeBack(e, load))) : null,
      err, end);
  }
  function addOne(e, load) {
    const name = field('w-add', { required: true, maxlength: 60 }), err = errorLine(), go = h('button.btn', { type: 'submit' }, 'Add');
    const d = AG.dialog('Add somebody who was there', h('form.form', { onsubmit: (ev) => { ev.preventDefault(); act(go, err, async () => { await AG.call('guild_witness_add', { event: e.id, name_: name.value }); d.close(); load(); }); } }, pair('Name', name, 'The accounts will also wait for this person.'), err, go));
    name.focus();
  }
  function manage(e, s, seats, load) {
    const left = seats.filter((x) => x !== s && x.state !== 'gone'), opens = left.length > 1 && left.every((x) => x.state === 'sealed');
    const drop = () => ask('Take ' + s.name + ' off the list?', [s.state === 'writing' ? 'Anything they have written is deleted.' : 'They will not be able to write an account.', opens ? 'Everyone else has sealed, so all the accounts open now and nobody can be added.' : 'The others no longer wait for them.'], opens ? 'Take off and open' : 'Take off', async () => { await AG.call('guild_witness_drop', { event: e.id, seat: s.id }); load(); });
    const free = () => ask('Is this not ' + s.name + '?', 'Use this if the wrong person chose the name. What they wrote is deleted, and you have not seen it. The name is free again, and you get a new link to send. The old link stops working for everyone who has not used it.', 'Free the name', async () => { await AG.call('guild_witness_free', { event: e.id, seat: s.id }); load(); });
    return h('div.links', s.state === 'writing' || s.state === 'sealed' ? h('button.link', { onclick: free, 'aria-label': 'Wrong person: ' + s.name }, 'Wrong person') : null, s.state === 'asked' || s.state === 'writing' ? h('button.link', { onclick: drop, 'aria-label': 'Take off: ' + s.name }, 'Take off') : null);
  }

  function write(e, mine, load) {
    const d = drafts[e.id] = drafts[e.id] && drafts[e.id].dirty && drafts[e.id].seat === mine.id ? drafts[e.id] : { seat: mine.id, words: Object.assign({}, mine.words), dirty: false };
    const err = errorLine(), saved = h('p.dim', { role: 'status' });
    const grow = (n) => { n.style.height = 'auto'; n.style.height = Math.min(n.scrollHeight + 2, innerHeight * 0.7) + 'px'; };
    const put = (k, v) => { if (v) d.words[k] = v; else delete d.words[k]; d.dirty = true; saved.textContent = err.textContent = ''; };
    const box = ([k, q, hint]) => { const n = field('w-' + k, { rows: k === 'story' ? 9 : 2, maxlength: MOST[k] || 3000, oninput: () => { put(k, n.value); grow(n); } }, 'textarea'); n.value = d.words[k] || ''; requestAnimationFrame(() => grow(n)); return asked(q, n, hint); };
    const choose = (label, k, options) => { const out = h('div'); const draw = () => AG.fill(out, AG.seg(label, Object.entries(options), d.words[k], (v) => { put(k, d.words[k] === v ? null : v); draw(); })); draw(); return h('div.pair', h('span.label', label), out); };
    const words = () => { const w = {}; for (const [k, v] of Object.entries(d.words)) if (v && v.trim()) w[k] = v.trim(); return w; };
    const later = h('button.btn.plain', { onclick: () => act(later, err, async () => { const sent = JSON.stringify(d.words); await AG.call('guild_witness_save', { event: e.id, words_: words(), seal: false }); if (JSON.stringify(d.words) === sent) d.dirty = false; saved.textContent = 'Saved. Only you can read it. Come back to this page to finish.'; }) }, 'Save for later');
    const seal = h('button.btn', { type: 'submit' }, 'Seal it');
    return h('form.card.form.witness', { onsubmit: (ev) => {
      ev.preventDefault();
      err.textContent = '';
      if (!(d.words.story || '').trim()) { err.textContent = 'Write what you remember first. One line is enough.'; document.getElementById('w-story').focus(); return; }
      if (!d.words.talked) { err.textContent = 'Say if you have talked it over with the others. Any answer is fine.'; return; }
      ask('Seal your account?', ['You cannot change it after this. You can only take it back.', 'Everyone who was there' + (e.run_there ? '' : ', and ' + e.run_name + ',') + ' can read it once all of you have sealed.'], 'Seal it', async () => {
        const open = (await AG.call('guild_witness_save', { event: e.id, words_: words(), seal: true })).data;
        delete drafts[e.id];
        AG.toast(open ? 'Everyone has finished. The accounts are open.' : 'Sealed.');
        load();
      });
    } }, h('div.card-head', h('h2', 'Your account')), h('p.dim', 'Write alone, from your own memory. Do not ask the others or look at photos or messages first. Only the first question needs an answer, and the last one.'),
    ASK.map(box), choose('How clear is the memory?', 'sure', SURE), choose('Have you talked it over with the others who were there?', 'talked', TALKED), err, saved, h('div.actions', seal, later), h('div.links', takeBack(e, load, false)));
  }

  // ---- reading ----
  const small = (w) => [w.sure ? h('div', h('dt', 'How clear the memory is'), h('dd', SURE[w.sure])) : null, w.talked ? h('div', h('dt', 'Talked it over before writing'), h('dd', TALKED[w.talked])) : null].filter(Boolean);
  function body(w, own) {
    const f = small(w);
    return [ASK.map(([k, q, , t]) => (w[k] ? h('section', h('h2', own ? q : t), h('p.words', w[k])) : null)), f.length ? h('dl.facts', f) : null];
  }
  let by = 'person';
  function reading(root, e, seats, load) {
    const told = seats.filter((s) => s.words && s.state === 'sealed'), gone = seats.filter((s) => s.state === 'gone'), mine = seats.find((s) => s.mine), err = errorLine();
    const out = h('div.stack'), pick = h('div');
    const who = (s) => s.name + (s.mine ? ' (you)' : '');
    const draw = () => {
      AG.fill(pick, AG.seg('How to read them', [['person', 'Person by person'], ['question', 'Side by side']], by, (v) => { by = v; draw(); }));
      AG.fill(out, by === 'person' ? told.map((s) => h('article.card.story', h('h2.title', who(s)), h('p.sub', 'Sealed ' + time(s.sealed_at)), body(s.words)))
        : ASK.filter(([k]) => told.some((s) => s.words[k])).map(([k, , , t]) => h('section.card.beside', h('h2', t), h('div.columns', told.map((s) => h('div', h('b', who(s)), h('p', s.words[k] ? { class: 'words' } : { class: 'dim' }, s.words[k] || 'Did not say'))))))
          .concat(h('section.card.beside', h('h2', 'About the memory'), h('div.columns', told.map((s) => h('div', h('b', who(s)), h('dl.facts', small(s.words))))))));
    };
    draw();
    const leave = h('button.link', { onclick: () => act(leave, err, async () => { await AG.call('guild_witness_leave', { event: e.id }); location.hash = '#witness'; }) }, 'Remove it from my list');
    AG.fill(root, h('div.page', back('#witness', 'Witness accounts'), h('section.card.story', h('h1.title', e.title), facts(e) ? h('p.sub', facts(e)) : null,
      h('p', 'Opened ' + time(e.opened_at) + '. Every account here was sealed before anyone could read another. Only the people in it can see this page.'),
      e.run_there ? null : h('p.dim', e.run_name + ' collected these and was not there.'),
      gone.length ? h('p.dim', gone.map((s) => s.name).join(', ') + ' took their account back.') : null,
      h('p.dim', 'People who saw the same thing often remember it differently, and that is not lying. What several of you wrote without having talked it over first counts for the most.'), pick), out, err,
    h('div.links', mine ? takeBack(e, load) : leave)));
  }
})();
