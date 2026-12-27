// Known cases: a catalog of strange events from published sources, as a layer on the Atlas.
// The catalog itself is cases/cases.json, written by tools/cases/build.py. Without that file the layer does not appear.
(function () {
  'use strict';
  const { h, icon } = AG;
  // What the checks came to. Each has a shape and a word as well as a color; app icons cs-1 to cs-5 are the same shapes.
  const FOUND = [
    { n: 1, name: 'Unexplained', means: 'Looked into with decent records, and no explanation fits well.', of: { unresolved: 'Unexplained' } },
    { n: 2, name: 'Disputed', means: 'People who studied it disagree.', of: { contested: 'Disputed' } },
    { n: 3, name: 'Unclear', means: 'Too little was recorded to tell.', of: { insufficient_data: 'Too little recorded to tell' } },
    { n: 4, name: 'Folklore', means: 'A story people tell, not one event that can be checked.', of: { folklore: 'Folklore' } },
    { n: 5, name: 'Explained', means: 'An ordinary cause fits, or somebody owned up.', of: { explained: 'Explained', probably_explained: 'Probably explained', hoax_confirmed: 'Hoax, confirmed' } },
  ];
  const KINDS = [
    ['ghosts', 'Ghosts and hauntings', 'ghost_apparition haunting poltergeist possession crisis_vision'],
    ['sky', 'Lights and UFOs', 'ufo_uap abduction light_phenomenon'],
    ['creatures', 'Creatures', 'creature little_people'],
    ['faith', 'Religious events', 'religious_vision miracle_healing religious_object'],
    ['mind', 'Mind and body', 'near_death reincarnation mediumship psi_claim premonition bodily_marvel'],
    ['nature', 'Sounds and nature', 'sound_phenomenon sky_fall natural_oddity'],
    ['other', 'Crowds, objects and other', 'mass_event disappearance time_or_place_oddity artifact other'],
  ];
  const EVIDENCE = ['Legend only', 'One or late testimony', 'Several testimonies, written down fairly soon', 'Independent records from the time', 'Instrument, medical or official records, and witnesses', 'Measured to a scientific standard'];
  const kindOf = {};
  KINDS.forEach(([k, , all]) => all.split(' ').forEach((c) => { kindOf[c] = k; }));

  const C = AG.cases = { list: null, start: null, built: null, failed: false, none: false, busy: null, found: new Set(), kind: '', words: '', FOUND };
  const watchers = [];
  C.on = (f) => watchers.push(f);
  const tell = () => watchers.forEach((f) => f());

  function read(d) {
    const found = FOUND.find((f) => Object.hasOwn(f.of, d.status));
    if (!d.id || !d.title || !found) return null;
    const pin = isFinite(d.lat) && isFinite(d.lng) && d.lat != null && d.lng != null;
    return Object.assign({}, d, {
      found, verdict: found.of[d.status], kind: kindOf[d.category] || 'other', lat: pin ? d.lat : null, lng: pin ? d.lng : null, km: d.km || 0,
      hay: [d.title, d.place, d.reported, d.documented, d.explained].join(' ').toLowerCase(),
    });
  }
  C.load = function (force) {
    if (C.busy) return C.busy;
    if (C.list || (C.none && !force) || (C.failed && !force)) return Promise.resolve();
    C.failed = false;
    C.busy = fetch('cases/cases.json', { signal: AbortSignal.timeout(25000) }).then(async (r) => {
      if (r.status === 404) { C.none = true; return; }      // nothing has been published yet, which is not a fault
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const d = await r.json();
      C.list = d.cases.map(read).filter(Boolean);
      C.start = d.start || null;
      C.built = d.built;
    }).catch((e) => { console.error('Cases:', e); C.failed = true; }).finally(() => { C.busy = null; tell(); });
    return C.busy;
  };
  /** The cases that pass the filters. */
  C.shown = function () {
    const words = C.words.toLowerCase().split(/\s+/).filter(Boolean);
    return (C.list || []).filter((c) => (!C.found.size || C.found.has(c.found.n)) && (!C.kind || c.kind === C.kind) && words.every((w) => c.hay.includes(w)));
  };

  const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
  const day = (t) => { const m = /^(\d{4})-(\d\d)(?:-(\d\d))?$/.exec(t); return m ? MONTHS[m[2] - 1] + ' ' + (m[3] ? +m[3] + ', ' : '') + m[1] : String(t); };
  const when = (c) => (!c.from ? 'Date unknown' : day(c.from) + (c.to && c.to !== c.from ? ' to ' + day(c.to) : ''));
  const far = (km) => (AG.s.scale === 'imperial' ? Math.max(1, Math.round(km / 1.609)) + ' mi' : km + ' km');
  const plate = (c) => h('span.plate.cs' + c.found.n, icon('cs-' + c.found.n));
  const row = (c, open) => h('button.row', { onclick: () => open(c) }, plate(c), h('span.row-text', h('b', c.title), h('span.dim', c.verdict + ', ' + when(c))));
  C.rows = (list, open) => h('div.rows.case-rows', list.map((c) => row(c, open)));

  /** One case. What people said, what records show and what may explain it stay three separate parts. */
  C.body = function (c, back) {
    const fact = (k, v) => h('div', h('dt', k), h('dd', v));
    const part = (title, text) => [h('h3', title), h('p', text)];
    const links = c.sources || [];
    const cite = (s) => (/^https?:\/\//.test(s.url) ? h('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer' }, s.title || s.url) : s.title);
    return h('div.case', back ? h('button.btn.plain', { onclick: back }, icon('back'), 'All cases') : null,
      h('div.level-line', plate(c), h('b', c.verdict), AG.info(c.verdict, c.found.means, 'This is what our reading of the sources came to. It can change when better records turn up.')),
      c.checked < 2 ? h('p.dim', 'Not double-checked yet, so a detail may be wrong.') : null,
      part('What people reported', c.reported), part('What records show', c.documented), part('What may explain it', c.explained),
      h('dl.facts', fact('When', when(c)), fact('Where', c.place), fact('On the map', c.lat == null ? 'No pin: no single spot, or one we keep off the map' : c.km ? 'Only to within about ' + far(c.km) : 'At this public place'),
        fact('Witnesses', c.who), fact('Evidence', c.evidence + ' of 5: ' + EVIDENCE[c.evidence].toLowerCase()), fact('Sources', ['Seen only in search results', 'Read once', 'Read and checked again'][c.checked])),
      h('h3', AG.count(links.length, 'source')), h('ul.case-links', links.map((s) => h('li', cite(s), s.type ? h('span.dim', ' ' + s.type) : null))));
  };

  /** Filters and the list. [on]: open(case), changed(), inView(case), away() says if the start is out of sight, go(). Returns { node, draw }. */
  C.browser = function (on) {
    const out = h('div'), found = h('div.choices.case-found'), start = h('div.actions');
    const words = h('input.field', { type: 'search', id: 'case-words', placeholder: 'Search the cases', 'aria-label': 'Search the cases', autocomplete: 'off' });
    words.value = C.words;
    words.addEventListener('input', () => { C.words = words.value; change(); });
    const kind = h('select.field', { id: 'case-kind', 'aria-label': 'Kind of case', onchange: (e) => { C.kind = e.target.value; change(); } }, h('option', { value: '' }, 'All kinds'), KINDS.map(([k, name]) => h('option', { value: k, selected: C.kind === k }, name)));
    const change = () => { draw(); on.changed(); };
    for (const f of FOUND) {
      const n = C.list.filter((c) => c.found === f).length;
      found.append(h('label.choice', h('input', { type: 'checkbox', name: 'found', value: f.n, checked: C.found.has(f.n), onchange: (e) => { if (e.target.checked) C.found.add(f.n); else C.found.delete(f.n); change(); } }), icon('cs-' + f.n, 'cs' + f.n), f.name, h('b.num', String(n))));
    }
    function draw() {
      const all = C.shown(), here = all.filter((c) => c.lat != null && on.inView(c)), loose = all.filter((c) => c.lat == null), away = all.length - here.length - loose.length;
      AG.fill(start, C.start && on.away() ? h('button.btn', { onclick: on.go }, icon('place'), 'Go to ' + C.start.name) : null);
      const some = (list) => [C.rows(list.slice(0, 150), on.open), list.length > 150 ? h('p.dim', 'And ' + (list.length - 150) + ' more. Zoom in or search to see them.') : null];
      AG.fill(out, all.length ? null : h('p.empty', 'No case matches. Clear a filter or change the words.'),
        all.length ? [h('h3', 'In this view, ' + here.length), here.length ? some(here) : h('p.dim', 'None here.')] : null, away ? h('p.dim', AG.count(away, 'more case') + ' outside this view.') : null,
        loose.length ? [h('h3', 'Not on the map, ' + loose.length), some(loose)] : null);
    }
    draw();
    return { draw, node: h('div.cases', h('p.dim', 'Published accounts, sorted by what their sources support. A pin means somebody reported something, not that it was real. AI gathered and checked these. No expert has reviewed them, so a detail may be wrong.'), words, kind,
      h('h3', 'What the checks came to', AG.info('What the checks came to', ...FOUND.map((f) => f.name + ': ' + f.means))), found, start, out) };
  };
})();
