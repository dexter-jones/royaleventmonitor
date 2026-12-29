// Sandbox: before the tour starts every team data key is snapshotted (remSbx.snap.v1), a marker (remSbx.v1) blocks every server sync write/read in extras.js,
// then practice data is swapped in (fake event, fake network answers for TBA / Statbotics / scouting apps, fake team data). On finish / skip / Esc / page close the
// snapshot is restored, verified byte for byte, and only then deleted. A leftover marker on the next page load is restored before anything syncs.
// The same tour runs for a logged-out visitor ("Try the demo" on the login screen): no session, no server, and the page reloads back to the login screen at the end.
// Existing-team members on a new device: the first server apply is held (window.__remHold + remGate) until setup ends.
(() => {
  const SEEN = 'remOnb.v1';          // { "team|name": timestamp } per user, kept on this device
  const SBK = 'remSbx.v1';           // marker: a demo is running (extras.js refuses all sync while it exists)
  const SNK = 'remSbx.snap.v1';      // snapshot of the real values of every data key, deleted only after a verified restore
  const PAT = /^(frcTracker\.|frcBat|frcChecklist|frcStaff\.|frcPit\.)/;   // every key the app keeps its data in (never the login session, sync state or the seen flag)
  const LSCFG = 'frcTracker.v1';
  const $q = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));
  const P = x => { try { return JSON.parse(x); } catch { return null; } };
  const lsGet = k => { try { return localStorage.getItem(k); } catch { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); return lsGet(k) === v; } catch { return false; } };
  const lsDel = k => { try { localStorage.removeItem(k); } catch {} };
  const me = () => { try { return window.teamMe ? window.teamMe() : null; } catch { return null; } };
  const uid = m => m ? (m.team + '|' + m.id) : '';
  const seen = () => P(lsGet(SEEN)) || {};
  const isSeen = m => !!seen()[uid(m)];
  const markSeen = m => { if (!m) return; const o = seen(); o[uid(m)] = Date.now(); lsSet(SEEN, JSON.stringify(o)); };
  const small = () => innerWidth <= 640;
  const coarse = () => { try { return matchMedia('(pointer:coarse)').matches; } catch { return false; } };
  const reduced = () => { try { return matchMedia('(prefers-reduced-motion:reduce)').matches; } catch { return false; } };
  const vis = e => !!e && !e.hidden && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const toast = t => { try { if (typeof showToast === 'function') showToast(t); } catch {} };
  const nObj = o => Object.keys(o || {}).length;
  const typing = () => { const a = document.activeElement; return !!a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable); };

  // sandbox: snapshot / restore
  const dataKeys = () => { const o = []; try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && PAT.test(k)) o.push(k); } } catch {} return o; };
  function restoreSnap() {
    const snap = P(lsGet(SNK)); if (!snap || !snap.keys) return false;
    for (let attempt = 0; attempt < 2; attempt++) {
      let ok = true;
      for (const k of Object.keys(snap.keys)) {
        const v = snap.keys[k];
        try { if (v == null) { if (lsGet(k) != null) localStorage.removeItem(k); } else if (lsGet(k) !== v) localStorage.setItem(k, v); } catch {}
        if (lsGet(k) !== v) ok = false;   // verify every key byte for byte
      }
      if (snap.pat) dataKeys().forEach(k => { if (!(k in snap.keys)) { try { localStorage.removeItem(k); } catch {} if (lsGet(k) != null) ok = false; } });   // keys the demo created
      if (ok) { lsDel(SBK); lsDel(SNK); return lsGet(SBK) == null; }   // marker first, snapshot last: a crash in between never leaves a marker without its snapshot
    }
    return false;
  }
  // a tab closed or crashed mid-demo: put the real data back before anything can sync, then reload so every page module reads it
  (function recover() {
    if (lsGet(SBK) == null) return;
    window.__remSandbox = true;
    const had = !!lsGet(SNK), ok = restoreSnap();
    if (!had) lsDel(SBK);
    if (ok || !had) { window.__remSandbox = false; setTimeout(() => location.reload(), 0); }
  })();

  // who counts as a brand-new team
  const emptyVal = raw => {
    if (raw == null || raw === '') return true;
    const j = typeof raw === 'string' ? P(raw) : raw; if (j == null) return true;
    if (Array.isArray(j)) return j.length === 0;
    if (typeof j === 'object') return Object.values(j).every(v => v == null || v === '' || (Array.isArray(v) && !v.length) || (typeof v === 'object' && !Object.keys(v).length));
    return false;
  };
  const ckDefault = ck => !ck || (((ck.issues || []).length === 0) && (ck.items || []).every(i => !i.ok) && (ck.items || []).length <= 7);
  // A team with nothing set up yet on this device: no event or key chosen and every saved team page is empty or still the starter default.
  function brandNewTeam() {
    try {
      if (typeof cfg !== 'undefined' && cfg && (cfg.event || cfg.key)) return false;
      if (!ckDefault(P(lsGet('frcChecklist')))) return false;
      return ['frcBatteries', 'frcStaff.v1', 'frcTracker.drive.v1', 'frcTracker.show.v1', 'frcTracker.robot.v1', 'frcPit.layouts.v1', 'frcTracker.pick.v1', 'frcTracker.qrscout.v1', 'frcTracker.scoutApps.v1', 'frcTracker.otherApp.v1', 'frcTracker.pitScout.v1', 'frcTracker.practice.v1'].every(k => emptyVal(lsGet(k)));
    } catch { return false; }
  }
  const rowEmpty = r => r.key === 'frcChecklist' ? ckDefault(P(r.value)) : r.key === 'frcTracker.live.v1' ? true : emptyVal(r.value);

  // holding the first apply of team data for an existing team's new device
  let holdUid = '', holdAt = 0;
  const release = () => { window.__remHold = false; holdAt = 0; try { window.remSyncKick && window.remSyncKick(); } catch {} };
  // called by extras.js with every pull result before it is applied; false = do not apply (yet)
  window.remGate = async d => {
    try {
      const m = me(); if (!m || m.fam) return true;
      if (window.__remSandbox || lsGet(SBK) != null) return false;
      if (isSeen(m)) { window.__remHold = false; return true; }
      if (typeof cfg !== 'undefined' && cfg && cfg.demo) return true;
      if (holdUid === uid(m)) return !window.__remHold;
      holdUid = uid(m);
      const rowsEmpty = (d && Array.isArray(d.rows) ? d.rows : []).every(rowEmpty);
      let members = 2;
      try {
        const s = P(lsGet('frcTeam.session.v1')), r = await fetch('/api/members', { headers:{ authorization:'Bearer ' + (s ? s.sid : '') } });
        if (r.ok) { const j = await r.json(); members = (j.members || []).length || 2; }
      } catch {}
      if (rowsEmpty && brandNewTeam() && members <= 1) { markSeen(m); return true; }   // brand-new team: straight to the default screen
      window.__remHold = true; holdAt = Date.now(); return false;                       // existing team, first time here: welcome first, data after
    } catch { window.__remHold = false; return true; }   // anything odd: populate
  };

  // PRACTICE WORLD: a made-up event (30 teams, 30 qualification matches) that every part of the app can read
  const rng = seed => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  const NICK = ['Circuit Breakers', 'Gear Heads', 'Voltage Vikings', 'Bolt Brigade', 'Titanium Tigers', 'Rocket Raccoons', 'Cyber Wolves', 'Torque Titans', 'Neon Knights', 'Pixel Pirates', 'Servo Squad', 'Lunar Llamas', 'Iron Owls', 'Copper Comets', 'Mech Mantis', 'Turbo Turtles', 'Static Shock', 'Quantum Quills', 'Alloy Avengers', 'Binary Bears', 'Pneumatic Pandas', 'Wired Wizards', 'Photon Phoenix', 'Cobalt Crew', 'Hydra Hackers', 'Magnet Mavericks', 'Ratchet Rangers', 'Thunder Tread', 'Zenith Zebras'];
  const EV = '2026demo';
  let W0 = null;
  function world(us, usNick) {
    if (W0 && W0.us === us) return W0;
    let R, nums, groups, at;
    for (let seed = 5842, tries = 0; ; seed++, tries++) {   // find a schedule where our first match is early and the next one a few matches later
      R = rng(seed); nums = [us]; for (let n = 9101; nums.length < 30; n++) if (String(n) !== us) nums.push(String(n));
      groups = [];
      for (let p = 0; p < 6; p++) { const a = nums.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } for (let j = 0; j < 5; j++) groups.push(a.slice(j * 6, j * 6 + 6)); }
      at = []; groups.forEach((g, i) => { if (g.includes(us)) at.push(i + 1); });
      if ((at[0] >= 3 && at[0] <= 5 && at[1] - at[0] >= 4) || tries > 120) break;
    }
    const str = {}, nick = {}; nums.forEach((n, i) => { str[n] = n === us ? 0.66 : 0.15 + R() * 0.8; nick[n] = n === us ? (usNick || 'Your Team') : NICK[(i - 1 + NICK.length) % NICK.length]; });
    const t0 = Math.floor(Date.now() / 1000) - 3600, rec = {}, rps = {}; nums.forEach(n => { rec[n] = [0, 0, 0]; rps[n] = 0; });
    const matches = groups.map((g, i) => {
      const n = i + 1, red = g.slice(0, 3), blue = g.slice(3), mean = a => a.reduce((s, x) => s + str[x], 0) / 3;
      const rs = Math.round(28 + 100 * mean(red) + (R() - .5) * 26), bs = Math.round(28 + 100 * mean(blue) + (R() - .5) * 26), win = rs > bs ? 'red' : bs > rs ? 'blue' : '';
      red.forEach(x => { const r = rec[x]; if (win === 'red') { r[0]++; rps[x] += 2; } else if (win === 'blue') r[1]++; else { r[2]++; rps[x]++; } });
      blue.forEach(x => { const r = rec[x]; if (win === 'blue') { r[0]++; rps[x] += 2; } else if (win === 'red') r[1]++; else { r[2]++; rps[x]++; } });
      const t = t0 + i * 420, side = a => ({ team_keys:a.map(x => 'frc' + x), score:0, surrogate_team_keys:[], dq_team_keys:[] });
      const m = { key:EV + '_qm' + n, comp_level:'qm', set_number:1, match_number:n, event_key:EV, alliances:{ red:side(red), blue:side(blue) }, winning_alliance:win, time:t, predicted_time:t, actual_time:t + 120, videos:[] };
      m.alliances.red.score = rs; m.alliances.blue.score = bs; return m;
    });
    const order = nums.slice().sort((a, b) => rps[b] - rps[a] || str[b] - str[a]);
    const rankings = { sort_order_info:[{ name:'Ranking Score', precision:2 }, { name:'Cargo', precision:0 }], extra_stats_info:[],
      rankings:order.map((n, i) => ({ rank:i + 1, team_key:'frc' + n, record:{ wins:rec[n][0], losses:rec[n][1], ties:rec[n][2] }, matches_played:6, dq:0, sort_orders:[+(rps[n] / 6).toFixed(2), Math.round(str[n] * 60)], extra_stats:[] })) };
    const oprs = {}, dprs = {}, ccwms = {};
    nums.forEach(n => { const o = 8 + str[n] * 46 + (R() - .5) * 6, d = 22 - str[n] * 12 + (R() - .5) * 5; oprs['frc' + n] = +o.toFixed(2); dprs['frc' + n] = +d.toFixed(2); ccwms['frc' + n] = +(o - d + 20).toFixed(2); });
    const teamObj = n => ({ key:'frc' + n, team_number:+n, nickname:nick[n] || 'Practice Team', name:'Practice Robotics Booster Club', city:'Anytown', state_prov:'Florida', country:'USA', rookie_year:2010 + (+n % 14), website:'' });
    const teams = nums.map(teamObj);
    const info = { key:EV, name:'Practice Regional', short_name:'Practice', year:2026, event_code:'demo', event_type:0, city:'Anytown', state_prov:'Florida', country:'USA', start_date:'2026-03-12', end_date:'2026-03-14', webcasts:[], week:1 };
    const sb = nums.map(n => { const e = 12 + str[n] * 58 + (R() - .5) * 5, ru = rec[n]; return { team:+n, epa:{ total_points:{ mean:+e.toFixed(1), sd:+(4 + R() * 5).toFixed(1) }, stats:{ start:+(e * (.82 + R() * .2)).toFixed(1), pre_elim:+e.toFixed(1) }, breakdown:{ auto_points:+(e * .22).toFixed(1), teleop_points:+(e * .6).toFixed(1), endgame_points:+(e * .18).toFixed(1) } }, record:{ qual:{ wins:ru[0], losses:ru[1], ties:ru[2], rank:order.indexOf(n) + 1 } } }; });
    const NOTES = ['Fast cycles, steady driver.', 'Plays defense well.', 'Missed shots when rushed.', 'Strong climb every match.', 'Great auto, slower in teleop.'];
    const rows = [], csv = ['match,team,scouter,timestamp,auto points,teleop points,climb points,defense skill,driver skill,cycle time,climbs,comments'];
    const SC = [['Maya', us], ['Ethan', us], ['Priya', us], ['Riley', '254'], ['Sam', '1678'], ['Alex', '148']];
    nums.forEach((n, ti) => {
      const mm = [], gi = []; groups.forEach((g, i) => { if (g.includes(n)) gi.push(i + 1); });
      gi.slice(0, 3).forEach((mn, k) => {
        const s = str[n], f = () => (R() - .5) * .3, now = Date.now() - (6 - k) * 600000;
        const ent = { metadata:{ team:n, match:{ level:'qm', number:mn }, timestamp:now }, server:{ timestamp:now }, abilities:{ 'can climb':s > .4 }, counters:{ 'auto scored':Math.max(0, Math.round(s * 5 + f() * 4)), 'teleop scored':Math.max(0, Math.round(s * 16 + f() * 10)), 'endgame points':[0, 4, 8, 12][Math.min(3, Math.floor(s * 4 + R() * .8))] }, ratings:{ 'defense':Math.max(1, Math.min(5, Math.round(1 + s * 3 + R() * 1.4))), 'driver skill':Math.max(1, Math.min(5, Math.round(1 + s * 3.4 + R()))) }, timers:{ 'cycle time':+(19 - s * 9 + f() * 4).toFixed(1) }, data:{ notes:R() < .4 ? NOTES[(ti + k) % NOTES.length] : '' } };
        rows.push(ent);
        const sc = SC[(ti + k) % SC.length], our = sc[1] === us && (ti + k) % 2 === 0, who = our ? SC[(ti + k) % 3] : SC[3 + ((ti + k) % 3)];
        csv.push([mn, n, who[0] + ' (' + who[1] + ')', now, ent.counters['auto scored'], ent.counters['teleop scored'], ent.counters['endgame points'], ent.ratings.defense - 1, ent.ratings['driver skill'] - 1, Math.round(ent.timers['cycle time'] * 1000), ent.abilities['can climb'], '"' + (ent.data.notes || '').replace(/"/g, '') + '"'].join(','));
      });
    });
    const news = () => [{ k:'a', t:'Qualification ' + (at[0] + 6) + ' is delayed about 5 min (field reset).', at:Date.now() }, { k:'p', t:'Looking for a spare 3/8 inch wrench', team:nums[7], at:Date.now() - 1000 }];
    return (W0 = { us, ev:EV, nums, info, matches, rankings, oprs:{ oprs, dprs, ccwms }, teams, teamObj, sb, tps:rows, csv:csv.join('\n'), news, first:at[0], second:at[1], step0:at[0], find:nums[5] });
  }

  // fake network: while the demo runs nothing leaves this computer and nothing real is read
  let realFetch = null, realCall, netOn = false;
  const jres = (x, status) => new Response(JSON.stringify(x), { status:status || 200, headers:{ 'content-type':'application/json' } });
  function tbaAnswer(path, w) {
    const e = '/event/' + EV; let m;
    if (path === e || path === e + '/simple') return w.info;
    if (path === e + '/matches') return w.matches;
    if (path === e + '/rankings') return w.rankings;
    if (path === e + '/oprs') return w.oprs;
    if (path === e + '/teams' || path === e + '/teams/simple') return w.teams;
    if ((m = /^\/team\/frc(\d+)\/simple$/.exec(path))) return w.teamObj(m[1]);
    if (/^\/team\/frc\d+\/media\/\d+$/.test(path) || /^\/team\/frc\d+\/events\/\d+\/simple$/.test(path)) return [];
    return undefined;
  }
  function netOnFor(w) {
    if (netOn) return; netOn = true; realFetch = window.fetch.bind(window); realCall = window.teamCall;
    window.fetch = function (input, init) {
      let url; try { url = new URL(typeof input === 'string' ? input : (input && input.url) || String(input), location.href); } catch { return Promise.reject(new TypeError('Practice mode: bad address')); }
      const h = url.hostname, p = url.pathname;
      if (h === 'www.thebluealliance.com') { const a = tbaAnswer(p.replace(/^\/api\/v3/, ''), w); return Promise.resolve(a === undefined ? jres({ Error:'Practice mode' }, 404) : jres(a)); }
      if (h === 'api-statbotics.popcornpenguins.com') return Promise.resolve(jres(w.sb));
      if (h === 'api.thepurplestandard.com') return Promise.resolve(jres(w.tps));
      if (h === 'frc.nexus') return Promise.resolve(jres({ error:'Practice mode' }, 404));
      if (url.origin === location.origin && !/^\/api\//.test(p)) return realFetch(input, init);   // the page's own files
      return Promise.resolve(jres({ error:'Practice mode: nothing is sent or saved on the server' }, 503));   // every /api call and anything else: refused, nothing leaves this computer
    };
    window.teamCall = path => /^\/api\/tpw\/data/.test(String(path)) ? Promise.resolve({ csv:w.csv }) : Promise.reject(new Error('Practice mode'));
  }
  function netOff() { if (!netOn) return; netOn = false; if (realFetch) window.fetch = realFetch; if (realCall) window.teamCall = realCall; }
  window.__remDemoNx = nx => { if (window.__remSandbox && W0 && nx) nx.news = W0.news(); };   // app.js calls this after every replay rebuild: fake field announcements

  // practice team data
  const pad2 = n => String(n).padStart(2, '0');
  function dummy() {
    const now = Date.now(), M = 60000, H = 3600000, dt = new Date(), day = dt.getFullYear() + '-' + pad2(dt.getMonth() + 1) + '-' + pad2(dt.getDate());
    const bats = [1, 2, 3, 4, 5].map(n => ({ id:'dm' + n, name:'Battery ' + n })), log = [];
    const prof = [[.014, 105, 10.8, 12.1, 0], [.017, 102, 10.2, 11.8, 0], [.029, 96, 8.7, 11.0, 1], [.019, 110, 9.9, 11.5, 0], [.015, 108, 10.6, 12.0, 0]];
    bats.forEach((b, i) => {
      const p = prof[i]; log.push({ t:now - 6 * H + i * M, b:b.id, k:'chk', p:p[1], r:p[0] });
      for (let k = 0; k < 3; k++) log.push({ t:now - (5 - k) * H + i * 7 * M, b:b.id, k:'mat', f:+(p[2] - k * .1).toFixed(2), a:+(p[3] - k * .05).toFixed(2), br:p[4] && k === 2 ? 1 : 0, d:150 });
    });
    log.push({ t:now - 3 * H, b:'dm2', k:'in' }, { t:now - 2.8 * H, b:'dm2', k:'out' }, { t:now - 40 * M, b:'dm4', k:'chg', c:1 }, { t:now - 25 * M, b:'dm5', k:'chg', c:2 });
    log.sort((a, b) => a.t - b.t);
    const ck = { on:true, lead:2, key:'', items:['Battery', 'Bumpers', 'Radio', 'Code', 'Hardware', 'Pneumatics', 'Drive train'].map((n, i) => ({ id:'i' + i, name:n, ok:i === 0 || i === 1 || i === 3 || i === 6 })),
      issues:[{ id:'x1', name:'Loose intake belt', st:'hold', t:now }], rem:[] };
    const names = ['Maya', 'Ethan', 'Priya', 'Jordan', 'Sofia', 'Lucas'], p = {};
    names.forEach((n, i) => { p['dp' + (i + 1)] = { n, t:[i < 3 ? 'Pit' : 'Scouting'] }; });
    const staff = { p, pit:{}, ps:{}, st:{}, sf:{ 1:{ sf:'dp6' } }, cfg:{ q:30 }, ar:{},
      sh:{ dsh1:{ p:'dp1', a:'pit', d:day, s:0, e:0, q:1 }, dsh2:{ p:'dp2', a:'ps', d:day, s:0, e:0, q:1 }, dsh3:{ p:'dp3', a:'pit', d:day, s:0, e:0, q:2 }, dsh4:{ p:'dp1', a:'pit', d:day, s:0, e:0, q:3 } } };
    return { frcBatteries:JSON.stringify({ bats, log }), frcChecklist:JSON.stringify(ck), 'frcStaff.v1':JSON.stringify(staff), 'frcStaff.ui.v1':JSON.stringify({ sec:'drive', n:6 }),
      'frcTracker.pick.v1':JSON.stringify({ ev:EV, taken:{}, dnp:{} }), 'frcTracker.status.v1':JSON.stringify({ key:'', v:'pit' }), 'frcTracker.scoutTool.v1':'table' };
  }
  // keys the demo wants gone (so every part starts from its defaults)
  const WIPE = ['frcTracker.past.v1', 'frcTracker.sbCache.v1', 'frcTracker.rankmove.v1', 'frcTracker.live.v1', 'frcTracker.drive.v1', 'frcPit.layouts.v1', 'frcBatStyle'];
  function cfgPatch(w, guest) {
    const o = Object.assign({}, P(lsGet(LSCFG)) || {}, { key:'demo', event:'', team:w.us, demo:true, demoEvent:w.ev, demoReal:false, speed:3600, start:w.step0 + 1, alert:2, nexus:'demo', tpw:'demo', stream:'', greenlight:'', poll:30 });
    if (guest) o.features = {};   // a signed-out visitor sees every part, whatever a previous team switched off on this computer
    return o;
  }

  // readers used to check that the user really did each action
  const bat = () => P(lsGet('frcBatteries')) || { bats:[], log:[] };
  const nEv = k => (bat().log || []).filter(e => e.k === k).length;
  const ckd = () => P(lsGet('frcChecklist')) || { items:[], issues:[] };
  const stf = () => P(lsGet('frcStaff.v1')) || {};
  const open = id => { const e = document.getElementById(id); return !!e && !e.hidden; };
  const nSlots = () => Object.values(stf().st || {}).reduce((a, r) => a + nObj(r), 0);
  const nOf = pid => Object.values(stf().st || {}).reduce((a, r) => a + Object.values(r || {}).filter(x => x === pid).length, 0);
  const lamp = () => { const l = $q('#lamps .lamp.on'); return l ? l.textContent.trim().toUpperCase() : ''; };
  const pitRoot = () => { const h = document.getElementById('pitHost'); return h && h.shadowRoot; };
  const $p = s => { const r = pitRoot(); return r ? r.querySelector(s) : null; };
  const lockedNow = k => { const m = me(); if (!m) return false; if (k === 'schedule') return !!(m.ro || m.fam); try { return !!(window.pageLocked && window.pageLocked(k)); } catch { return false; } };
  const goTab = sel => { const b = typeof sel === 'string' ? $q(sel) : sel; if (b && !b.classList.contains('active')) { try { b.click(); } catch {} } };   // opens a tab only if it is not already the open one: clicking the open tab flips back to the previous view
  const clickIf = sel => { const b = typeof sel === 'string' ? $q(sel) : sel; if (b) { try { b.click(); } catch {} } };
  const nextQ = () => { const r = $q('#driveView .st-r.next') || $q('#driveView .st-r:not(.played)'); return r ? +r.dataset.rq : 0; };
  const slotEl = (q, k) => $q('#driveView [data-drop="slot"][data-q="' + q + '"][data-k="' + k + '"]');
  const chipEl = pid => $q('#driveView .st-chip[data-pid="' + pid + '"][data-src="pool"]');
  const lastVis = (q, k, n) => { for (let i = n; i >= 0; i--) { const e = slotEl(q + i, k), b = e && e.getBoundingClientRect(); if (b && b.bottom < innerHeight - 4 && b.top > 0) return e; } return slotEl(q, k); };
  const nameOf = pid => ((stf().p || {})[pid] || {}).n || 'them';
  const playTo = () => { try { const ms = sortMatches(lastMatches), mine = ms.filter(m => sideOf(m, curTeam())), nx2 = mine.find(m => !done(m)); if (nx2) demoSkip(ms.indexOf(nx2) - demo.step); } catch {} };
  const rewind = () => { try { demoSkip((W0 ? W0.step0 : 0) - demo.step); } catch {} };
  const pitSel = () => { const r = $p('#selring'); return r ? (r.style.display === 'none' ? '' : r.getAttribute('x') + ',' + r.getAttribute('y')) : ''; };
  const pitView = () => { const l = $p('#layer'); return l ? l.getAttribute('transform') : ''; };

  // THE TOUR: chapters and steps
  // t: selector / element / function returning element(s) to spotlight (several = several holes, u:true = one box around all).
  // btn: info step with a Next button. ok(): done check. watch(): done when its value changes. act: extra buttons in the card.
  // hint: { path: () => [elements] } animated ghost cursor. lock: page lock that turns the step into plain info. opt: skip silently when the target is not there.
  const CHAPTERS = [
    { id:'match', name:'Match Tracker', blurb:'The pit screen: next match, queue timer, alliance, checklist.', avail:() => true,
      open:() => { clickIf('#tabMatch'); },
      ready:() => { try { return !!demo.matches && lastMatches.length > 0 && !/^Loading/.test($('status').textContent); } catch { return true; } },
      steps:[
        { h:'Your Match Tracker', p:'This is the screen you leave up in the pit. It shows what is coming, where you should be, and what needs doing. Everything here is practice data from a made-up event, so click freely. We will point at each part.', btn:'Let\u2019s go' },
        { h:'Your next match', p:'The big box is your next match: its number, the time, and how many matches away it is. You will use this box in a moment.', t:'#nextCard', btn:'Next' },
        { h:'Countdown and queue timer', p:'Under the match number you get the time, the matches left, and when to head to the queue. The box fills as queue time gets close and flashes when it is time to go.', t:() => [$q('#ourTime'), $q('#ourAway'), $q('#ourQueue')].filter(Boolean), u:true, btn:'Next' },
        { h:'Alliance color and teams', p:'The top of this box shows red or blue, and your station. Below it are your partners and opponents, with their event rank in front of each number. When your color changes, the tracker tells you to swap bumpers.', t:'#teamsCard', btn:'Next' },
        { h:'Say you are in the queue', p:'Click the match box to switch from <b>At pit</b> to <b>Queuing</b>. The light below it shows At pit, Queuing or In match, so the whole team can see where you are.', t:'#nextCard', lock:'tracker', ok:() => lamp().indexOf('QUEUING') >= 0,
          hint:{ path:() => [$q('#nextCard')] } },
        { h:'Watch it turn into In match', p:'In a real event this flips by itself when your match goes on the field. In practice mode, press <b>Play to our match</b> (or the \u25B6 button in the top bar) to move the replay forward.', t:() => [$q('#nextCard'), $q('#demoHdr')].filter(Boolean),
          ok:() => lamp().indexOf('IN MATCH') >= 0, act:[{ label:'Play to our match', fn:playTo }] },
        { h:'On the field now, last result, rank', p:'This box shows the match on the field, your last result, and your rank. Wins trigger confetti, and the rank arrow shows how far you moved.', t:'#curCard', btn:'Next', enter:rewind },
        { h:'Announcements', p:'Field announcements, reminders and parts requests slide through this strip. These are practice messages.', t:'#nxNews', opt:true, btn:'Next' },
        { h:'The pit checklist', p:'Every red box is a job to finish before you queue. Tap one to turn it green. The boxes start over each match, and fix-list items sit underneath.', t:'#chk', lock:'tasks', opt:true, watch:() => $$('#chk .ckb.grn').length },
        { h:'The livestream', p:'The event stream plays here. Paste your stream link in Settings and it shows up.', t:'#stream', opt:true, btn:'Next', enter:() => {} },
        { h:'Make it look like you', p:'Open the <b>Appearance</b> menu at the top.', t:'#btnLook', ok:() => { const m = $q('#lookMenu'); return !!m && !m.hidden; } },
        { h:'Themes, layout and text size', p:'Pick a theme and your team colors, switch light or dark, change the layout, and make the text bigger for a TV across the room. Try a few, they apply instantly and stay on this device. Press Next when you are done.', t:() => [$q('#lookMenu'), ...document.querySelectorAll('[role=listbox]')], btn:'Next', live:true, u:true, leave:() => { try { const m = $q('#lookMenu'); if (m && !m.hidden) $q('#btnLook').click(); } catch {} } },
        { h:'Settings, refresh and fullscreen', p:'<b>Settings</b> holds your team\u2019s API key, event and stream. <b>Refresh</b> reloads the data, and <b>Fullscreen</b> hides everything else for the pit TV.', t:() => [$q('#btnRefresh'), $q('#btnSettings'), $q('#btnFS')].filter(Boolean), u:true, btn:'Next' }
      ] },

    { id:'data', name:'Data', blurb:'Every stat source blended into one rating per team.', avail:() => tabOn('#btnScout'),
      open:() => { goTab('#btnScout'); },
      ready:() => !!$q('#scTable tbody tr[data-team]') && !/Loading/.test(($q('#scBar') || {}).textContent || ''),
      steps:[
        { h:'The Data tab', p:'Data pulls every stat source into one place and blends them into a single rating per team, so picking alliances and planning matches is faster. The numbers here are made up.', btn:'Next' },
        { h:'Sources', p:'Each box is a source: The Blue Alliance (rank, OPR), Statbotics (EPA), Purple Warehouse (our scouts and other teams\u2019 scouts) and Purple Standard (other scouting apps). The line under each name shows how much data it found.', t:'#scBar', btn:'Next' },
        { h:'Switch a source off', p:'Click <b>The Blue Alliance</b> to turn it off. Every rating recalculates without it.', t:'.sx[data-src="tba"]', watch:() => $$('#scBar .sx').map(c => c.className).join('|') },
        { h:'And back on', p:'Click it again to bring it back.', t:'.sx[data-src="tba"]', watch:() => $$('#scBar .sx').map(c => c.className).join('|') },
        { h:'Weight a source', p:'Drag the <b>Statbotics</b> slider. A bigger weight means that source counts more in every team\u2019s combined rating.', t:'.sx[data-src="sb"]', watch:() => { const i = $q('input[data-w="sb"]'); return i ? i.value : ''; } },
        { h:'Our next match', p:'Here is your next match with each alliance\u2019s combined rating and the win chance it adds up to. It updates after every match.', t:'#scOurs', btn:'Next' },
        { h:'The team table', p:'One row per team: rank, record, OPR, EPA, scouting and the <b>Rating</b> that blends them all. Type in the filter to find a team, and your own row is highlighted.', t:'#scTB', btn:'Next', enter:() => { try { const b = $q('.sc-tabs [data-tool="table"]'); if (b && !b.classList.contains('on')) b.click(); } catch {} } },
        { h:'Sort the table', p:'Click the <b>#</b> heading to sort by rank. Click any heading to sort by it.', t:'#scTable th[data-sort="rank"]', enter:() => { try { const b = $q('.sc-tabs [data-tool="table"]'); if (b && !b.classList.contains('on')) b.click(); } catch {} }, watch:() => { const h = $q('#scTable th.on'); return h ? h.dataset.sort : ''; } },
        { h:'Open a team', p:'Click any team\u2019s row to see everything we know about it.', t:'#scTB', ok:() => { const p = $q('#scPanel'); return !!p && !p.hidden; } },
        { h:'The team panel', p:'The panel shows how each source rates the team, the combined rating, every scouting entry, their matches here and more. Teams in your next match show colored by side.', t:'#scPanel', btn:'Next', leave:() => { try { clickIf('#scPanel [data-act="close"]'); } catch {} } },
        { h:'Compare teams', p:'The tabs under the sources are the tools. Open <b>Compare teams</b>.', t:'.sc-tabs [data-tool="compare"]', ok:() => !!$q('.sc-tabs [data-tool="compare"].on') },
        { h:'Compare your next match', p:'Press <b>Next match</b> to line up the six robots in your next match, side by side.', t:'#scCmp [data-act="cmpnext"]', watch:() => { const c = $('scCmp'); return c ? c.innerHTML.length : 0; } },
        { h:'Alliance builder', p:'Open <b>Alliance builder</b>. It adds up two alliances\u2019 ratings and shows who is favored.', t:'.sc-tabs [data-tool="ally"]', ok:() => !!$q('.sc-tabs [data-tool="ally"].on') },
        { h:'Fill in your best alliance', p:'Press <b>Us + best picks</b> to drop in the two strongest teams still available.', t:'#scAlly [data-act="allypick"]', watch:() => { const c = $('scAlly'); return c ? c.innerHTML.length : 0; } },
        { h:'Pick list', p:'Open <b>Pick list</b>. It ranks every team for alliance selection.', t:'.sc-tabs [data-tool="pick"]', ok:() => !!$q('.sc-tabs [data-tool="pick"].on') },
        { h:'Mark a team as taken', p:'During alliance selection, press <b>Taken</b> on a team that another alliance picked. It drops off the list.', t:'#scPick [data-pick="taken"]', watch:() => $$('#scPick [data-pick^="un"]').length },
        { h:'More tools', p:'There is more: <b>All matches</b>, <b>Projected standings</b>, <b>Leaders</b>, <b>Scouting notes</b>, <b>Coverage</b> (who has been scouted) and <b>Recent entries</b>. Click through them any time.', t:'.sc-tabs', btn:'Next' }
      ] },

    { id:'pit', name:'Pit Map', blurb:'Find any team\u2019s pit and zoom around the venue.', avail:() => tabOn('#btnPit'),
      open:() => { goTab('#btnPit'); },
      ready:() => !!$p('.pitg') && !!$q('#find'),
      steps:[
        { h:'The Pit Map', p:'The Pit Map shows every pit at the venue so you can find a team before a match, visit a partner, or scout an opponent. At a real event the layout comes from Nexus or a saved layout. Here it is a practice layout.', t:'#pitHost', btn:'Next' },
        { h:'Find a team', p:'Type a team number or name in the box at the top, for example <b>{FIND}</b>, and press Enter. Everyone else dims and the map jumps to that pit.', t:'#find', ok:() => pitSel() !== '', hint:{ path:() => [$q('#find')] } },
        { h:'Team details', p:'The side panel shows the team\u2019s name, pit address, rank and photo when there is one.', t:() => { const c = $p('#selCard'); return vis(c) ? c : $p('#sheetBtn'); }, btn:'Next' },
        { h:'Find us', p:'Press <b>Find us</b> to jump to your own pit from anywhere on the map.', t:'#bUs', watch:() => pitView() + '|' + pitSel() },
        { h:'Zoom in and out', p:'Press <b>+</b> to zoom in. Use <b>\u2212</b> to zoom out, or scroll and pinch on the map.', t:'#bIn', watch:() => pitView() },
        { h:'Whole map', p:'Press <b>Fit</b> to see the whole venue again.', t:'#bFit', watch:() => pitView() },
        { h:'Click a pit', p:'Click any pit on the map to see who is there.', t:() => { const r = pitRoot(); return r ? r.querySelector('#svg') || r.querySelector('svg') : null; }, watch:() => pitSel() },
        { h:'Your next match', p:'This card lists your alliance and opponents with their pit addresses. Click a name to jump to that pit.', t:() => { const c = $p('#nextCard'); return vis(c) ? c : $p('#sheetBtn'); }, btn:'Next' }
      ] },

    { id:'sched', name:'Schedule and scouting', blurb:'Plan the drive team, pit crew and scouts. Drag names onto the board.', avail:() => tabOn('#btnDrive'),
      open:() => { goTab('#btnDrive'); },
      ready:() => !!$q('#driveView .st-seg'),
      steps:[
        { h:'The Schedule', p:'Plan who drives, who works the pit and who scouts every match. Four boards share one list of people: <b>Drive</b>, <b>Pit</b>, <b>Scouting</b> and <b>People</b>.', t:'#driveView .st-seg', btn:'Next' },
        { h:'People', p:'Open the <b>People</b> board. Everyone helping at the event lives here.', t:'#driveView [data-s="sec"][data-v="people"]', ok:() => !!$q('#driveView .st-ppl'), lock:'schedule' },
        { h:'The people list', p:'Add names, tag them (Drive, Pit, Scouting), and link them to logins so messages reach their phones. Tap a name to see their whole schedule.', t:'#driveView .st-ppl', btn:'Next' },
        { h:'The Pit board', p:'The <b>Pit</b> board has one row per match with columns for pit crew, pit scouting and safety. Open it.', t:'#driveView [data-s="sec"][data-v="pit"]', ok:() => !!$q('#driveView #stBoard'), lock:'schedule' },
        { h:'Put someone in the pit', p:'Tap an empty <b>Pit crew</b> box (the +), then choose a person. They are now scheduled for that match.', t:() => $q('#stHost .st-sheet') || $q('#stBoard .pm-r.foc .pm-c.em[data-a="pit"]') || $q('#stBoard .pm-c.em[data-a="pit"]'), lock:'schedule',
          watch:() => nObj(stf().sh) + nObj(stf().sf), leave:() => { clickIf('#stHost [data-h="close"]'); } },
        { h:'One person\u2019s schedule', p:'Tap the small <b>&#9636;</b> schedule icon next to any name to open their whole schedule in a side panel.', t:() => $q('#sdDrawer .sd-dr') || [...document.querySelectorAll('#driveView [data-who]')], ok:() => !!$q('#sdDrawer .sd-dr') },
        { h:'Their whole schedule', p:'Every match and shift for this person, in time order, with the day headers and any clashes marked. Use it to double-check someone before a match. Close it with the X, or press Next.', t:'#sdDrawer .sd-dr', btn:'Next', opt:true, leave:() => { clickIf('#sdDrawer .sd-x'); } },
        { h:'The Scouting board', p:'Open the <b>Scouting</b> board. It has a slot for each of six scouts in every match: Red 1 to Blue 3.', t:'#driveView [data-s="sec"][data-v="scout"]', ok:() => !!$q('#driveView .st-scout'), lock:'schedule' },
        { h:'How the board works', p:'<b>People to place</b> is on the left, the matches are in the middle, and the tools are on top. The next match is marked. Put a person in a slot and they scout that robot.', t:() => [$q('#driveView .st-poolc'), $q('#stBoard'), $q('#driveView .st-tb')].filter(Boolean), btn:'Next' },
        { h:'Drag a name onto a slot', p:'Drag <b>{N1}</b> from the list onto <b>Red 1</b> of the next match. Press, move, let go.', pt:'Touch and hold <b>{N1}</b> until it lifts, then drag it onto <b>Red 1</b> of the next match.', lock:'schedule',
          enter:function (r) { r.q = nextQ(); }, t:r => [chipEl('dp4'), $q('#stBoard')].filter(Boolean), ok:r => nOf('dp4') >= 1,
          hint:{ path:r => [chipEl('dp4'), slotEl(r.q, 'r1')] } },
        { h:'Copy to the next match', p:'Press <b>Copy to next</b>. It copies this match\u2019s scouts into the match after it. <b>Same for</b> repeats it for several matches.', t:'#driveView [data-s="copy1"]', lock:'schedule', watch:() => nSlots() },
        { h:'Drag down a column', p:'Drag <b>{N2}</b> from the list down the <b>Red 2</b> column. Every slot you pass gets them in one move. Two or more is enough here.', pt:'Touch and hold <b>{N2}</b> until it lifts, then drag it down the <b>Red 2</b> column.', lock:'schedule',
          enter:function (r) { r.q = nextQ(); }, t:r => [chipEl('dp5'), $q('#stBoard')].filter(Boolean), ok:r => nOf('dp5') >= 2,
          hint:{ path:r => [chipEl('dp5'), slotEl(r.q, 'r2'), lastVis(r.q + 1, 'r2', 3)] } },
        { h:'Stretch a block', p:'Drag the bottom edge of <b>{N1}</b>\u2019s block down to cover more matches. Drag the block itself to move it.', pt:'Drag the little grip at the bottom of <b>{N1}</b>\u2019s block down to cover more matches.', lock:'schedule',
          enter:function (r) { r.q = nextQ(); r.n0 = nOf('dp4'); }, t:r => [$q('#stBoard')].filter(Boolean), ok:r => nOf('dp4') >= r.n0 + 1,
          hint:{ path:r => [$q('#stBoard .st-blk[data-pid="dp4"] .st-rs') || $q('#stBoard .st-hnd[data-pid="dp4"]'), lastVis(r.q + 2, 'r1', 2)] } },
        { h:'Auto-fill the rest', p:'Press <b>Auto-fill</b> to preview. It fills only the empty slots, rotating people so nobody scouts too long.', t:'#driveView [data-s="auto"]', lock:'schedule', ok:() => !!$q('#stHost .st-sheet') },
        { h:'Apply it or cancel', p:'Read what it will do. Press the button to apply it, or close the window to leave the board alone.', t:'#stHost .st-sheet', lock:'schedule', ok:() => !$q('#stHost .st-sheet'), leave:() => { clickIf('#stHost [data-h="close"]'); } },
        { h:'Undo', p:'Mistake? Press <b>Undo</b> (or Ctrl+Z, Ctrl+Y to redo). Every drag and every tool is one undo step.', t:'#driveView [data-s="undo"]', lock:'schedule', watch:() => nSlots() },
        { h:'More fast tools', p:'<b>\u25C0 Shift</b> and <b>Shift \u25B6</b> slide everyone one match earlier or later when a match is dropped or added. <b>Clear N</b> empties the next matches. <b>Options</b> sets rotation and rest time.', t:'#driveView .st-tb', btn:'Next' }
      ] },

    { id:'bat', name:'Batteries', blurb:'Track every battery: robot, chargers, health checks.', avail:() => tabOn('#btnBat'),
      open:() => { goTab('#btnBat'); },
      ready:() => !!$q('#btStored'),
      steps:[
        { h:'The Batteries tab', p:'This tab tracks every battery: which one is on the robot, which are charging, and how healthy each is. The batteries here are practice ones.', t:'#batView', btn:'Next' },
        { h:'Put a battery in the robot', p:'These batteries are waiting on the cart. Press <b>Robot</b> on one to put it on the robot. A timer starts counting how long it has been there.', t:() => $q('#btStored [data-a="in"]'), watch:() => nEv('in') },
        { h:'Start a charge', p:'Press <b>Charge</b> on a battery to move it to a free charger slot. The charger list tracks how long each one has been charging.', t:() => $q('#btStored [data-a="chg"]:not([disabled])'), watch:() => nEv('chg') },
        { h:'Log a Battery Beak check', p:'Tap a battery name, then type what the Beak shows, for example <b>105</b> for charge and <b>.017</b> for resistance, and press <b>Save check</b>. Blank boxes are skipped.', t:() => [$q('#btChips'), $q('.bt-sec-beak .bt-q')].filter(Boolean), watch:() => nEv('chk') },
        { h:'Read the status', p:'The robot card shows which battery is on the robot and for how long. Down the page the rankings star the best battery to grab next, using resistance and match voltage.', t:'#btRobot', btn:'Next' }
      ] },

    { id:'tasks', name:'Checklists', blurb:'Checklist, fix list and reminders for the pit.', avail:() => tabOn('#btnChk'),
      open:() => { goTab('#btnChk'); },
      ready:() => !!$q('#ckView .sc-card'),
      steps:[
        { h:'Checklists', p:'Your pre-match checklist, fix list and reminders live here. The checklist feeds the red and green boxes on the Match Tracker.', t:'#ckView .ck-wrap', btn:'Next' },
        { h:'Track a fix', p:'Press an issue\u2019s status button to cycle <b>needs fix</b>, <b>on hold</b> and <b>fixed</b>. Fixed items disappear after three minutes.', t:() => $q('#ckView .ck-st'), lock:'tasks', watch:() => (ckd().issues || []).map(i => i.st).join() },
        { h:'Reminders', p:'Reminders show on the Match Tracker from 20 minutes before they are due. Use them for judging, inspection, photos or team meetings.', t:() => { const c = $$('#ckView .sc-card'); return c[2] || c[c.length - 1]; }, btn:'Next' }
      ] },

    { id:'create', name:'Create new things', blurb:'Add checklist items, fixes and people.', avail:() => tabOn('#btnChk') || tabOn('#btnDrive'),
      open:() => { goTab(tabOn('#btnChk') ? '#btnChk' : '#btnDrive'); },
      ready:() => !!($q('#ckView .sc-card') || $q('#driveView .st-seg')),
      steps:[
        { h:'Add a checklist item', p:'Type a new item, like <b>Camera mount</b>, and press <b>Add item</b>. It becomes a box on the Match Tracker that stays red until someone checks it off.', t:() => { const i = $q('#ckNew'); return i && i.parentElement; }, lock:'tasks', opt:true, enter:() => { if (tabOn('#btnChk')) goTab('#btnChk'); }, watch:() => (ckd().items || []).length },
        { h:'Add something to the fix list', p:'Something broken? Type it, like <b>Replace worn bumper bolt</b>, and press <b>Add issue</b>. The whole team sees it.', t:() => { const i = $q('#ckNewI'); return i && i.parentElement; }, lock:'tasks', opt:true, watch:() => (ckd().issues || []).length },
        { h:'Add a person', p:'Open Schedule and the <b>People</b> board, type a name like <b>Riley</b> and press <b>Add</b>. You can paste a whole list, one name per line.', t:'#stAddCard', lock:'schedule', opt:true,
          enter:() => { if (tabOn('#btnDrive')) { goTab('#btnDrive'); setTimeout(() => clickIf('#driveView [data-s="sec"][data-v="people"]'), 120); } }, watch:() => nObj(stf().p) }
      ] }
  ];
  const tabOn = sel => { const b = $q(sel); return !!b && !b.hidden; };
  const LEARNED = { match:'read the Match Tracker', data:'read the Data tab', pit:'found a pit', sched:'planned people and dragged names onto the board', bat:'logged batteries', tasks:'used Checklists', create:'added new items' };

  // ENGINE
  let layer = null, shade = null, tip = null, ghost = null, mk1 = null, mk2 = null, hl = [];   // hl: holes {ring, guard, c, t, g}
  let active = false, guestMode = false, tourUser = null, raf = 0, tm = null, onKey = null, plan = [], idx = -1, mode = 'menu', run = null, chap = null, chapAt = 0, waitFor = -1;
  let lastRes = 0, lastPath = '', lastEl = null, tipKey = '', menuBack = -1, hintPts = [], doneSet = {};
  const resolve = (t, r) => {
    try {
      let x = typeof t === 'function' ? t(r) : typeof t === 'string' ? $q(t) : t || null;
      x = (Array.isArray(x) ? x : [x]).filter(e => e && vis(e));
      return x.length ? x : null;
    } catch { return null; }
  };
  const fill = (s, r) => String(s).replace(/\{FIND\}/g, W0 ? W0.find : '').replace(/\{N1\}/g, esc(nameOf('dp4'))).replace(/\{N2\}/g, esc(nameOf('dp5')));
  const prog = () => plan.length ? Math.max(0, Math.min(100, Math.round(100 * (idx + 1) / plan.length))) : 0;

  function teardownUI() {
    clearInterval(tm); cancelAnimationFrame(raf); document.body.classList.remove('ob-tour');
    if (onKey) document.removeEventListener('keydown', onKey, true);
    removeEventListener('resize', onResize);
    layer && layer.remove(); layer = shade = tip = ghost = mk1 = mk2 = null; hl = [];
    try { clickIf('#sdDrawer .sd-x'); clickIf('#stHost [data-h="close"]'); clickIf('#scPanel [data-act="close"]'); } catch {}
    try { const lm = $q('#lookMenu'); if (lm && !lm.hidden && $q('#btnLook')) $q('#btnLook').click(); } catch {}
  }
  // leave the demo: put the real data back (verified), then reload so every module reads it (and a signed-out visitor lands on the login screen again)
  function endDemo() {
    if (!active) return;
    active = false; teardownUI(); netOff();
    if (!guestMode) markSeen(tourUser || me());
    const ok = restoreSnap();
    if (ok) { window.__remSandbox = false; window.__remHold = false; location.reload(); return; }
    toast('Could not restore your data automatically. Reload the page: your real data is kept safe and will be restored on the next load.');
  }
  addEventListener('pagehide', () => { if (active) restoreSnap(); });   // closing the tab mid-demo: restore right away (the marker check on load is the backup)
  addEventListener('pageshow', e => { if (e.persisted && active) location.reload(); });
  const onResize = () => { lastRes = 0; };

  // spotlight, ring, ghost cursor (one animation frame loop)
  const rr = (x, y, w, h, r) => { r = Math.min(r, w / 2, h / 2); return 'M' + (x + r) + ' ' + y + 'H' + (x + w - r) + 'A' + r + ' ' + r + ' 0 0 1 ' + (x + w) + ' ' + (y + r) + 'V' + (y + h - r) + 'A' + r + ' ' + r + ' 0 0 1 ' + (x + w - r) + ' ' + (y + h) + 'H' + (x + r) + 'A' + r + ' ' + r + ' 0 0 1 ' + x + ' ' + (y + h - r) + 'V' + (y + r) + 'A' + r + ' ' + r + ' 0 0 1 ' + (x + r) + ' ' + y + 'Z'; };
  function targetRects() {
    if (mode !== 'step' || !run) return { rects:[], els:null };
    const s = run.s, els = resolve(s.t, run);
    if (!els) return { rects:[], els:null };
    let rs = els.map(e => e.getBoundingClientRect());
    if (s.u || rs.length > 6) { const x0 = Math.min(...rs.map(b => b.left)), y0 = Math.min(...rs.map(b => b.top)), x1 = Math.max(...rs.map(b => b.right)), y1 = Math.max(...rs.map(b => b.bottom)); rs = [{ left:x0, top:y0, right:x1, bottom:y1 }]; }
    const W = innerWidth, H = innerHeight, pd = 6;
    return { els, rects:rs.map(b => { const x0 = Math.max(0, b.left - pd), y0 = Math.max(0, b.top - pd), x1 = Math.min(W, b.right + pd), y1 = Math.min(H, b.bottom + pd); return { x:x0, y:y0, w:Math.max(0, x1 - x0), h:Math.max(0, y1 - y0) }; }).filter(b => b.w > 2 && b.h > 2) };
  }
  function resolveNow() {
    if (!layer) return;
    const T = targetRects(), rs = T.rects;
    if (T.els && T.els[0] !== lastEl) { lastEl = T.els[0]; try { const el0 = lastEl, bring = () => { try { if (el0.isConnected) el0.scrollIntoView({ block:(small() || el0.getBoundingClientRect().height < innerHeight * 0.6) ? 'center' : 'nearest', inline:'nearest' }); } catch {} }; bring(); setTimeout(bring, 450); } catch {} }   // centered, so a pinned header or toolbar never covers the target
    const guardIt = !!(run && run.guard);
    while (hl.length < rs.length) {
      const ring = el('div', 'ob-ring'), guard = el('div', 'ob-guard'), from = hl.length ? hl[hl.length - 1].c : null, r0 = rs[hl.length];
      layer.insertBefore(guard, tip); layer.insertBefore(ring, tip);
      hl.push({ ring, guard, c:from ? Object.assign({}, from) : { x:r0.x + r0.w / 2, y:r0.y + r0.h / 2, w:0, h:0 }, t:r0, g:guardIt });
    }
    while (hl.length > rs.length) { const h = hl.pop(); h.ring.remove(); h.guard.remove(); }
    hl.forEach((h, i) => { h.t = rs[i]; h.g = guardIt; h.ring.className = 'ob-ring ' + (guardIt ? 'view' : 'act'); h.guard.style.display = guardIt ? 'block' : 'none'; });
    // hint path (ghost cursor)
    hintPts = [];
    if (mode === 'step' && run && run.s.hint && !run.info) { const els = resolve(run.s.hint.path, run) || []; hintPts = els.map(e => { const b = e.getBoundingClientRect(); return { x:b.left + b.width / 2, y:b.top + b.height / 2 }; }); }
    placeTip(T);
  }
  function placeTip(T) {
    if (!tip) return;
    const W = innerWidth, H = innerHeight, rs = T.rects;
    const wide = mode !== 'step';
    tip.classList.toggle('wide', wide);
    if (small()) {
      tip.classList.add('sheet'); tip.style.left = tip.style.top = tip.style.width = ''; tip.style.maxHeight = Math.floor(H * (wide ? 0.86 : 0.5)) + 'px';
      let cy = 0; if (rs.length) { const y0 = Math.min(...rs.map(r => r.y)), y1 = Math.max(...rs.map(r => r.y + r.h)); cy = (y0 + y1) / 2; }
      tip.classList.toggle('top', !wide && rs.length > 0 && cy > H * 0.5);
      return;
    }
    tip.classList.remove('sheet', 'top'); tip.style.maxHeight = (H - 24) + 'px';
    const tw = Math.min(wide ? 600 : 390, W - 24); tip.style.width = tw + 'px';
    const th = tip.offsetHeight; let x, y;
    if (!rs.length) { x = (W - tw) / 2; y = (H - th) / 2; }
    else {
      const x0 = Math.min(...rs.map(r => r.x)), y0 = Math.min(...rs.map(r => r.y)), x1 = Math.max(...rs.map(r => r.x + r.w)), y1 = Math.max(...rs.map(r => r.y + r.h));
      x = (x0 + x1) / 2 - tw / 2;
      if (y1 + 14 + th <= H - 8) y = y1 + 14;
      else if (y0 - 14 - th >= 8) y = y0 - 14 - th;
      else if (x1 + 14 + tw <= W - 8) { x = x1 + 14; y = Math.max(8, Math.min(H - th - 8, (y0 + y1) / 2 - th / 2)); }
      else if (x0 - 14 - tw >= 8) { x = x0 - 14 - tw; y = Math.max(8, Math.min(H - th - 8, (y0 + y1) / 2 - th / 2)); }
      else {   // the target fills the screen: park the card in the corner that covers the least (never on top of the drag path)
        const cs = [[12, H - th - 12], [W - tw - 12, H - th - 12], [12, 12], [W - tw - 12, 12], [(W - tw) / 2, H - th - 12], [(W - tw) / 2, 12]];
        const ov = (ax, ay, aw, ah, bx, by, bw, bh) => Math.max(0, Math.min(ax + aw, bx + bw) - Math.max(ax, bx)) * Math.max(0, Math.min(ay + ah, by + bh) - Math.max(ay, by));
        let best = 1e18; cs.forEach(c => { let sc = 0; hintPts.forEach(p => { sc += ov(c[0], c[1], tw, th, p.x - 70, p.y - 50, 140, 100) * 1000; }); rs.forEach(r => { sc += ov(c[0], c[1], tw, th, r.x, r.y, r.w, r.h); }); if (sc < best) { best = sc; x = c[0]; y = Math.max(8, c[1]); } });
      }
    }
    x = Math.min(Math.max(8, x), W - tw - 8); y = Math.min(Math.max(8, y), Math.max(8, H - th - 8));
    const nx = Math.round(x) + 'px', ny = Math.round(y) + 'px';
    if (tip.style.left !== nx) tip.style.left = nx; if (tip.style.top !== ny) tip.style.top = ny;
  }
  function frame(now) {
    if (!active || !layer) return;
    raf = requestAnimationFrame(frame);
    paint(now, false);
  }
  function paint(now, snap) {
    const dt = Math.min(64, now - (frame.l || now)); if (!snap) frame.l = now;
    if (now - lastRes > 70) { lastRes = now; resolveNow(); }
    const k = reduced() || snap ? 1 : 1 - Math.exp(-dt / 55);
    let path = ''; const holes = [];
    hl.forEach(h => {
      ['x', 'y', 'w', 'h'].forEach(p => { const d = h.t[p] - h.c[p]; h.c[p] = Math.abs(d) < 0.4 ? h.t[p] : h.c[p] + d * k; });
      const c = h.c, st = h.ring.style, v = 'left:' + c.x.toFixed(1) + 'px;top:' + c.y.toFixed(1) + 'px;width:' + c.w.toFixed(1) + 'px;height:' + c.h.toFixed(1) + 'px';
      if (st.cssText !== v) st.cssText = v;
      if (h.g) { const gs = h.guard.style; gs.left = c.x + 'px'; gs.top = c.y + 'px'; gs.width = c.w + 'px'; gs.height = c.h + 'px'; }
      if (c.w > 1 && c.h > 1) holes.push({ x0:c.x, y0:c.y, x1:c.x + c.w, y1:c.y + c.h });
    });
    // holes that touch or overlap are merged into one box: with even-odd filling an overlap would turn back into dim shade (a menu and its open list)
    for (let again = true; again;) { again = false; for (let i = 0; i < holes.length && !again; i++) for (let j = i + 1; j < holes.length; j++) { const p = holes[i], q = holes[j]; if (p.x0 <= q.x1 + 4 && q.x0 <= p.x1 + 4 && p.y0 <= q.y1 + 4 && q.y0 <= p.y1 + 4) { holes[i] = { x0:Math.min(p.x0, q.x0), y0:Math.min(p.y0, q.y0), x1:Math.max(p.x1, q.x1), y1:Math.max(p.y1, q.y1) }; holes.splice(j, 1); again = true; break; } } }
    holes.forEach(r => { path += rr(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0, 9); });
    const full = 'M0 0H' + innerWidth + 'V' + innerHeight + 'H0Z', cp = path ? "path(evenodd,'" + full + path + "')" : 'none';
    if (cp !== lastPath) { lastPath = cp; shade.style.clipPath = cp; shade.style.webkitClipPath = cp; }
    ghostFrame(now);
  }
  function ghostFrame(now) {
    const n = hintPts.length;
    if (!ghost || n < 1 || mode !== 'step') { if (ghost) ghost.style.opacity = '0'; mk1.style.opacity = mk2.style.opacity = '0'; return; }
    const p0 = hintPts[0], pl = hintPts[n - 1], still = reduced() || n < 2;
    mk1.style.opacity = '1'; mk1.style.transform = 'translate(' + (p0.x - 14) + 'px,' + (p0.y - 14) + 'px)';
    if (n > 1) { mk2.style.opacity = '1'; mk2.style.transform = 'translate(' + (pl.x - 14) + 'px,' + (pl.y - 14) + 'px)'; } else mk2.style.opacity = '0';
    const T = 2400 + 800 * Math.max(0, n - 2), u = (now % T) / T; let x = p0.x, y = p0.y, o = 1, sc = 1;
    if (still) { o = 1; }
    else if (u < 0.14) { o = u / 0.14; sc = 1.15 - 0.2 * (u / 0.14); }
    else if (u < 0.8) {
      const v = (u - 0.14) / 0.66, e = v < .5 ? 2 * v * v : 1 - Math.pow(-2 * v + 2, 2) / 2, seg = (n - 1) * e, i = Math.min(n - 2, Math.floor(seg)), f = seg - i;
      x = hintPts[i].x + (hintPts[i + 1].x - hintPts[i].x) * f; y = hintPts[i].y + (hintPts[i + 1].y - hintPts[i].y) * f; sc = .95;
    } else if (u < 0.92) { x = pl.x; y = pl.y; sc = .95 + 0.2 * ((u - 0.8) / 0.12); } else { x = pl.x; y = pl.y; o = 1 - (u - 0.92) / 0.08; }
    ghost.style.opacity = String(o); ghost.style.transform = 'translate(' + (x - 6) + 'px,' + (y - 4) + 'px) scale(' + sc + ')';
  }

  // tip card: step / menu / done / loading
  const set = html => { if (!tip) return; tip.innerHTML = html; tip.scrollTop = 0; };
  const chName = () => chap ? chap.name : '';
  function barHtml() { return '<div class="ob-prog" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + prog() + '"><i style="width:' + prog() + '%"></i></div>'; }
  function renderStep() {
    const s = run.s, i = idx, info = run.info, last = i === plan.length - 1;
    const body = fill(coarse() && s.pt ? s.pt : s.p, run);
    const nextLabel = info ? (last ? 'Finish' : (s.btn || 'Next')) : '';
    set(barHtml() + '<div class="ob-step"><span>Step ' + (i + 1) + ' of ' + plan.length + '</span><button type="button" class="ob-chap" aria-label="Jump to another chapter">' + esc(chName()) + ' &#9662;</button></div><h3>' + esc(s.h) + '</h3><p>' + body + '</p>' +
      (run.locked ? '<p class="ob-note">Your account can look at this page but not change it, so this step just describes it.</p>' : run.back && !s.btn ? '<p class="ob-note">You already did this one. Press Next to continue, or try it again.</p>' : '') +
      '<div class="ob-okmsg" hidden>&#10003; Nice, that worked!</div>' +
      (s.act && !info ? '<div class="ob-acts">' + s.act.map((a, k) => '<button type="button" class="ob-b ob-alt" data-act="' + k + '">' + esc(a.label) + '</button>').join('') + '</div>' : '') +
      '<div class="ob-stuck" hidden><span>Taking a while?</span><button type="button" class="ob-b ob-alt ob-did">I did it, continue</button></div>' +
      '<div class="ob-row"><span class="ob-lk">' + (i > 0 ? '<button type="button" class="ob-skip ob-back">Back</button>' : '') + (!info ? '<button type="button" class="ob-skip ob-nstep">Skip this step</button>' : '') + '<button type="button" class="ob-skip ob-end">End demo</button></span>' +
      (info ? '<button type="button" class="ob-b ob-go">' + esc(nextLabel) + '</button>' : '') + '</div>' +
      '<div class="ob-safe">Practice data. Your real data is not touched.</div>');
    const q = c => tip.querySelector(c);
    q('.ob-end').onclick = () => endDemo();
    const bk = q('.ob-back'); if (bk) bk.onclick = () => show(idx - 1, { back:true });
    const ns = q('.ob-nstep'); if (ns) ns.onclick = () => next();
    const dd = q('.ob-did'); if (dd) dd.onclick = () => next();
    const go = q('.ob-go'); if (go) go.onclick = () => next();
    q('.ob-chap').onclick = () => showMenu(false);
    tip.querySelectorAll('[data-act]').forEach(b => { b.onclick = () => { try { s.act[+b.dataset.act].fn(run); } catch {} }; });
    if (go) go.focus({ preventScroll:true });
  }
  function chapterRows() {
    const av = CHAPTERS.filter(c => c.avail());
    return av.map(c => { const n = plan.filter(x => x.c === c).length, cur = chap === c && mode === 'step';
      return '<button type="button" class="ob-ch' + (cur ? ' cur' : '') + '" data-ch="' + c.id + '"><b>' + esc(c.name) + (doneSet[c.id] ? ' <em>&#10003;</em>' : '') + '</b><span>' + esc(c.blurb) + '</span><small>' + n + ' step' + (n === 1 ? '' : 's') + '</small></button>'; }).join('');
  }
  function showMenu(intro) {
    if (!active || !tip) return;
    if (!intro && mode === 'menu') return;
    menuBack = mode === 'step' ? idx : (mode === 'menu' ? menuBack : -1); mode = 'menu';
    set((intro ? '' : barHtml()) + '<div class="ob-step"><span>' + (intro ? 'Product tour' : 'Jump to a chapter') + '</span></div><h3>' + (intro ? 'See what Royal Event Monitor can do' : 'Pick a chapter') + '</h3>' +
      '<p>' + (intro ? 'A hands-on tour, one feature at a time. Everything runs on <b>practice data</b>, so click and drag freely. Your team\u2019s real data is never touched, and it all goes back exactly as it was when you finish.' : 'Jump to any chapter. The tour carries on with the chapters after it.') + '</p>' +
      '<div class="ob-chs">' + chapterRows() + '</div>' +
      '<div class="ob-row"><span class="ob-lk">' + (!intro && menuBack >= 0 ? '<button type="button" class="ob-skip ob-resume">Back to the tour</button>' : '') + '<button type="button" class="ob-skip ob-end">' + (intro ? 'Skip the tour' : 'End demo') + '</button></span>' +
      (intro ? '<button type="button" class="ob-b ob-go">Start the full tour</button>' : '') + '</div><div class="ob-safe">Practice data. Your real data is not touched.</div>');
    tip.querySelector('.ob-end').onclick = () => endDemo();
    const rs = tip.querySelector('.ob-resume'); if (rs) rs.onclick = () => { mode = 'step'; show(menuBack, { back:true }); };
    const go = tip.querySelector('.ob-go'); if (go) go.onclick = () => show(0);
    tip.querySelectorAll('[data-ch]').forEach(b => { b.onclick = () => { const i = plan.findIndex(x => x.c.id === b.dataset.ch); if (i >= 0) show(i); }; });
    lastRes = 0; (go || tip.querySelector('[data-ch]') || tip).focus({ preventScroll:true });
  }
  function showDone() {
    if (!active || !tip) return;
    mode = 'done'; run = null; idx = plan.length; hintPts = [];
    const av = CHAPTERS.filter(c => c.avail());
    set(barHtml() + '<div class="ob-step"><span>All done</span></div><h3>You\u2019re all set</h3><p>Here is what you tried: ' + (av.map(c => LEARNED[c.id]).filter(Boolean).join(', ') || 'the whole app') + '. Everything you did was practice. When you press Done, the practice data goes away and your own comes back exactly as it was.</p>' +
      '<div class="ob-learn">' + av.map(c => '<span>&#10003; ' + esc(c.name) + '</span>').join('') + '</div>' +
      '<p class="ob-sm">You can run this tour again any time: press <b>?</b> at the top, then Try the demo.</p>' +
      '<div class="ob-row"><span class="ob-lk"><button type="button" class="ob-skip ob-replay">Replay the tour</button></span><button type="button" class="ob-b ob-go">Done</button></div>');
    tip.querySelector('.ob-replay').onclick = () => { doneSet = {}; showMenu(true); };
    const go = tip.querySelector('.ob-go'); go.onclick = () => endDemo(); go.focus({ preventScroll:true });
    lastRes = 0;
  }
  function showLoad(c) { mode = 'load'; run = null; hintPts = []; set(barHtml() + '<div class="ob-step"><span>' + esc(c.name) + '</span></div><h3>Getting practice data ready...</h3><p>One moment.</p><div class="ob-row"><span class="ob-lk"><button type="button" class="ob-skip ob-end">End demo</button></span></div>'); tip.querySelector('.ob-end').onclick = () => endDemo(); lastRes = 0; }

  // running a step
  function show(i, o) {
    if (!active) return; o = o || {};
    if (i < 0) { showMenu(true); return; }
    if (i >= plan.length) { if (chap) doneSet[chap.id] = 1; showDone(); return; }
    const Pn = plan[i];
    if (run && run.s.leave) { try { run.s.leave(run); } catch {} }
    if (Pn.c !== chap) { if (chap && i > idx) doneSet[chap.id] = 1; chap = Pn.c; try { chap.open && chap.open(); } catch {} chapAt = Date.now(); }
    idx = i; mode = 'step'; run = { i, s:Pn.s, info:true, guard:true, locked:false, back:!!o.back, t0:Date.now(), base:null, done:false };
    if (!chapReady()) { waitFor = i; showLoad(chap); return; }
    startStep(o);
  }
  const chapReady = () => { try { return Date.now() - chapAt > 5000 || !chap.ready || !!chap.ready(); } catch { return true; } };
  function startStep(o) {
    const s = run.s; waitFor = -1; lastEl = null;
    try { s.enter && s.enter(run); } catch {}
    run.locked = !!(s.lock && lockedNow(s.lock));
    run.info = !!s.btn || run.locked || !!run.back;
    run.guard = (!!s.btn && !s.live) || run.locked;   // info-only steps block the spotlighted area too; action steps leave it clickable
    try { run.base = s.watch ? s.watch(run) : null; } catch { run.base = null; }
    if (s.opt && !resolve(s.t, run)) run.optAt = Date.now();
    renderStep(); lastRes = 0; lastPath = '';
    run.shown = true;
  }
  function next() { if (!active) return; if (mode === 'menu') return; show(idx + 1); }
  function tick() {
    if (!active) return;
    if (layer && performance.now() - (frame.l || 0) > 600) paint(performance.now(), true);   // hidden tab: animation frames are paused, keep the spotlight and checks alive anyway
    try { document.querySelectorAll('dialog[open]').forEach(d => d.close()); } catch {}   // a modal dialog would sit above the demo
    if (mode === 'load') { if (chapReady()) { const i = waitFor; if (i >= 0 && plan[i]) { run = { i, s:plan[i].s, info:true, guard:true, locked:false, back:false, t0:Date.now(), base:null, done:false }; startStep(); } } return; }
    if (mode !== 'step' || !run || !run.shown) return;
    const s = run.s;
    if (s.opt && run.optAt && !resolve(s.t, run) && Date.now() - run.optAt > 1600) { show(idx + 1); return; }   // the thing to point at is not on this screen: skip quietly
    if (s.opt && run.optAt && resolve(s.t, run)) run.optAt = 0;
    if (run.info || run.done) return;
    let ok = false;
    try { ok = s.ok ? !!s.ok(run) : s.watch ? s.watch(run) !== run.base : false; } catch {}
    if (ok) {
      run.done = true; const cur = idx, f = tip && tip.querySelector('.ob-okmsg'); if (f) f.hidden = false;
      if (tip) { const st = tip.querySelector('.ob-stuck'); if (st) st.hidden = true; }
      setTimeout(() => { if (active && idx === cur && mode === 'step') show(idx + 1); }, reduced() ? 400 : 850);
      return;
    }
    if (Date.now() - run.t0 > 8000 && tip) { const st = tip.querySelector('.ob-stuck'); if (st && st.hidden) st.hidden = false; }   // never stuck: a visible way forward after 8 seconds
  }

  // start / stop
  function startDemo(opts) {
    opts = opts || {};
    if (active) return;
    if (lsGet(SBK) != null) { toast('A demo is already being cleaned up. Reload the page and try again.'); return; }
    if (window.followOn && window.followOn()) { toast('This screen is copying the pit screen, so the demo cannot run here. Turn off following in the Team Hub first.'); return; }
    const w0 = $q('.ob-welcome'); if (w0) closeWelcome(w0);
    const m = me(); guestMode = !m || !!opts.guest;
    const us = String((typeof cfg !== 'undefined' && cfg && /^\d{1,5}$/.test(String(cfg.team || ''))) ? cfg.team : (m && /^\d{1,5}$/.test(String(m.team)) ? m.team : '5842'));
    const nick = (typeof teamCache !== 'undefined' && teamCache[us] && teamCache[us].nick) || '';
    const w = world(us, nick);
    // 1. snapshot the real values and verify the copy, 2. raise the marker (sync stops), 3. swap in the practice data
    const snap = { at:Date.now(), pat:1, keys:{} }; dataKeys().forEach(k => { snap.keys[k] = lsGet(k); });
    const js = JSON.stringify(snap);
    if (!lsSet(SNK, js)) { lsDel(SNK); toast('Could not start the demo: browser storage is full or blocked. Nothing was changed.'); if (window.__remHold) release(); return; }
    if (!lsSet(SBK, String(Date.now()))) { lsDel(SNK); toast('Could not start the demo. Nothing was changed.'); if (window.__remHold) release(); return; }
    window.__remSandbox = true;
    try { const a = document.activeElement; if (a && a.blur) a.blur(); } catch {}
    netOnFor(w);
    const d = dummy(); let failed = false;
    Object.keys(d).forEach(k => { if (!lsSet(k, d[k])) failed = true; });
    WIPE.forEach(lsDel);
    if (!lsGet('frcTracker.role.v1')) lsSet('frcTracker.role.v1', 'team');   // no "how are you using this?" box over the demo
    if (!lsSet(LSCFG, JSON.stringify(cfgPatch(w, guestMode)))) failed = true;
    if (failed) { netOff(); restoreSnap(); window.__remSandbox = false; toast('Could not start the demo (storage problem). Nothing was changed.'); if (window.__remHold) release(); return; }
    try { Object.keys(d).concat(WIPE, [LSCFG]).forEach(k => { typeof syncReg !== 'undefined' && syncReg[k] && syncReg[k](); }); } catch {}
    try { window.applyFeatures && window.applyFeatures(); } catch {}
    try { typeof renderStream === 'function' && renderStream(); } catch {}   // practice video panel instead of "No livestream yet"
    tourUser = m;
    try { document.querySelectorAll('dialog[open]').forEach(x => x.close()); } catch {}   // the login box (signed-out visitors) and anything else modal
    plan = []; CHAPTERS.filter(c => { try { return c.avail(); } catch { return false; } }).forEach(c => c.steps.forEach(s => plan.push({ c, s })));
    idx = -1; run = null; chap = null; doneSet = {}; mode = 'menu';
    active = true; document.body.classList.add('ob-tour');
    layer = el('div', 'ob-layer'); layer.setAttribute('role', 'dialog'); layer.setAttribute('aria-label', 'Product tour');
    shade = el('div', 'ob-shade'); layer.appendChild(shade);
    mk1 = el('div', 'ob-mk'); mk2 = el('div', 'ob-mk end'); layer.appendChild(mk1); layer.appendChild(mk2);
    ghost = el('div', 'ob-ghost', '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3l14 8-6.2 1.6L9.8 19z" fill="#fff" stroke="#000" stroke-width="1.4" stroke-linejoin="round"/></svg>'); layer.appendChild(ghost);
    tip = el('div', 'ob-tip'); tip.setAttribute('role', 'region'); tip.setAttribute('aria-live', 'polite'); layer.appendChild(tip);
    document.body.appendChild(layer);
    onKey = e => {
      if (!active) return;
      if (e.key === 'Escape') {
        if ($q('dialog[open]') || $q('#stHost .st-sheet') || $q('#sdDrawer .sd-dr') || ($q('#lookMenu') && !$q('#lookMenu').hidden)) return;   // Esc closes the open panel first; a second Esc leaves the demo
        e.preventDefault(); e.stopPropagation();
        if (mode === 'menu' && menuBack >= 0) { mode = 'step'; show(menuBack, { back:true }); return; }
        endDemo(); return;
      }
      if (typing() || e.ctrlKey || e.metaKey || e.altKey) return;
      if (mode === 'step' && run && run.info && !(e.target && e.target.closest && e.target.closest('.ob-tip'))) {
        if (e.key === 'Enter' || e.key === 'ArrowRight') { e.preventDefault(); next(); } else if (e.key === 'ArrowLeft' && idx > 0) { e.preventDefault(); show(idx - 1, { back:true }); }
      }
    };
    document.addEventListener('keydown', onKey, true);
    addEventListener('resize', onResize);
    tm = setInterval(tick, 200); raf = requestAnimationFrame(frame);
    clickIf('#tabMatch');
    showMenu(true);
  }
  window.remTour = startDemo;
  window.remTourGuest = () => startDemo({ guest:true });

  // welcome screen (existing team, first time on this device)
  let welcomeOpen = false;
  const escW = e => { if (e.key === 'Escape') { const w = $q('.ob-welcome'); if (w) { e.preventDefault(); closeWelcome(w); if (window.__remHold && !active) release(); } } };
  function closeWelcome(w) { welcomeOpen = false; if (w) w.remove(); removeEventListener('keydown', escW, true); }
  function showWelcome() {
    if (welcomeOpen || active) return;
    const m = me(); if (!m || m.fam) return;
    welcomeOpen = true;
    const w = el('div', 'ob-welcome'); w.setAttribute('role', 'dialog'); w.setAttribute('aria-modal', 'true'); w.setAttribute('aria-label', 'Welcome');
    const inner = el('div', 'ob-wbox'); w.appendChild(inner); document.body.appendChild(w);
    addEventListener('keydown', escW, true);
    inner.innerHTML = '<h1>Welcome to Royal Event Monitor, ' + esc(m.name) + '!</h1><p class="ob-sub">Your team&#39;s pit, matches and scouting in one place. How would you like to start?</p>' +
      '<div class="ob-cards"><button type="button" class="ob-card" id="obSkip"><b>I know what I&#39;m doing already!</b><span>Jump straight in with no setup. Your team&#39;s data loads right away and you won&#39;t see this again.</span></button>' +
      '<button type="button" class="ob-card ob-pri" id="obTour"><b>Show me around</b><span>A hands-on tour with practice data: the Match Tracker, Data, Pit Map, scheduling with drag and drop, batteries and more. Nothing you do touches your team&#39;s real data.</span></button></div>' +
      '<p class="ob-foot">You can run the tour any time later: press <b>?</b> at the top, then Try the demo.</p>';
    inner.querySelector('#obSkip').onclick = () => { markSeen(m); closeWelcome(w); release(); };
    inner.querySelector('#obTour').onclick = () => startDemo();
    inner.querySelector('#obTour').focus();
  }

  // launch buttons
  function addButtons() {
    const hb = $q('#btnTour'), hm = $q('#helpMenu');   // the ? button: report bugs, GitHub, demo
    if (hb && !hb.dataset.on) {
      hb.dataset.on = '1';
      const shut = () => { hm.hidden = true; hb.setAttribute('aria-expanded', 'false'); }, items = () => [...hm.querySelectorAll('a, button')];
      hb.onclick = () => { if (!hm.hidden) { shut(); return; } if (window.closeLook) window.closeLook(); hm.hidden = false; hb.setAttribute('aria-expanded', 'true'); };
      hm.addEventListener('click', e => { const it = e.target.closest('a, button'); if (!it) return; shut(); if (it.id === 'hmDemo') startDemo(); });
      document.addEventListener('click', e => { if (!hm.hidden && !e.target.closest('#helpWrap')) shut(); }, true);
      document.addEventListener('keydown', e => { if (e.key === 'Escape' && !hm.hidden) { shut(); hb.focus(); } });
      hm.addEventListener('keydown', e => { if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return; const bs = items(), k = bs.indexOf(document.activeElement); if (k < 0) return; e.preventDefault(); bs[(k + (e.key === 'ArrowDown' ? 1 : bs.length - 1)) % bs.length].focus(); });
    }
    const role = $q('#roleSeg');
    if (role && !$q('#tourBtn2')) {
      const b = el('button', 'ob-link', 'Take the tour again (practice data)'); b.id = 'tourBtn2'; b.type = 'button';
      b.onclick = () => { const d = $q('#dlg'); try { if (d && d.open) d.close(); } catch {} setTimeout(startDemo, 200); };
      role.parentNode.insertBefore(b, role.nextSibling);
    }
    const ld = $q('#lDemo');   // login screen: the no-login demo
    if (ld && !ld.dataset.on) {
      ld.dataset.on = '1'; ld.onclick = () => startDemo({ guest:true });
      ld.addEventListener('keydown', e => { if (e.key === 'Enter') { e.stopPropagation(); } });   // the login box would otherwise treat Enter as "Sign in"
    }
  }
  addButtons();

  // show the welcome while the first apply of team data is on hold
  function poll() {
    try {
      addButtons();
      const m = me();
      if (window.__remHold) {
        if (!m || m.fam || isSeen(m)) { release(); return; }
        if (!welcomeOpen && !active && holdAt && Date.now() - holdAt > 600000) { release(); return; }   // safety net: never leave a team without its data
        if (!document.body.classList.contains('teamlogin') || welcomeOpen || active) return;
        if (['loginDlg', 'roleDlg', 'dlg'].some(id => { const d = document.getElementById(id); return d && d.open; })) return;
        showWelcome();
      }
    } catch (e) {}
  }
  setInterval(poll, 1000);
})();
