// The frame: which page is open, the side bar, the search window and settings.
(function () {
  'use strict';
  const { h, icon, s: S } = AG;
  const $ = (q) => document.querySelector(q);
  const PAGES = [['atlas', 'Atlas', 'map'], ['experiences', 'Experiences', 'candle'], ['reports', 'Reports', 'reports'], ['aetherpedia', 'Aetherpedia', 'book']];
  const TITLES = { atlas: 'Atlas', reports: 'Reports', aetherpedia: 'Aetherpedia', send: 'Send a report', experiences: 'Experiences', write: 'Write', circles: 'Circles', witness: 'Witness accounts' };
  window.app = { map: null };
  let view = null, leave = null;

  function route() {
    const [name, qs] = location.hash.slice(1).split('?');
    if (name === 'main') { history.replaceState(null, '', '#' + (view || 'atlas')); $('#main').focus(); return; }     // the skip link, not a page
    const next = Object.hasOwn(TITLES, name) ? name : 'atlas';
    if (leave) leave();
    if (view && view !== next) $('#v-' + view).hidden = true;
    view = next;
    const n = $('#v-' + view);
    n.hidden = false;
    n.scrollTop = 0;
    document.title = TITLES[view] + ', Aether Guild';
    frame();
    leave = AG.views[view](n, new URLSearchParams(qs || ''), () => view) || null;
  }

  function frame() {
    const at = { send: 'reports', write: 'experiences', circles: 'experiences', witness: 'experiences' }[view] || view;
    const link = ([v, t, i], tab) => h('a', { href: '#' + v, 'aria-current': v === at ? 'page' : null }, tab ? h('span.tab-icon', icon(i)) : icon(i), t);
    AG.fill($('[data-nav]'), PAGES.map((p) => link(p)));
    AG.fill($('[data-tabs]'), PAGES.map((p) => link(p, true)));
    AG.fill($('[data-places]'), S.places.length ? S.places.map((p) => h('button', { onclick: () => goTo(p) }, icon('place'), h('span.clip', p.name))) : h('p.dim', 'Press any spot on the Atlas to save it here.'));
    AG.fill($('[data-foot]'), S.places.length ? h('button', { onclick: () => AG.settings('places') }, icon('place'), 'Edit places') : null,
      h('button', { onclick: () => (AG.user ? AG.settings('account') : AG.signIn()) }, icon('person'), h('span.clip', AG.user ? AG.user.email : 'Sign in')),
      h('button', { onclick: () => AG.settings('display') }, icon('settings'), 'Settings'));
  }
  function goTo(p, zoom) {
    if (view !== 'atlas') location.hash = '#atlas';
    AG.lookAt(p, zoom || 12);
  }
  const same = (a, b) => a.lat === b.lat && a.lng === b.lng;
  AG.keepPlace = function (p) {
    AG.save({ places: S.places.filter((x) => !same(x, p)).concat(p) });
    AG.toast(p.name + ' saved.');
  };
  function dropPlace(p) {
    const before = S.places;
    AG.save({ places: before.filter((x) => !same(x, p)) });
    AG.toast(p.name + ' removed. ', h('button.link', { onclick: () => AG.save({ places: before }) }, 'Undo'));
  }

  // ---- find a place or an article ----
  function coordsIn(q) {
    const m = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[, ]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(q);
    return m && Math.abs(m[1]) <= 90 && Math.abs(m[2]) <= 180 ? { lat: +m[1], lng: +m[2] } : null;
  }
  const towns = async (q) => ((await AG.json('https://geocoding-api.open-meteo.com/v1/search?count=6&language=en&format=json&name=' + encodeURIComponent(q))).results || [])
    .map((r) => ({ name: r.name, sub: [r.admin1, r.country].filter(Boolean).join(', '), lat: r.latitude, lng: r.longitude }));
  // Nominatim forbids asking on every key, so this one runs only when pressed.
  const landmarks = async (q) => (await AG.json('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=8&q=' + encodeURIComponent(q)))
    .map((r) => ({ name: r.name || r.display_name.split(',')[0], sub: r.display_name, lat: +r.lat, lng: +r.lon }));

  function find() {
    if ($('dialog.find-box')) return;
    let seq = 0, timer, at = 0, rows = [];
    const out = h('div.found'), say = h('p.dim', { role: 'status' });
    const row = (ic, name, sub, act) => h('button', { onclick: act }, icon(ic), h('span', name, sub ? h('span.dim', sub) : null));
    const place = (p) => row('place', p.name, p.sub, () => { d.close(); goTo(p); });
    function show(list) { rows = list; at = 0; AG.fill(out, list, say); mark(); }
    function mark() { rows.forEach((r, i) => r.classList.toggle('on', i === at)); if (rows[at]) rows[at].scrollIntoView({ block: 'nearest' }); }
    function start() {
      say.textContent = '';
      show([row('locate', 'Go to my location', null, () => { say.textContent = 'Finding your location.'; AG.locate().then((p) => { if (d.open) { d.close(); goTo(p); } }, (e) => { say.textContent = e.message; }); })].concat(S.places.map((p) => place({ name: p.name, sub: 'Saved place', lat: p.lat, lng: p.lng }))));
    }
    async function search(q, mine) {
      const c = coordsIn(q);
      if (c) { say.textContent = ''; show([place({ name: AG.coords(c.lat, c.lng), sub: 'Go to these coordinates', lat: c.lat, lng: c.lng })]); return; }
      const [t, a] = await Promise.allSettled([towns(q), AG.findArticles(q)]);
      if (mine !== seq) return;
      say.textContent = t.status === 'rejected' ? "Couldn't search for towns. Check your connection." : '';
      show([].concat(S.places.filter((p) => p.name.toLowerCase().includes(q.toLowerCase())).map((p) => place({ name: p.name, sub: 'Saved place', lat: p.lat, lng: p.lng })), (t.value || []).map(place),
        (a.value || []).slice(0, 4).map((x) => row('book', x, 'Article', () => { d.close(); location.hash = '#aetherpedia?article=' + encodeURIComponent(x); })),
        row('search', 'Search addresses and landmarks', q, () => far(q)), row('book', 'Search Aetherpedia', q, () => { d.close(); location.hash = '#aetherpedia?q=' + encodeURIComponent(q); })));
    }
    async function far(q) {
      const mine = ++seq;
      say.textContent = 'Searching.';
      try {
        const list = await landmarks(q);
        if (mine !== seq) return;
        say.textContent = list.length ? 'From OpenStreetMap.' : 'Nothing by that name. Try the nearest town.';
        show(list.map(place));
      } catch (e) { if (mine === seq) say.textContent = "Couldn't search just now. Check your connection and try again."; }
    }
    const input = h('input', { id: 'location-search-input', type: 'search', placeholder: 'Town, landmark, coordinates or article', 'aria-label': 'Find a place or article', autocomplete: 'off', spellcheck: 'false',
      oninput: () => {
        clearTimeout(timer);
        const q = input.value.trim(), mine = ++seq;
        if (q.length < 2) return start();
        show([]);     // so Enter cannot open something from the last search
        say.textContent = 'Searching.';
        timer = setTimeout(search, 250, q, mine);
      },
      onkeydown: (e) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); at = Math.max(0, Math.min(rows.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1))); mark(); }
        else if (e.key === 'Enter' && rows[at]) { e.preventDefault(); rows[at].click(); }
      } });
    const d = h('dialog.find-box', { 'aria-label': 'Find a place or article' }, h('div.find-line', icon('search'), input, h('button.icon-btn', { 'aria-label': 'Close', onclick: () => d.close() }, icon('close'))), out);
    d.addEventListener('close', () => { seq++; clearTimeout(timer); });
    start();
    AG.openDialog(d);
    input.focus();
  }

  // ---- settings ----
  const PARTS = [['account', 'Account', 'person'], ['places', 'Places', 'place'], ['display', 'Display', 'display'], ['about', 'About', 'info']];
  let box = null, part = 'display';
  AG.settings = function (which) {
    if (which) part = which;
    if (box) { box.draw(); return; }
    const nav = h('nav.set-nav', { 'aria-label': 'Settings' }), body = h('div.dialog-body'), title = h('h2');
    const d = h('dialog.settings', { 'aria-label': 'Settings' }, nav, h('div.set-page', h('div.dialog-head', title, h('button.icon-btn', { 'aria-label': 'Close', onclick: () => d.close() }, icon('close'))), body));
    d.draw = () => {
      AG.fill(nav, PARTS.map(([k, t, i]) => h('button', { 'aria-current': k === part ? 'true' : null, onclick: () => { part = k; d.draw(); } }, icon(i), t)));
      title.textContent = PARTS.find((p) => p[0] === part)[1];
      AG.fill(body, parts[part]());
    };
    d.addEventListener('close', () => { box = null; });
    box = d;
    d.draw();
    AG.openDialog(d);
  };
  const row = (name, sub, control) => h('div.set', h('div.set-text', h('b', name), sub ? h('span.dim', sub) : null), control);
  const parts = {
    account: () => AG.accountPart(),
    places: () => (S.places.length ? S.places.map((p) => row(p.name, AG.coords(p.lat, p.lng), h('button.icon-btn', { 'aria-label': 'Remove ' + p.name, onclick: () => dropPlace(p) }, icon('close')))) : h('p.dim', 'No saved places yet. Press any spot on the Atlas, then name it.')),
    display: () => [
      row('Theme', 'Night is red on black, for eyes used to the dark', AG.seg('Theme', [['system', 'System'], ['light', 'Light'], ['dark', 'Dark'], ['night', 'Night']], S.theme, (v) => AG.save({ theme: v }))),
      row('Map scale', null, AG.seg('Map scale', [['imperial', 'Miles'], ['metric', 'Kilometers']], S.scale, (v) => AG.save({ scale: v })))],
    about: () => h('div.prose', h('p', 'The Aether Guild keeps a public map of unexplained events, a place to write down and share what you lived through, and the background reading to weigh them.'),
      h('h3', 'What is public'), h('p', 'A report you send is public: its title, notes, readings, spot and date. It also carries your account number. You can change or delete your own reports.'),
      h('p', 'An experience is different: it stays on your account, and only the parts you choose are public, without your name or account number unless you sign it. Comments and circles show the name you chose. The same account works on the other Guild sites. Settings and saved places stay in this browser.'),
      h('h3', 'Where the data comes from'), h('p', 'Map: OpenFreeMap, OpenMapTiles and OpenStreetMap. Satellite: Esri. Town search: Open-Meteo and GeoNames. Landmarks, power lines and masts: OpenStreetMap. Articles: Wikipedia. Your browser asks these services directly, so they see those requests.')),
  };

  // ---- start ----
  function bar() {
    AG.save({ bar: !S.bar });
    const b = [...document.querySelectorAll('[data-bar]')].find((x) => x.tagName === 'BUTTON' && x.getClientRects().length);
    if (b) b.focus();
  }
  document.querySelectorAll('button[data-bar]').forEach((b) => b.addEventListener('click', bar));
  document.querySelectorAll('[data-find]').forEach((b) => b.addEventListener('click', find));
  $('[data-settings]').addEventListener('click', () => AG.settings());
  document.addEventListener('keydown', (e) => {
    if (e.target.closest('input,textarea,select,dialog') || e.altKey) return;
    if (e.key === '/' || ((e.metaKey || e.ctrlKey) && e.key === 'k')) { e.preventDefault(); find(); return; }
    if (e.metaKey || e.ctrlKey) return;
    if (e.key.toLowerCase() === 'b' && innerWidth > 800) bar();
    else if (/^[1-4]$/.test(e.key)) location.hash = '#' + PAGES[e.key - 1][0];
  });
  window.addEventListener('hashchange', route);
  const redraw = () => { frame(); if (box) box.draw(); };
  AG.onChange(redraw);
  AG.onUser(redraw);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && (view === 'atlas' || view === 'reports')) AG.reports.load(); });
  route();
})();
