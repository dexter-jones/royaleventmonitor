// The server decides who is an admin and refuses locked writes (see _worker.js). This file only shows that state and hides controls.
(() => {
  const $ = id => document.getElementById(id);
  const ADMK = 'frcTeam.adm.v1', PREV = 'frcAdm.preview', SKIP = 'frcAdm.skip';
  const PAGES = [
    ['tracker', 'Match Tracker', 'The queue-status button (next-match box or Q key).'],
    ['pitmap', 'Pit Map', 'Pit layouts the app saves for your team.'],
    ['data', 'Data', 'Pick list order, notes and marks, pit scouting, QRScout and other imported entries.'],
    ['schedule', 'Schedule', 'Drive team, pit shifts, scouting schedule and people.'],
    ['tasks', 'Checklists', 'Checklist, fix list and reminders (including the checklist column on the Match Tracker).'],
    ['batteries', 'Batteries', 'Battery log, charging and imports.'],
    ['robot', 'Robot Stats', 'The robot spec sheet.'],
    ['showcase', 'Showcase', 'Slide timing.'],
    ['team', 'Team Hub', 'Team messages. Pit, sign-out and removal are always admin-only.']
  ];
  const VIEW_PAGE = { match:'tracker', pit:'pitmap', scout:'data', drive:'schedule', chk:'tasks', bat:'batteries', bot:'robot', show:'showcase', team:'team' };
  const KEY_PAGE = { 'frcTracker.status.v1':'tracker', 'frcTracker.practice.v1':'tracker', 'frcPit.layouts.v1':'pitmap', 'frcTracker.pick.v1':'data', 'frcTracker.qrscout.v1':'data', 'frcTracker.scoutApps.v1':'data', 'frcTracker.otherApp.v1':'data', 'frcTracker.pitScout.v1':'data', 'frcTracker.drive.v1':'schedule', 'frcStaff.v1':'schedule', 'frcChecklist':'tasks', 'frcBatteries':'batteries', 'frcTracker.robot.v1':'robot', 'frcTracker.show.v1':'showcase' };
  const AREA = { replay:'Event replay', 'frcTracker.status.v1':'Queue status', 'frcTracker.practice.v1':'Practice view', 'frcTracker.pick.v1':'Scouting picks', 'frcTracker.qrscout.v1':'QRScout entries', 'frcTracker.scoutApps.v1':'Scouting apps', 'frcTracker.otherApp.v1':'Imported scouting', 'frcTracker.pitScout.v1':'Pit scouting', 'frcTracker.drive.v1':'Drive team', 'frcStaff.v1':'Schedule', frcChecklist:'Checklists', frcBatteries:'Batteries', 'frcPit.layouts.v1':'Pit layouts', 'frcTracker.robot.v1':'Robot sheet', 'frcTracker.show.v1':'Showcase', __shared:'Settings', __team:'Team tools' };
  // pages with a controls-only lock handled here; Schedule uses its own read-only mode (teamMe().ro), Match Tracker / Checklists column guard their click handlers
  const CONF = {
    data: { el:'scoutView', block:'[data-pick], [data-qed]' },
    tasks: { el:'ckView', all:true },
    batteries: { el:'batView', all:true, allow:'#btTabs, #btTabs *, #btChart, #btChart *, #batExp, #lgF, [data-g="more"], #btTools > summary' },
    robot: { el:'robView', block:'#rvEdit, input, textarea, select' },
    showcase: { el:'showView', block:'#shSec' }
  };
  const esc = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const store = { get:k => { try { return localStorage.getItem(k); } catch { return null; } }, set:(k, v) => { try { localStorage.setItem(k, v); } catch {} }, del:k => { try { localStorage.removeItem(k); } catch {} } };
  const sget = k => { try { return sessionStorage.getItem(k); } catch { return null; } }, sset = (k, v) => { try { sessionStorage.setItem(k, v); } catch {} }, sdel = k => { try { sessionStorage.removeItem(k); } catch {} };
  const toast = (t, good) => { try { if (typeof showToast === 'function') showToast(t, good); } catch {} };
  const me = () => (window.teamMe && window.teamMe()) || null;
  const call = (path, opt) => window.teamCall(path, opt);
  const post = (path, body) => call(path, { method:'POST', body:JSON.stringify(body || {}) });
  const ago = ms => { const t = Math.max(0, Math.round((Date.now() - ms) / 1000)); return t < 20 ? 'just now' : t < 90 ? t + ' seconds ago' : t < 5400 ? Math.round(t / 60) + ' minutes ago' : t < 129600 ? Math.round(t / 3600) + ' hours ago' : Math.round(t / 86400) + ' days ago'; };

  // state
  let A = { admin:false, keySet:true, locks:{} }, preview = sget(PREV) === '1', lastSig = '', featSig = '';
  try { const j = JSON.parse(store.get(ADMK) || 'null'); if (j && me()) A = { admin:!!j.admin, keySet:j.keySet !== false, locks:j.locks && typeof j.locks === 'object' ? j.locks : {} }; } catch {}
  const isAdmin = () => !!A.admin && !!me() && !me().fam;
  const isEff = () => isAdmin() && !preview;
  window.isAdmin = isAdmin; window.isAdminEff = isEff;
  window.pageLocked = page => !!A.locks[page] && !(A.admin && !preview);   // no me() here: teamMe() calls this
  window.pageLockedKey = k => { const p = KEY_PAGE[k]; return !!p && !!A.locks[p] && !isAdmin();   // the server is what refuses; this stops a locked device from even trying
  };
  window.featBlocked = k => !!A.locks['feat:' + k];   // an admin switched this feature off for everyone, admins included
  window.admRaw = () => !!A.admin && !preview;   // no session lookup: teamMe() uses this, so it can't loop back into me()
  window.admTabOn = () => isEff();
  window.admApply = d => {
    if (d === null) { A = { admin:false, keySet:true, locks:{} }; store.del(ADMK); sdel(PREV); sdel(SKIP); preview = false; apply(); return; }
    A = { admin:!!d.admin, keySet:d.keySet !== false, locks:d.locks && typeof d.locks === 'object' ? d.locks : {} };
    store.set(ADMK, JSON.stringify(A)); apply();
  };
  addEventListener('storage', e => { if (e.key === ADMK) { try { const j = JSON.parse(e.newValue || 'null'); A = j ? { admin:!!j.admin, keySet:j.keySet !== false, locks:j.locks || {} } : { admin:false, keySet:true, locks:{} }; } catch {} apply(); } });

  // hold-to-reveal eye (like the eye on a password box)
  function holdEye(btn, onShow, onHide) {
    let on = false;
    const show = () => { if (!on) { on = true; onShow(); } }, hide = () => { if (on) { on = false; onHide(); } };
    btn.addEventListener('mousedown', e => { e.preventDefault(); show(); });
    btn.addEventListener('touchstart', e => { e.preventDefault(); show(); }, { passive:false });
    ['mouseup', 'mouseleave', 'touchend', 'touchcancel', 'blur'].forEach(ev => btn.addEventListener(ev, hide));
    btn.addEventListener('keydown', e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); show(); } });
    btn.addEventListener('keyup', e => { if (e.key === ' ' || e.key === 'Enter') hide(); });
    document.addEventListener('mouseup', hide); document.addEventListener('touchend', hide);
  }
  const EYE = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  const eyeFor = (btn, inputs) => holdEye(btn, () => inputs.forEach(i => i.classList.remove('secret')), () => inputs.forEach(i => i.classList.add('secret')));
  if ($('lAdmEye')) { $('lAdmEye').innerHTML = EYE; eyeFor($('lAdmEye'), [$('lAdm')]); }

  // top bar: preview switch + strip
  const prev = document.createElement('label'); prev.className = 'adm-prev'; prev.id = 'admPrev'; prev.hidden = true;
  prev.setAttribute('aria-label', 'Preview as member'); prev.title = 'Preview as member. Admins: see the app exactly as a normal team member does, to check that locks work. The server still knows you are an admin.';
  prev.innerHTML = '<input type="checkbox" id="admPrevCk"><i></i><span>Member view</span>';
  const strip = document.createElement('div'); strip.id = 'admStrip'; strip.hidden = true; strip.setAttribute('role', 'status');
  strip.innerHTML = '<span>Previewing as a member: locked pages are read-only and the Admin tab is hidden.</span><button type="button" id="admStripBack">Switch back</button>';
  $('amSync').parentNode.before(prev);   // lives in the account menu
  document.body.appendChild(strip);
  const setPreview = v => { preview = !!v; if (preview) sset(PREV, '1'); else sdel(PREV); apply(); };
  $('admPrevCk').onchange = e => setPreview(e.target.checked);
  $('admStripBack').onclick = () => setPreview(false);

  // read-only banner
  const banner = document.createElement('div'); banner.id = 'roBanner'; banner.hidden = true; banner.setAttribute('role', 'status');
  banner.textContent = 'Read-only: only admins can edit this page.'; document.body.appendChild(banner);
  const placeBanner = () => { const t = $('toolbar'), r = t ? t.getBoundingClientRect() : null; banner.style.top = (r && r.bottom > 0 ? Math.round(r.bottom) + 6 : 8) + 'px'; };
  const paintBanner = () => {
    const pg = VIEW_PAGE[document.body.dataset.view || 'match'], on = !!pg && window.pageLocked(pg) && !!me();
    banner.hidden = !on; if (on) placeBanner();
  };
  new MutationObserver(paintBanner).observe(document.body, { attributes:true, attributeFilter:['data-view'] });
  addEventListener('resize', paintBanner);

  // locking the controls of a page
  const CTL = 'button, input, select, textarea';
  const lockEl = (c, on) => {
    const root = $(c.el); if (!root) return;
    if (c.all) {
      root.querySelectorAll(CTL).forEach(x => {
        if (on) { if (!x.disabled && !(c.allow && x.matches(c.allow))) { x.disabled = true; x.dataset.roDis = '1'; } }
        else if (x.dataset.roDis) { x.disabled = false; delete x.dataset.roDis; }
      });
    }
    root.classList.toggle('ro-on', on);
  };
  const obs = {};
  const watch = (page, c) => {   // pages redraw their own HTML often: lock the new controls too
    const root = $(c.el); if (!root || obs[page]) return; let t = 0;
    obs[page] = new MutationObserver(() => { if (t) return; t = requestAnimationFrame(() => { t = 0; if (window.pageLocked(page)) lockEl(c, true); }); });
    obs[page].observe(root, { childList:true, subtree:true });
    const stop = e => {
      if (!window.pageLocked(page)) return;
      const t2 = e.target && e.target.closest ? e.target.closest(c.all ? CTL + ', [data-a], [data-g], [data-k]' : c.block) : null;
      if (!t2 || (c.allow && (t2.matches(c.allow) || t2.closest(c.allow)))) return;
      e.stopImmediatePropagation(); e.preventDefault();
      if (e.type === 'click') toast('This page is locked: only admins can edit it.');
    };
    ['click', 'change', 'input', 'dblclick'].forEach(ev => root.addEventListener(ev, stop, true));
  };
  const lockCtl = () => { for (const [page, c] of Object.entries(CONF)) { watch(page, c); lockEl(c, window.pageLocked(page)); } };

  // applying the state everywhere
  const tabsOk = () => !!me() && !me().fam;
  function apply() {
    const real = isAdmin(), eff = isEff(), b = document.body;
    const sig = [real, eff, A.keySet, JSON.stringify(A.locks), me() ? 1 : 0].join('|');
    if (sig === lastSig) { maybePrompt(); return; }   // the poll calls this every few seconds: nothing changed, nothing to redo
    prev.hidden = !real; $('admPrevCk').checked = preview && real; strip.hidden = !(preview && real);
    b.classList.toggle('adm-eff', eff); b.classList.toggle('adm-prev-on', preview && real);
    PAGES.forEach(([k]) => b.classList.toggle('ro-' + k, window.pageLocked(k) && tabsOk()));
    const bt = $('btnAdmin'); if (bt) bt.hidden = !window.admTabOn();
    if (open && !window.admTabOn()) { if (typeof VIEWS !== 'undefined') VIEWS.match(); else window.adminSet(false); }
    lockCtl(); paintBanner(); paintNote();
    lastSig = sig;
    const fs2 = Object.keys(A.locks).filter(k => k.startsWith('feat:')).sort().join();
    if (fs2 !== featSig) { featSig = fs2; try { applyLook(); } catch {} }
    try { window.staffTick?.(true); if (window.driveIsOpen?.()) window.driveSet(true); window.ckRedraw?.(); } catch {}
    dispatchEvent(new Event('adm-changed'));
    if (open) panel(true);
    maybePrompt();
  }

  // Team Hub note: enter / set the admin key
  function paintNote() {
    const n = $('tmAdmNote'); if (!n) return;
    const m = me();
    if (!m || m.fam) { n.hidden = true; return; }
    n.hidden = false;
    if (isAdmin()) n.innerHTML = 'You are signed in as an <b>admin</b>' + (preview ? ' (previewing as a member)' : '') + '.';
    else if (!A.keySet) n.innerHTML = 'This team has no admin key yet. <button type="button" class="linkb" data-adm="setkey">Set the admin key</button>';
    else n.innerHTML = 'Admin? <button type="button" class="linkb" data-adm="enter">Enter admin key</button>';
  }
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-adm]'); if (!b) return;
    if (b.dataset.adm === 'enter') openEnter(); else if (b.dataset.adm === 'setkey') { sdel(SKIP); openSetKey(true); }
  });

  // dialogs
  const mkDlg = (id, html) => { let d = $(id); if (d) d.remove(); d = document.createElement('dialog'); d.id = id; d.className = 'adm-dlg'; d.innerHTML = html; document.body.appendChild(d); d.addEventListener('cancel', e => e.preventDefault()); return d; };
  const secretRow = (id, label, ph) => `<label for="${id}">${label}</label><div class="lg-adm"><input id="${id}" type="text" class="secret" data-lpignore="true" data-1p-ignore="true" data-form-type="other" spellcheck="false" autocapitalize="off" autocomplete="off" placeholder="${ph || ''}"><button type="button" class="adm-eye" id="${id}Eye" aria-label="Hold to show" title="Hold to show">${EYE}</button></div>`;
  function openSetKey(force) {
    if ($('admKeyDlg') && $('admKeyDlg').open) return;
    const d = mkDlg('admKeyDlg', `<h2>Create the admin key</h2>
      <p class="hint">${force ? 'This team has no admin key yet.' : 'You are the first one in, so you are an admin.'} Create an admin key now. It locks the Admin tools: only people who enter this key become admins. 6 or more characters, no spaces. You can change it any time in the Admin tab, and see it by holding the eye button.</p>
      ${secretRow('admK1', 'Admin key', '6 or more characters')}${secretRow('admK2', 'Type it again', '')}
      <div class="err" id="admKErr" role="alert"></div>
      <div class="adm-btns"><button type="button" id="admKSkip">Continue as a member</button><button type="button" id="admKGo" class="pri">Save admin key</button></div>`);
    [['admK1', 'admK1Eye'], ['admK2', 'admK2Eye']].forEach(([i, e]) => { $(e).innerHTML = EYE; eyeFor($(e), [$(i)]); });
    const err = t => { $('admKErr').textContent = t || ''; };
    $('admKSkip').onclick = () => { sset(SKIP, (me() || {}).team || '1'); d.close(); paintNote(); };
    const go = async () => {
      const a = $('admK1').value, b = $('admK2').value;
      if (a.length < 6 || a.length > 64 || /\s/.test(a)) { err('The admin key needs 6 or more characters with no spaces.'); return; }
      if (a !== b) { err('The two boxes do not match.'); return; }
      $('admKGo').disabled = true; err('Saving...');
      try {
        const r = await post('/api/tadmin/claim', { key:a });
        if (r && r.error) { err(r.error); if (r.keySet) { window.admApply({ ...A, keySet:true }); setTimeout(() => d.close(), 2500); } }
        else { window.admApply({ ...A, admin:true, keySet:true }); d.close(); toast('Admin key saved. You are an admin.', true); }
      } catch (e) { err(e.message); }
      $('admKGo').disabled = false;
    };
    $('admKGo').onclick = go; d.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
    d.showModal(); $('admK1').focus();
  }
  function openEnter() {
    const d = mkDlg('admEnterDlg', `<h2>Enter admin key</h2><p class="hint">Enter your team's admin key to become an admin on this device. Wrong tries count toward the sign-in limit.</p>
      ${secretRow('admEK', 'Admin key', '')}<div class="err" id="admEErr" role="alert"></div>
      <div class="adm-btns"><button type="button" id="admECancel">Cancel</button><button type="button" id="admEGo" class="pri">Become admin</button></div>`);
    $('admEKEye').innerHTML = EYE; eyeFor($('admEKEye'), [$('admEK')]);
    $('admECancel').onclick = () => d.close();
    const go = async () => {
      const k = $('admEK').value; if (!k) { $('admEErr').textContent = 'Type the admin key.'; return; }
      $('admEGo').disabled = true; $('admEErr').textContent = 'Checking...';
      try { const r = await post('/api/tadmin/elevate', { key:k }); if (r && r.error) { $('admEErr').textContent = r.error; if (r.needsKey) { window.admApply({ ...A, keySet:false }); } } else { window.admApply({ ...A, admin:true }); d.close(); toast('You are an admin.', true); } }
      catch (e) { $('admEErr').textContent = e.message; }
      $('admEGo').disabled = false;
    };
    $('admEGo').onclick = go; d.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
    d.showModal(); $('admEK').focus();
  }
  function maybePrompt() {
    const m = me(); if (!m || m.fam || A.keySet) return;
    const ld = $('loginDlg'); if (ld && ld.open) return;
    if (sget(SKIP) === m.team) return;
    if ($('admKeyDlg') && $('admKeyDlg').open) return;
    openSetKey(false);
  }
  setInterval(maybePrompt, 4000);

  // the Admin tab
  const view = $('adminView'); let open = false, busy = false, team = null, hist = [], keyShown = false;
  const msg = t => { const m = $('amMsg'); if (m) m.textContent = t || ''; };
  view.innerHTML = `<div class="tm-wrap">
    <div class="tm-follow" id="amNote"><b>Admin tools.</b> Everything here is checked on the server, so only admins can use it. Use "Member view" in your account menu (your name in the top bar) to see what everyone else sees.</div>
    <div class="tm-msg" id="amMsg" role="status"></div>
    <div class="tm-grid">
      <section class="dv-card tm-card" id="amKey"><h2>Admin key</h2>
        <p class="tm-help">People enter this key when they sign in (or from Team Hub) to become admins. Hold the eye button to see it. Changing it signs every other admin out of admin mode, so they must enter the new key. Anyone can still sign in as a normal member without it.</p>
        <div class="adm-keyrow"><span class="adm-dots" id="amDots" aria-live="polite">&bull;&bull;&bull;&bull;&bull;&bull;&bull;&bull;</span><button type="button" class="adm-eye" id="amEye" aria-label="Hold to show the admin key" title="Hold to show">${EYE}</button></div>
        <div class="tm-set"><label for="amNew">Change the admin key</label>
          <div class="tm-setrow"><input type="text" id="amNew" class="secret" maxlength="64" autocomplete="off" spellcheck="false" placeholder="New key (6+ characters)" data-lpignore="true" data-1p-ignore="true"></div>
          <div class="tm-setrow"><input type="text" id="amNew2" class="secret" maxlength="64" autocomplete="off" spellcheck="false" placeholder="Type it again" data-lpignore="true" data-1p-ignore="true"><button type="button" class="pri" id="amKeySave">Change key</button></div></div>
      </section>
      <section class="dv-card tm-card" id="amLocks"><h2>Page locks</h2>
        <p class="tm-help">A locked page is read-only for everyone who is not an admin: they can still look at everything, but cannot change it. Admins can always edit.</p>
        <div id="amLockList"></div>
        <div class="tm-btns"><button type="button" data-am="lockall">Lock all</button><button type="button" data-am="unlockall">Unlock all</button></div>
      </section>
      <section class="dv-card tm-card tm-wide" id="amFeats"><h2>Team features</h2>
        <p class="tm-help">Switch a feature off to remove it for everyone on the team, admins included. Nobody can turn it back on in their own Settings until you allow it here. Nothing is deleted.</p>
        <div id="amFeatList"></div>
      </section>
      <section class="dv-card tm-card tm-wide" id="amMembers"><h2>Members</h2>
        <p class="tm-help">Sign out makes a person enter the access token again. Remove also takes them off the list (nothing they saved is deleted; they return if they sign in again). Make admin gives their signed-in devices admin rights now; they need the admin key to sign in as an admin later.</p>
        <div id="amMem"></div>
        <div class="tm-btns"><button type="button" data-am="signoutall">Sign out everyone except me</button></div>
      </section>
      <section class="dv-card tm-card" id="amPit"><h2>Pit screen</h2>
        <p class="tm-help">Every other signed-in screen copies the pit screen's event, demo or live mode and demo match. With nobody picked, team screens share what they show. Anyone can stop following on their own device in Team Hub.</p>
        <div class="tm-now" id="amPitNow"></div>
        <div class="tm-set"><label for="amPitSel">Make someone the pit</label><div class="tm-setrow"><select id="amPitSel"></select><button type="button" data-am="pitset">Set</button></div></div>
        <div class="tm-btns"><button type="button" class="pri" data-am="pitme" id="amPitMe">Make this device the pit</button><button type="button" data-am="pitclear" id="amPitClear">Clear the pit</button></div>
      </section>
      <section class="dv-card tm-card" id="amFam"><h2>Family links</h2>
        <p class="tm-help">Making and revoking family links is admin-only. The link list stays in the Team Hub (members never see it).</p>
        <div class="tm-btns"><button type="button" data-am="hub">Open the Team Hub</button></div>
      </section>
      <section class="dv-card tm-card tm-wide" id="amHist"><h2>Activity and undo</h2>
        <p class="tm-help">Every recent change, including admin actions. Admins can undo any change; other members can only undo their own. Undo reverts just that one change.</p>
        <div id="amHistList"></div>
        <div class="tm-btns"><button type="button" data-am="refresh">Refresh</button></div>
      </section>
    </div></div>`;
  holdEye($('amEye'), async () => {
    keyShown = true; $('amDots').textContent = '...';
    try { const r = await call('/api/tadmin/key'); if (keyShown) $('amDots').textContent = r.key == null ? '(no key set)' : r.key; } catch (e) { $('amDots').textContent = e.message; }
  }, () => { keyShown = false; $('amDots').textContent = '\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022'; });
  $('amNew').classList.add('secret'); $('amNew2').classList.add('secret');
  $('amKeySave').onclick = async () => {
    const a = $('amNew').value, b = $('amNew2').value;
    if (a.length < 6 || a.length > 64 || /\s/.test(a)) { msg('The admin key needs 6 or more characters with no spaces.'); return; }
    if (a !== b) { msg('The two boxes do not match.'); return; }
    if (!confirm('Change the admin key?\n\nOther admins are signed out of admin mode and must enter the new key.')) return;
    try { await post('/api/tadmin/key', { key:a }); $('amNew').value = ''; $('amNew2').value = ''; msg('Admin key changed. Other admins must enter the new key.'); panel(true); } catch (e) { msg('Could not change the key: ' + e.message); }
  };
  const lockRows = () => PAGES.map(([k, n, d]) => `<label class="feat"><div><b>${esc(n)}</b><span>${esc(d)}</span></div><span class="sw"><input type="checkbox" data-lock="${esc(k)}"${A.locks[k] ? ' checked' : ''}><i></i></span></label>`).join('');
  const paintLocks = () => { const l = $('amLockList'); if (!l) return; if (l.querySelector(':focus')) { l.querySelectorAll('input[data-lock]').forEach(i => { i.checked = !!A.locks[i.dataset.lock]; }); return; } l.innerHTML = lockRows(); };
  $('amLockList').addEventListener('change', async e => {
    const i = e.target.closest('input[data-lock]'); if (!i) return; i.disabled = true;
    try { const r = await post('/api/tadmin/lock', { page:i.dataset.lock, locked:i.checked }); window.admApply({ ...A, locks:r.locks }); msg((i.checked ? 'Locked ' : 'Unlocked ') + PAGES.find(p => p[0] === i.dataset.lock)[1] + '.'); }
    catch (er) { i.checked = !i.checked; msg('Could not change the lock: ' + er.message); }
    i.disabled = false; paintLocks();
  });
  const paintFeats = () => {
    const l = $('amFeatList'); if (!l) return;
    if (!l.firstChild) l.innerHTML = FEATURES.map(([k, n, d]) => `<label class="feat"><div><b>${esc(n)}</b><span>${esc(d)}</span></div><span class="sw"><input type="checkbox" data-tf="${esc(k)}" aria-label="Allow ${esc(n)} for the team"><i></i></span></label>`).join('');
    l.querySelectorAll('input[data-tf]').forEach(i => { if (!i.disabled) i.checked = !window.featBlocked(i.dataset.tf); });
  };
  $('amFeatList').addEventListener('change', async e => {
    const i = e.target.closest('input[data-tf]'); if (!i) return; const on = i.checked; i.disabled = true;
    try { const r = await post('/api/tadmin/feature', { feature:i.dataset.tf, off:!on }); window.admApply({ ...A, locks:r.locks }); msg(FEATURES.find(f => f[0] === i.dataset.tf)[1] + (on ? ' is allowed again.' : ' is off for the whole team.')); }
    catch (er) { msg('Could not change the feature: ' + er.message); }
    i.disabled = false; paintFeats();
  });
  const paintPanel = () => {
    paintLocks(); paintFeats();
    const m = me(), mid = m ? m.id : '', members = (team && team.members) || [], pit = team && team.pit;
    // age is measured on the server's clock, so a wrong clock on this device doesn't matter
    const seenText = t => { const age = ((team && team.now) || Date.now()) - t; return age < 60000 ? 'Online now' : 'Last seen ' + ago(Date.now() - age); };
    $('amMem').innerHTML = members.length ? members.map(x => { const you = x.name_id === mid, id = esc(x.name_id);
      return `<div class="tm-row tm-mrow"><div><span class="tm-nm"><b>${esc(x.name)}${you ? ' (you)' : ''}</b>${x.admin ? '<span class="tm-badge tm-adm">Admin</span>' : ''}${pit && pit.name_id === x.name_id ? '<span class="tm-badge">PIT</span>' : ''}</span><span>${seenText(x.last_seen)} &middot;${esc(x.devices)} device${x.devices === 1 ? '' : 's'} signed in</span></div>${you ? '<span class="tm-mute">This is you</span>' : `<span class="tm-mbtns"><button type="button" data-am="adm" data-n="${id}" data-v="${x.admin ? 0 : 1}">${x.admin ? 'Remove admin' : 'Make admin'}</button><button type="button" data-am="so" data-n="${id}"${x.devices ? '' : ' disabled'}>Sign out</button><button type="button" data-am="rm" data-n="${id}">Remove</button></span>`}</div>`; }).join('') : '<div class="tm-empty">Nobody yet.</div>';
    const here = !!window.pitInfo?.().isPit, live = pit && window.pitLiveNote?.();
    $('amPitNow').innerHTML = pit ? `<b>${esc(pit.name)}${pit.name_id === mid ? ' (you)' : ''}</b> is the pit screen${here ? ' on this device' : ''}${pit.online ? ' (online now)' : ' (offline)'}.${live ? '<br>' + esc(live) + '.' : ''}` : 'Nobody is the pit right now.';
    $('amPitMe').disabled = here; $('amPitClear').disabled = !pit;
    const sel = $('amPitSel'), cur = sel.value;
    sel.innerHTML = '<option value="">Choose a person...</option>' + members.filter(x => !pit || x.name_id !== pit.name_id).map(x => `<option value="${esc(x.name_id)}">${esc(x.name)}${x.name_id === mid ? ' (you)' : ''}</option>`).join('');
    if ([...sel.options].some(o => o.value === cur)) sel.value = cur;
    const rows = hist.slice(0, 100);
    $('amHistList').innerHTML = rows.length ? rows.map(r => `<div class="tm-h"><div class="tm-hmain"><div class="tm-hwho"><b>${esc(r.name)}</b><span class="tm-area">${esc(AREA[r.k] || 'Other')}</span><span class="tm-when" title="${esc(new Date(r.ts).toLocaleString())}">${ago(r.ts)}</span></div><div class="tm-htxt">${esc(r.text)}</div></div>${r.undone ? `<span class="tm-mute">Undone by ${esc(r.undone)}</span>` : r.undoable ? `<button type="button" data-am="undo" data-id="${esc(r.id)}">Undo</button>` : '<span class="tm-mute">Cannot be undone</span>'}</div>`).join('') : '<div class="tm-empty">No changes yet.</div>';
  };
  async function panel(force) {
    if (!open || (busy && !force) || document.hidden || !window.admTabOn()) return; busy = true;
    try {
      const [t, h] = await Promise.all([call('/api/team'), call('/api/history?limit=100')]);
      team = t; hist = h.rows || []; paintPanel();
    } catch (e) { msg('Could not load the admin panel (' + e.message + ').'); } finally { busy = false; }
  }
  window.admRefresh = () => panel(true);
  setInterval(() => panel(), 6000);
  view.addEventListener('click', async e => {
    const b = e.target.closest('button[data-am]'); if (!b) return; const a = b.dataset.am, n = b.dataset.n;
    const mem = (team && team.members || []).find(x => x.name_id === n), run = async (fn, ok) => { b.disabled = true; try { await fn(); if (ok) msg(ok); b.disabled = false; await panel(true); } catch (er) { b.disabled = false; msg('Could not do that: ' + er.message); } };
    if (a === 'lockall' || a === 'unlockall') { run(async () => { const r = await post('/api/tadmin/lock', { all:true, locked:a === 'lockall' }); window.admApply({ ...A, locks:r.locks }); }, a === 'lockall' ? 'Locked every page.' : 'Unlocked every page.'); }
    else if (a === 'hub') VIEWS.team();
    else if (a === 'refresh') panel(true);
    else if (a === 'undo') { const r = hist.find(x => x.id === +b.dataset.id); if (r) window.teamUndoRow(r.id, b, r, msg); }
    else if (a === 'signoutall') { if (!confirm('Sign out every other device on your team?\n\nEveryone except this device has to enter the access token again. Nothing is deleted.')) return; run(async () => { const r = await post('/api/tadmin/signout-all'); msg('Signed out ' + r.devices + ' other device' + (r.devices === 1 ? '' : 's') + '.'); }); }
    else if (a === 'pitset') { const v = $('amPitSel').value; if (v) run(() => window.pitSet(v), 'Pit screen changed.'); }
    else if (a === 'pitme') run(() => window.pitSet(), 'This device is the pit screen.');
    else if (a === 'pitclear') run(() => window.pitClear(), 'Cleared the pit.');
    else if (mem && a === 'adm') { const on = b.dataset.v === '1'; if (!confirm((on ? 'Make ' : 'Remove admin from ') + mem.name + (on ? ' an admin?' : '?'))) return; run(() => post('/api/tadmin/member-admin', { name_id:n, admin:on }), mem.name + (on ? ' is now an admin.' : ' is no longer an admin.')); }
    else if (mem && a === 'so') { if (!confirm('Sign out all of ' + mem.name + "'s devices?\n\nThey will have to enter the team access token again. Nothing they saved is deleted.")) return; run(async () => { const r = await post('/api/members/signout', { name_id:n }); msg('Signed out ' + mem.name + (r.devices ? ' (' + r.devices + ' device' + (r.devices === 1 ? '' : 's') + ').' : ' (no devices were signed in).')); }); }
    else if (mem && a === 'rm') { if (!confirm('Remove ' + mem.name + ' from the team list?\n\nThey are signed out on every device. Nothing they saved is deleted. They show up again if they sign in with the team access token.')) return; run(() => post('/api/members/remove', { name_id:n }), 'Removed ' + mem.name + '.'); }
  });
  window.adminIsOpen = () => open;
  window.adminSet = v => { v = !!v && window.admTabOn(); if (v === open) return; open = v; view.hidden = !v; syncViewTabs(); if (v) { paintPanel(); panel(true); } };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) panel(); });
  apply();
})();
