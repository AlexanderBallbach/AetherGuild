// Firebase, signing in, and the investigator's rank.
(function () {
  'use strict';
  const { h } = AG;
  if (!firebase.apps.length) firebase.initializeApp(window.firebaseConfig);
  const auth = firebase.auth();
  AG.db = firebase.firestore();
  AG.user = null;
  const watchers = new Set();
  AG.onUser = (f) => { watchers.add(f); return () => watchers.delete(f); };
  auth.onAuthStateChanged((u) => { AG.user = u; watchers.forEach((f) => f(u)); });
  AG.signOut = () => auth.signOut().then(() => AG.toast('Signed out.'), () => AG.toast("Couldn't sign out. Try again."));

  const SAY = {
    'auth/invalid-email': 'That email address is not complete. Check it and try again.',
    'auth/user-not-found': 'Wrong email or password.',
    'auth/wrong-password': 'Wrong email or password.',
    'auth/invalid-credential': 'Wrong email or password.',
    'auth/invalid-login-credentials': 'Wrong email or password.',
    'auth/email-already-in-use': 'That email already has an account. Sign in instead.',
    'auth/weak-password': 'Use a password of at least 6 characters.',
    'auth/too-many-requests': 'Too many tries. Wait a few minutes, then try again.',
    'auth/user-disabled': 'This account is turned off.',
    'auth/network-request-failed': "Couldn't connect. Check your connection and try again.",
  };
  const say = (e) => SAY[e.code] || "Couldn't do that just now. Try again in a minute.";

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
        await (making ? auth.createUserWithEmailAndPassword(email.value, pass.value) : auth.signInWithEmailAndPassword(email.value, pass.value));
        d.close();
        AG.toast('Signed in.');
      } catch (x) { err.textContent = say(x); }
      go.disabled = false;
    }
    async function forgot() {
      if (!email.reportValidity()) return;
      // The same answer whether or not the address has an account.
      const sent = 'If that address has an account, a reset link is on its way.';
      try { await auth.sendPasswordResetEmail(email.value); err.textContent = sent; } catch (x) { err.textContent = x.code === 'auth/user-not-found' ? sent : say(x); }
    }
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
    if (!u) return [h('p.dim', 'An account lets you send reports and add articles. Reading needs none.'), h('button.btn', { onclick: () => AG.signIn() }, 'Sign in')];
    const box = h('div', h('p.dim', 'Counting your reports.'));
    AG.db.collection('reports').where('userId', '==', u.uid).get({ source: 'server' }).then((q) => {
      const r = AG.rank(q.size);
      AG.fill(box, h('p.big', r.name), h('p.dim', AG.count(q.size, 'report') + ' sent.' + (r.next ? ' ' + r.next.more + ' more to ' + r.next.name + '.' : '')));
    }, () => AG.fill(box, h('p.dim', "Couldn't count your reports, so your rank is not shown.")));
    return [box, h('div.set', h('div.set-text', h('b', 'Signed in as'), h('span.dim', u.email)), h('button.btn.plain', { onclick: AG.signOut }, 'Sign out'))];
  };
})();
