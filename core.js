// Shared parts: settings kept in this browser, the theme, small DOM helpers, words and formats.
// Classic scripts on one global (AG), no build step. Nothing here touches the body until app.js starts.
(function () {
  'use strict';
  const AG = window.AG = { views: {} };
  const KEY = 'aether.v3';

  // ---- settings and places: this browser only ----
  const DEFAULTS = {
    theme: 'system', scale: /^en-US/.test(navigator.language || '') ? 'imperial' : 'metric', bar: true, places: [], base: 'map',
    layers: { reports: true, cases: true, 'toggle-labels': true, power: false, rail: false, telecom: false, water: false, pois: false },
  };
  function stored() {
    let o = null;
    try { o = JSON.parse(localStorage.getItem(KEY)); } catch (e) { /* private window, or damaged */ }
    o = Object.assign({}, DEFAULTS, o && typeof o === 'object' ? o : null);
    o.layers = Object.assign({}, DEFAULTS.layers, o.layers);
    o.places = (Array.isArray(o.places) ? o.places : []).filter((p) => p && isFinite(p.lat) && isFinite(p.lng) && p.name);
    return o;
  }
  const S = AG.s = stored();
  const watchers = [];
  AG.onChange = (f) => watchers.push(f);
  AG.save = function (patch) {
    Object.assign(S, patch);
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* private window: settings last until the tab closes */ }
    applyTheme();
    watchers.forEach((f) => f(patch));
  };
  // Another tab saved: take what it saved, so this one does not write over it later.
  addEventListener('storage', (e) => {
    if (e.key !== KEY) return;
    const now = stored();
    Object.assign(S, now);
    applyTheme();
    watchers.forEach((f) => f(now));
  });

  const darkQ = matchMedia('(prefers-color-scheme: dark)');
  AG.theme = () => (S.theme === 'system' ? (darkQ.matches ? 'dark' : 'light') : S.theme);
  function applyTheme() {
    const root = document.documentElement, t = AG.theme();
    root.dataset.theme = t;
    root.dataset.bar = S.bar ? 'on' : 'off';
    const m = document.querySelector('meta[name=theme-color]');
    if (m) m.content = { light: '#ECE9E3', dark: '#0F0F0E', night: '#000000' }[t];
  }
  applyTheme();
  darkQ.addEventListener('change', () => { applyTheme(); watchers.forEach((f) => f({ theme: S.theme })); });

  // ---- DOM ----
  const add = (n, kids) => { for (const k of kids.flat(4)) if (k != null && k !== false) n.append(k); return n; };
  /** h('button.btn', { onclick }, 'Save'). Text goes in as text, so nothing a person wrote can become markup. */
  const h = AG.h = function (spec, attrs, ...kids) {
    const [tag, ...cls] = spec.split('.');
    const n = document.createElement(tag);
    if (cls.length) n.className = cls.join(' ');
    if (attrs != null && (attrs.nodeType || typeof attrs !== 'object' || Array.isArray(attrs))) { kids.unshift(attrs); attrs = null; }
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? '' : v);
    }
    if (tag === 'button' && !n.hasAttribute('type')) n.type = 'button';
    return add(n, kids);
  };
  /** Swaps the children of [n]. If the control that had the focus is drawn again, it keeps the focus. */
  AG.fill = function (n, ...kids) {
    const a = document.activeElement, key = a && a !== n && n.contains(a) && (a.id || a.getAttribute('aria-label') || a.textContent);
    n.replaceChildren();
    add(n, kids);
    if (key) {
      const again = [...n.querySelectorAll('a[href],button,input')].find((x) => (x.id || x.getAttribute('aria-label') || x.textContent) === key);
      if (again) again.focus({ preventScroll: true });
    }
    return n;
  };
  const icon = AG.icon = function (id, cls) {
    const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'), u = document.createElementNS(NS, 'use');
    s.setAttribute('class', 'icon' + (cls ? ' ' + cls : ''));
    s.setAttribute('aria-hidden', 'true');
    u.setAttribute('href', 'icons.svg?v=5#' + id);
    s.append(u);
    return s;
  };

  AG.dialog = function (title, body, cls) {
    const d = h('dialog' + (cls ? '.' + cls : ''), { 'aria-label': title },
      h('div.dialog-head', h('h2', title), h('button.icon-btn', { 'aria-label': 'Close', onclick: () => d.close() }, icon('close'))),
      h('div.dialog-body', body));
    return AG.openDialog(d);
  };
  AG.openDialog = function (d) {
    d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
    d.addEventListener('close', () => d.remove());
    document.body.append(d);
    d.showModal();
    return d;
  };
  AG.info = (title, ...text) => h('button.icon-btn.info', { 'aria-label': 'About: ' + title, onclick: () => AG.dialog(title, h('div.prose', text.map((t) => h('p', t)))) }, icon('info'));
  let toast;
  AG.toast = function (...text) {
    if (toast) toast.remove();
    const n = toast = h('div.toast', { role: 'status' }, text);
    ([...document.querySelectorAll('dialog[open]')].pop() || document.body).append(n);     // an open window covers the page
    setTimeout(() => n.remove(), 5000);
  };
  AG.seg = (label, options, value, pick) => h('div.seg', { role: 'group', 'aria-label': label },
    options.map(([k, t]) => h('button', { 'aria-pressed': String(k === value), onclick: () => pick(k) }, t)));

  // ---- words and formats ----
  // A report stores its level as the color it was first drawn in, so these keys must stay as they are.
  AG.LEVELS = [
    { n: 1, key: '#00aaff', name: 'Low' },
    { n: 2, key: '#ffaa00', name: 'Medium' },
    { n: 3, key: '#ff0000', name: 'Critical' },
  ];
  AG.level = (color) => AG.LEVELS.find((l) => l.key === String(color).toLowerCase()) || AG.LEVELS[0];
  AG.plate = (l) => h('span.plate.l' + l.n, icon('lv' + l.n));
  AG.coords = (lat, lng) => Math.abs(lat).toFixed(4) + '° ' + (lat < 0 ? 'S' : 'N') + ', ' + Math.abs(lng).toFixed(4) + '° ' + (lng < 0 ? 'W' : 'E');
  AG.ago = function (ms) {
    const m = Math.floor((Date.now() - ms) / 60000);
    return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.floor(m / 60) + ' h ago' : AG.date(ms);
  };
  AG.date = (ms) => new Date(ms).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
  AG.count = (n, one) => n.toLocaleString('en-US') + ' ' + one + (n === 1 ? '' : 's');

  /** The browser's position, or an error whose message says what to do. */
  AG.locate = () => new Promise((ok, no) => {
    if (!navigator.geolocation) return no(new Error('This browser cannot share a location. Search for a place instead.'));
    navigator.geolocation.getCurrentPosition((p) => ok({ lat: p.coords.latitude, lng: p.coords.longitude }),
      (e) => no(new Error(e.code === 1 ? 'Location is blocked for this site. Allow it in the browser, then try again.' : "Couldn't find your location. Try again, or search for a place.")),
      { timeout: 15000, maximumAge: 60000 });
  });

  AG.json = async function (url, options) {
    const r = await fetch(url, Object.assign({ signal: AbortSignal.timeout(25000) }, options));
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  };
})();
