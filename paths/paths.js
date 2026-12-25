// Many paths. Everything on the page comes from data.json, which tools/paths/build.py writes and checks.
(function () {
  'use strict';
  const $ = (i) => document.getElementById(i), E = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt() + ';');
  const ST = { y: 'Yes', p: 'Partly, or in another form', n: 'No', d: 'Disputed' };
  const KIND = { own: 'the tradition’s own text', scholar: 'scholarship or field report', tertiary: 'encyclopedia summary' };

  // ---- contour lines round four summits ----
  const hill = $('hill');
  function draw() {
    const W = hill.clientWidth, H = hill.clientHeight, sm = W < 700, step = 8;
    if (!W) return;
    const P = (sm ? [[.22, .3, 1, 'Truth'], [.74, .24, .85, 'Inner change'], [.3, .76, .8, 'How to live'], [.8, .7, .95, 'Contact']]
      : [[.13, .5, 1, 'Truth about reality'], [.37, .35, .85, 'Inner transformation'], [.62, .6, .9, 'How to live'], [.86, .38, .95, 'Contact with something beyond']]).map((p) => [p[0] * W, p[1] * H, p[2], p[3]]);
    const R = sm ? W * .15 : W * .085;
    const f = (x, y) => P.reduce((a, p) => a + p[2] * Math.exp(-((x - p[0]) ** 2 + ((y - p[1]) * 1.3) ** 2) / (2 * R * R)), 0) + .05 * Math.sin(x / 90 + y / 70) + .03 * Math.sin(x / 47 - y / 61);
    const nx = Math.ceil(W / step) + 1, ny = Math.ceil(H / step) + 1, v = [];
    for (let j = 0; j <= ny; j++) { v[j] = []; for (let i = 0; i <= nx; i++) v[j][i] = f(i * step, j * step); }
    let out = '';
    for (let k = 1; k < 11; k++) {
      const L = k * .1, t = (m, n) => (L - m) / (n - m);
      let d = '';
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const a = v[j][i], b = v[j][i + 1], c = v[j + 1][i + 1], e = v[j + 1][i], q = [];
        if (a > L !== b > L) q.push([i + t(a, b), j]);
        if (b > L !== c > L) q.push([i + 1, j + t(b, c)]);
        if (e > L !== c > L) q.push([i + t(e, c), j + 1]);
        if (a > L !== e > L) q.push([i, j + t(a, e)]);
        for (let z = 0; z + 1 < q.length; z += 2) d += 'M' + q[z].map((n) => (n * step).toFixed(1)) + 'L' + q[z + 1].map((n) => (n * step).toFixed(1));
      }
      out += `<path d="${d}" stroke-opacity="${(.25 + k * .06).toFixed(2)}" stroke-width="${k % 5 ? 1 : 1.75}"/>`;
    }
    for (const p of P) {
      let [x, y] = p;      // walk uphill to the true top, so the mark sits inside the last line
      for (let n = 0; n < 60; n++) for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (f(x + a, y + b) > f(x, y)) { x += a; y += b; }
      out += `<path class="peak" d="M${x - 7} ${y + 5}h14l-7 -12z"/><text x="${x}" y="${y + 24}" text-anchor="middle">${p[3]}</text>`;
    }
    hill.innerHTML = out;
  }
  new ResizeObserver(draw).observe(hill);

  fetch('data.json').then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then((D) => {
    const T = Object.fromEntries(D.traditions.map((t) => [t.id, t])), Q = Object.fromEntries(D.questions.map((q) => [q.id, q])), C = {};
    D.cells.forEach((c) => { C[c.t + '|' + c.q] = c; });
    const src = (i) => `<a href="${E(D.sources[i].url)}">${E(D.sources[i].label)}</a>`;
    // A row of a data table is evidence, but it isn't a sentence anyone can read.
    const said = (x) => (/^\d+ .*( [01?]){5}$/.test(x.quote) ? 'Coded in a data table:' : `“${E(x.quote)}”`);
    const cite = (x) => (x.src ? `<p class="src">${said(x)} ${src(x.src)}</p>` : '');
    $('lead').textContent = `What ${D.traditions.length} of the world’s traditions agree on, what they don’t, and what each one calls the top of the mountain.`;

    // ---- the map ----
    $('grid').innerHTML = `<thead><tr><th scope="col">Tradition</th>${D.questions.map((q) => `<th scope="col" title="${E(q.q)}">${E(q.short)}</th>`).join('')}</tr></thead>` + D.worlds.map((w) => `<tbody><tr class="w"><th colspan="${D.questions.length + 1}" scope="rowgroup"><span>${E(w.name)}</span></th></tr>` +
      D.traditions.filter((t) => t.world === w.id).map((t) => `<tr><th scope="row">${E(t.name)}</th>${D.questions.map((q) => {
        const c = C[t.id + '|' + q.id];
        return c ? `<td><button type="button" class="${c.s}" data-k="${t.id}|${q.id}" aria-pressed="false" aria-label="${E(t.name + ', ' + q.short + ': ' + ST[c.s])}"></button></td>` : '<td class="b"></td>';
      }).join('')}</tr>`).join('') + '</tbody>').join('');
    function show(k, user) {
      const c = C[k], t = T[c.t], box = $('cell');
      document.querySelectorAll('#grid button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.k === k));
      const table = said(c)[0] !== '“';
      box.innerHTML = `<div class="st"><i class="s ${c.s}"></i>${ST[c.s]}<button id="x" type="button">Close</button></div><h3>${E(t.name)}: ${E(Q[c.q].q)}</h3><p>${E(c.note)}</p>${table ? '' : `<blockquote>${said(c)}</blockquote>`}<p class="src">${table ? 'Coded in a data table: ' : ''}${src(c.src)}, ${KIND[D.sources[c.src].kind]}.</p><p class="src">What it aims for: ${E(t.goal)}</p>`;
      box.scrollTop = 0;
      $('x').onclick = () => { box.classList.remove('open'); document.querySelector(`#grid [data-k="${k}"]`).focus(); };
      if (user) box.classList.add('open');
    }
    $('grid').onclick = (e) => { const b = e.target.closest('button'); if (b) show(b.dataset.k, true); };
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('cell').classList.contains('open')) $('x').click(); });
    show('zen|care');

    // ---- compare two ----
    const opt = D.worlds.map((w) => `<optgroup label="${E(w.name)}">${D.traditions.filter((t) => t.world === w.id).map((t) => `<option value="${t.id}">${E(t.name)}</option>`).join('')}</optgroup>`).join('');
    $('a').innerHTML = $('b').innerHTML = opt;
    let saved;
    try { saved = JSON.parse(localStorage.getItem('many-paths-pair')); } catch (e) { /* private window */ }
    $('a').value = T[saved?.a] ? saved.a : D.pair.a; $('b').value = T[saved?.b] ? saved.b : D.pair.b;
    function pair() {
      const a = $('a').value, b = $('b').value, g = [[], [], [], []];
      for (const q of D.questions) {
        const x = C[a + '|' + q.id], y = C[b + '|' + q.id];
        g[!x || !y ? 3 : x.s === y.s && x.s !== 'd' ? 0 : (x.s + y.s === 'yn' || x.s + y.s === 'ny') ? 1 : 2].push([q, x, y]);
      }
      const w = ['Agree', 'Disagree', 'Differ in part', 'Not enough yet'];
      const side = (t, c) => `<div class="who"><i class="s ${c ? c.s : 'b'}"></i><div><p><strong>${E(T[t].name)}.</strong> ${c ? E(c.note) : 'Not researched yet.'}</p>${c ? cite(c) : ''}</div></div>`;
      const f = T[a].family, h = T[b].family, met = D.contacts.filter((c) => f !== h && ((c.from.includes(f) && c.to.includes(h)) || (c.from.includes(h) && c.to.includes(f))));
      const n = g.map((x) => x.length), all = n[0] + n[1] + n[2];
      const none = f === h ? 'Two branches of one tradition.' : T[a].world === T[b].world ? 'Both belong to a region with long contact. No specific link is recorded here yet.' : 'No contact is recorded here yet. That doesn’t prove there was none.';
      $('pair').innerHTML = a === b ? '<p>Pick two different traditions.</p>' : `<p class="sum">${all ? `${n[0]} of ${all} questions get the same answer. ${n[1]} get opposite answers.` : 'No question has been researched for both yet.'}</p><p><strong>${E(T[a].name)} aims for:</strong> ${E(T[a].goal)}<br><strong>${E(T[b].name)} aims for:</strong> ${E(T[b].goal)}</p>` +
        g.map((x, i) => x.map(([q, c, d]) => `<div class="row"><div><h3>${E(q.short)}</h3><span class="v">${w[i]}</span></div>${side(a, c)}${side(b, d)}</div>`).join('')).join('') +
        `<div class="row"><div><h3>Contact</h3></div><div class="wide">${met.length ? met.map((c) => `<p><strong>${E(c.when)}.</strong> ${E(c.what)} ${src(c.src)}</p>`).join('') : `<p>${none}</p>`}</div></div>`;
      try { localStorage.setItem('many-paths-pair', JSON.stringify({ a, b })); } catch (e) { /* private window */ }
    }
    $('a').onchange = $('b').onchange = pair;
    pair();

    // ---- the rest of the page ----
    const rank = 'ypdn', G = [['strong', 'Well supported'], ['common', 'Very common, not universal'], ['contested', 'Contested'], ['no', 'Not universal']];
    $('uni').innerHTML = G.map(([k, name]) => `<h3 class="group">${name}</h3>` + D.universals.filter((u) => u.verdict === k).map((u) => `<div class="u"><div><span class="big">${E(u.big)}</span><div class="cap">${E(u.bigl)}</div></div><div><h3>${E(u.title)}</h3><p>${E(u.body)}</p><p><strong>But:</strong> ${E(u.limit)}</p>${cite(u)}</div><div class="ws"><strong>${E(Q[u.q].short)}, on this map</strong>${D.worlds.map((w) => {
      const s = D.traditions.filter((t) => t.world === w.id).map((t) => C[t.id + '|' + u.q]?.s).filter(Boolean).sort((x, y) => rank.indexOf(x) - rank.indexOf(y))[0];
      return `<div title="${s ? ST[s] : 'Not researched yet'}"><i class="s ${s || 'b'}"></i>${E(w.name)}</div>`;
    }).join('')}</div></div>`).join('')).join('');
    $('awe').innerHTML = `There is one small piece of evidence so far. In a 2020 study, people who often feel awe were also more curious, by their own account and their friends’. That is a link, not proof that one causes the other. ${src('awe')}`;
    $('view').innerHTML = D.view.map((n) => `<div><h3>${E(n.t)}</h3><p>${E(n.b)}</p>${cite(n)}</div>`).join('');
    $('four').innerHTML = D.summits.map((s) => `<div><h3>${E(s.name)}</h3><p>${E(s.up)}</p><dl><dt>How to tell up from down</dt><dd>${E(s.measure)}</dd><dt>What has been found</dt><dd>${E(s.found)}</dd><dt>Traditions that aim here</dt><dd>${E(D.traditions.filter((t) => t.kinds.includes(s.id)).map((t) => t.name).join(', '))}</dd></dl>${cite(s)}</div>`).join('');
    $('notes').innerHTML = D.notes.map((n) => `<div><h3>${E(n.t)}</h3><p>${E(n.b)}</p>${cite(n)}</div>`).join('');
    $('con').innerHTML = D.contacts.map((c) => `<div class="con"><b>${E(c.when)}</b><div><p>${E(c.what)}</p>${cite(c)}</div><p>${E(c.why)}</p></div>`).join('');
    const k = {}, ns = Object.keys(D.sources).length;
    D.cells.forEach((c) => { const x = D.sources[c.src].kind; k[x] = (k[x] || 0) + 1; });
    $('meth').innerHTML = [`A script checked every quote against the page it links to: ${D.quotesChecked} quotes from ${ns} sources. That proves the words are there. It doesn’t prove the reading of them is right.`,
      'An AI, Claude, chose the traditions, the questions and the answers, and nobody else has checked them yet. A scholar or a practitioner would change some.',
      `Of ${D.cells.length} filled squares, ${k.own || 0} rest on a tradition’s own texts, ${k.scholar || 0} on scholarship or field reports, and ${k.tertiary || 0} on encyclopedia summaries. The small-scale traditions lean most on summaries by outsiders, so they need better sources first, ideally from those communities.`,
      `${D.traditions.length * D.questions.length - D.cells.length} squares are blank. Blank means not researched. It never means no.`,
      'One row stands for many people over centuries. Splits are shown for Christianity, Islam, Buddhism and Hinduism. Others have splits that aren’t shown yet.',
      '“Eurasian web” means contact was possible across the region, not that every pair is known to have met. All the groups also share deep human ancestry, so no two are fully independent.',
      `These ${D.traditions.length} traditions are not a random sample, so don’t read percentages off the map. Use the published studies for that.`].map((x) => `<li>${E(x)}</li>`).join('');
    $('closed').innerHTML = `Some knowledge belongs to a community and isn’t meant for everyone. For those traditions this page gives only the general belief, as already published, and leaves out how ceremonies are done, their songs, objects and places. The ${src('protocols')} say communities have primary rights over culturally sensitive material about them. If something here should be corrected or taken down, <a href="https://github.com/AlexanderBallbach/AetherGuild/issues/new?title=Many%20paths%3A%20correction">open a request</a>. Requests are public, so please don’t repeat the sensitive part in it.`;
    $('corr').innerHTML = D.corrections.map((c) => `<p><strong>${E(c.t)}.</strong> ${E(c.b)} ${src(c.src)}</p>`).join('');
    $('srcs').innerHTML = Object.values(D.sources).map((s) => `<li><a href="${E(s.url)}">${E(s.label)}</a></li>`).join('');
    $('sc').textContent = `All ${ns} sources`;
    if (location.hash) document.querySelector(location.hash)?.scrollIntoView();      // the page grew after the browser looked for it
  }).catch((e) => { $('cell').textContent = 'The map did not load. Check your connection, then reload the page.'; console.error(e); });
})();
