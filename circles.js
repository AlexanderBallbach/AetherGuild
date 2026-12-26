// Circles: people who gather around the same kind of experience, or to go and look together. Their talk, stories and gatherings.
(function () {
  'use strict';
  const { h, icon } = AG;
  const { own, doing, errorLine, failed, named, talkPart, storyRow, stories, tabs, day } = AG.guild;
  const inside = (c) => c.my_role === 'member' || c.my_role === 'keeper';

  AG.views.circles = function (root, query) {
    let open = true;
    const alive = (f) => (...a) => { if (open) f(...a); };
    const draw = () => (query.get('id') ? circle(root, query.get('id'), alive) : list(root, alive));
    draw();
    const off = AG.onUser(draw);
    return () => { open = false; off(); root.replaceChildren(); };
  };

  async function list(root, alive) {
    const out = h('div.stack');
    AG.fill(root, h('div.page', h('div.page-head', h('div', h('h1.title', 'Circles'), h('p.sub', 'People who lived through something alike, or want to go and look together.')), h('button.btn', { onclick: () => named('Sign in to start a circle.', start) }, icon('add'), 'Start a circle')), tabs('Circles'), out));
    AG.fill(out, h('div.card.empty', h('p', 'Loading circles.')));
    let all, soon;
    try { [all, soon] = await Promise.all([own('guild_circle_list?order=members.desc,name&limit=300'), own('guild_gathering_list?called_off=eq.false&order=day&limit=10')]); } catch (x) { console.error('Circles:', x); alive(() => AG.fill(out, failed('the circles', () => list(root, alive))))(); return; }
    const row = (c) => h('li', h('a.story-row', { href: '#circles?id=' + c.id }, h('b', c.name), c.about ? h('span.taste', c.about) : null, h('span.dim', [c.area, AG.count(c.members, 'member'), c.my_role === 'asked' ? 'You asked to join' : c.asking ? c.asking + ' asking to join' : null].filter(Boolean).join(' · '))));
    const mine = all.filter(inside), rest = all.filter((c) => !inside(c));
    alive(() => AG.fill(out, !all.length ? h('div.card.empty', h('b', 'No circles yet'), h('p', 'A circle can be about one kind of experience, a town, or a place you want to look into together.'), h('button.btn', { onclick: () => named('Sign in to start a circle.', start) }, 'Start the first one')) : [
      mine.length ? h('section', h('h2.part-title', 'Yours'), h('ul.card.rows', mine.map(row))) : null,
      soon.length ? h('section', h('h2.part-title', 'Coming up'), h('ul.card.rows', soon.map((g) => h('li', h('a.story-row', { href: '#circles?id=' + g.circle_id }, h('b', g.title), h('span.dim', [day(g.day), g.circle, g.going + ' going'].join(' · '))))))) : null,
      rest.length ? h('section', mine.length || soon.length ? h('h2.part-title', 'All circles') : null, h('ul.card.rows', rest.map(row))) : null]))();
  }

  const field = (id, attrs, tag) => h((tag || 'input') + '.field', Object.assign({ id, autocomplete: 'off' }, attrs));
  const pair = (label, n) => h('div.pair', h('label', { for: n.id }, label), n);
  function start() {
    const id = crypto.randomUUID(), name = field('c-name', { required: true, minlength: 3, maxlength: 80 }), about = field('c-about', { rows: 4, maxlength: 2000, placeholder: 'Who it is for, and what you want to do together' }, 'textarea'), area = field('c-area', { maxlength: 100, placeholder: 'A region, or leave it empty' });
    const err = errorLine(), go = h('button.btn', { type: 'submit' }, 'Start the circle'), pick = h('div');
    let joining = 'ask';
    const draw = () => AG.fill(pick, AG.seg('Who can join', [['ask', 'People I let in'], ['open', 'Anyone']], joining, (v) => { joining = v; draw(); }));
    draw();
    const d = AG.dialog('Start a circle', h('form.form', { onsubmit: (e) => { e.preventDefault(); doing(go, err, async () => {
      await AG.call('guild_circle_start', { id_: id, name_: name.value, about_: about.value, area_: area.value, joining_: joining });
      d.close();
      location.hash = '#circles?id=' + id;
    }); } }, pair('Name', name), pair('What it is about', about), pair('Where', area), h('div.pair', h('span.label', 'Who can join'), pick), h('p.dim', 'Everyone sees the name, this text and how many are in it. Only members see who they are and what is said.'), err, go));
    name.focus();
  }

  async function circle(root, id, alive) {
    const page = (...kids) => AG.fill(root, h('div.page.narrow', h('div', h('a.btn.plain', { href: '#circles' }, icon('back'), 'Circles')), kids));
    page(h('div.card.empty', h('p', 'Loading the circle.')));
    const again = () => circle(root, id, alive), at = encodeURIComponent(id);
    let c, plans, told, people = [];
    try {
      c = (await own('guild_circle_list?id=eq.' + at))[0];
      if (c) [plans, told, people] = await Promise.all([own('guild_gathering_list?circle_id=eq.' + at + '&order=day'), stories('&circle_id=eq.' + at + '&limit=100'), inside(c) ? own('guild_circle_people?circle_id=eq.' + at + '&order=name&limit=1000') : []]);
    } catch (x) { console.error('Circle:', x); alive(() => page(failed('the circle', again)))(); return; }
    alive(() => {
      if (!c) { page(h('div.card.empty', h('b', 'This circle is not here'), h('p', 'It may have closed.'))); return; }
      document.title = c.name + ', Aether Guild';
      const err = errorLine(), keeper = c.my_role === 'keeper', member = inside(c);
      const act = (text, fn, args, plain) => { const b = h('button.btn' + (plain ? '.plain' : ''), { onclick: () => doing(b, err, async () => { await AG.call(fn, args); again(); }) }, text); return b; };
      const join = h('button.btn', { onclick: () => named('Sign in to join.', () => doing(join, err, async () => { await AG.call('guild_circle_join', { circle: id }); again(); })) }, c.joining === 'open' ? 'Join' : 'Ask to join');
      const leaveIt = () => { const e2 = errorLine(), yes = h('button.btn', { onclick: () => doing(yes, e2, async () => { await AG.call('guild_circle_leave', { circle: id }); d.close(); again(); }) }, 'Leave'); const d = AG.dialog('Leave ' + c.name + '?', h('div.form', h('p', c.members === 1 ? 'You are the only member, so the circle closes and its talk is deleted.' : 'Your experiences stay on your account but leave the circle’s page.'), e2, h('div.actions', yes, h('button.btn.plain', { onclick: () => d.close() }, 'Stay')))); };
      const asking = people.filter((p) => p.role === 'asked'), ins = people.filter((p) => p.role === 'member' || p.role === 'keeper');
      page(h('section.card.story', h('h1.title', c.name), h('p.sub', [c.area, AG.count(c.members, 'member'), c.joining === 'ask' ? 'people are let in' : 'open to anyone'].filter(Boolean).join(' · ')), c.about ? h('p.words', c.about) : null, err,
        c.my_role === 'removed' ? h('p.dim', 'A keeper removed this account from the circle.') : c.my_role === 'asked' ? h('div.actions', h('p.dim', 'You asked to join. A keeper will let you in.'), h('button.btn.plain', { onclick: leaveAsk }, 'Take it back')) : h('div.actions', member ? h('button.btn.plain', { onclick: leaveIt }, 'Leave') : join),
        h('div.links', h('button.link', { onclick: () => AG.guild.report('circle', id) }, 'Report'))),
      asking.length ? h('section.card', h('div.card-head', h('h2', 'Asking to join')), asking.map((p) => h('div.set', h('div.set-text', h('b', p.name)), act('Let in', 'guild_circle_set', { circle: id, name_: p.name, role_: 'member' }), act('Refuse', 'guild_circle_set', { circle: id, name_: p.name, role_: 'removed' }, true)))) : null,
      plans.length || member ? h('section.card', h('div.card-head', h('h2', 'Gatherings'), h('span.end'), member ? h('button.btn.plain', { onclick: () => plan(id, again) }, icon('add'), 'Plan one') : null), plans.length ? plans.map((g) => gathering(g, member, again)) : h('p.dim', 'Nothing planned.')) : null,
      told.length ? h('section.card', h('div.card-head', h('h2', 'Experiences in this circle')), h('ul.rows', told.map(storyRow))) : null,
      member ? talkPart({ circle: id, keeper }) : null,
      member ? h('section.card', h('div.card-head', h('h2', 'Members')), ins.map((p) => h('div.set', h('div.set-text', h('b', p.name + (p.me ? ' (you)' : '')), p.role === 'keeper' ? h('span.dim', 'Keeper') : null), keeper && !p.me && p.role === 'member' ? [act('Make keeper', 'guild_circle_set', { circle: id, name_: p.name, role_: 'keeper' }, true), act('Remove', 'guild_circle_set', { circle: id, name_: p.name, role_: 'removed' }, true)] : null))) : null);
      function leaveAsk(e) { doing(e.currentTarget, err, async () => { await AG.call('guild_circle_leave', { circle: id }); again(); }); }
    })();
  }

  function gathering(g, member, again) {
    const err = errorLine(), when = g.starts_at ? new Date(g.starts_at).toLocaleString('en-US', { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : day(g.day);
    const act = (text, fn, args, plain) => { const b = h('button.btn' + (plain ? '.plain' : ''), { onclick: () => doing(b, err, async () => { await AG.call(fn, args); again(); }) }, text); return b; };
    return h('article.say', h('p.who', h('b', g.title), h('span.dim', g.called_off ? 'Called off' : g.going + ' going')), h('p', when), g.place ? h('p', g.place) : null, g.details ? h('p.words', g.details) : null,
      member ? null : h('p.dim', 'Members see the time and the place.'), err,
      member && !g.called_off ? h('div.actions', act(g.i_go ? "I can't come" : "I'm coming", 'guild_go', { gathering: g.id, on_: !g.i_go }, g.i_go), g.i_run ? act('Call it off', 'guild_call_off', { gathering: g.id }, true) : null) : null);
  }
  function plan(circle_, again) {
    const id = crypto.randomUUID(), title = field('g-title', { required: true, minlength: 3, maxlength: 120 }), when = field('g-when', { type: 'datetime-local', required: true }), place = field('g-place', { maxlength: 300 }), details = field('g-details', { rows: 3, maxlength: 3000 }, 'textarea');
    const err = errorLine(), go = h('button.btn', { type: 'submit' }, 'Plan it');
    const d = AG.dialog('Plan a gathering', h('form.form', { onsubmit: (e) => {
      e.preventDefault();
      const t = new Date(when.value);
      if (!(t > new Date())) { err.textContent = 'Choose a time that is still to come.'; return; }
      doing(go, err, async () => { await AG.call('guild_gather', { id_: id, circle: circle_, title_: title.value, starts: t.toISOString(), place_: place.value, details_: details.value }); d.close(); again(); });
    } }, pair('What', title), pair('When', when), pair('Where', place), pair('What to know', details),
      h('p.dim', 'Everyone sees the title and the day. Only members see the time, the place and this text. For a first meeting, choose somewhere public, tell a friend where you are going, and ask before entering private or sacred land.'), err, go));
    title.focus();
  }
})();
