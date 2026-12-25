// Field reports: reading them, the Reports page, one report, and sending one.
(function () {
  'use strict';
  const { h, icon } = AG;
  const MAX = 1000;
  const NOT_YOURS = 'This report is gone, or it belongs to another account.';

  // ---- the reports, and how fresh they are ----
  // A failed read keeps the last good list and says so. It never turns into "no reports".
  const R = AG.reports = { list: null, at: 0, failed: false, busy: null };
  const watchers = new Set();
  R.on = (f) => { watchers.add(f); return () => watchers.delete(f); };
  const tell = () => watchers.forEach((f) => f());
  const num = (v) => (typeof v === 'number' && isFinite(v) ? v : null);
  // Where the moon was in its cycle, from the time alone. Good to about a degree (Meeus, Astronomical Algorithms, 48.4).
  const MOONS = ['New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent'];
  AG.moonPhase = function (ms) {
    const t = (ms / 86400000 - 10957.5) / 36525, sin = (deg) => Math.sin(deg * Math.PI / 180);
    const d = 297.85019 + 445267.1114 * t, sun = 357.52911 + 35999.05029 * t, moon = 134.9634 + 477198.86751 * t;
    const ahead = d + 6.289 * sin(moon) - 2.1 * sin(sun) + 1.274 * sin(2 * d - moon) + 0.658 * sin(2 * d) + 0.214 * sin(2 * moon) + 0.11 * sin(d);
    return MOONS[Math.round((((ahead % 360) + 360) % 360) / 45) % 8];
  };
  function read(d) {
    if (num(d.lat) == null || num(d.lng) == null || Math.abs(d.lat) > 90 || Math.abs(d.lng) > 180) return null;
    const time = Date.parse(d.created_at) || null, edited = Date.parse(d.edited_at) || null;
    return {
      id: d.id, title: String(d.title || 'Untitled report'), details: String(d.details || ''), level: AG.level(d.color), lat: d.lat, lng: d.lng,
      time, edited, user: d.user_id, status: d.status, emf: num(d.emf), temp: num(d.temp), sound: num(d.sound), moon: time && AG.moonPhase(time),
    };
  }
  R.load = function (force) {
    if (R.busy) return R.busy;
    if (!force && R.list && Date.now() - R.at < 300000) return Promise.resolve();
    R.busy = AG.read('guild_reports?select=id,user_id,title,color,lat,lng,details,emf,temp,sound,status,created_at,edited_at&order=created_at.desc&limit=' + MAX)
      .then(({ data }) => { R.list = data.map(read).filter(Boolean); R.at = Date.now(); R.failed = false; }, (e) => { console.error('Reports:', e); R.failed = true; })
      .finally(() => { R.busy = null; tell(); });
    tell();
    return R.busy;
  };
  R.state = function () {
    if (R.failed) return R.list ? "Couldn't refresh. This list is from " + AG.ago(R.at) + '.' : "Couldn't load reports.";
    if (!R.list) return 'Loading reports.';
    return (R.list.length === MAX ? 'Latest ' : '') + AG.count(R.list.length, 'report') + ', checked ' + AG.ago(R.at);
  };

  // ---- one report ----
  /** The body of a report, for the drawer on the Atlas and the window on the Reports page. [shut] closes either one. */
  AG.reportBody = function (r, actions, shut) {
    const own = AG.user && r.user === AG.user.uid;
    const fact = (k, v) => (v == null || v === '' ? null : h('div', h('dt', k), h(/\d/.test(v) ? 'dd.num' : 'dd', v)));
    return [
      h('div.level-line', AG.plate(r.level), h('b', r.level.name + ' threat')),
      r.details ? h('p.details', r.details) : h('p.dim', 'No notes were written.'),
      h('dl.facts', fact('Sent', r.time ? AG.date(r.time) : 'Date unknown'), fact('Changed', r.edited && AG.date(r.edited)), fact('Location', AG.coords(r.lat, r.lng)),
        fact('EMF', r.emf == null ? null : r.emf + ' mG'), fact('Temperature', r.temp == null ? null : r.temp + ' °C'), fact('Sound', r.sound == null ? null : r.sound + ' dB'),
        fact('Moon when sent', r.moon), fact('Review', r.status === 'pending_review' ? 'Waiting for review' : r.status)),
      h('div.actions', actions, h('a.btn.plain', { href: '#aetherpedia?q=' + encodeURIComponent(r.title) }, icon('book'), 'Look up')),
      own ? h('div.actions.own', h('a.btn.plain', { href: '#send?edit=' + encodeURIComponent(r.id) }, 'Edit'), h('button.btn.plain', { onclick: () => askDelete(r, shut) }, 'Delete')) : null,
    ];
  };
  function askDelete(r, shut) {
    const err = h('p.error', { role: 'alert' }), go = h('button.btn', { onclick: async () => {
      go.disabled = true;
      err.textContent = '';
      try {
        await AG.remove('guild_reports', r.id);
        d.close();
        shut();
        AG.toast('Report deleted.');
        R.load(true);
      } catch (x) {
        console.error('Delete:', x);
        err.textContent = x.code === 'signed-out' ? 'You were signed out. Sign in again, then delete it.' : x.code === 'not-yours' ? NOT_YOURS : "Couldn't delete the report. Try again in a minute.";
        go.disabled = false;
      }
    } }, 'Delete report');
    const d = AG.dialog('Delete this report?', h('div.form', h('p', h('b', r.title)), h('p', 'It goes away for everyone, and nobody can bring it back.'), err, h('div.actions', go, h('button.btn.plain', { onclick: () => d.close() }, 'Keep it'))));
  }

  // ---- the Reports page ----
  AG.views.reports = function (root, query) {
    let level = 0, mine = false;
    const sub = h('p.sub', { role: 'status' }), bar = h('div.filters'), out = h('div');
    AG.fill(root, h('div.page', h('div.page-head', h('div', h('h1.title', 'Reports'), sub),
      h('button.btn.plain', { onclick: () => R.load(true) }, icon('refresh'), 'Refresh'), h('a.btn', { id: 'add-report-btn', href: '#send' }, icon('add'), 'Send a report')), bar, out));
    function open(r) {
      const d = AG.dialog(r.title, AG.reportBody(r, h('a.btn', { href: '#atlas?report=' + encodeURIComponent(r.id) }, icon('map'), 'Show on the map'), () => d.close()));
      d.addEventListener('click', (e) => { if (e.target.closest('a')) d.close(); });
    }
    function draw() {
      sub.textContent = R.state();
      if (!AG.user) mine = false;
      bar.hidden = !(R.list && R.list.length);
      AG.fill(bar, AG.seg('Threat level', [[0, 'All levels']].concat(AG.LEVELS.map((l) => [l.n, l.name])), level, (v) => { level = v; draw(); }),
        AG.user ? AG.seg('Whose reports', [[false, 'Everyone'], [true, 'Mine']], mine, (v) => { mine = v; draw(); }) : null);
      const list = (R.list || []).filter((r) => (!level || r.level.n === level) && (!mine || r.user === AG.user.uid));
      if (!R.list) AG.fill(out, h('div.card.empty', R.failed ? [h('b', "Couldn't load reports"), h('p', 'Check your connection, then try again.'), h('button.btn', { onclick: () => R.load(true) }, 'Try again')] : h('p', 'Loading reports.')));
      else if (!R.list.length) AG.fill(out, h('div.card.empty', h('b', 'No reports yet'), h('p', 'Reports people send show here and on the Atlas, newest first.'), h('a.btn', { href: '#send' }, 'Send the first report')));
      else if (!list.length) AG.fill(out, h('div.card.empty', h('b', 'No reports match'), h('p', 'Choose another level' + (mine ? ', or Everyone.' : '.'))));
      else AG.fill(out, h('ul.card.rows', list.map((r) => h('li', h('button.row', { onclick: () => open(r) }, AG.plate(r.level),
        h('span.row-text', h('b', r.title), h('span.dim', r.details || 'No notes')),
        h('span.row-end', h('span', r.level.name), h('span.dim', r.time ? AG.date(r.time) : 'Date unknown')))))));
    }
    R.load();
    draw();
    const off = [R.on(draw), AG.onUser(draw)];
    return () => off.forEach((f) => f());
  };

  // ---- sending one ----
  // Kept while this tab is open, so leaving the page or signing in does not lose what was typed.
  // The id is made here, so trying again after a lost answer cannot send the same report twice.
  const blank = () => ({ id: null, title: '', level: 1, details: '', emf: '', temp: '', sound: '', at: null });
  let unsent = blank(), change = null;
  const text = (v) => (v == null ? '' : String(v));
  AG.views.send = function (root, query) {
    const id = query.get('edit');
    if (!id) return form(root, query, false);
    // Changing a report starts from what the server holds now, not from a list that may be old.
    let open = true, leave = null;
    document.title = 'Edit a report, Aether Guild';
    const card = (...body) => AG.fill(root, h('div.page.narrow', h('div.page-head', h('div', h('h1.title', 'Edit a report')), h('a.btn.plain', { href: '#reports' }, icon('back'), 'Reports')), h('div.card.empty', body)));
    async function start() {
      card(h('p', 'Loading the report.'));
      await R.load(true);
      if (!open) return;
      const r = (R.list || []).find((x) => x.id === id);
      if (R.failed) card(h('b', "Couldn't load the report"), h('p', 'Check your connection, then try again.'), h('button.btn', { onclick: start }, 'Try again'));
      else if (!r) card(h('b', 'That report is no longer here'), h('p', 'It may have been deleted.'));
      else if (!AG.user || AG.user.uid !== r.user) card(h('b', 'You can only edit your own reports'), h('p', AG.user ? 'This one was sent from another account.' : 'Sign in with the account that sent it.'), AG.user ? null : h('button.btn', { onclick: () => AG.signIn() }, 'Sign in'));
      else {
        if (!change || change.id !== id || change.edited !== r.edited) change = { id, edited: r.edited, title: r.title, level: r.level.n, details: r.details, emf: text(r.emf), temp: text(r.temp), sound: text(r.sound), at: { lat: r.lat, lng: r.lng } };
        leave = form(root, query, true);
      }
    }
    const off = AG.onUser(() => { if (!leave) start(); });
    start();
    return () => { open = false; off(); if (leave) leave(); };
  };
  /** A small map to put a pin on, by moving the map under it. Null if this browser cannot draw one. */
  AG.pinMap = function (box, at, zoom, moved) {
    try {
      const map = new maplibregl.Map({ container: box, style: AG.mapStyle(true), center: [at.lng, at.lat], zoom: Math.max(3, zoom || 3), attributionControl: false, dragRotate: false, pitchWithRotate: false });
      map.addControl(new maplibregl.AttributionControl({ compact: true }));
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
      map.touchZoomRotate.disableRotation();
      map.on('move', () => { const p = map.getCenter().wrap(); moved({ lat: +p.lat.toFixed(6), lng: +p.lng.toFixed(6) }); });
      return map;
    } catch (e) { console.error('Map:', e); return null; }
  };
  function form(root, query, editing) {
    const draft = editing ? change : unsent;
    const lat = parseFloat(query.get('lat')), lng = parseFloat(query.get('lng'));
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) draft.at = { lat, lng };
    const spot = h('div.spot-map'), where = h('span.num', { 'aria-live': 'polite' }), levels = h('div'), err = h('p.error', { role: 'alert' }), go = h('button.btn', { type: 'submit' });
    const input = (key, attrs, tag) => { const n = h((tag || 'input') + '.field', Object.assign({ id: 'report-' + key, oninput: () => { draft[key] = n.value; } }, attrs)); n.value = draft[key]; return n; };
    const pair = (key, label, n) => h('div.pair', h('label', { for: 'report-' + key }, label), n);
    const box = h('form', { id: 'report-form', onsubmit: submit },
      h('section.card', h('div.card-head', h('h2', 'Where')), h('div.spot', spot, h('span.pin')),
        h('div.spot-end', where, h('button.btn.plain', { onclick: () => AG.locate().then((p) => { if (map) map.jumpTo({ center: [p.lng, p.lat], zoom: 14 }); else { draft.at = p; place(); } }, (e) => AG.toast(e.message)) }, icon('locate'), 'Use my location')),
        h('p.dim', 'Move the map until the pin is on the spot. Reports are public, so do not mark a home.')),
      h('section.card.form', h('div.card-head', h('h2', 'What')), pair('title', 'Title', input('title', { required: true, maxlength: 120, placeholder: 'Lights over the ridge', autocomplete: 'off' })),
        h('div.pair', h('span.label', 'Threat level'), levels), pair('details', 'Notes', input('details', { rows: 5, maxlength: 5000, placeholder: 'What happened, when, and who saw it' }, 'textarea'))),
      h('section.card', h('div.card-head', h('h2', 'Readings'), AG.info('Readings', 'Readings help rule out ordinary causes, such as a power line or a loud road nearby. Leave a field empty if you did not measure it.'), h('span.dim.end', 'Optional')),
        h('div.thirds', pair('emf', 'EMF, mG', input('emf', { type: 'number', step: 'any', min: 0 })), pair('temp', 'Temperature, °C', input('temp', { type: 'number', step: 'any' })), pair('sound', 'Sound, dB', input('sound', { type: 'number', step: 'any' })))),
      err, go);
    AG.fill(root, h('div.page.narrow', h('div.page-head', h('div', h('h1.title', editing ? 'Edit a report' : 'Send a report'), h('p.sub', editing ? 'A changed report shows the date of the change and waits for review again.' : 'Shown to everyone on the Atlas and in Reports.')), h('a.btn.plain', { href: '#reports' }, icon('back'), 'Reports')), box));
    const drawLevels = () => AG.fill(levels, h('div.seg', { role: 'group', 'aria-label': 'Threat level' }, AG.LEVELS.map((l) => h('button', { 'aria-pressed': String(l.n === draft.level), onclick: () => { draft.level = l.n; drawLevels(); } }, icon('lv' + l.n, 'c' + l.n), l.name))));
    drawLevels();
    const label = () => { go.textContent = editing ? (AG.user ? 'Save changes' : 'Sign in to save') : AG.user ? 'Send report' : 'Sign in to send'; };
    label();
    let map = null, open = true;
    const place = () => { where.textContent = draft.at ? AG.coords(draft.at.lat, draft.at.lng) : 'No spot chosen yet'; };
    place();
    const c = draft.at || AG.mapCenter();
    map = AG.pinMap(spot, c, draft.at ? 13 : c.zoom, (p) => { draft.at = p; place(); });
    if (!map) AG.fill(spot, h('p.empty', "This browser couldn't draw the map. Use my location instead."));
    async function submit(e) {
      e.preventDefault();
      err.textContent = '';
      if (!draft.at) { err.textContent = 'Move the map to choose where it happened.'; return; }
      if (!draft.title.trim()) { err.textContent = 'Give the report a title.'; return; }
      if (!AG.user) { AG.signIn('Sign in to ' + (editing ? 'save' : 'send') + ' this report. What you wrote stays here.'); return; }
      const n = (v) => (v === '' || !isFinite(v) ? null : Number(v));     // an empty field is not a reading of zero
      go.disabled = true;
      go.textContent = editing ? 'Saving' : 'Sending';
      try {
        const row = {
          title: draft.title.trim(), color: AG.LEVELS[draft.level - 1].key, lat: draft.at.lat, lng: draft.at.lng, details: draft.details.trim(),
          emf: n(draft.emf), temp: n(draft.temp), sound: n(draft.sound),
        };
        let word = editing ? 'Changes saved.' : 'Report sent.';
        if (editing) { await AG.change('guild_reports', draft.id, row); change = null; } else {
          draft.id = draft.id || crypto.randomUUID();
          try { await AG.add('guild_reports', Object.assign({ id: draft.id }, row)); } catch (x) {
            if (x.code !== '23505') throw x;
            word = 'This report had already arrived on an earlier try.';
          }
          unsent = blank();
        }
        AG.toast(word);
        R.load(true);
        if (open) location.hash = '#reports';
      } catch (x) {
        console.error('Send:', x);
        err.textContent = x.code === 'signed-out' ? 'You were signed out. Sign in again, then ' + (editing ? 'save' : 'send') + '. What you wrote is still here.'
          : x.code === 'not-yours' ? NOT_YOURS
          : x.status === 429 ? 'You have sent a lot of reports this hour. Wait a while, then send this one.'
            : x.code === '23514' ? 'A reading is out of range. Check the readings, then try again.'
              : "Couldn't " + (editing ? 'save the changes' : 'send the report') + '. What you wrote is still here, so try again.';
        go.disabled = false;
        label();
      }
    }
    const off = AG.onUser(label);
    return () => { open = false; off(); if (map) map.remove(); };
  }
})();
