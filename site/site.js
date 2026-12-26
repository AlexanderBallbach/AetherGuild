// The front page works without this file. It lights the star as the questions go by, and runs the "who sees what" example.
(function () {
  'use strict';
  const stars = [...document.querySelectorAll('[data-star] > [data-fill]')], asks = [...document.querySelectorAll('[data-ask]')];
  const narrow = matchMedia('(max-width: 860px)');     // the star does not follow the questions there

  // Above the questions the star is whole. At the first question it has one color, and each question after it adds the next.
  function light() {
    const line = innerHeight * 0.6;
    const passed = asks.filter((a) => a.getBoundingClientRect().top < line).length;
    stars.forEach((s) => s.classList.toggle('off', !narrow.matches && passed > 0 && Number(s.dataset.fill) > passed));
  }
  let due = false;
  const soon = () => { if (!due) { due = true; requestAnimationFrame(() => { due = false; light(); }); } };
  if (stars.length) {
    addEventListener('scroll', soon, { passive: true });
    addEventListener('resize', soon);
    light();
  }

  const parts = document.querySelector('[data-parts]');
  function show() {
    const boxes = [...parts.querySelectorAll('input')];
    boxes.forEach((b) => {
      b.closest('li').querySelector('.who').textContent = b.checked ? 'Anyone can read' : 'Only you';
      document.querySelector('[data-part="' + b.value + '"]').hidden = !b.checked;
    });
    document.querySelector('[data-none]').hidden = boxes.some((b) => b.checked);
  }
  if (parts) { parts.addEventListener('change', show); show(); }

  // The newest public stories. Read when the page opens and never kept, so a story that is taken back is gone here too.
  // body holds only the parts its author made public. The key is the app's public one: it only says "a visitor".
  const APP = 'https://guild.aetherguild.org/', box = document.querySelector('[data-recent]');
  const KEY = 'eyJhbGciOiAiSFMyNTYiLCAidHlwIjogIkpXVCJ9.eyJyb2xlIjogImFub24iLCAiaXNzIjogInN1cGFiYXNlIiwgImlhdCI6IDE3ODI1MDI0NTksICJleHAiOiAyMDk3ODYyNDU5fQ.I8ufpOapQ_rUvlgW3c4vdG2TvMt4i_61HJATljd-DFg';
  const words = (v) => (typeof v === 'string' ? v.trim() : '');
  async function recent() {
    const r = await fetch(APP + 'supabase-api/rest/v1/guild_stories?select=id,body,shared_on&order=shared_on.desc,id&limit=3&apikey=' + KEY, { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(10000) });
    const list = r.ok ? await r.json() : [];
    const rows = (Array.isArray(list) ? list : []).filter((s) => s && s.body && words(s.body.title)).map((s) => {
      const a = document.createElement('a'), title = document.createElement('b'), text = document.createElement('span');
      a.href = APP + '#experiences?id=' + encodeURIComponent(s.id);
      title.textContent = words(s.body.title);
      text.textContent = (words(s.body.feel) || words(s.body.story) || words(s.body.mean)).slice(0, 400);
      a.append(title, text);
      return a;
    });
    if (rows.length) { box.querySelector('[data-stories]').replaceChildren(...rows); box.hidden = false; }
  }
  if (box) recent().catch(() => { /* the page is complete without them */ });
})();
