// Aetherpedia: the archive's articles, finding them, and bringing one in from Wikipedia.
(function () {
  'use strict';
  const { h, icon } = AG;
  const WIKI = 'https://en.wikipedia.org/';
  const wikiUrl = (title) => WIKI + 'wiki/' + encodeURIComponent(title.replace(/ /g, '_'));
  const idOf = (title) => title.trim().replace(/[ /]/g, '_');
  const link = (title) => '#aetherpedia?article=' + encodeURIComponent(title);

  // ---- cleaning ----
  // Any signed-in account can add an article, so its HTML is not trusted. It is rebuilt from this list of elements and
  // attributes, both when it is brought in and every time it is shown.
  const KEEP = new Set('A ABBR B BLOCKQUOTE BR CAPTION CITE CODE DD DFN DIV DL DT EM FIGCAPTION FIGURE H2 H3 H4 H5 H6 HR I IMG LI OL P PRE Q S SMALL SPAN STRONG SUB SUP TABLE TBODY TD TFOOT TH THEAD TR U UL'.split(' '));
  const DROP = new Set('SCRIPT STYLE LINK META TEMPLATE NOSCRIPT IFRAME OBJECT EMBED FORM INPUT BUTTON SELECT TEXTAREA SVG MATH AUDIO VIDEO TITLE BASE'.split(' '));
  const JUNK = '.mw-editsection,.noprint,.navbox,.navbox-styles,.vertical-navbox,.sidebar,.metadata,.ambox,.mw-empty-elt,.shortdescription,.hatnote,.Template-Fact,.mw-kartographer-container,.toc,.geo-nondefault,.geo-multi-punct';
  AG.cleanHtml = function (html) {
    const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
    doc.querySelectorAll(JUNK).forEach((n) => n.remove());
    function copy(from, to) {
      for (const n of from.childNodes) {
        if (n.nodeType === 3) { to.append(n.data); continue; }
        const tag = n.nodeType === 1 ? n.tagName.toUpperCase() : '';
        if (!tag || DROP.has(tag)) continue;
        if (!KEEP.has(tag)) { copy(n, to); continue; }
        const c = document.createElement(tag);
        if (tag === 'A') {
          const u = address(n.getAttribute('href'));
          if (u) { c.href = u; c.target = '_blank'; c.rel = 'noopener noreferrer'; }
        } else if (tag === 'IMG') {
          const u = address(n.getAttribute('src'));
          if (!u || !/^(upload|thumb)\.wikimedia\.org$/.test(new URL(u).hostname)) continue;
          c.src = u; c.alt = n.getAttribute('alt') || ''; c.loading = 'lazy';
          size(n, c, 'width'); size(n, c, 'height');
        } else if (tag === 'TD' || tag === 'TH') { size(n, c, 'colspan'); size(n, c, 'rowspan'); }
        if (n.classList.contains('infobox')) c.className = 'infobox';
        copy(n, c);
        to.append(c);
      }
    }
    const size = (n, c, k) => { const v = parseInt(n.getAttribute(k), 10); if (v > 0 && v < 3000) c.setAttribute(k, v); };
    const address = (v) => { try { const u = new URL(v, WIKI); return v && v[0] !== '#' && /^https?:$/.test(u.protocol) ? u.href : null; } catch (e) { return null; } };
    const out = document.createElement('div');
    copy(doc.body, out);
    return out;
  };

  // ---- the archive ----
  // Reads the titles once per visit; an article's text only when it is opened.
  let index = null;
  function titles(again) {
    if (!index || again) {
      index = AG.read('guild_articles?select=title').then(({ data }) => data.map((d) => String(d.title)).sort((a, b) => a.localeCompare(b)));
      index.catch(() => { index = null; });
    }
    return index;
  }
  const archive = async (q) => (await titles()).filter((t) => t.toLowerCase().includes(q.toLowerCase()));
  AG.findArticles = archive;
  const wikipedia = async (q) => (await AG.json(WIKI + 'w/api.php?action=opensearch&limit=8&namespace=0&format=json&origin=*&search=' + encodeURIComponent(q)))[1];

  async function bringIn(title) {
    const got = await AG.json(WIKI + 'w/api.php?action=parse&prop=text&redirects=1&formatversion=2&format=json&origin=*&page=' + encodeURIComponent(title));
    if (got.error) throw Object.assign(new Error(got.error.info), { say: got.error.code === 'missingtitle' ? 'Wikipedia has no article with this name.' : null });
    const a = { title: got.parse.title, html: AG.cleanHtml(got.parse.text).innerHTML, source_title: got.parse.title };
    if (new Blob([a.html]).size > 1000000) throw Object.assign(new Error('too long'), { say: 'This article is too long for the archive. Read it on Wikipedia instead.' });
    // Already there means somebody was quicker, which is just as good.
    try { await AG.add('guild_articles', a); } catch (e) {
      if (e.code !== '23505') throw Object.assign(e, { say: e.code === 'signed-out' ? 'You were signed out. Sign in again, then bring it in.' : e.status === 429 ? 'You have brought in a lot of articles this hour. Wait a while, then try again.' : null });
    }
    index = null;
    return a.title;
  }

  // ---- pages ----
  AG.views.aetherpedia = (root, query) => (query.get('article') ? article(root, query.get('article')) : home(root, query.get('q') || ''));

  function home(root, first) {
    let seq = 0, timer;
    const out = h('div.stack'), input = h('input.field', { id: 'wiki-search-input', type: 'search', placeholder: 'Search articles', 'aria-label': 'Search articles', autocomplete: 'off', oninput: () => { clearTimeout(timer); timer = setTimeout(draw, 250); } });
    input.value = first;
    AG.fill(root, h('div.page', h('div.page-head', h('div', h('h1.title', 'Aetherpedia'), h('p.sub', 'Background reading, kept by the Guild and drawn from Wikipedia.'))), input, out));
    const rows = (list, sub) => h('div.rows', list.map((t) => h('a.row', { href: link(t) }, icon('book'), h('span.row-text', h('b', t), sub ? h('span.dim', sub) : null), icon('right'))));
    const card = (title, body) => h('section.card', h('div.card-head', h('h2', title)), body);
    async function draw() {
      const mine = ++seq, q = input.value.trim();
      const a = h('div', h('p.dim', 'Loading the archive.')), w = h('div', h('p.dim', 'Searching Wikipedia.'));
      AG.fill(out, card('In the archive', a), q.length > 1 ? card('On Wikipedia', w) : card('Made by the Guild', h('div.rows', h('a.row', { href: 'paths/' }, icon('book'), h('span.row-text', h('b', 'Many paths'), h('span.dim', 'What the world’s religions share, and where they differ')), icon('right')))));
      archive(q).then((list) => mine === seq && AG.fill(a, list.length ? rows(list) : h('p.dim', q ? 'Nothing in the archive by that name.' : 'No articles yet. Search for a subject to bring one in from Wikipedia.')),
        () => mine === seq && AG.fill(a, h('p.dim', "Couldn't load the archive. Check your connection."), h('button.btn.plain', { onclick: draw }, 'Try again')));
      if (q.length > 1) wikipedia(q).then((list) => mine === seq && AG.fill(w, list.length ? rows(list) : h('p.dim', 'Nothing on Wikipedia by that name.')), () => mine === seq && AG.fill(w, h('p.dim', "Couldn't search Wikipedia. Check your connection.")));
    }
    draw();
    return () => { seq++; clearTimeout(timer); };
  }

  function article(root, title) {
    let open = true;
    const out = h('div'), back = h('a.btn.plain', { href: '#aetherpedia' }, icon('back'), 'Aetherpedia');
    const frame = (name, sub, ...body) => AG.fill(out, h('div.page-head', h('div', h('h1.title', name), sub ? h('p.sub', sub) : null), back), body);
    AG.fill(root, h('div.page', out));
    async function draw() {
      frame(title, 'Loading.');
      let d;
      try { d = (await AG.read('guild_articles?select=title,html,source,source_title,imported_at&id=eq.' + encodeURIComponent(idOf(title)))).data[0]; } catch (e) {
        console.error('Article:', e);
        if (open) frame(title, null, h('div.card.empty', h('b', "Couldn't load this article"), h('p', 'Check your connection, then try again.'), h('button.btn', { onclick: draw }, 'Try again')));
        return;
      }
      if (!open) return;
      if (!d) { missing(); return; }
      const when = d.imported_at ? AG.date(Date.parse(d.imported_at)) : null;
      const from = d.source === 'wikipedia' ? wikiUrl(String(d.source_title || d.title)) : null;
      frame(String(d.title || title), from ? 'From Wikipedia' + (when ? ', brought in ' + when : '') : 'Written for the Aetherpedia',
        h('article.card.article', AG.cleanHtml(d.html)),
        from ? h('p.dim.credit', h('a', { href: from, target: '_blank', rel: 'noopener' }, 'Read the original on Wikipedia'), '. Text by Wikipedia contributors, under the ', h('a', { href: 'https://creativecommons.org/licenses/by-sa/4.0/', target: '_blank', rel: 'noopener' }, 'Creative Commons Attribution-ShareAlike license'), '. Some sections and page tools were removed.') : null);
    }
    function missing() {
      const err = h('p.error', { role: 'alert' }), go = h('button.btn', { onclick: async () => {
        if (!AG.user) { AG.signIn('Sign in to add an article to the archive.'); return; }
        go.disabled = true;
        err.textContent = '';
        go.lastChild.data = 'Bringing it in';
        try {
          const t = await bringIn(title);
          if (!open) return;
          if (t === title) draw(); else location.replace(link(t));     // Wikipedia sent us on to another name
        } catch (e) {
          console.error('Import:', e);
          err.textContent = e.say || "Couldn't bring the article in. Try again in a minute.";
          go.disabled = false;
          go.lastChild.data = 'Bring in from Wikipedia';
        }
      } }, icon('download'), 'Bring in from Wikipedia');
      frame(title, null, h('div.card.empty', h('b', 'Not in the archive yet'), h('p', 'Bring the article in from Wikipedia, and everyone can read it here.'), h('div.actions', go, h('a.btn.plain', { href: wikiUrl(title), target: '_blank', rel: 'noopener' }, icon('open'), 'Read on Wikipedia')), err));
    }
    draw();
    return () => { open = false; };
  }
})();
