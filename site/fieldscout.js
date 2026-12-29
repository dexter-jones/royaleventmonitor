// Summaries stay in this page's memory only. The server address and read-only key go to our server once. The key is never kept or shown here.
(() => {
  const el = id => document.getElementById(id);
  const dlg = el('scAppsDlg'), code = el('fsEvent'), server = el('fsServer'), input = el('fsKey'), msg = el('fsStatus');
  const appOn = () => !!(window.scoutApps && window.scoutApps.on('fs'));
  const me = () => (window.teamMe && window.teamMe()) || null;
  // demo, practice and family screens never ask for summaries
  const session = () => window.__remSandbox || cfg.demo || (window.fanRole && window.fanRole() === 'family') ? '' : (window.teamSid && window.teamSid()) || '';
  const eventCode = () => String(cfg.demo ? '' : cfg.event || '').trim().toLowerCase();
  const valid = ev => /^[a-z0-9_-]{1,48}$/.test(ev);
  const context = () => { const sid = appOn() ? session() : '', ev = eventCode(); return sid && valid(ev) ? sid + ':' + ev : ''; };
  const call = (ev, opt) => window.teamCall('/api/fieldscout?event=' + encodeURIComponent(ev), opt);

  let cur = '', data = null, problem = '', state = '', checked = 0, seq = 0, sig = '';
  const rows = new Map();
  const active = () => !!cur && cur === context();
  const summary = n => (data && active() ? rows.get(String(n)) : undefined);
  const stale = () => !!data && Date.now() - Date.parse(data.updatedAt) >= 15 * 60000;   // no new scans for 15 minutes
  const matches = d => d.teams.reduce((n, t) => n + t.matches, 0);
  const stamp = d => new Date(d.updatedAt).toLocaleString([], { month:'short', day:'numeric', hour:'numeric', minute:'2-digit' });
  const describe = d => d.teams.length + (d.teams.length === 1 ? ' team, ' : ' teams, ') + matches(d) + ' team matches, updated ' + stamp(d);

  // the line under the FieldScout slider on the Data tab
  function status() {
    if (!appOn()) return { txt:'' };
    if (!active()) return { txt:session() ? 'Choose an event in Settings' : 'Sign in as a team member (not in demo mode)', info:true };
    if (data) {
      const old = stale();
      return { txt:[problem, old && 'No changes for 15+ min', describe(data)].filter(Boolean).join('. '), bad:!!problem || old, warn:true };
    }
    if (problem) return { txt:problem, bad:true };
    if (state === 'none') return { txt:'Not connected (Choose data sources)', info:true };
    return { txt:'Checking FieldScout...', info:true };
  }

  // projected EPA beside each scouted team on the next-match card
  function paintCard() {
    document.querySelectorAll('#teams .team[data-t]').forEach(card => {
      const t = summary(card.dataset.t), cell = card.querySelector('.tn');
      let tag = card.querySelector('.fs-epa');
      if (!t || !cell) { if (tag) tag.remove(); return; }
      if (!tag) { tag = document.createElement('small'); tag.className = 'fs-epa'; cell.appendChild(tag); }
      const text = ' FS ' + t.projectedEPA.toFixed(1);
      if (tag.textContent !== text) tag.textContent = text;
      tag.title = 'FieldScout projected EPA, ' + t.matches + (t.matches === 1 ? ' match' : ' matches') + (stale() || problem ? ' (may be out of date)' : '');
    });
  }

  function changed() {
    const next = JSON.stringify([cur, appOn(), data && data.revision, data && data.updatedAt, problem, state, stale()]);
    if (next === sig) return;
    sig = next;
    paintCard();
    dispatchEvent(new Event('fs-changed'));
  }
  function clear() { data = null; problem = ''; state = ''; rows.clear(); }
  function reset() { seq++; checked = 0; clear(); cur = context(); changed(); }
  function accept(r) {
    const snap = r.snapshot && r.snapshot.event === eventCode() ? r.snapshot : null;
    clear();
    state = r.connected ? 'on' : 'none';
    problem = r.problem || '';
    if (snap) { data = snap; snap.teams.forEach(t => rows.set(String(t.teamNumber), t)); }
  }
  function failure(e) {
    if (e && (e.status === 401 || e.status === 403)) { clear(); problem = 'FieldScout access denied'; }
    else problem = data ? 'Refresh failed, showing the last numbers' : 'Cannot reach FieldScout right now';
  }
  async function refresh(force) {
    if (context() !== cur) reset();
    if (!cur || document.hidden || (!force && Date.now() - checked < 60000)) { changed(); return; }
    checked = Date.now();
    const id = ++seq, at = cur;
    try {
      const r = await call(eventCode());
      if (id !== seq || at !== context()) return;
      accept(r);
    } catch (e) {
      if (id !== seq || at !== context()) return;
      failure(e);
    }
    changed();
  }

  // its section in Choose data sources
  let menuSeq = 0;
  const controls = (admin, saved) => { el('fsControls').hidden = !admin; el('fsDisconnect').hidden = !admin || !saved; };
  const say = (text, bad) => { msg.textContent = text; msg.classList.toggle('bad', !!bad); };
  async function menu(method) {
    method = method || 'GET';
    const id = ++menuSeq, sid = session(), ev = code.value.trim().toLowerCase(), admin = !!(me() && me().admin);
    const key = method === 'PUT' ? input.value.trim() : '', address = server.value.trim();
    if (method === 'PUT') input.value = '';
    if (method !== 'GET' && !admin) return;
    controls(false, false);
    if (!appOn()) { say(''); return; }
    if (!sid) { say('Sign in as a team member (not in demo mode) to connect FieldScout.'); return; }
    if (!valid(ev)) { say('Enter the event code used in FieldScout.'); return; }
    if (method === 'PUT' && !address) { say('Enter your FieldScout website address.', true); controls(admin, false); return; }
    if (method === 'PUT' && !/^fs_read_[a-f0-9]{64}$/.test(key)) {
      say('Paste the read-only key for this event. Publisher credentials are not accepted.', true);
      controls(admin, false);
      return;
    }
    say('Checking FieldScout...');
    try {
      const r = await call(ev, method === 'GET' ? undefined : { method, body:method === 'PUT' ? JSON.stringify({ key, server:address }) : undefined });
      if (sid !== session()) return;
      if (ev === eventCode() && context()) {
        if (cur !== context()) reset();
        seq++; checked = Date.now(); accept(r); changed();
      }
      if (id !== menuSeq) return;
      if (r.server && (method === 'PUT' || !server.value)) server.value = r.server;
      const d = r.snapshot;
      say((r.problem || (d ? 'Connected: ' + describe(d) + '.' : 'Not connected.')) +
        (ev !== eventCode() ? ' Numbers show only when the dashboard event is ' + ev + '.' : '') +
        (admin ? '' : ' Only team admins can change this connection.'), !!r.problem);
      controls(admin, r.connected);
    } catch (e) {
      if (id !== menuSeq || sid !== session()) return;
      say(e.message, true);
      controls(admin, true);
    }
  }
  function paintMenu() {
    const fam = !!(me() && me().fam);
    dlg.querySelector('[data-app="fs"]').hidden = fam;
  }
  function openMenu() {
    menuSeq++;
    input.value = '';
    server.value = '';
    code.value = eventCode();
    say('');
    controls(false, false);
    if (dlg.open) menu();
  }
  new MutationObserver(openMenu).observe(dlg, { attributes:true, attributeFilter:['open'] });
  el('fsConnect').onclick = () => menu('PUT');
  server.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); input.focus(); } };
  input.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); menu('PUT'); } };
  el('fsDisconnect').onclick = () => { if (confirm('Disconnect FieldScout for this event on every team screen?')) menu('DELETE'); };
  code.oninput = () => { menuSeq++; input.value = ''; server.value = ''; controls(false, false); say('Press Enter to check this event.'); };
  code.onchange = () => menu();
  code.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); menu(); } };

  window.fieldScout = { summary, status, paintCard, paintMenu, refresh, reset, numbers:() => (active() ? [...rows.keys()] : []) };
  setInterval(() => refresh(), 5000);
  document.addEventListener('visibilitychange', () => refresh());
  addEventListener('online', () => refresh(true));
  // switched on or off (here or on another device)
  addEventListener('scoutapps-changed', () => { refresh(); if (dlg.open) menu(); });
  el('btnRefresh').addEventListener('click', () => refresh(true));
})();
