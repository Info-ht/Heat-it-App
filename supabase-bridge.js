// Heat It app — Supabase bridge.
// The app was built to run inside Claude, where it asks for "db" (shared storage)
// and "downloads". This file supplies the same interface backed by Supabase,
// adds a sign-in screen, and keeps the rest of the app unchanged.
(function () {
  const cfg = window.HEATIT_CONFIG || {};
  const configured = cfg.supabaseUrl && cfg.supabaseAnonKey && !/YOUR_/.test(cfg.supabaseUrl + cfg.supabaseAnonKey);
  const TABLE = 'app_records';

  // ---------- sign-in screen ----------
  const css = `
  #auth{position:fixed;inset:0;z-index:50;background:#1f2e5c;color:#fff;display:flex;align-items:center;justify-content:center;padding:16px;font:16px/1.5 Inter,system-ui,sans-serif}
  #auth form{width:100%;max-width:380px;display:grid;gap:10px}
  #auth img{width:96px;height:96px;border-radius:20px;background:#fff;justify-self:center}
  #auth h1{font:700 26px/1.1 "Inter Tight",Inter,sans-serif;text-align:center;margin:6px 0 8px}
  #auth label{font-size:14px;font-weight:600;margin:4px 0 -6px}
  #auth input{width:100%;font-size:16px;padding:12px;border-radius:10px;border:0;min-height:48px;background:#fff;color:#0c0e10}
  #auth button{border:0;border-radius:10px;min-height:50px;font-weight:600;font-size:16px;background:#e4521b;color:#fff;margin-top:8px;cursor:pointer}
  #auth button.link{background:none;min-height:40px;margin:0;text-decoration:underline;font-weight:500}
  #auth .msg{min-height:1.5em;font-size:15px;text-align:center}
  #signout{display:block;margin:28px auto 0;background:none;border:1px solid var(--line);border-radius:10px;padding:10px 18px;min-height:44px;color:var(--mute)}
  `;
  const style = document.createElement('style'); style.textContent = css; document.head.append(style);

  let authEl = null;
  function showAuth(message) {
    if (!authEl) {
      authEl = document.createElement('div'); authEl.id = 'auth';
      authEl.innerHTML = `<form id="authf" autocomplete="on">
        <img src="apple-touch-icon.png" alt="">
        <h1>Heat It Gas Services</h1>
        <label for="aem">Email</label><input id="aem" type="email" autocomplete="username" required>
        <label for="apw">Password</label><input id="apw" type="password" autocomplete="current-password" required>
        <button type="submit">Sign in</button>
        <button type="button" class="link" id="aforgot">Forgotten password</button>
        <button type="button" class="link" id="asignup">First time here? Create your account</button>
        <div class="msg" id="amsg" role="status"></div></form>`;
      const add = () => document.body.append(authEl);
      document.body ? add() : document.addEventListener('DOMContentLoaded', add);
    }
    authEl.hidden = false;
    setMsg(message || '');
  }
  const setMsg = t => { const m = authEl && authEl.querySelector('#amsg'); if (m) m.textContent = t; };
  const hideAuth = () => { if (authEl) authEl.hidden = true; };

  if (!configured) {
    showAuth();
    setTimeout(() => setMsg('Setup needed: add your Supabase URL and key to config.js.'), 0);
    window.claude = { use: async () => null };
    return;
  }

  const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true }
  });
  window.heatitSupabase = sb;
  if ('serviceWorker' in navigator) { try { navigator.serviceWorker.register('/sw.js'); } catch (e) {} }
  // Ask the phone to keep the saved login, so Android doesn't clear it to free up space.
  try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) {}

  // Wait for a signed-in user before the app gets its database.
  let resolveUser; const userReady = new Promise(r => (resolveUser = r));
  sb.auth.getSession().then(({ data }) => {
    if (data.session) { hideAuth(); resolveUser(data.session.user); }
    else showAuth();
  });
  sb.auth.onAuthStateChange((ev, session) => {
    if (ev === 'SIGNED_OUT') {
      try { localStorage.removeItem('gasapp-v1'); } catch (e) {}
      location.reload();
    }
    if (ev === 'PASSWORD_RECOVERY') {
      const pw = prompt('Choose a new password (at least 8 characters):');
      if (pw) sb.auth.updateUser({ password: pw }).then(({ error }) => alert(error ? error.message : 'Password changed.'));
    }
    if (session) { hideAuth(); resolveUser(session.user); }
  });

  document.addEventListener('submit', async e => {
    if (e.target.id !== 'authf') return;
    e.preventDefault();
    setMsg('Signing in…');
    const email = document.getElementById('aem').value.trim(), password = document.getElementById('apw').value;
    if (signupMode) {
      if (password.length < 8) { setMsg('Use at least 8 characters for your password.'); return; }
      setMsg('Creating your account…');
      const r = await sb.auth.signUp({ email, password });
      if (r.error) { setMsg(/not allowed|Database error/i.test(r.error.message) ? 'That email is not approved for this app.' : r.error.message); return; }
      if (r.data.session) return;
    }
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) setMsg(error.message === 'Invalid login credentials' ? 'Wrong email or password.' : error.message);
  });
  let signupMode = false;
  document.addEventListener('click', async e => {
    if (e.target.id === 'asignup') {
      signupMode = !signupMode;
      authEl.querySelector('button[type=submit]').textContent = signupMode ? 'Create account' : 'Sign in';
      e.target.textContent = signupMode ? 'Already have an account? Sign in' : 'First time here? Create your account';
      authEl.querySelector('#apw').autocomplete = signupMode ? 'new-password' : 'current-password';
      setMsg(signupMode ? 'Choose a password of at least 8 characters.' : '');
      return;
    }
    if (e.target.id === 'aforgot') {
      const email = document.getElementById('aem').value.trim();
      if (!email) { setMsg('Type your email first.'); return; }
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
      setMsg(error ? error.message : 'Check your email for a reset link.');
    }
    if (e.target.id === 'signout') { await sb.auth.signOut(); }
  });

  // Sign-out button at the bottom of the home screen.
  new MutationObserver(() => {
    const main = document.querySelector('#app .hero') && document.querySelector('#app main');
    if (main && !main.querySelector('#signout')) {
      const b = document.createElement('button'); b.id = 'signout'; b.type = 'button'; b.textContent = 'Sign out';
      main.append(b);
    }
  }).observe(document.documentElement, { childList: true, subtree: true });

  // ---------- database with the same shape the app expects ----------
  const listeners = new Map(); // col -> Set of {cb, doc}
  let channel = null;

  async function fetchCol(col) {
    const out = []; let from = 0; const page = 1000;
    for (;;) {
      const { data, error } = await sb.from(TABLE).select('id,data').eq('col', col).range(from, from + page - 1);
      if (error) throw error;
      out.push(...data);
      if (data.length < page) break;
      from += page;
    }
    return out;
  }
  const snap = rows => ({ docs: rows.map(r => ({ id: r.id, data: () => r.data })) });

  async function notify(col) {
    const set = listeners.get(col); if (!set || !set.size) return;
    let rows;
    try { rows = await fetchCol(col); } catch (e) { set.forEach(l => l.err && l.err(e)); return; }
    if (col === 'comms') {
      const ids = rows.map(r => r.id);
      if (seenComms) {
        const fresh = rows.filter(r => !seenComms.has(r.id) && r.data && !r.data.done);
        if (fresh.length) { const x = fresh[0].data; const lab = { missed: 'Missed call', sms: 'Text', whatsapp: 'WhatsApp', call: 'Call', outgoing: 'Call' }[x.type] || 'Message';
          alertBooking({ title: lab + ' from ' + (x.name || x.from || 'unknown') }, fresh.length); }
      }
      seenComms = new Set(ids);
    }
    if (col === 'jobs') {
      const req = rows.filter(r => r.data && r.data.status === 'Request').map(r => r.id);
      if (seenReq) {
        const fresh = req.filter(id => !seenReq.has(id));
        if (fresh.length) alertBooking(rows.find(r => r.id === fresh[0]).data, fresh.length);
      }
      seenReq = new Set(req);
    }
    set.forEach(l => {
      if (l.doc) { const r = rows.find(x => x.id === l.doc); l.cb({ exists: !!r, data: () => (r ? r.data : undefined) }); }
      else l.cb(snap(rows));
    });
  }
  let seenReq = null, seenComms = null;
  function alertBooking(job, n) {
    const d = document.createElement('div'); d.className = 'toast'; d.style.bottom = '24px'; d.style.background = '#f5b301'; d.style.color = '#1a1300'; d.style.fontWeight = '600';
    d.textContent = n > 1 ? n + ' new updates' : (/^(Missed call|Text|WhatsApp|Call) from/.test(job.title || '') ? job.title : 'New booking: ' + (job.title || 'website request'));
    document.body.append(d); setTimeout(() => d.remove(), 6000);
    try { navigator.vibrate && navigator.vibrate([120, 60, 120]); } catch (e) {}
  }
  const timers = {};
  const soon = col => { clearTimeout(timers[col]); timers[col] = setTimeout(() => notify(col), 250); };

  function ensureChannel() {
    if (channel) return;
    channel = sb.channel('app-records')
      .on('postgres_changes', { event: '*', schema: 'public', table: TABLE }, p => {
        const col = (p.new && p.new.col) || (p.old && p.old.col);
        if (col) soon(col); else listeners.forEach((_, c) => soon(c));
      })
      .subscribe();
    // Catch up after the phone wakes or comes back online.
    const all = () => listeners.forEach((_, c) => soon(c));
    document.addEventListener('visibilitychange', () => { if (!document.hidden) all(); });
    window.addEventListener('online', all);
  }

  function listen(col, l) {
    if (!listeners.has(col)) listeners.set(col, new Set());
    listeners.get(col).add(l); ensureChannel(); notify(col);
    return () => listeners.get(col).delete(l);
  }

  const db = {
    collection: col => ({ onSnapshot: (cb, err) => listen(col, { cb, err }) }),
    doc: path => {
      const [col, id] = path.split('/');
      return {
        set: async obj => {
          const { error } = await sb.from(TABLE).upsert({ col, id, data: obj, updated_at: new Date().toISOString() });
          if (error) throw error;
        },
        delete: async () => {
          const { error } = await sb.from(TABLE).delete().eq('col', col).eq('id', id);
          if (error) throw error;
        },
        onSnapshot: (cb, err) => listen(col, { cb, err, doc: id })
      };
    }
  };

  // ---------- tap the logo to sync ----------
  const st2 = document.createElement('style');
  st2.textContent = '.hero .brand img{cursor:pointer;transition:transform .2s}.hero .brand img:active{transform:scale(.94)}.hero .brand img.syncing{animation:hxspin 1s linear infinite}@keyframes hxspin{to{transform:rotate(360deg)}}';
  document.head.append(st2);
  function say(t) { document.querySelectorAll('.toast').forEach(x => x.remove()); const d = document.createElement('div'); d.className = 'toast'; d.textContent = t; document.body.append(d); setTimeout(() => d.remove(), 3500); }
  let syncing = false;
  async function syncNow(img) {
    if (syncing) return; syncing = true; img && img.classList.add('syncing');
    let msg = 'Up to date';
    try {
      const { data } = await sb.from(TABLE).select('data').eq('col', 'settings').eq('id', 'company').maybeSingle();
      const st = (data && data.data) || {};
      if (st.calKey && st.gcalIcal) {
        const r = await fetch(cfg.supabaseUrl + '/functions/v1/gcal-import?key=' + encodeURIComponent(st.calKey), { method: 'POST' });
        const j = await r.json().catch(() => ({}));
        msg = j.ok ? (j.added ? j.added + ' new booking' + (j.added > 1 ? 's' : '') + ' from Google Calendar' : (j.updated ? j.updated + ' booking' + (j.updated > 1 ? 's' : '') + ' updated' : 'Up to date')) : (j.error || 'Calendar sync failed');
      }
      await Promise.all([...listeners.keys()].map(c => notify(c)));
    } catch (e) { msg = 'Could not sync. Check your signal.'; }
    img && img.classList.remove('syncing'); syncing = false; say(msg);
  }
  document.addEventListener('click', e => {
    const img = e.target.closest && e.target.closest('.hero .brand img');
    if (img) { e.preventDefault(); syncNow(img); }
  });
  new MutationObserver(() => { const i = document.querySelector('.hero .brand img:not([title])'); if (i) { i.title = 'Tap to sync'; i.setAttribute('role', 'button'); i.setAttribute('aria-label', 'Sync now'); } })
    .observe(document.documentElement, { childList: true, subtree: true });

  // ---------- downloads ----------
  const downloads = {
    save: async ({ filename, data }) => {
      const url = URL.createObjectURL(data);
      const a = document.createElement('a'); a.href = url; a.download = filename || 'download';
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    }
  };

  window.claude = {
    use: async name => {
      if (name === 'db') { await userReady; return db; }
      if (name === 'downloads') return downloads;
      return null; // calendar, Gmail, Boiler Bot and Claude photo storage are Claude-only
    }
  };
})();
