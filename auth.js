// The Guild's server, signing in, and the investigator's rank.
(function () {
  'use strict';
  const { h } = AG;
  // The Guild's Supabase, on the same address as the page. The key is public: it only says "a visitor".
  // What a visitor or an account may do is decided in server/guild.sql.
  const API = '/supabase-api';
  const KEY = 'eyJhbGciOiAiSFMyNTYiLCAidHlwIjogIkpXVCJ9.eyJyb2xlIjogImFub24iLCAiaXNzIjogInN1cGFiYXNlIiwgImlhdCI6IDE3ODI1MDI0NTksICJleHAiOiAyMDk3ODYyNDU5fQ.I8ufpOapQ_rUvlgW3c4vdG2TvMt4i_61HJATljd-DFg';
  const STORE = 'aether.session';

  // ---- the session ----
  let session = readStore();
  AG.user = session && session.user;
  const watchers = new Set();
  AG.onUser = (f) => { watchers.add(f); return () => watchers.delete(f); };
  function readStore() {
    try {
      const s = JSON.parse(localStorage.getItem(STORE));
      return s && s.access && s.refresh && s.user && s.user.uid ? s : null;
    } catch (e) { return null; }
  }
  function use(s) {
    const was = AG.user && AG.user.uid;
    session = s;
    AG.user = s && s.user;
    if ((AG.user && AG.user.uid) !== was) watchers.forEach((f) => f(AG.user));
  }
  function keep(s) {
    // Without storage, the sign-in lasts until this page closes.
    try { if (s) localStorage.setItem(STORE, JSON.stringify(s)); else localStorage.removeItem(STORE); } catch (e) { /* storage is off */ }
    use(s);
  }
  const made = (r) => ({ access: r.access_token, refresh: r.refresh_token, until: Date.now() + r.expires_in * 1000, user: { uid: r.user.id, email: r.user.email } });
  // Signing in or out in another tab counts here too.
  window.addEventListener('storage', (e) => { if (e.key === STORE || e.key === null) use(readStore()); });

  // ---- requests ----
  async function call(path, { method, body, token, prefer } = {}) {
    const headers = { apikey: KEY, Authorization: 'Bearer ' + (token || KEY) };
    if (body) headers['Content-Type'] = 'application/json';
    if (prefer) headers.Prefer = prefer;
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 25000);
    try {
      let r;
      try { r = await fetch(API + path, { method: method || 'GET', headers, body: body && JSON.stringify(body), signal: stop.signal, cache: 'no-store' }); } catch (e) { throw Object.assign(new Error('No answer'), { code: 'offline' }); }
      const text = await r.text().catch(() => { throw Object.assign(new Error('No answer'), { code: 'offline' }); });
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch (e) { if (r.ok) throw Object.assign(new Error('Not JSON'), { code: 'bad-answer' }); }
      if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status + ' ' + ((data && (data.msg || data.message)) || '')), { status: r.status, code: data && (data.error_code || data.code) });
      const total = /\/(\d+)$/.exec(r.headers.get('content-range') || '');
      return { data, total: total ? Number(total[1]) : null };
    } finally { clearTimeout(timer); }
  }
  // A refresh token works once, so only one tab may use it at a time.
  const alone = (f) => (navigator.locks ? navigator.locks.request(STORE, f) : f());
  let renewing = null;
  function renew(old) {
    renewing = renewing || alone(async () => {
      const s = readStore() || session;
      if (!s) return;
      if (s.access !== old) { use(s); return; }                       // another tab has done it
      try { keep(made((await call('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: s.refresh } })).data)); } catch (e) {
        if (e.status === 400 || e.status === 401 || e.status === 403) keep(null);       // the server ended the session
        else throw e;                                                 // no answer: still signed in
      }
    }).finally(() => { renewing = null; });
    return renewing;
  }
  const ended = () => Object.assign(new Error('Signed out'), { code: 'signed-out' });
  /** Reads what everyone may read. Gives { data, total }. */
  AG.read = (path, options) => call('/rest/v1/' + path, options);
  /** One request as the signed-in account. */
  async function signed(path, options) {
    if (session && session.until - Date.now() < 60000) await renew(session.access);
    if (!session) throw ended();
    const send = () => call('/rest/v1/' + path, Object.assign({ token: session.access }, options));
    try { return await send(); } catch (e) {
      if (e.status !== 401) throw e;
      if (session) await renew(session.access);                                    // a wrong clock hides an old token
      if (!session) throw ended();
      return send();
    }
  }
  /** Reads what this account may read. Gives { data, total }. */
  AG.mine = (path, options) => signed(path, options);
  /** Runs a function on the server as this account. Gives { data }. */
  AG.call = (name, args) => signed('rpc/' + name, { method: 'POST', body: args || {} });
  /** Adds a row. */
  AG.add = (table, row) => signed(table, { method: 'POST', body: row, prefer: 'return=minimal' });
  // The server skips a row that is gone or belongs to another account without calling it an error, so count what it did.
  async function one(table, id, options) {
    const { data } = await signed(table + '?select=id&id=eq.' + encodeURIComponent(id), Object.assign({ prefer: 'return=representation' }, options));
    if (!data || !data.length) throw Object.assign(new Error('No row'), { code: 'not-yours' });
  }
  AG.change = (table, id, row) => one(table, id, { method: 'PATCH', body: row });
  AG.remove = (table, id) => one(table, id, { method: 'DELETE' });
  // Things to forget when somebody signs out on purpose. A session that ran out keeps them, so nothing typed is lost.
  const forget = [];
  AG.onSignOut = (f) => forget.push(f);
  AG.signOut = function () {
    const s = session;
    forget.forEach((f) => f());
    keep(null);
    AG.toast('Signed out.');
    // Ends it on the server as well. If that fails, this browser has forgotten it anyway.
    if (s) call('/auth/v1/logout?scope=local', { method: 'POST', token: s.access }).catch(() => {});
  };

  const SAY = {
    validation_failed: 'That email address is not complete. Check it and try again.',
    email_address_invalid: 'That email address is not complete. Check it and try again.',
    invalid_credentials: 'Wrong email or password.',
    user_already_exists: 'That email already has a Guild account. Sign in instead.',
    email_exists: 'That email already has a Guild account. Sign in instead.',
    weak_password: 'Use a password of at least 6 characters.',
    over_request_rate_limit: 'Too many tries. Wait a few minutes, then try again.',
    user_banned: 'This account is turned off.',
    offline: "Couldn't connect. Check your connection and try again.",
  };
  const say = (e) => SAY[e.code] || (e.status === 429 ? SAY.over_request_rate_limit : "Couldn't do that just now. Try again in a minute.");

  AG.signIn = function (why) {
    let making = false;
    const email = h('input.field', { id: 'auth-email', type: 'email', required: true, autocomplete: 'email' });
    const pass = h('input.field', { id: 'auth-password', type: 'password', required: true, minlength: 6 });
    const err = h('p.error', { role: 'alert' }), go = h('button.btn', { type: 'submit' }), swap = h('button.link'), reset = h('button.link', { onclick: forgot }, 'Forgot your password?');
    const form = h('form.form', { onsubmit: submit }, why ? h('p.dim', why) : null,
      h('div.pair', h('label', { for: 'auth-email' }, 'Email'), email), h('div.pair', h('label', { for: 'auth-password' }, 'Password'), pass), err, go, h('div.links', swap, reset));
    const d = AG.dialog('Sign in', form);
    swap.addEventListener('click', () => { making = !making; draw(); });
    function draw() {
      d.querySelector('h2').textContent = go.textContent = making ? 'Create an account' : 'Sign in';
      swap.textContent = making ? 'I have an account' : 'Create an account';
      pass.autocomplete = making ? 'new-password' : 'current-password';
      reset.hidden = making;
      err.textContent = '';
    }
    async function submit(e) {
      e.preventDefault();
      go.disabled = true;
      err.textContent = '';
      try {
        keep(made((await call(making ? '/auth/v1/signup' : '/auth/v1/token?grant_type=password', { method: 'POST', body: { email: email.value.trim(), password: pass.value } })).data));
        d.close();
        AG.toast('Signed in.');
      } catch (x) { err.textContent = say(x); }
      go.disabled = false;
    }
    // The server has no way to send mail yet. README.md, "Accounts", has the steps to reset one by hand.
    function forgot() { err.textContent = 'Password resets are not available yet. Create an account with another email instead.'; }
    draw();
    email.focus();
  };

  const RANKS = [[50, 'Guild Master'], [20, 'Senior Investigator'], [5, 'Field Agent'], [1, 'Observer'], [0, 'Witness']];
  /** The rank for [n] reports, and the next one up with how many reports it still takes. */
  AG.rank = function (n) {
    const i = RANKS.findIndex(([min]) => n >= min), up = RANKS[i - 1];
    return { name: RANKS[i][1], next: up && { name: up[1], more: up[0] - n } };
  };
  AG.accountPart = function () {
    const u = AG.user;
    if (!u) return [h('p.dim', 'An account lets you keep experiences, send reports, comment, join circles and add articles. Reading needs none.'), h('button.btn', { onclick: () => AG.signIn() }, 'Sign in')];
    const box = h('div', h('p.dim', 'Counting your reports.'));
    AG.read('guild_reports?select=id&limit=1&user_id=eq.' + encodeURIComponent(u.uid), { prefer: 'count=exact' }).then(({ total }) => {
      if (total == null) throw new Error('No count');
      const r = AG.rank(total);
      AG.fill(box, h('p.big', r.name), h('p.dim', AG.count(total, 'report') + ' sent.' + (r.next ? ' ' + r.next.more + ' more to ' + r.next.name + '.' : '')));
    }).catch(() => AG.fill(box, h('p.dim', "Couldn't count your reports, so your rank is not shown.")));
    const talk = h('div');
    Promise.all([AG.guild.whoami(), AG.mine('guild_blocked_people?order=name')]).then(([w, { data }]) => AG.fill(talk,
      h('div.set', h('div.set-text', h('b', w.name || 'No name yet'), h('span.dim', 'Shown on your comments and in circles')), h('button.btn.plain', { onclick: () => AG.guild.askName(() => AG.settings('account')) }, w.name ? 'Change' : 'Choose a name')),
      data.map((b) => h('div.set', h('div.set-text', h('b', b.name), h('span.dim', 'Blocked')), h('button.btn.plain', { onclick: () => AG.call('guild_unblock', { name_: b.name }).then(() => AG.settings('account'), (x) => AG.toast(AG.guild.say(x))) }, 'Unblock'))))).catch(() => {});
    return [box, talk, h('div.set', h('div.set-text', h('b', 'Signed in as'), h('span.dim', u.email)), h('button.btn.plain', { onclick: AG.signOut }, 'Sign out'))];
  };
})();
