// driveteam.js draws the Drive section and calls staffBar()/staffDraw()/staffTick() here. Data: one synced key, frcStaff.v1:
//   p:{id:{n:name, t:[tags], s:'away', l:login name_id}}  pit:{id:roleText}  ps:{id:roleText}  st:{qualNumber:{r1..b3:personId}}  sf:{qualNumber:{sf:personId}}  cfg:{on,rest,q}
// Everything is objects keyed by id/slot so the 3-way merge (m3 in extras.js) keeps two people's edits to different slots.
(() => {
  const KEY = 'frcStaff.v1', UIK = 'frcStaff.ui.v1', MEK = 'frcStaff.me.v1', REMK = 'frcStaff.rem.v1', ROFF = 'frcStaff.remoff.v1';
  const view = $('driveView');
  const SLS = ['r1', 'r2', 'r3', 'b1', 'b2', 'b3'], SLF = ['sf'], SN = { r1:'Red 1', r2:'Red 2', r3:'Red 3', b1:'Blue 1', b2:'Blue 2', b3:'Blue 3', sf:'Safety' };
  let SL = SLS, SK = 'st';   // the board being drawn: Scouting (S.st, six slots) or Safety (S.sf, one slot 'sf'); same code, different slot list + map
  const PRESET_TAGS = ['Drive', 'Pit', 'Scouting', 'Parent', 'Mentor'];
  const PRESETS = ['Come to the pit', 'Head to queue', "You're up", 'Switch positions'];
  const bx = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const J = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const norm = j => { const o = j && typeof j === 'object' && !Array.isArray(j) ? j : {}; ['p', 'pit', 'ps', 'st', 'sf', 'cfg', 'sh', 'ar'].forEach(f => { if (!o[f] || typeof o[f] !== 'object' || Array.isArray(o[f])) o[f] = {}; }); return o; };
  let S = norm(J(KEY));
  const ui = Object.assign({ sec:'drive', n:6 }, J(UIK) || {});
  if (ui.sec === 'safety') ui.sec = 'pit';   // older saved state: Safety is a column on the Pit tab now
  if (!['drive', 'pit', 'scout', 'people'].includes(ui.sec)) ui.sec = 'drive';
  delete ui.pv;
  const setSec = v => { ui.sec = v; }, isBd = () => ui.sec === 'scout';
  const saveUI = () => { try { localStorage.setItem(UIK, JSON.stringify({ sec:ui.sec, n:ui.n, sn:ui.sn })); } catch {} };
  const DISK = 'frcStaff.disp.v1', disp = Object.assign({ tn:0, pl:0, fn:0 }, J(DISK) || {});   // per-device display options (not synced)
  let pop = null;
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} window.driveRepaint && window.driveRepaint(); };
  const rid = () => 'p' + Math.random().toString(36).slice(2, 8);
  const me = () => (window.teamMe && window.teamMe()) || null;
  const isRO = () => { const m = me(); return !!(m && (m.fam || m.ro)); };
  const open = () => !!(window.driveIsOpen && window.driveIsOpen());
  const T = { pd:'', pr:{}, selS:null, q:'', pq:'', pf:'all', focus:null, brush:null, flt:'all', tag:'', limit:30, played:false, follow:null, scrolled:false, sec2:'' };
  let ctx = null, QL = [], undoS = [], redoS = [], undoBar = null, undoT = 0, drag = null, justDragged = false, mem = [], onl = new Set(), memAt = 0, sheet = null, sig = '';

  // who is who
  const dd = () => (window.driveData ? window.driveData() : null);
  const lc = t => String(t || '').trim().toLowerCase();
  function driveAt(mkey) { const d = dd(), s = new Set(); if (!d) return s; d.ROLES.forEach(([r]) => { const n = d.who(r, mkey); if (n) s.add(lc(n)); }); return s; }
  // the person's real role in a match (Driver, Human player, ...) or '' when unknown
  function roleAt(mkey, name) { const d = dd(); if (!d) return ''; const r = d.ROLES.find(([x]) => lc(d.who(x, mkey)) === lc(name)); return r ? r[1] : ''; }
  function driveNow() { const d = dd(); return d ? [...new Set(d.ROLES.map(([r]) => d.who(r, d.key())).filter(Boolean))] : []; }
  function driveUsual() { const d = dd(), s = new Set(); if (d) { d.ROLES.forEach(([r]) => { const n = d.D.def[r]; if (n) s.add(lc(n)); }); Object.keys(d.D.ov || {}).forEach(k => d.ROLES.forEach(([r]) => { const n = (d.D.ov[k] || {})[r]; if (n) s.add(lc(n)); })); } return s; }
  function quals() {
    let ms = []; try { ms = sortMatches(lastMatches || []).filter(m => m.comp_level === 'qm'); } catch {}
    if (ms.length) return ms.map(m => { let dn = false, o = false; try { dn = done(m); o = !!sideOf(m, curTeam()); } catch {} const t = whenSched(m) || 0; return { n:m.match_number, m, t, dk:t ? SD.key(t) : '', done:dn, our:o, key:m.key }; });
    const N = Math.max(0, Math.min(200, +S.cfg.q || 0));
    return Array.from({ length:N }, (_, i) => ({ n:i + 1, m:null, t:0, dk:'', done:false, our:false, key:'' }));
  }
  const nextI = ql => { const i = ql.findIndex(r => !r.done); return i < 0 ? ql.length : i; };
  const teamAt = (r, k) => r.m && k !== 'sf' ? String((r.m.alliances[k[0] === 'r' ? 'red' : 'blue'].team_keys || [])[+k[1] - 1] || '').replace(/^frc/, '') : '';
  const full = id => (S.p[id] || {}).n || '';
  // display name: first name only, plus last initial when another person shares that first name
  const shortOf = (n, all) => { const w = String(n || '').trim().split(/\s+/), f = w[0] || '', l = w.length > 1 ? w[w.length - 1] : '';
    return l && all.filter(x => String(x || '').trim().split(/\s+/)[0].toLowerCase() === f.toLowerCase()).length > 1 ? f + ' ' + l[0].toUpperCase() + '.' : f; };
  window.shortName = (n, extra) => { if (disp.fn) return String(n || ''); const seen = new Set(), all = []; Object.keys(S.p).map(i => S.p[i].n).concat(extra || []).forEach(x => { const k = String(x || '').trim().toLowerCase(); if (k && !seen.has(k)) { seen.add(k); all.push(x); } }); return shortOf(n, all); };
  const nm = id => disp.fn ? full(id) : shortOf(full(id), Object.keys(S.p).map(i => S.p[i].n));
  const byName = n => Object.keys(S.p).filter(id => lc(S.p[id].n) === lc(n));
  const sorted = ids => ids.sort((a, b) => full(a).localeCompare(full(b), undefined, { sensitivity:'base', numeric:true }));
  // shifts (Pit crew / Pit scouting / own areas): S.sh[id] = { p:personId, a:area, d:'YYYY-MM-DD', s:startMin, e:endMin, r:note }
  const loadT = Date.now(), HH = 72;
  const areaName = a => a === 'pit' ? 'Pit crew' : a === 'ps' ? 'Pit scouting' : a === 'sf' ? 'Safety' : ((S.ar[a] || {}).n || 'Area');
  const areaList = () => [['pit', 'Pit crew'], ['ps', 'Pit scouting'], ['sf', 'Safety']].concat(Object.keys(S.ar).filter(k => S.ar[k] && S.ar[k].n).sort().map(k => [k, S.ar[k].n]));
  const shiftsOf = id => (ctx && ctx.shp && ctx.shp[id]) || [];
  const shTxt = x => SD.hm(x.s) + '\u2013' + SD.hm(x.e);
  const nowKM = () => { const t = schedNow(); return { d:SD.key(t), m:SD.mins(t) }; };
  const activeSh = a => { const n = nowKM(); return Object.keys(S.sh).map(k => Object.assign({ id:k }, S.sh[k])).filter(x => S.p[x.p] && x.d === n.d && x.s <= n.m && x.e > n.m && (!a || x.a === a)); };
  const pitAt = (id, r) => { if (r && shiftsOf(id).some(x => x.q === r.n)) return shiftsOf(id).find(x => x.q === r.n); if (!r || !r.t) return null; const d = SD.key(r.t), m = SD.mins(r.t); return shiftsOf(id).find(x => x.d === d && x.s < m + 5 && x.e > m) || null; };
  function migrate() {   // old flat Pit crew / Pit scouting lists become all-day shifts (6 AM to 10 PM) on the first day, so nothing is lost
    if (isRO()) return; const ids = []; ['pit', 'ps'].forEach(f => Object.keys(S[f]).forEach(id => ids.push([f, id])));
    if (!ids.length || (!SD.days().length && Date.now() - loadT < 8000)) return; const d = SD.days()[0] || SD.key(schedNow());
    ids.forEach(([f, id]) => { S.sh['m' + f + id] = { p:id, a:f, d, s:360, e:1320, r:S[f][id] || '' }; delete S[f][id]; }); save();
  }
  function migrate2() {   // one time: time-range shifts and the old Drive-tab safety become per-match assignments
    if (isRO() || S.cfg.pm || !dd()) return; const qs = quals(); if (!qs.length || !qs.some(r => r.t)) return;
    const add = (p, a, r) => { if (a === 'sf') { if (!S.sf[r.n]) S.sf[r.n] = { sf:p }; return; } const w = qWin(r); if (!Object.keys(S.sh).some(k => S.sh[k].q === r.n && S.sh[k].p === p)) S.sh['q' + rid()] = { p, a, d:w.d, s:w.s, e:w.e, q:r.n }; };
    Object.keys(S.sh).forEach(k => { const x = S.sh[k]; if (!x || x.q != null) return; delete S.sh[k]; if (!S.p[x.p]) return; qs.forEach(r => { if (!r.t || SD.key(r.t) !== x.d) return; const m = SD.mins(r.t); if (x.s <= m && x.e > m) add(x.p, x.a, r); }); });
    const d = dd(); if (d) qs.forEach(r => { if (!r.our) return; const n = d.who('safety', r.key); if (!n) return; const id = byName(n)[0]; if (id) add(id, 'sf', r); });
    S.cfg.pm = 1; save();
  }
  function migrate3() {   // one time per leftover: old Safety shifts on the Pit board move into the Safety board (S.sf), nothing is lost
    if (isRO()) return; let ch = false;
    Object.keys(S.sh).forEach(k => { const x = S.sh[k]; if (!x || x.a !== 'sf' || x.q == null) return; if (S.p[x.p] && !(S.sf[x.q] || {}).sf) S.sf[x.q] = { sf:x.p }; delete S.sh[k]; ch = true; });
    if (ch) save();
  }
  function mkCtx() {
    migrate(); migrate2(); migrate3();
    const DS = new Set([...driveUsual(), ...driveNow().map(lc)]), QLx = quals(), cnt = {}, up = {}, nxt = {}, upl = {}, us = {};
    QLx.forEach(r => { const a = S.st[r.n] || {}, f = (S.sf[r.n] || {}).sf; if (f && S.p[f] && !r.done) us[f] = (us[f] || 0) + 1; SLS.forEach(k => { const id = a[k]; if (!id || !S.p[id]) return; if (r.done) cnt[id] = (cnt[id] || 0) + 1; else { up[id] = (up[id] || 0) + 1; if (!nxt[id]) nxt[id] = 'Qual ' + r.n + ' ' + SN[k]; const u = upl[id] = upl[id] || []; if (!u.includes(r.n)) u.push(r.n); } }); });
    const dnames = new Map(); const dn = key => { if (!dnames.has(key)) dnames.set(key, driveAt(key)); return dnames.get(key); };
    const shp = {}, sa = {}; Object.keys(S.sh).forEach(k => { const x = S.sh[k]; if (!x || !S.p[x.p]) return; (shp[x.p] = shp[x.p] || []).push(Object.assign({ id:k }, x)); const o = sa[x.p] = sa[x.p] || {}; o[x.a] = (o[x.a] || 0) + 1; });
    QL = QLx; ctx = { DS, cnt, up, us, upl, nxt, dn, shp, sa, ni:nextI(QLx), wins:null, blk:null };
    if (T.fu && QLx.some(r => r.n === T.focus && r.done)) T.fu = false;
    if (!T.fu || T.focus == null || !QLx.some(r => r.n === T.focus)) T.focus = QLx.length ? (QLx[Math.min(ctx.ni, QLx.length - 1)].n) : null;
    return ctx;
  }
  const placeOf = id => { const p = S.p[id]; if (!p) return ''; if (ctx.DS.has(lc(p.n))) return 'drive'; if (ctx.up[id] || ctx.us[id]) return 'stands'; const a = ctx.sa[id]; if (a) return a.ps && !a.pit ? 'ps' : 'pit'; return 'stands'; };
  const placeLbl = { drive:'Drive', pit:'Pit', ps:'Pit scouting', stands:'Stands' };
  const cu = id => (SK === 'sf' ? ctx.us : ctx.up)[id], ua = id => (ctx.up[id] || 0) + (ctx.us[id] || 0), sfm = () => SK === 'sf';
  const SPT = 'Scout pool', inSP = id => !!S.p[id] && (S.p[id].t || []).includes(SPT);
  const pool = () => sorted(Object.keys(S.p).filter(id => { const pl = placeOf(id); return (pl === 'stands' || pl === 'drive') && S.p[id].s !== 'away'; }));
  // drive-team availability: busy from BEFORE min ahead of our match until AFTER min after it ends
  const cfgN = (f, d, mx) => { const v = S.cfg[f]; return v == null || v === '' ? d : Math.max(0, Math.min(mx, +v || 0)); };
  const BF = () => cfgN('bf', 25, 180), AF = () => cfgN('af', 10, 180), MLEN = 300, phone = () => matchMedia('(max-width:700px)').matches;
  function wins() {
    if (ctx.wins) return ctx.wins;
    const bf = BF(), af = AF(), nb = Math.round(bf / 6.25), na = Math.round(af / 6.25), out = [];
    QL.forEach((o, j) => { if (!o.our) return; const names = ctx.dn(o.key); if (!names.size) return;
      out.push({ o, j, names, a:o.t ? o.t - bf * 60 : 0, b:o.t ? o.t + MLEN + af * 60 : 0, ja:j - nb, jb:Math.min(QL.length - 1, j + na) }); });
    return ctx.wins = out;
  }
  const inWin = (w, r, i) => (r.t && w.o.t) ? (r.t + MLEN >= w.a && r.t <= w.b) : (i >= w.ja && i <= w.jb);
  // null when free, else { q, at, free, l1, l2, text }: why this drive-team person cannot scout row r
  function busyFor(id, r, i) {
    const p = S.p[id]; if (!p || !r || r.done || !ctx.DS.has(lc(p.n))) return null; const n = lc(p.n);
    for (const w of wins()) { if (!w.names.has(n) || !inWin(w, r, i)) continue;
      const free = w.o.t ? SD.t(w.b) : 'Qual ' + QL[w.jb].n, at = w.o.t ? SD.t(w.o.t) : '';
      const role = roleAt(w.o.key, p.n), rl = role ? (role === 'Media' ? 'on Media' : 'the ' + role) : 'on the drive team';
      return { q:w.o.n, at, free, role, l1:p.n + ' is ' + rl + ' in Qual ' + w.o.n + (at ? ' (' + at + ')' : ''), l2:'Free to scout again after ' + free, text:(role || 'On the drive team') + ' in Qual ' + w.o.n + (at ? ' at ' + at : '') + ', free after ' + free }; }
    return null;
  }
  // rows where some drive-team person is blocked: index -> { from, to, first }
  function blocks() {
    if (ctx.blk) return ctx.blk; const m = {};
    wins().forEach(w => { const idx = []; QL.forEach((r, i) => { if (!r.done && inWin(w, r, i)) idx.push(i); }); if (!idx.length) return;
      const from = QL[idx[0]].n, to = QL[idx[idx.length - 1]].n; idx.forEach((i, x) => { if (!m[i]) m[i] = { from, to, o:w.o.n, first:x === 0 }; }); });
    return ctx.blk = m;
  }
  const driveP = id => !!S.p[id] && ctx.DS.has(lc(S.p[id].n));
  // the other board's claim on a person in the same match (scouting <-> safety)
  const otherAt = (q, id) => sfm() ? (SLS.some(k => (S.st[q] || {})[k] === id) ? 'scouting' : '') : ((S.sf[q] || {}).sf === id ? 'safety' : '');
  // null when fine, else { l1, l2 }: a person cannot be scouting AND safety in one match, and safety also needs a free pit slot
  function hardFor(pid, r) {
    const ot = otherAt(r.n, pid), l2 = 'One person can only be in one place at a time. Remove them there first.';
    if (ot) return { l1:nm(pid) + ' is already ' + (ot === 'safety' ? 'on safety' : 'scouting') + ' in Qual ' + r.n, l2 };
    if (sfm()) { const x = shiftsOf(pid).find(z => z.q === r.n); if (x) return { l1:nm(pid) + ' is already on ' + areaName(x.a) + ' for Qual ' + r.n, l2 };
      if (r.t) { const w = qWin(r), pr = shiftProb(pid, w.d, w.s, w.e); if (pr && pr.hard) return pr; } }
    return null;
  }
  function warnsFor(r, i) {
    const a = S[SK][r.n] || {}, w = [], seen = {}; SL.forEach(k => { const id = a[k]; if (id && S.p[id]) (seen[id] = seen[id] || []).push(k); });
    Object.keys(seen).forEach(id => { if (seen[id].length > 1) w.push({ t:'dbl', k:seen[id], s:nm(id) + ' is in ' + seen[id].length + ' slots at once' }); });
    if (r.done) return w;
    SL.forEach(k => { const id = a[k]; if (!id || !S.p[id]) return; const bz = busyFor(id, r, i), ot = otherAt(r.n, id); if (ot) w.push({ t:'dbl', k:[k], s:nm(id) + ' is also ' + (ot === 'safety' ? 'on safety' : 'scouting') + ' in this match' }); else if (bz) w.push({ t:'drv', k:[k], s:bz.l1 + '. ' + bz.l2 }); else if (pitAt(id, r)) w.push({ t:'pit', k:[k], s:nm(id) + ' is on a ' + areaName(pitAt(id, r).a) + ' shift (' + shTxt(pitAt(id, r)) + ') then' }); else if (S.p[id].s === 'away') w.push({ t:'away', k:[k], s:nm(id) + ' is marked away' }); });
    const soon = r.t ? (r.t - schedNow() < 600 && r.t - schedNow() > -300) : (i - ctx.ni <= 1);
    const emp = SL.filter(k => !a[k] || !S.p[a[k]]); if (soon && emp.length) w.push({ t:'emp', k:emp, s:emp.map(k => SN[k]).join(', ') + ' empty' });
    return w;
  }

  // changes with undo / redo (patches, so a teammate's newer edits are never rolled back)
  const clone = o => JSON.parse(JSON.stringify(o));
  const snap = () => ({ p:clone(S.p), pit:clone(S.pit), ps:clone(S.ps), st:clone(S.st), sf:clone(S.sf), cfg:clone(S.cfg), sh:clone(S.sh), ar:clone(S.ar) });
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  function diff(A, B) {
    const ops = [];
    ['p', 'pit', 'ps', 'cfg', 'sh', 'ar'].forEach(c => new Set([...Object.keys(A[c]), ...Object.keys(B[c])]).forEach(a => { if (!same(A[c][a], B[c][a])) ops.push({ c, a, o:A[c][a], n:B[c][a] }); }));
    ['st', 'sf'].forEach(c => new Set([...Object.keys(A[c]), ...Object.keys(B[c])]).forEach(q => new Set([...Object.keys(A[c][q] || {}), ...Object.keys(B[c][q] || {})]).forEach(k => { const o = (A[c][q] || {})[k], n = (B[c][q] || {})[k]; if (o !== n) ops.push({ c, a:q, b:k, o, n }); })));
    return ops;
  }
  function apply(ops, dir) {
    ops.forEach(op => {
      const v = dir === 'undo' ? op.o : op.n;
      if (op.c === 'st' || op.c === 'sf') { const row = S[op.c][op.a] = S[op.c][op.a] || {}; if (v === undefined) delete row[op.b]; else row[op.b] = v; if (!Object.keys(row).length) delete S[op.c][op.a]; }
      else if (v === undefined) delete S[op.c][op.a]; else S[op.c][op.a] = v;
    });
  }
  function act(label, fn) {
    if (isRO()) return false;
    const A = snap(); fn(); const ops = diff(A, S); if (!ops.length) return false;
    undoS.push({ label, ops }); if (undoS.length > 60) undoS.shift(); redoS.length = 0;
    save(); showUndo(label); redraw(); return true;
  }
  function doUndo() { if (ui.sec === 'drive' && window.driveApi) return window.driveApi.undo(); const x = undoS.pop(); if (!x) return; apply(x.ops, 'undo'); redoS.push(x); save(); showUndo('Undid: ' + x.label, true); redraw(); }
  function doRedo() { if (ui.sec === 'drive' && window.driveApi) return window.driveApi.redo(); const x = redoS.pop(); if (!x) return; apply(x.ops, 'redo'); undoS.push(x); save(); showUndo('Redid: ' + x.label, false, true); redraw(); }
  function showUndo(text, redo, undone) {
    if (!undoBar) { undoBar = document.createElement('div'); undoBar.className = 'st-undo'; undoBar.setAttribute('role', 'status'); document.body.appendChild(undoBar); undoBar.addEventListener('click', e => { const b = e.target.closest('[data-s]'); if (!b) return; if (b.dataset.s === 'undo') doUndo(); else if (b.dataset.s === 'redo') doRedo(); }); }
    undoBar.innerHTML = '<span>' + bx(text) + '</span>' + (redo ? '<button type="button" data-s="redo">Redo</button>' : undone ? '<button type="button" data-s="undo">Undo</button>' : '<button type="button" data-s="undo">Undo</button>');
    undoBar.hidden = false; clearTimeout(undoT); undoT = setTimeout(() => { undoBar.hidden = true; }, 7000);
  }

  // basic edits
  const place = (q, k, id) => { const row = S[SK][q] = S[SK][q] || {}; row[k] = id; };
  const clearSlot = (q, k) => { const row = S[SK][q]; if (!row) return; delete row[k]; if (!Object.keys(row).length) delete S[SK][q]; };
  function removePerson(id) { delete S.p[id]; delete S.pit[id]; delete S.ps[id]; Object.keys(S.sh).forEach(k => { if (S.sh[k].p === id) delete S.sh[k]; }); Object.keys(S.st).forEach(q => { SLS.forEach(k => { if (S.st[q][k] === id) delete S.st[q][k]; }); if (!Object.keys(S.st[q]).length) delete S.st[q]; }); Object.keys(S.sf).forEach(q => { if ((S.sf[q] || {}).sf === id) delete S.sf[q]; }); if (T.brush === id) T.brush = null; }
  function addNames(txt, tag) {
    const raw = String(txt || ''), parts = (/\n/.test(raw) ? raw.split(/\r?\n/) : raw.split(/[,;]/)).map(x => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const have = new Set(Object.keys(S.p).map(id => lc(S.p[id].n))); let n = 0;
    act('Added ' + parts.length + ' ' + (parts.length === 1 ? 'person' : 'people'), () => parts.forEach(x => { x = x.slice(0, 40); if (have.has(lc(x))) return; have.add(lc(x)); S.p[rid()] = tag ? { n:x, t:[tag] } : { n:x }; n++; }));
    return n;
  }

  // presence / logins
  async function fetchPres(force) {
    const m = me(); if (!m || m.fam || !window.teamCall) return; if (!force && Date.now() - memAt < 15000) return; memAt = Date.now();
    try { const d = await window.teamCall('/api/team'); mem = d.members || []; onl = new Set((d.online || []).filter(o => o.role !== 'family').map(o => lc(o.name))); softDraw(); } catch {}
  }
  const canNet = () => { const m = me(); return !!(m && !m.fam); };
  const isOn = id => !!(S.p[id] && S.p[id].l && onl.has(S.p[id].l));
  const dot = id => { const p = S.p[id]; if (!p || !p.l) return ''; return '<i class="st-dot ' + (onl.has(p.l) ? 'on' : 'lk') + '" title="' + (onl.has(p.l) ? 'Linked, online now' : 'Linked to a login, not online') + '"></i>'; };
  const memName = l => { const m = mem.find(x => x.name_id === l); return m ? m.name : l; };
  const suggest = id => { const p = S.p[id]; if (!p || p.l || !mem.length) return null; const taken = new Set(Object.keys(S.p).map(i => S.p[i].l).filter(Boolean)); return mem.find(m => lc(m.name) === lc(p.n) && !taken.has(m.name_id)) || null; };
  function link(id, l) { act(l ? 'Linked ' + nm(id) + ' to ' + memName(l) : 'Unlinked ' + nm(id), () => { if (l) Object.keys(S.p).forEach(o => { if (S.p[o].l === l) delete S.p[o].l; }); if (l) S.p[id].l = l; else delete S.p[id].l; }); }
  function myId() {
    const m = me(); if (m) { const id = Object.keys(S.p).find(i => S.p[i].l === m.id); if (id) return id; }
    const d = localStorage.getItem(MEK); return d && S.p[d] ? d : null;
  }

  // tools on the stands board
  const idxOf = n => QL.findIndex(r => r.n === n);
  const rangeRows = (from, n) => { const i = idxOf(from); return i < 0 ? [] : QL.slice(i, i + n); };
  const N = () => Math.max(1, Math.min(9999, +ui.n || 6));
  const skipNote = sk => { if (sk) showUndo(sk + ' slot' + (sk === 1 ? '' : 's') + ' left empty: those drive team members are busy then.'); };
  function copyFocus(n) { const i = idxOf(T.focus); if (i < 0) return; const src = clone(S[SK][T.focus] || {}); let sk = 0;
    act('Copied Qual ' + T.focus + (sfm() ? ' safety' : ' scouts') + ' to the next ' + n, () => QL.slice(i + 1, i + 1 + n).forEach((r, j) => { SL.forEach(k => { if (src[k] && !busyFor(src[k], r, i + 1 + j) && !hardFor(src[k], r)) place(r.n, k, src[k]); else { if (src[k]) sk++; clearSlot(r.n, k); } }); })); skipNote(sk); }
  function shift(dir) { const i = idxOf(T.focus); if (i < 0) return; let sk = 0;
    act('Moved everyone ' + (dir > 0 ? 'one match later' : 'one match earlier') + ' from Qual ' + T.focus, () => {
      const rows = QL.slice(i), a = rows.map(r => clone(S[SK][r.n] || {}));
      rows.forEach((r, j) => { const from = a[j - dir]; SL.forEach(k => { if (from && from[k] && !busyFor(from[k], r, i + j) && !hardFor(from[k], r)) place(r.n, k, from[k]); else { if (from && from[k]) sk++; clearSlot(r.n, k); } }); });
    }); skipNote(sk); }
  function clearRange(n) { const rows = rangeRows(T.focus, n); act('Cleared ' + rows.length + ' match' + (rows.length === 1 ? '' : 'es'), () => rows.forEach(r => SL.forEach(k => clearSlot(r.n, k)))); }
  // Works out what auto-fill would do WITHOUT changing anything (used by the preview and by Apply).
  // Auto length: pick the run length (matches in a row) nearest the chosen one that divides the whole qualification schedule evenly, so the fixed swap grid never ends on a short block, and still leaves each group enough rest while the other groups work
  const autoLen = (want, p, rest) => { const N = QL.length, G = Math.floor(p / Math.max(1, SL.length)), minL = G > 1 ? Math.max(1, Math.ceil(rest / (G - 1))) : 1; let best = 0; for (let L = 1; L <= N; L++) { if (N % L || L < minL) continue; if (!best || Math.abs(L - want) < Math.abs(best - want)) best = L; } return best && Math.abs(best - want) <= 2 ? best : want; };
  function planAuto(n) {
    const rows = rangeRows(T.focus, n), i0 = idxOf(T.focus), on0 = Math.max(1, +S.cfg.on || 3), rest = Math.max(0, S.cfg.rest == null ? 1 : +S.cfg.rest), all = pool(), pm = Object.keys(S.p).filter(inSP).length, usePool = pm > 0 && S.cfg.po !== 0, ids = usePool ? all.filter(inSP) : all, on = S.cfg.al === 1 ? autoLen(on0, ids.length, rest) : on0;
    const plan = { rows, on, auto:S.cfg.al === 1, rest, fills:[], empties:0, short:0, people:new Set(), drv:0, pool:ids.length, drvPool:ids.filter(driveP).length, usePool, pm };
    if (!rows.length || !ids.length) { plan.empties = rows.length * SL.length; plan.short = plan.empties; return plan; }
    const st = {}; ids.forEach(id => { st[id] = { run:0, rest:99, cnt:0, last:-9, lim:on }; });
    QL.forEach((r, j) => { if (j >= i0 && j < i0 + rows.length) return; const a = S[SK][r.n] || {}; ids.forEach(id => { if (SL.some(k => a[k] === id)) st[id].cnt++; }); });
    for (let j = Math.max(0, i0 - (on + rest + 1)); j < i0; j++) { const a = S[SK][QL[j].n] || {}; ids.forEach(id => { const s = st[id]; if (SL.some(k => a[k] === id)) { s.run++; s.rest = 0; s.last = j; } else { s.rest++; if (s.rest >= rest) s.run = 0; } }); }
    // with Stagger swaps off, everyone swaps on the same FIXED matches: group boundaries sit every 'on' matches counted from Qual 1, so separate auto-fills, drive team drop-outs and scouts already mid-run all line up
    const sync = S.cfg.sg === 0 || S.cfg.al === 1, nextB = g => (Math.floor(g / on) + 1) * on; plan.sync = sync;
    if (sync) ids.forEach(id => { if (st[id].rest === 0 && st[id].run > 0) st[id].lim = Math.min(on, st[id].run + nextB(i0) - i0); });
    const prevSlot = {}; if (i0 > 0) { const a = S[SK][QL[i0 - 1].n] || {}; SL.forEach(k => { if (a[k]) prevSlot[a[k]] = k; }); }
    rows.forEach((r, j) => {
      const orig = S[SK][r.n] || {}, row = clone(orig), inRow = new Set(SL.map(k => row[k]).filter(Boolean)), empty = SL.filter(k => !row[k] || !S.p[row[k]]), gi = i0 + j;
      plan.empties += empty.length;
      const cand = ids.filter(id => !inRow.has(id) && st[id].run < st[id].lim && !busyFor(id, r, gi) && !hardFor(id, r)), mid = id => st[id].run > 0 && st[id].run < st[id].lim ? 1 : 0;
      const be = sync ? Math.min(rows.length - 1, j + nextB(gi) - gi - 1) : j, ff = id => { if (!sync) return 1; for (let k = j; k <= be; k++) { const o = S[SK][rows[k].n] || {}; if (busyFor(id, rows[k], i0 + k) || hardFor(id, rows[k]) || SL.some(q => o[q] === id)) return 0; } return 1; }, fm = {}; if (sync) cand.forEach(id => { fm[id] = ff(id); });
      cand.sort((x, y) => (sync ? fm[y] - fm[x] : 0) || mid(y) - mid(x) || st[x].cnt - st[y].cnt || st[x].last - st[y].last || nm(x).localeCompare(nm(y)));
      const pick = cand.slice(0, empty.length), left = empty.slice(), done = new Set();
      // new runs start with a fresh limit; people who all start together get shorter first runs so they do not all swap at once
      const fresh = pick.filter(id => !mid(id)); fresh.forEach((id, x) => { st[id].lim = sync ? Math.min(on, nextB(gi) - gi) : j === 0 && fresh.length > 1 ? Math.max(1, on - Math.floor(x * on / fresh.length)) : on; });
      pick.forEach(id => { const want = prevSlot[id], k = left.includes(want) ? want : null; if (k) { row[k] = id; left.splice(left.indexOf(k), 1); done.add(id); } });
      pick.filter(id => !done.has(id)).forEach(id => { const k = left.shift(); if (k) row[k] = id; });
      SL.forEach(k => { if (row[k] && row[k] !== orig[k]) { plan.fills.push({ q:r.n, k, id:row[k] }); plan.people.add(row[k]); if (driveP(row[k])) plan.drv++; } });
      const now = new Set(SL.map(k => row[k]).filter(Boolean));
      ids.forEach(id => { const s = st[id]; if (now.has(id)) { s.run++; s.rest = 0; s.cnt++; s.last = gi; } else { s.rest++; if (s.rest >= rest) { s.run = 0; s.lim = on; } } });
      Object.keys(prevSlot).forEach(x => delete prevSlot[x]); SL.forEach(k => { if (row[k]) prevSlot[row[k]] = k; });
    });
    plan.short = plan.empties - plan.fills.length;
    return plan;
  }
  // Safety auto-fill from the Pit board: same planner, run for the single 'sf' slot (S.sf) starting at the selected Pit match
  function sfPlan(n) { const a = SL, b = SK, c = T.focus; SL = SLF; SK = 'sf'; T.focus = T.pfo; try { const pl = planAuto(n); return { pl, txt:autoText(pl) }; } finally { SL = a; SK = b; T.focus = c; } }
  function sfAutofill(n) {
    const pl = sfPlan(n).pl; if (!pl.fills.length) return;
    act('Filled safety for ' + pl.fills.length + ' match' + (pl.fills.length === 1 ? '' : 'es') + ' (' + qr(pl.rows) + ')', () => pl.fills.forEach(f => { S.sf[f.q] = { sf:f.id }; }));
  }
  const qr = rows =>rows.length ? 'Qual ' + rows[0].n + (rows.length > 1 ? '-' + rows[rows.length - 1].n : '') : '';
  function autoText(plan) {
    if (!plan.rows.length) return 'There are no matches to fill from here.';
    if (!plan.pool) return plan.usePool ? 'Nobody in the scout pool is available (' + plan.pm + ' in the pool, all away or placed in the pit). Add people to the pool, or turn off "Only fill from the scout pool" in Options.' : 'Nobody is available to place. Add people first, or mark people as here instead of away.';
    if (!plan.fills.length) return plan.empties ? 'Nobody is free for the empty slots in ' + qr(plan.rows) + ' (everyone is resting or busy on the drive team' + (plan.usePool ? '; ' + plan.pool + ' in the scout pool' : '') + '). Try a smaller rest time in Options.' : 'Nothing to fill: every ' + (sfm() ? 'match' : 'slot') + ' in ' + qr(plan.rows) + ' already has a ' + (sfm() ? 'safety person' : 'scout') + '.';
    const f = plan.fills.length, pc = plan.people.size;
    return 'Fills ' + f + ' empty slot' + (f === 1 ? '' : 's') + ' in ' + qr(plan.rows) + ' using ' + pc + ' ' + (pc === 1 ? 'person' : 'people') + '. ' + (plan.usePool ? 'Only the scout pool is used (' + plan.pool + ' available of ' + plan.pm + '). ' : '') + 'Each person ' + (sfm() ? 'covers ' : 'scouts ') + plan.on + ' match' + (plan.on === 1 ? '' : 'es') + (plan.auto ? ' (length picked automatically)' : '') + ' in a row, then swaps for someone fresh and rests ' + plan.rest + '. ' + (sfm() ? 'Safety already set is kept. Scouts and anyone on a pit shift are skipped.' : 'Slots that already have a scout are kept.')
      + (plan.drvPool ? ' Drive team members are used when free' + (plan.drv ? ' (' + plan.drv + ' slot' + (plan.drv === 1 ? '' : 's') + ' here)' : '') + ', never while they are busy with a match.' : '')
      + (plan.sync && plan.pool && plan.pool < 2 * SL.length ? ' The pool has ' + plan.pool + ' people, fewer than two full groups (' + 2 * SL.length + '), so swaps will be uneven. Add people to the pool for clean swaps.' : '')
      + (plan.short ? ' ' + plan.short + ' slot' + (plan.short === 1 ? '' : 's') + ' will stay empty: not enough free people' + (plan.usePool ? ' in the scout pool (add more people to it)' : '') + '.' : '');
  }
  function autofill(n) {
    const plan = planAuto(n); if (!plan.fills.length) return;
    act('Auto-filled ' + plan.fills.length + ' slot' + (plan.fills.length === 1 ? '' : 's') + ' in ' + qr(plan.rows) + (plan.drv ? ' (' + plan.drv + ' by free drive team members)' : ''), () => plan.fills.forEach(f => place(f.q, f.k, f.id)));
  }

  // html
  const LEDE = { drive:'', pit:'', people:'Everyone helping at this event. Add names and link logins here. Place people in the Drive, Pit (including Safety) and Scouting tabs.', scout:'', safety:'' };
  // (the numbered setup guide was removed on purpose; restore it by re-adding a strip above the section here)
  const hist = () => ui.sec === 'drive' && window.driveApi ? window.driveApi.hist() : { u:undoS.length, r:redoS.length };
  const ub = () => isRO() ? '' : `<button type="button" class="st-b" data-s="undo" ${hist().u ? '' : 'disabled'} title="Ctrl+Z">Undo</button><button type="button" class="st-b" data-s="redo" ${hist().r ? '' : 'disabled'} title="Ctrl+Y">Redo</button>`;
  const whoBtn = () => `<button type="button" class="st-b" data-s="pop" data-p="who" aria-haspopup="true">Who's where</button>`;
  const tabOn = v => ui.sec === v;
  function barHTML() {
    const seg = [['drive', 'Drive', 'Who drives our matches'], ['pit', 'Pit', 'Pit crew, pit scouting and safety'], ['scout', 'Scouting', 'Stands and pit scouts'], ['people', 'People', 'Everyone and where they go']], sc = isBd();
    return `<div class="st-top"><div class="st-seg" role="tablist" aria-label="Schedule sections">${seg.map(([v, n, h]) => `<button type="button" role="tab" aria-selected="${tabOn(v)}" class="${tabOn(v) ? 'on' : ''}" data-s="sec" data-v="${bx(v)}" title="${h}">${n}${v === 'pit' ? ' <small>' + new Set(Object.keys(S.sh).map(k => S.sh[k].p).concat(Object.keys(S.sf).map(q => (S.sf[q] || {}).sf)).filter(id => S.p[id])).size + '</small>' : v === 'people' ? ' <small>' + Object.keys(S.p).length + '</small>' : ''}</button>`).join('')}</div>
      <span class="sd-date" ${SD.days().length === 1 ? '' : 'hidden'}>${SD.days().length === 1 ? bx(SD.dayK(SD.days()[0])) : ''}</span>${sc ? '' : `<div class="st-ub">${whoBtn()}${ub()}</div>`}</div>${sc || !LEDE[ui.sec] ? '' : `<p class="st-lede">${bx(LEDE[ui.sec])}</p>`}`;
  }
  function allWarns() { const o = []; QL.forEach((r, i) => { if (r.done) return; warnsFor(r, i).forEach(x => { if (x.t !== 'emp') o.push({ q:r.n, s:x.s }); }); }); return o; }
  // ONE always-visible compact tool strip above the grid (hints are tooltips only)
  function clearCounts() { let slots = 0, rows = 0; Object.keys(S[SK]).forEach(q => { const n = SL.filter(k => S[SK][q][k]).length; if (n) { slots += n; rows++; } }); return { slots, rows, ps:0 }; }
  function tbHTML() {
    const ro = isRO(), r = QL.find(x => x.n === T.focus), aw = allWarns().length, d = r ? '' : ' disabled', from = r ? 'Qual ' + r.n : 'the selected match', cc = clearCounts(), nn = sfm() ? 'safety person' : 'six scouts';
    const bt = (a, l, t, c) => `<button type="button" class="st-b ${c || ''}" data-s="${bx(a)}" title="${bx(t)}"${d}>${l}</button>`;
    const g = (x, lb) => `<span class="st-g" role="group"${lb ? ` aria-label="${lb}"` : ''}>${x}</span>`;
    const ed = ro ? '' : g(bt('auto', 'Auto-fill \u25B8', 'Preview, then fill empty slots from ' + from, 'pri'), 'Auto-fill')
      + g(bt('copy1', 'Copy to next', 'Copy the ' + nn + ' of ' + from + ' into the next match') + bt('copyN', 'Same for', 'Copy the ' + nn + ' of ' + from + ' forward for N matches') + `<input type="number" class="st-in st-num st-nn" min="1" max="999" id="stN" value="${N()}" aria-label="How many matches the tools change" title="How many matches the tools change">`
        + bt('shiftE', '\u25C0 Shift', 'Pull everyone one match earlier (a match was dropped)') + bt('shiftL', 'Shift \u25B6', 'Push everyone one match later (a match was added)')
        + bt('clrN', 'Clear N', 'Empty the next N matches from ' + from), 'Fill tools');
    const hist = ro ? '' : g(`<button type="button" class="st-b" data-s="undo" ${undoS.length ? '' : 'disabled'} title="Ctrl+Z">Undo</button><button type="button" class="st-b" data-s="redo" ${redoS.length ? '' : 'disabled'} title="Ctrl+Y">Redo</button>`, 'History');
    const nav = g(whoBtn() + `<button type="button" class="st-b" data-s="jump" title="Scroll to the next match">Jump to next</button>` + (aw ? `<button type="button" class="st-b warn" data-s="pop" data-p="warn" aria-haspopup="true">${aw} to check</button>` : '') + `<button type="button" class="st-b" data-s="pop" data-p="opts" aria-haspopup="true">Options \u25BE</button><button type="button" class="st-b st-q" data-s="pop" data-p="key" aria-label="How to read the board" title="How to read the board">?</button>`, 'View');
    const clr = ro ? '' : g(`<button type="button" class="st-b dng" data-s="clearall" ${cc.slots || cc.ps ? '' : 'disabled'} title="Remove every ${sfm() ? 'safety' : 'stands'} assignment (one undo step)">Clear all</button>`, 'Danger');
    return `<div class="st-tb" role="toolbar" aria-label="${sfm() ? 'Safety' : 'Scouting'} tools">${ed}${hist}${nav}${clr}</div>`;
  }
  // safety for the next match on the field (any match, not only ours), for the Next Match card
  window.pitSafety = () => { try { const qs = quals(), r = qs[nextI(qs)]; if (!r) return null; let id = (S.sf[r.n] || {}).sf; if (!id || !S.p[id]) { const x = Object.keys(S.sh).map(k => S.sh[k]).find(z => z && z.q === r.n && z.a === 'sf' && S.p[z.p]); id = x ? x.p : ''; } return id ? { name:nm(id), q:r.n, t:r.t, day:r.t ? SD.dayK(SD.key(r.t)) : '' } : { name:'', q:r.n, t:r.t }; } catch { return null; } };
  window.staffSec = () => ui.sec; window.staffRefuse = (a, b) => showRefuse(a, b);
  window.staffBar = () => { mkCtx(); return barHTML(); };

  const POOLF = [['all', 'Everyone'], ['np', 'Not placed'], ['drive', 'Drive team'], ['pit', 'Pit'], ['scout', 'Scouting']];
  const chip = (id, o = {}) => {
    const p = S.p[id]; if (!p) return '';
    const away = p.s === 'away', pl = placeOf(id); let sub = o.sub, cls = o.cls || '', ttl = '';
    if (o.pool) {
      if (pl === 'drive') { const r = QL.find(x => x.n === T.focus), b = r ? busyFor(id, r, idxOf(r.n)) : null; if (b) { cls += ' busy'; sub = 'drive team \u00b7 busy'; ttl = b.text + ' (checked for Qual ' + r.n + ')'; } else { sub = 'drive team'; ttl = 'Drive team member. Free to scout when they have no match role.'; } }
      else if (pl === 'pit') sub = 'pit crew'; else if (pl === 'ps') sub = 'pit scout'; else if (away) sub = 'away';
    }
    return `<span class="st-chip ${cls} ${T.brush === id ? 'sel' : ''} ${away ? 'away' : ''}" data-pid="${bx(id)}" data-src="${o.src || 'pool'}" ${ttl ? `title="${bx(ttl)}"` : ''} ${o.q ? `data-q="${bx(o.q)}" data-k="${bx(o.k)}"` : ''} ${o.tap === false ? '' : `data-s="sel"`} ${o.tap === false ? '' : `role="button" tabindex="0" aria-pressed="${T.brush === id}"`}>${dot(id)}<b>${bx(nm(id))}</b>${sub ? '<small>' + bx(sub) + '</small>' : ''}${cu(id) && !o.src ? '<em>\u00d7' + cu(id) + '</em>' : ''}${o.pool ? `<u class="st-sch" data-who="${bx(id)}" role="button" aria-label="Open ${bx(p.n)}'s schedule" title="Open schedule">\u25A4</u>` : ''}</span>`;
  };
  function poolIds(pit) {
    const q = lc(T.pq), f = T.pf;
    return sorted(Object.keys(S.p)).filter(id => {
      if (q && !lc(full(id)).includes(q)) return false; const pl = placeOf(id), p = S.p[id];
      if (f === 'np') return pl === 'stands' && !cu(id) && p.s !== 'away'; if (f === 'drive') return pl === 'drive';
      if (f === 'pit') return pl === 'pit'; if (f === 'scout') return pl === 'stands' || pl === 'ps'; return true; });
  }
  const poolHTML = pit => {
    const ids = poolIds(pit);
    return ids.length ? ids.map(id => chip(id, { pool:pit ? 'pit' : 'stands' })).join('') : `<p class="st-empty">${T.pq ? 'Nobody matches that search.' : T.pf !== 'all' ? 'Nobody in this group. Choose "Everyone" to see all.' : 'No people yet.'}</p>`;
  };
  const poolCard = pit => `<div class="st-card st-poolc" data-drop="pool"><h3>${pit ? 'Pick people for the pit' : 'People to place'} <small>${poolIds(pit).length}</small></h3>
    <input type="search" class="st-in" id="stPoolQ" placeholder="Search people" value="${bx(T.pq)}" autocomplete="off" data-lpignore="true" aria-label="Search people">
    <div class="st-fl st-pf" role="group" aria-label="Show">${POOLF.filter(x => !pit || x[0] !== 'drive').map(([v, n]) => `<button type="button" class="st-b ${T.pf === v ? 'on' : ''}" data-s="pf" data-v="${bx(v)}" aria-pressed="${T.pf === v}">${n}</button>`).join('')}</div>
    <p class="st-help${T.brush ? '' : ' helptx'}">${pit ? (T.brush ? 'Placing <b>' + bx(nm(T.brush)) + '</b>. Tap cells in the grid. Tap the name again to stop.' : 'Tap a name, then tap cells in the grid. Or drag a name onto a cell, or tap a cell and pick someone.') : T.brush ? 'Placing <b>' + bx(nm(T.brush)) + '</b>. Tap slots in the grid. Tap the name again, or Done, to stop.' : 'Drag a name onto the grid, down a column to fill many matches. Or tap a name, then tap slots. A \u00d7 number is how many matches they already have.'}</p>
    <div class="st-chips" id="stPool">${poolHTML(pit)}</div></div>`;
  const msgBtn = (w, label) => canNet() && !isRO() ? `<button type="button" class="st-b" data-s="msg" data-w="${bx(w)}">${label || 'Message'}</button>` : '';
  function noPeopleHTML() {
    const d = dd(), have = new Set(Object.keys(S.p).map(id => lc(S.p[id].n))), roster = d ? [...new Set([...d.ROLES.flatMap(([r]) => d.D.roster[r] || []), ...(d.D.pool || [])])].filter(x => x && !have.has(lc(x))) : [];
    if (isRO()) return '<div class="st-card"><p class="st-help">No people have been added yet.</p></div>';
    return `<div class="st-card st-bigadd" id="stAddCard"><h3>Add your people</h3><p class="st-help helptx">Everyone helping at this event: drive team, pit crew, scouts, parents. Paste a list with one name per line. You can set tags and logins afterwards.</p>
      <textarea id="stAdd" class="st-in st-ta" rows="6" placeholder="Sam Rivera&#10;Alex Chen&#10;Jordan Lee" autocomplete="off" aria-label="Names, one per line"></textarea>
      <div class="st-row2"><button type="button" class="st-b pri" data-s="addnames">Add these people</button>${roster.length ? `<button type="button" class="st-b" data-s="import">Use the ${roster.length} name${roster.length === 1 ? '' : 's'} from the Drive roster</button>` : ''}<span class="st-help helptx">Ctrl+Enter also adds.</span></div></div>`;
  }

  // Pit board: one row per qualification match (all of them, grouped by day). Columns = Pit crew, Pit scouting, Safety, your own areas
  // Each assignment is stored as S.sh[id] = { p, a, q:qualNumber, d, s, e } (s..e = that match's time) so conflict checks and schedules keep working.
  const qWin = r => { if (!r.t) return { d:SD.days()[0] || SD.key(schedNow()), s:0, e:0 }; const m = SD.mins(r.t); return { d:SD.key(r.t), s:m, e:Math.min(1440, m + 5) }; };
  // Safety ('sf') is stored in S.sf[q] = { sf:personId } (one person per match); the other columns are S.sh shifts
  const cellOf = (q, a) => a === 'sf' ? (((S.sf[q] || {}).sf && S.p[S.sf[q].sf]) ? [{ id:'sf:' + q, p:S.sf[q].sf, a:'sf', q }] : []) : Object.keys(S.sh).filter(k => S.sh[k] && S.sh[k].q === q && S.sh[k].a === a && S.p[S.sh[k].p]).map(k => Object.assign({ id:k }, S.sh[k]));
  function shiftProb(pid, d, s, e, ign) {
    const ig = z => ign instanceof Set ? ign.has(z) : z === ign;   // ign = one id, or a Set of ids (a Safety block being moved)
    const o = shiftsOf(pid).find(x => !ig(x.id) && x.d === d && x.s < e && x.e > s);
    if (o) return { hard:true, l1:nm(pid) + ' is already on ' + areaName(o.a) + (o.q != null ? ' for Qual ' + o.q : ' ' + shTxt(o)), l2:'One person can only be in one place at a time. Remove them there first.' };
    const sq = Object.keys(S.sf).find(q => (S.sf[q] || {}).sf === pid && !ig('sf:' + q) &&(r => r && r.t && (w => w.d === d && w.s < e && w.e > s)(qWin(r)))(QL.find(x => String(x.n) === String(q))));
    if (sq) return { hard:true, l1:nm(pid) + ' is already on Safety for Qual ' + sq, l2:'One person can only be in one place at a time. Remove them there first.' };
    const lo = SD.linK(d, s), hi = SD.linK(d, e), n = lc(full(pid));
    for (const w of wins()) { if (!w.names.has(n) || !w.o.t || !(SD.lin(w.a) < hi && SD.lin(w.b) > lo)) continue; const role = roleAt(w.o.key, full(pid));
      return { l1:nm(pid) + ' is ' + (role ? 'the ' + role : 'on the drive team') + ' in Qual ' + w.o.n + ' (' + SD.t(w.o.t) + ')', l2:'Free again after ' + SD.t(w.b) + '. That overlaps this match.' }; }
    return null;
  }
  const delCell = (q, a) => { if (a === 'sf') { delete S.sf[q]; return; } Object.keys(S.sh).forEach(k => { if (S.sh[k] && S.sh[k].q === q && S.sh[k].a === a) delete S.sh[k]; }); };
  const putCell = (pid, a, q, w) => { if (a === 'sf') S.sf[q] = { sf:pid }; else S.sh[rid()] = { p:pid, a, d:w.d, s:w.s, e:w.e, q }; };
  const sameCell = (pid, a, q) => a === 'sf' ? (S.sf[q] || {}).sf === pid : Object.keys(S.sh).some(k => S.sh[k] && S.sh[k].q === q && S.sh[k].p === pid && S.sh[k].a === a);
  // what else holds this person in match q (other than column a), or ''
  function elseAt(pid, a, q) {
    const k = Object.keys(S.sh).find(k => S.sh[k] && S.sh[k].q === q && S.sh[k].p === pid && S.sh[k].a !== a); if (k) return 'on ' + areaName(S.sh[k].a) + ' for';
    if (a !== 'sf' && (S.sf[q] || {}).sf === pid) return 'on Safety for';
    if (a === 'sf' && SLS.some(s => (S.st[q] || {})[s] === pid)) return 'scouting in'; return '';
  }
  const cellProb = (pid, a, r, w) => { const e = elseAt(pid, a, r.n); return e ? { hard:true, l1:nm(pid) + ' is already ' + e + ' Qual ' + r.n, l2:'One person can only be in one place at a time. Remove them there first.' } : shiftProb(pid, w.d, w.s, w.e); };
  // Safety box check for moving/resizing a block: own = Set of 'sf:q' ids the block is leaving (they do not count as conflicts)
  const sfProb = (pid, r, own) => { const e = elseAt(pid, 'sf', r.n), w = qWin(r); return e ? { hard:true, l1:nm(pid) + ' is already ' + e + ' Qual ' + r.n, l2:'One person can only be in one place at a time.' } : shiftProb(pid, w.d, w.s, w.e, own); };
  const SHIELD = '<svg class="sf-ic" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M8 1.2l5.8 2v4.4c0 3.2-2.4 5.6-5.8 7.2-3.4-1.6-5.8-4-5.8-7.2V3.2z" fill="currentColor"/></svg>';
  function addCell(pid, a, q) {
    const r = QL.find(x => x.n === q); if (!r || !S.p[pid]) return; const w = qWin(r);
    if (sameCell(pid, a, q)) return;
    const pr = cellProb(pid, a, r, w);
    if (pr && pr.hard) { showRefuse(pr.l1, pr.l2); return; }
    const run = () => act('Put ' + nm(pid) + ' on ' + areaName(a) + ' for Qual ' + q, () => { if (a === 'sf') delCell(q, 'sf'); putCell(pid, a, q, w); });
    if (pr) showRefuse(pr.l1, pr.l2, run); else { hideRefuse(); run(); }
  }
  // drag-paint: put one person on many matches in one column in a single undo step (adds beside others; Safety stays one person)
  function paintCells(pid, a, qs) {
    if (!S.p[pid] || !qs.length) return; const ok = [], bad = [];
    qs.forEach(q => { const r = QL.find(x => x.n === q); if (!r) return; const w = qWin(r); if (sameCell(pid, a, q)) return;
      const pr = cellProb(pid, a, r, w); if (pr) bad.push(pr); else ok.push([q, w]); });
    if (ok.length) { hideRefuse(); act('Put ' + nm(pid) + ' on ' + areaName(a) + ' for ' + (ok.length === 1 ? 'Qual ' + ok[0][0] : ok.length + ' matches (Qual ' + ok[0][0] + '-' + ok[ok.length - 1][0] + ')'), () => ok.forEach(([q, w]) => { if (a === 'sf') delCell(q, 'sf'); putCell(pid, a, q, w); })); }
    if (bad.length) showRefuse(bad[0].l1, bad.length > 1 ? bad.length + ' matches skipped. ' + bad[0].l2 : bad[0].l2);
  }
  const pitCols = () => T.pcol && areaList().some(x => x[0] === T.pcol) ? [T.pcol] : areaList().map(x => x[0]);
  function pitCopy(n, clearOnly) {
    const i = idxOf(T.pfo); if (i < 0) return; const cols = pitCols(), rows = clearOnly ? QL.slice(i, i + n) : QL.slice(i + 1, i + 1 + n), src = {}; let sk = 0;
    cols.forEach(a => { src[a] = cellOf(QL[i].n, a).map(x => x.p); });
    act(clearOnly ? 'Cleared ' + rows.length + ' match' + (rows.length === 1 ? '' : 'es') : 'Copied Qual ' + QL[i].n + ' to the next ' + rows.length, () => rows.forEach(r => { const w = qWin(r);
      cols.forEach(a => { delCell(r.n, a); if (clearOnly) return;
        src[a].forEach(p => { if (elseAt(p, a, r.n) || Object.keys(S.sh).some(k => S.sh[k].q === r.n && S.sh[k].p === p) || (S.sf[r.n] || {}).sf === p || shiftProb(p, w.d, w.s, w.e)) { sk++; return; } putCell(p, a, r.n, w); }); }); }));
    if (sk) showUndo(sk + ' placement' + (sk === 1 ? '' : 's') + ' skipped: that person is busy then.');
  }
  function pitHTML() {
    if (!Object.keys(S.p).length) return `<div class="st-wrap">${noPeopleHTML()}</div>`;
    const ro = isRO(), areas = areaList(), tpl = `--pcn:${areas.length};grid-template-columns:8.6em repeat(${areas.length},minmax(8em,1fr))`;
    const bt = (a, l, t, c, x) => `<button type="button" class="st-b ${c || ''}" data-s="${bx(a)}" title="${bx(t)}" ${x || ''}>${l}</button>`, g = (x, lb) => `<span class="st-g" role="group" aria-label="${lb}">${x}</span>`;
    if (!QL.length) return `<div class="st-wrap st-two${ro ? ' st-ro' : ''}">${ro ? '' : poolCard(true)}<div class="st-main"><div class="st-card"><h3>No schedule yet</h3><p class="st-help">The qualification schedule has not been posted, so there are no matches to staff. This board fills in once it is.</p></div></div></div>`;
    if (T.pfo == null || !QL.some(r => r.n === T.pfo)) T.pfo = QL[Math.min(ctx.ni, QL.length - 1)].n;
    if (T.pcol && !areas.some(x => x[0] === T.pcol)) T.pcol = '';
    const fr = QL.find(x => x.n === T.pfo), from = fr ? 'Qual ' + fr.n : 'the selected match';
    const tb = `<div class="st-tb" role="toolbar" aria-label="Pit tools">
      ${ro ? '' : g(`<span class="st-gt">Tools change</span>` + bt('pcol', 'All', 'The tools below change every column', !T.pcol ? 'on' : '', 'data-v="" aria-pressed="' + !T.pcol + '"') + areas.map(([a, an]) => bt('pcol', bx(an), 'The tools below change only ' + an, T.pcol === a ? 'on' : '', `data-v="${bx(a)}" aria-pressed="${T.pcol === a}"`)).join(''), 'Which columns the tools change')}
      ${ro ? '' : g(bt('pcopy1', 'Copy to next', 'Copy ' + from + ' into the next match') + bt('pcopyN', 'Same for', 'Copy ' + from + ' forward for N matches') + `<input type="number" class="st-in st-num st-nn" min="1" max="999" id="stN" value="${N()}" aria-label="How many matches the tools change" title="How many matches the tools change">` + bt('pclrN', 'Clear N', 'Empty ' + from + ' and the next N-1 matches'), 'Fill tools')}
      ${ro ? '' : g(bt('pfillsf', 'Fill safety \u25B8', 'Preview, then fill empty Safety matches from ' + from + ' using the scout pool', 'pri'), 'Safety auto-fill')}
      ${ro ? '' : g(`<button type="button" class="st-b" data-s="undo" ${undoS.length ? '' : 'disabled'} title="Ctrl+Z">Undo</button><button type="button" class="st-b" data-s="redo" ${redoS.length ? '' : 'disabled'} title="Ctrl+Y">Redo</button>`, 'History')}
      ${g(bt('pjump', 'Jump to next', 'Scroll to the next match') + (ro ? '' : bt('areaadd', '+ Area', 'Add your own column, like Inspection or Battery cart') + bt('clearsh', 'Clear all', 'Remove every pit assignment (asks first)', 'dng', Object.keys(S.sh).length || Object.keys(S.sf).length ? '' : 'disabled')), 'Board')}</div>`;
    const coach = T.brush && S.p[T.brush] ? `Placing ${nm(T.brush)}: tap a cell, or press and drag down a column to fill many matches. To scroll, use the Match column. Esc stops.` : 'Tap a cell to pick who is there, or tap a name on the left, then tap or drag down cells. Tap a match to choose where Copy and Same for start.';
    const dayOf = r => r.t ? SD.key(r.t) : '', last = QL[QL.length - 1];
    let rows = '', prev = '';
    const sfRun = [], sfId = r => (S.sf[r.n] || {}).sf && S.p[S.sf[r.n].sf] ? S.sf[r.n].sf : '';   // consecutive matches (same day) with the same safety person = one box
    QL.forEach((r, i) => { const id = sfId(r); if (id && i > 0 && sfId(QL[i - 1]) === id && dayOf(QL[i - 1]) === dayOf(r)) { sfRun[i] = { s:sfRun[i - 1].s, e:i }; for (let x = sfRun[i].s; x < i; x++) sfRun[x].e = i; } else sfRun[i] = { s:i, e:i }; });
    QL.forEach((r, i) => {
      const dk = dayOf(r);
      if (dk && dk !== prev) {
        if (prev) rows += `<div class="pm-end"><b>End of ${bx(SD.dayK(prev))}</b><span>Next: Qual ${r.n}, ${bx(SD.dayK(dk))} ${bx(SD.time(r.t))}</span></div>`;
        const same = QL.filter(x => dayOf(x) === dk), l = same[same.length - 1];
        rows += `<div class="pm-day"><b>${bx(SD.dayK(dk))}</b><span>${same.length} match${same.length === 1 ? '' : 'es'}, ${bx(SD.time(same[0].t))} to ${bx(SD.time(l.t))}</span></div>`;
        prev = dk;
      }
      rows += `<div class="pm-r ${r.done ? 'dn' : ''} ${i === ctx.ni ? 'nx' : ''} ${r.n === T.pfo ? 'foc' : ''} ${r.our ? 'our' : ''}" style="${tpl}"><button type="button" class="pm-m" data-s="pfocus" data-q="${bx(r.n)}" title="Start the tools from Qual ${r.n}"><b>Qual ${r.n}</b><small>${bx(r.t ? SD.time(r.t) : 'time not posted')}</small>${i === ctx.ni ? '<em>NEXT</em>' : r.our ? '<em class="o">OURS</em>' : ''}</button>`
        + areas.map(([a, an], ci) => { const L = cellOf(r.n, a);
          if (a === 'sf' && L.length) { const id = L[0].p, run = sfRun[i], up = i > run.s, dn = i < run.e, n = run.e - run.s + 1, qa = QL[run.s].n, qb = QL[run.e].n;
            return `<div class="pm-c pm-sfb a${ci % 4} ${up ? 'sf-u' : ''} ${dn ? 'sf-d' : ''}" data-s="pcell" data-q="${bx(r.n)}" data-a="sf" data-pid="${bx(id)}" data-src="sfb" data-r0="${bx(qa)}" data-n="${bx(n)}" role="button" tabindex="0" aria-label="Safety for Qual ${r.n}: ${bx(nm(id))}${n > 1 ? ', box Qual ' + qa + ' to ' + qb : ''}">${up ? '' : `<span class="sf-h">${SHIELD}<b>${bx(nm(id))}</b><small>${n > 1 ? 'Qual ' + qa + '-' + qb : 'Qual ' + qa}</small>${ro ? '' : `<u data-s="sfdel" data-q="${bx(qa)}" data-n="${bx(n)}" role="button" aria-label="Remove ${bx(nm(id))} from Safety, Qual ${qa}${n > 1 ? ' to ' + qb : ''}" title="Remove this whole box">\u00d7</u>`}</span>`}${ro || dn ? '' : '<u class="pm-rs" title="Drag to extend or shorten"></u>'}</div>`; }
          return `<div class="pm-c ${a === 'sf' ? 'pm-sf ' : ''}a${ci % 4} ${L.length ? '' : 'em'}" data-s="pcell" data-q="${bx(r.n)}" data-a="${bx(a)}" role="button" tabindex="0" aria-label="${bx(an)} for Qual ${r.n}${L.length ? ': ' + bx(L.map(x => nm(x.p)).join(', ')) : ', empty'}">${L.map(x => `<span class="pm-p"><b>${bx(nm(x.p))}</b>${ro ? '' : `<u data-s="pcx" data-sid="${bx(x.id)}" role="button" aria-label="Remove ${bx(nm(x.p))}" title="Remove">\u00d7</u>`}</span>`).join('') || (ro ? '' : '<i>+</i>')}</div>`; }).join('') + '</div>';
    });
    if (prev) rows += `<div class="pm-end"><b>End of ${bx(SD.dayK(prev))}</b><span>That is the last qualification match, Qual ${last.n}</span></div>`;
    return `<div class="st-wrap st-two${ro ? ' st-ro' : ''}">${ro ? '' : poolCard(true)}<div class="st-main">${tb}${ro ? '' : `<p class="st-coach" role="status">${bx(coach)}</p>`}
      <div class="pm ${T.brush && S.p[T.brush] && !ro ? 'pm-brush' : ''}" id="stBoard"><div class="pm-hd" style="${tpl}"><span>Match</span>${areas.map(([a, an], ci) => `<span class="a${ci % 4}${a === 'sf' ? ' sfh' : ''}">${a === 'sf' ? SHIELD : ''}${bx(an)}${a !== 'pit' && a !== 'ps' && a !== 'sf' && !ro ? `<button type="button" class="st-x pt-ax" data-s="areadel" data-a="${bx(a)}" aria-label="Remove area ${bx(an)}" title="Remove this area">\u00d7</button>` : ''}</span>`).join('')}</div>${rows}</div></div></div>`;
  }
  // Scouting: my assignment, pit scouting, tools, board
  function qlist(ids) { const a = ids.slice(0, 4).join(', ') + (ids.length > 4 ? ' +' + (ids.length - 4) + ' more' : ''); return 'Qual ' + a; }
  function myCard() {
    const id = myId(), ro = isRO();
    if (!id) {
      if (!Object.keys(S.p).length || localStorage.getItem(MEK) === 'none') return '';
      return `<div class="st-card st-me"><h3>Which one are you?</h3><p class="st-help helptx">Pick your name once and this device shows your next matches first.</p><div class="st-chips">${sorted(Object.keys(S.p)).map(i => `<button type="button" class="st-chip" data-s="iam" data-pid="${bx(i)}"><b>${bx(nm(i))}</b></button>`).join('')}<button type="button" class="st-chip st-nobody" data-s="iam" data-pid="none"><b>I'm not on the list</b></button></div></div>`;
    }
    const rows = []; for (let i = ctx.ni; i < QL.length && rows.length < 3; i++) { const a = S.st[QL[i].n] || {}, k = SLS.find(x => a[x] === id) || ((S.sf[QL[i].n] || {}).sf === id ? 'sf' : null); if (k) rows.push({ r:QL[i], k, i }); }
    const nk = nowKM(), lk = SD.linK(nk.d, nk.m), mysh = shiftsOf(id).filter(x => SD.linK(x.d, x.e) > lk).sort((a, b) => SD.linK(a.d, a.s) - SD.linK(b.d, b.s))[0], shw = x => (SD.multi() ? SD.shortK(x.d).split(',')[0] + ' ' : '') + (x.q != null ? 'Qual ' + x.q + ' ' + SD.hm(x.s) : shTxt(x));
    const here = mysh ? `<div class="st-mebar">${SD.linK(mysh.d, mysh.s) <= lk ? 'You\'re on <b>' + bx(areaName(mysh.a)) + '</b> now' : 'Your next shift: <b>' + bx(areaName(mysh.a)) + '</b>'} \u00b7 ${bx(shw(mysh))}${mysh.r ? ' \u00b7 ' + bx(mysh.r) : ''}.</div>` : ctx.DS.has(lc(full(id))) ? `<div class="st-mebar">You're on the <b>drive team</b>${ctx.upl[id] ? ' and also scouting ' + bx(qlist(ctx.upl[id])) : ''}.</div>` : '';
    const nowS = schedNow();
    return `<div class="st-card st-me"><h3>${bx(nm(id))}: your next matches ${ro ? '' : '<button type="button" class="st-lnk" data-s="iam" data-pid="reset">not you?</button>'}</h3>${here}
      ${rows.length ? `<div class="st-mine">${rows.map(({ r, k }) => { const mins = r.t ? Math.round((r.t - nowS) / 60) : null; return `<div class="st-mi ${k[0]}"><span class="q">Qual ${r.n}<small>${r.t ? SD.t(r.t) + (mins != null && mins >= 0 ? ' \u00b7 in ' + mins + ' min' : '') : ''}</small></span><span class="s">${SN[k]}</span><span class="t">${teamAt(r, k) ? 'Team ' + bx(teamAt(r, k)) : ''}</span></div>`; }).join('')}</div>` : '<p class="st-help">No stands or safety matches assigned to you yet.</p>'}</div>`;
  }
  const nsp = () => '<span class="stn">' + N() + '</span>';
  const msgBtnTool = (w, label) => canNet() && !isRO() ? `<button type="button" class="st-tl" data-s="msg" data-w="${bx(w)}"><b>${bx(label)}</b></button>` : '';
  function optsPop() {
    const ro = isRO(), on = +S.cfg.on || 3, rest = S.cfg.rest == null ? 1 : +S.cfg.rest, num = (f, v, mx, lbl) => `<input type="number" class="st-in st-num" min="${f === 'on' ? 1 : 0}" max="${mx}" data-s="cfg" data-f="${bx(f)}" value="${v}" aria-label="${lbl}">`;
    return `<h4>Display <small>this device only</small></h4>
      <label class="st-chk"><input type="checkbox" data-s="disp" data-f="tn" ${disp.tn ? 'checked' : ''}> Hide team numbers</label>
      <label class="st-chk"><input type="checkbox" data-s="disp" data-f="pl" ${disp.pl ? 'checked' : ''}> Hide position label (R1, B2...)</label>
      ${ro ? '' : `<h4>Scouting pool</h4><label class="st-chk"><input type="checkbox" data-s="cfgb" data-f="po" ${S.cfg.po === 0 ? '' : 'checked'}> Only fill from the scout pool</label>
      <label class="st-chk"><input type="checkbox" data-s="cfgb" data-f="sg" ${S.cfg.sg === 0 ? '' : 'checked'}> Stagger swaps (off: everyone swaps on the same fixed matches)</label>
      <label class="st-chk"><input type="checkbox" data-s="cfgon" data-f="al" ${S.cfg.al === 1 ? 'checked' : ''}> Pick the length automatically (everyone always swaps together)</label>
      <p class="st-help">${Object.keys(S.p).filter(inSP).length} in the pool. Turn on Pool for people in the People tab. With nobody in the pool, auto-fill uses everyone.</p>
      <h4>Rotation</h4><div class="st-ol">Each scout stays ${num('on', on, 20, 'Matches in a row')} matches in a row, then swaps for a fresh person and rests ${num('rest', rest, 20, 'Matches to rest')} match${rest === 1 ? '' : 'es'}.</div>
      <h4>Drive team</h4><div class="st-ol">Drive team can scout when their own match is more than ${num('bf', BF(), 180, 'Minutes before their match')} min away, and ${num('af', AF(), 180, 'Minutes after their match')} min after it ends.</div>
      <p class="st-help">Without match times the app counts matches instead (about 6 min each).</p>`}
      ${canNet() ? `<h4>Reminders</h4><label class="st-chk"><input type="checkbox" id="stRem" ${remOn() ? 'checked' : ''}> Remind linked scouts 2 matches before their slot</label>` : ''}`;
  }
  const keyPop = () => `<h4>How to read the board</h4><div class="st-key"><ul><li><i class="k-r"></i>Red alliance slot</li><li><i class="k-b"></i>Blue alliance slot</li><li><i class="k-o"></i>Outlined row: our match</li><li><i class="k-p"></i>Faded row: already played</li>
    <li><i class="k-d"></i>Striped bar on a Qual: drive team is busy then, so they cannot be placed</li><li><i class="k-e"></i>Dashed amber slot: empty and the match starts soon</li><li><i class="k-w"></i>Solid amber slot: needs a look (hover for why)</li></ul></div>
    <p class="st-help helptx">Drag a name from the list, or the grip on a filled slot, down a column to fill many matches. Tap a filled slot to clear it.</p>`;
  function warnPop() {
    const w = allWarns();
    return `<h4>${w.length} to check</h4>` + (w.length ? `<div class="st-tlg">${w.slice(0, 40).map(x => `<button type="button" class="st-tl" data-s="gotoq" data-q="${bx(x.q)}"><b>Qual ${x.q}</b><small>${bx(x.s)}</small></button>`).join('')}</div>${w.length > 40 ? '<p class="st-help">And ' + (w.length - 40) + ' more.</p>' : ''}` : '<p class="st-help">Nothing needs attention.</p>');
  }
  function whoPop() {
    const r = QL[ctx.ni], a = r ? S.st[r.n] || {} : {}, sf0 = r ? (S.sf[r.n] || {}).sf : '', net = canNet() && !isRO();
    const grp = (title, items, w) => `<section class="st-wg"><div class="st-wh"><h4>${bx(title)}</h4>${net && w && msgIds(w).length ? `<button type="button" class="st-b" data-s="msg" data-w="${bx(w)}">Message</button>` : ''}</div>${items.length ? `<ul>${items.map(x => `<li>${x}</li>`).join('')}</ul>` : '<p class="st-none">Nobody</p>'}</section>`;
    const nb = id => `<button type="button" class="st-nm" data-who="${bx(id)}">${bx(nm(id))}</button>`, lst = f => activeSh(f).sort((x, y) => nm(x.p).localeCompare(nm(y.p))).map(x => nb(x.p) + ` <small>${bx(shTxt(x))}${x.r ? ' \u00b7 ' + bx(x.r) : ''}</small>`);
    return `<div class="st-dh"><h3>Who's where</h3><button type="button" class="st-x" data-s="popx" aria-label="Close">\u00d7</button></div>
      ${grp('Drive team, next match', driveNow().map(n => `<button type="button" class="st-nm" data-who="n:${bx(n)}">${bx(window.shortName(n))}</button>`), 'drive')}${areaList().map(([ar, an]) => grp(an + ' now', lst(ar), 'f:' + ar)).join('')}${grp(r ? 'Stands, Qual ' + r.n + (r.t ? ' (' + SD.t(r.t) + ')' : '') : 'Stands scouts', r ? SLS.filter(k => a[k] && S.p[a[k]]).map(k => `<span class="st-pos ${k[0]}">${SN[k]}</span> ${nb(a[k])}`) : [], r ? 'q:' + r.n : '')}${grp(r ? 'Safety, Qual ' + r.n : 'Safety', r && sf0 && S.p[sf0] ? [nb(sf0)] : [], r ? 's:' + r.n : '')}
      ${net ? '<button type="button" class="st-b pri" data-s="msg" data-w="now">Message everyone listed here</button>' : ''}`;
  }
  function pmPop() {
    const id = pop.pid, p = S.p[id]; if (!p) return ''; const net = canNet(), sg = suggest(id), tl = (a, label, hint, cls, extra) => `<button type="button" class="st-tl ${cls || ''}" data-s="${bx(a)}" data-pid="${bx(id)}" ${extra || ''}><b>${label}</b>${hint ? `<small>${bx(hint)}</small>` : ''}</button>`;
    return `<h4>${bx(nm(id))}</h4><label class="st-nl">Name <input class="st-in st-name" data-s="name" data-pid="${bx(id)}" value="${bx(p.n)}" maxlength="40" autocomplete="off"></label>
      <div class="st-tlg">${tl('tags', 'Tags', (p.t || []).join(', ') || 'none yet')}${net ? (p.l ? tl('unlink', 'Unlink login', memName(p.l)) : '') : ''}${ctx.DS.has(lc(p.n)) || (p.t || []).includes('Drive') || (window.driveHas && window.driveHas(p.n)) ? tl('undrive', 'Remove from drive team', 'Clears their drive roles and roster spot') : ''}${tl('away', p.s === 'away' ? 'Mark as here' : 'Mark as away', 'Away people are skipped by auto-fill')}${net ? tl('msg', 'Message', '', '', `data-w="p:${bx(id)}"`) : ''}${tl('del', 'Remove from the event', '', 'dng')}</div>`;
  }
  const kl = k => k === 'sf' ? '' : SN[k].replace('Red ', 'R').replace('Blue ', 'B');
  function rowHTML(r, i, ub2, pos) {
    const a = S[SK][r.n] || {}, w = warnsFor(r, i), bad = {}, tip = {}; w.forEach(x => x.k.forEach(k => { bad[k] = x.t; tip[k] = x.s; }));
    const bk = r.done ? null : blocks()[i], bb = T.brush && busyFor(T.brush, r, i), nx = i === ctx.ni;
    const cell = k => { const id = a[k], p = id && S.p[id]; if (ub2 && p) return '<span class="st-ph" aria-hidden="true"></span>'; const tm = teamAt(r, k), lab = [disp.pl ? '' : kl(k), disp.tn || !tm ? '' : tm].filter(Boolean).join(' \u00b7 ');
      return `<button type="button" class="st-slot ${k[0]} ${p ? 'fill' : ''} ${bad[k] ? 'warn w-' + bad[k] : ''} ${bb && !(p && id === T.brush) ? 'blk' : ''}" data-drop="slot" data-s="slot" data-q="${bx(r.n)}" data-k="${bx(k)}" ${p ? `data-pid="${bx(id)}" data-src="slot"` : ''} ${bad[k] ? `title="${bx(tip[k])}"` : ''} aria-label="Qual ${r.n} ${SN[k]}${tm ? ' team ' + tm : ''}: ${p ? bx(p.n) : 'empty, tap to choose someone'}">${lab ? `<i>${lab}</i>` : ''}<b class="${p && p.n.length > 20 ? 'xl' : p && p.n.length > 13 ? 'lg' : ''}">${p ? dot(id) + bx(nm(id)) : '+'}</b>${p ? `<u class="st-hnd" data-pid="${bx(id)}" data-src="slot" data-q="${bx(r.n)}" data-k="${bx(k)}" title="Drag to fill more matches"></u>` : ''}</button>`; };
    return `<div class="st-r ${r.our ? 'our' : ''} ${r.done ? 'played' : ''} ${nx ? 'next' : ''} ${r.n === T.focus ? 'foc' : ''}" data-rq="${bx(r.n)}" ${pos ? `data-pos="${bx(pos)}"` : ''}><button type="button" class="st-qn ${bk ? 'dbz' : ''}" data-s="focus" data-q="${bx(r.n)}" title="${bk ? bx('Drive team is busy around our Qual ' + bk.o + ' (Qual ' + bk.from + (bk.to !== bk.from ? '-' + bk.to : '') + '). Tap to start the tools here.') : 'Start the tools from this match'}"><b>Qual ${r.n}${r.our ? '<em>OUR</em>' : ''}</b><small>${[r.t ? SD.t(r.t) : '', nx ? 'NEXT' : ''].filter(Boolean).join(' \u00b7 ') || '&nbsp;'}</small></button>${SL.map(cell).join('')}</div>`;
  }
  function blkHTML(first, last) {
    const W = {}, out = []; for (let i = first; i < last; i++) W[i] = warnsFor(QL[i], i);
    SL.forEach((k, ci) => { let i = first; while (i < last) {
      const r = QL[i], id = (S[SK][r.n] || {})[k]; if (!id || !S.p[id]) { i++; continue; }
      let j = i; while (j + 1 < last) { const r2 = QL[j + 1]; if ((S[SK][r2.n] || {})[k] !== id || r2.done !== r.done || r2.dk !== r.dk) break; j++; }
      const ws = []; for (let x = i; x <= j; x++) W[x].forEach(w => { if (w.t !== 'emp' && w.k.includes(k) && !ws.some(y => y.s === w.s)) ws.push(w); });
      const teams = []; if (!disp.tn) for (let x = i; x <= j; x++) { const t = teamAt(QL[x], k); if (t) teams.push(t); }
      const lab = [disp.pl ? '' : kl(k), teams.join(' \u00b7 ')].filter(Boolean).join(' \u00b7 '), p = S.p[id], n = j - i + 1, qa = r.n, qb = QL[j].n;
      const sel = !!(T.selB && T.selB.pid === id && T.selB.k === k && T.selB.q >= qa && T.selB.q <= qb);
      out.push(`<div class="st-blk ${k[0]} ${ws.length ? 'warn w-' + ws[0].t : ''} ${sel ? 'sel' : ''} ${r.done ? 'played' : ''} ${n > 1 ? 'tall' : ''}" role="button" tabindex="0" aria-pressed="${sel}" data-s="blk" data-drop="blk" data-pid="${bx(id)}" data-src="blk" data-q="${bx(qa)}" data-k="${bx(k)}" data-n="${bx(n)}" style="grid-row:${r.pos} / span ${QL[j].pos - r.pos + 1};grid-column:${ci + 2}" ${ws.length ? `title="${bx(ws.map(w => w.s).join('. '))}"` : ''} aria-label="${bx(p.n)}, ${SN[k]}, Qual ${qa}${n > 1 ? ' to ' + qb : ''}">${lab ? `<i>${bx(lab)}</i>` : ''}<b class="${p.n.length > 20 ? 'xl' : p.n.length > 13 ? 'lg' : ''}" data-who="${bx(id)}">${dot(id)}${bx(nm(id))}</b>${driveP(id) ? '<em class="st-dt">Drive</em>' : ''}${isRO() ? '' : '<u class="st-rs" title="Drag to extend or shorten"></u>'}</div>`);
      i = j + 1; } });
    return out.join('');
  }
  function coach() {
    const filled = Object.keys(S[SK]).some(q => Object.keys(S[SK][q]).length), r = QL[ctx.ni], a = r ? S[SK][r.n] || {} : {}, emp = r ? SL.filter(k => !a[k] || !S.p[a[k]]).length : 0;
    if (T.selB && S.p[T.selB.pid]) return nm(T.selB.pid) + ' selected. Delete clears, drag the bottom edge to resize, drag the block to move it, or tap an empty slot to add them.';
    if (T.brush) return 'Placing ' + nm(T.brush) + ': tap slots to assign. Tap a filled slot to clear it. Done or Esc stops.';
    if (!filled) return 'Drag a name onto the grid, down a column to fill many matches. Or tap a name, then tap slots. Or press Auto-fill.';
    if (r && emp) return 'Qual ' + r.n + ' (next) has ' + emp + ' empty slot' + (emp === 1 ? '' : 's') + '. Drag a name down a column to fill many matches.';
    return 'Drag a name over slots to fill them. Drag a block\u2019s bottom edge to make it longer.';
  }
  let dk0 = '';
  const dayRow = (r, i) => { if (!SD.multi() || (i !== undefined && r.dk === dk0)) return ''; dk0 = r.dk; return `<div class="sd-day" data-day="${bx(r.dk)}">${bx(r.t ? SD.day(r.t) : 'Time not posted yet')}</div>`; };
  function boardHTML() {
    if (!QL.length) return `<div class="st-card" id="stBoard"><h3>No schedule yet</h3><p class="st-help">The qualification schedule has not been posted, so there are no matches to plan. It fills in by itself once the event posts it. Or type how many qualification matches there will be and rows appear now (team numbers fill in later).</p>${isRO() ? '' : `<div class="st-row2"><label>Qualification matches at this event <input type="number" class="st-in st-num" min="0" max="200" data-s="qn" value="${+S.cfg.q || ''}" placeholder="e.g. 60"></label></div>`}</div>`;
    const first = T.played ? 0 : Math.max(0, ctx.ni - 1), last = Math.min(QL.length, Math.max(ctx.ni, first) + T.limit), ro = isRO();
    let pos = 0, rowsDesk = ''; const tpl = []; dk0 = '';
    if (!phone()) QL.slice(first, last).forEach((r, j) => { if (SD.multi() && r.dk !== dk0) { dk0 = r.dk; pos++; tpl.push('var(--dh)'); rowsDesk += dayRow(r); } pos++; tpl.push('var(--rh)'); r.pos = pos; rowsDesk += rowHTML(r, first + j, true, pos); });
    dk0 = '';
    return `<div class="st-board${sfm() ? ' st-sf' : ''}" id="stBoard">${ro ? '' : `<p class="st-coach" role="status">${bx(coach())}</p>`}<div class="st-hd"><span id="sdCur2" data-multi="${SD.multi() ? 1 : 0}">Qual</span>${SL.map(k => `<span class="${k[0]}">${SN[k]}</span>`).join('')}</div>
      ${first > 0 ? `<button type="button" class="st-more" data-s="played">Show ${first} played match${first === 1 ? '' : 'es'} above</button>` : ''}
      ${phone() ? QL.slice(first, last).map((r, j) => { const h = dayRow(r, first + j); return h + rowHTML(r, first + j); }).join('') : `<div class="st-body">${rowsDesk}<div class="st-bl" style="grid-template-rows:${tpl.join(' ')}" data-first="${bx(first)}" data-cnt="${last - first}">${blkHTML(first, last)}</div></div>`}
      ${last < QL.length ? `<button type="button" class="st-more" data-s="more">Show ${Math.min(30, QL.length - last)} more (${QL.length - last} left)</button>` : ''}</div>`;
  }
  const remOn = () => localStorage.getItem(ROFF) !== '1';
  function scoutHTML() {
    const ro = isRO();
    if (!Object.keys(S.p).length) return `<div class="st-wrap">${noPeopleHTML()}</div>`;
    const filled = Object.keys(S[SK]).some(q => Object.keys(S[SK][q]).length);
    const brush = T.brush && S.p[T.brush] ? `<div class="st-brush" role="status"><span>Placing: <b>${bx(nm(T.brush))}</b> <small>tap slots in the grid</small></span><button type="button" class="st-b pri" data-s="sel" data-pid="${bx(T.brush)}">Done</button></div>` : '';
    return `<div class="st-wrap st-scout${ro ? ' st-ro' : ''}">${brush}<div class="st-side">${ro ? '' : poolCard()}</div>
      <div class="st-main">${tbHTML()}${boardHTML()}</div></div>`;
  }

  // People
  function filterOK(id) {
    const p = S.p[id], q = lc(T.q), f = T.flt, pl = placeOf(id);
    if (q && !lc(p.n).includes(q) && !(p.t || []).some(t => lc(t).includes(q))) return false;
    if (T.tag && !(p.t || []).includes(T.tag)) return false;
    if (f === 'free') return pl === 'stands' && !ua(id) && p.s !== 'away';
    if (f === 'away') return p.s === 'away';
    if (f === 'pool') return inSP(id);
    if (f === 'unlinked') return !p.l;
    if (f !== 'all') return pl === f;
    return true;
  }
  function statusOf(id) {
    const p = S.p[id], pl = placeOf(id), u = ctx.up[id] || 0, sc = 'Scouting ' + u + ' match' + (u === 1 ? '' : 'es');
    if (p.s === 'away') return { t:'Away', c:'away' }; if (pl === 'drive') return u ? { t:sc, c:'drive' } : { t:'Drive team', c:'drive' };
    if (pl === 'pit') return { t:'Pit crew', c:'pit' }; if (pl === 'ps') return { t:'Pit scouting', c:'ps' };
    return u ? { t:sc, c:'stands' } : ctx.us[id] ? { t:'Safety ' + ctx.us[id] + ' match' + (ctx.us[id] === 1 ? '' : 'es'), c:'stands' } : { t:'Not placed', c:'warn' };
  }
  const ICO = [
    ['drive', 'Drive team', '<circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="8" cy="8" r="1.7"/><path d="M8 9.7V14M6.4 8.6L2.2 9.8M9.6 8.6l4.2 1.2" stroke="currentColor" stroke-width="1.6" fill="none"/>'],
    ['pit', 'Pit crew', '<path d="M10.5 1.6a3.6 3.6 0 0 0-3.3 4.9L1.9 11.8a1.6 1.6 0 0 0 2.3 2.3l5.3-5.3a3.6 3.6 0 0 0 4.9-3.3l-2.2 2.2-2-.6-.6-2 2.2-2.2a3.6 3.6 0 0 0-1.3-.3z"/>'],
    ['ps', 'Pit scouting', '<circle cx="6.5" cy="6.5" r="4.3" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M9.8 9.8l4.4 4.4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'],
    ['sf', 'Safety', '<path d="M8 1.2l5.8 2v4.4c0 3.2-2.4 5.6-5.8 7.2-3.4-1.6-5.8-4-5.8-7.2V3.2z"/>'],
    ['sc', 'Stands scouting', '<path d="M1 8s2.6-4.8 7-4.8S15 8 15 8s-2.6 4.8-7 4.8S1 8 1 8z" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="8" cy="8" r="2.2"/>'],
    ['away', 'Away', '<path d="M13.4 10.2A6 6 0 0 1 5.8 2.6a6 6 0 1 0 7.6 7.6z"/>'],
    ['pool', 'Scout pool', '<path d="M8 1.3l2 4.2 4.6.6-3.4 3.2.9 4.6L8 11.5l-4.1 2.4.9-4.6L1.4 6.1 6 5.5z"/>']
  ];
  const icoOn = id => { const p = S.p[id], sa = ctx.sa[id] || {}; return { drive:driveP(id), pit:!!sa.pit, ps:!!sa.ps, sf:!!ctx.us[id], sc:!!ctx.up[id], away:p.s === 'away', pool:inSP(id) }; };
  const icoSvg = ([k, t, d]) => `<svg class="st-ic ${k}" viewBox="0 0 16 16" width="16" height="16" fill="currentColor" role="img" aria-label="${t}"><title>${t}</title>${d}</svg>`;
  const icoRow = id => { const o = icoOn(id), h = ICO.filter(x => o[x[0]]).map(icoSvg).join(''); return h ? `<span class="st-ics">${h}</span>` : ''; };
  const icoLegend = () => `<p class="st-help st-icleg" aria-label="Icon key">${ICO.map(x => `<span class="st-icl">${icoSvg(x)} ${x[1]}</span>`).join('')}</p>`;
  function personRow(id) {
    const p = S.p[id], pl = placeOf(id), ro = isRO(), s = statusOf(id), sg = suggest(id);
    const lk = p.l ? `<button type="button" class="st-b st-lk on" data-s="link" data-pid="${bx(id)}" title="Change the linked login">${dot(id)}${bx(memName(p.l))}</button>` : ro ? '<span class="st-help">Not linked</span>' : sg ? `<button type="button" class="st-b st-lk" data-s="dolink" data-pid="${bx(id)}" data-l="${bx(sg.name_id)}" title="Same name as a login">Link ${bx(sg.name)}</button>` : `<button type="button" class="st-b st-lk" data-s="link" data-pid="${bx(id)}">Link login</button>`;
    return `<div class="st-pr ${s.c === 'warn' ? 'free' : ''} ${p.s === 'away' ? 'away' : ''}" data-pid="${bx(id)}"><div class="st-pn">${p.l ? '' : dot(id)}<button type="button" class="st-nm" data-who="${bx(id)}" title="Open schedule">${bx(nm(id))}</button>${pl === 'drive' ? '<em class="st-dt">Drive</em>' : ''}${icoRow(id)}</div><span class="st-badge ${s.c}">${bx(s.t)}</span>
      ${ro ? '' : `${lk}<span class="st-pa2"><button type="button" class="st-b st-poolt ${inSP(id) ? 'on' : ''}" data-s="spool" data-pid="${bx(id)}" role="switch" aria-checked="${inSP(id)}" aria-label="Scout pool for ${bx(p.n)}" title="${inSP(id) ? 'In the scout pool. Tap to remove.' : 'Not in the scout pool. Tap to add.'}">Pool ${inSP(id) ? '\u2713' : ''}</button><button type="button" class="st-b st-dots" data-s="pop" data-p="pm" data-pid="${bx(id)}" aria-label="More for ${bx(p.n)}" aria-haspopup="true" title="Away, tags, message, remove">\u2026</button></span>`}</div>`;
  }
  function peopleList() {
    mkCtx(); const ids = sorted(Object.keys(S.p).filter(filterOK));
    const un = ids.filter(id => placeOf(id) === 'stands' && !ua(id) && S.p[id].s !== 'away'), rest = ids.filter(id => !un.includes(id));
    return (un.length ? `<h4 class="st-sub">Not placed yet <small>${un.length}</small></h4>${un.map(personRow).join('')}` : '') + (rest.length ? `<h4 class="st-sub">${un.length ? 'Everyone else' : 'People'} <small>${rest.length}</small></h4>${rest.map(personRow).join('')}` : '') + (ids.length ? '' : '<p class="st-empty">Nobody matches.</p>');
  }
  function peopleHTML() {
    const ro = isRO(), d = dd(), have = new Set(Object.keys(S.p).map(id => lc(S.p[id].n)));
    const roster = d ? [...new Set([...d.ROLES.flatMap(([r]) => d.D.roster[r] || []), ...(d.D.pool || [])])].filter(x => x && !have.has(lc(x))) : [];
    const sug = Object.keys(S.p).filter(id => suggest(id));
    const flts = [['all', 'All'], ['free', 'Not placed'], ['drive', 'Drive'], ['pit', 'Pit'], ['ps', 'Pit scouting'], ['stands', 'Scouting'], ['away', 'Away'], ['pool', 'Scout pool'], ['unlinked', 'Not linked']];
    return `<div class="st-wrap st-ppl">
      ${ro ? '' : `<div class="st-card" id="stAddCard"><h3>Add people</h3>
        <textarea id="stAdd" class="st-in st-ta st-bigta" rows="4" placeholder="Type or paste names, one per line" autocomplete="off" aria-label="Names, one per line"></textarea>
        <div class="st-row2"><button type="button" class="st-b pri st-addbtn" data-s="addnames">Add</button><span class="st-help helptx">Ctrl+Enter also adds.</span>${roster.length ? `<button type="button" class="st-lnk" data-s="import">Add the ${roster.length} name${roster.length === 1 ? '' : 's'} from the Drive roster</button>` : ''}${sug.length && canNet() ? `<button type="button" class="st-lnk" data-s="linkall">Link ${sug.length} to matching logins</button>` : ''}</div></div>`}
      <div class="st-card" id="stPplCard"><div class="st-filters"><input type="search" id="stPQ" class="st-in" placeholder="Search" value="${bx(T.q)}" autocomplete="off" data-lpignore="true">
        <div class="st-fl">${flts.map(([v, n]) => `<button type="button" class="st-b ${T.flt === v ? 'on' : ''}" data-s="flt" data-v="${bx(v)}">${n}</button>`).join('')}<label class="st-sw" title="Show full names everywhere (this device only)"><span>Full names</span><input type="checkbox" role="switch" data-s="disp" data-f="fn" ${disp.fn ? 'checked' : ''}></label></div></div>
        <p class="st-help st-leg"><i class="st-dot on"></i> linked, online <i class="st-dot lk"></i> linked, offline. Use Pool to add people to the scout pool and the \u2026 menu to mark away, set tags, message or remove.${ro ? '' : ' <button type="button" class="st-lnk" data-s="poolall">Add everyone to the scout pool</button> <button type="button" class="st-lnk" data-s="poolclr">Clear the pool</button>'} Placement is done in the Drive, Pit (including Safety) and Scouting tabs.</p>${icoLegend()}
        <div id="stPeople">${peopleList()}</div></div></div>`;
  }

  // draw
  function bodyHTML() {
    if (ui.sec === 'pit') return pitHTML();
    if (isBd()) return scoutHTML();
    if (ui.sec === 'people') return peopleHTML();
    return '';
  }
  window.staffDraw = v => {
    mkCtx(); const keep = v.scrollTop;
    v.innerHTML = barHTML() + bodyHTML(); v.classList.toggle('st-brushing', isBd() && !!T.brush);
    sig = signature(); fix(v, keep); curDay2();
    if (ui.sec === 'pit' && !T.scrolled) { const el = v.querySelector('.pm-r.nx'); if (el) { T.scrolled = true; setTimeout(() => el.scrollIntoView({ block:'center' }), 0); } }
  };
  // the Drive / Pit / Scouting / People tabs stay pinned under the top bar, so everything else that sticks sits below them
  window.schedPin = v => {
    const tb = v.querySelector('.st-tb'), b = v.querySelector(phone() ? '.st-seg' : '.st-top'), h = b ? b.offsetHeight : 0;
    v.style.setProperty('--sbh', h + 'px'); v.style.setProperty('--tbh', h + (tb ? tb.offsetHeight : 0) + 'px');
  };
  function fix(v, keep) {
    window.schedPin(v);
    if (keep) v.scrollTop = keep;
  }
  const signature = () => JSON.stringify([ui.sec, SD.multi(), ctx.ni, QL.length, QL.filter(r => r.done).length, Math.floor(Date.now() / 60000), onl.size, mem.length, driveNow().join('|'), phone()]);
  function redraw() { if (open() && ui.sec !== 'drive') window.staffDraw(view); else if (open()) window.driveRedraw && window.driveRedraw(); popRefresh(); window.staffDrawerRefresh && window.staffDrawerRefresh(); }
  const busy = () => { const a = document.activeElement; return !!(drag && drag.on) || !!sheet || !!(a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && view.contains(a)); };
  function softDraw() { if (open() && !busy()) redraw(); }
  let lastPh = phone(); addEventListener('resize', () => { if (phone() !== lastPh) { lastPh = phone(); softDraw(); } });
  window.staffTick = force => { if (!open()) return; if (busy()) return; mkCtx(); if (force || signature() !== sig) redraw(); };
  syncOn(KEY, () => { S = norm(J(KEY)); if (open()) { if (busy()) return; redraw(); } }, view);

  // sheets (pickers, link, tags, message): live outside the board so typing is never wiped
  const host = document.createElement('div'); host.id = 'stHost'; document.body.appendChild(host);
  function openSheet(s) { sheet = s; renderSheet(); }
  function closeSheet() { sheet = null; host.innerHTML = ''; }
  function personBtn(id, extra, cls) { return `<button type="button" class="st-chip ${cls || ''}" data-h="pick" data-pid="${bx(id)}">${dot(id)}<b>${bx(nm(id))}</b>${extra || ''}</button>`; }
  function sheetList() {
    const q = lc(sheet.q);
    if (sheet.type === 'slot') {
      let ids = sheet.all ? sorted(Object.keys(S.p)) : pool(); ids = ids.filter(id => !q || lc(full(id)).includes(q));
      const a = S[SK][sheet.q0] || {}, here = new Set(SL.map(k => a[k]));
      const rr = QL.find(x => x.n == sheet.q0), ri = rr ? idxOf(rr.n) : -1, bz = {}; ids.forEach(id => { bz[id] = busyFor(id, rr, ri); });
      ids.sort((x, y) => (bz[x] ? 1 : 0) - (bz[y] ? 1 : 0) || (cu(x) || 0) - (cu(y) || 0));
      return ids.map(id => personBtn(id, (bz[id] ? '<small>' + bx(bz[id].text) + '</small>' : here.has(id) ? '<small>in this match</small>' : placeOf(id) === 'drive' ? '<small>drive team \u00b7 free then</small>' : placeOf(id) !== 'stands' ? '<small>' + placeLbl[placeOf(id)] + '</small>' : cu(id) ? '<small>\u00d7' + cu(id) + '</small>' : ''), bz[id] ? 'busy' : '')).join('') || '<p class="st-empty">Nobody matches.</p>';
    }
    if (sheet.type === 'shp') {
      const rr = QL.find(z => z.n === sheet.pend.q), x = rr ? Object.assign({}, sheet.pend, qWin(rr)) : null, ids = sorted(Object.keys(S.p)).filter(id => !q || lc(full(id)).includes(q));
      return ids.map(id => { const pr = x ? shiftProb(id, x.d, x.s, x.e) : null; return `<button type="button" class="st-chip ${pr ? 'busy' : ''}" data-h="shpick" data-pid="${bx(id)}">${dot(id)}<b>${bx(nm(id))}</b>${pr ? '<small>' + bx(pr.hard ? 'has a shift then' : pr.l1) + '</small>' : ''}</button>`; }).join('') || '<p class="st-empty">Nobody matches.</p>';
    }
    if (sheet.type === 'link') {
      const taken = {}; Object.keys(S.p).forEach(i => { if (S.p[i].l) taken[S.p[i].l] = nm(i); });
      return mem.filter(m => !q || lc(m.name).includes(q)).map(m => `<button type="button" class="st-chip" data-h="dolink" data-l="${bx(m.name_id)}"><i class="st-dot ${onl.has(m.name_id) ? 'on' : 'lk'}"></i><b>${bx(m.name)}</b>${taken[m.name_id] ? '<small>now ' + bx(taken[m.name_id]) + '</small>' : ''}</button>`).join('') || '<p class="st-empty">' + (mem.length ? 'Nobody matches.' : 'No team logins yet. Teammates appear here after they sign in.') + '</p>';
    }
    return '';
  }
  function recips(ids) { const ps = [...new Set(ids)].map(i => S.p[i]).filter(Boolean), lk = [...new Set(ps.filter(p => p.l).map(p => p.l))]; return { total:ps.length, linked:lk, online:lk.filter(l => onl.has(l)).length }; }
  function msgIds(w) {
    const r = QL.find(x => x.n === T.focus) || QL[ctx.ni]; let ids = [];
    if (w === 'drive') ids = driveNow().flatMap(byName);
    else if (w.startsWith('f:')) ids = activeSh(w.slice(2)).map(x => x.p);
    else if (w.startsWith('q:')) { const a = S.st[w.slice(2)] || {}; ids = SLS.map(k => a[k]).filter(Boolean); }
    else if (w.startsWith('s:')) ids = [(S.sf[w.slice(2)] || {}).sf].filter(Boolean);
    else if (w.startsWith('p:')) ids = [w.slice(2)];
    else if (w === 'now') ids = assignedNow();
    return ids.filter(id => S.p[id]);
  }
  function assignedNow() { const q = (QL[ctx.ni] || {}).n, a = S.st[q] || {}; return [...new Set([...driveNow().flatMap(byName), ...activeSh().map(x => x.p), ...SLS.map(k => a[k]).filter(Boolean), (S.sf[q] || {}).sf])].filter(id => S.p[id]); }
  function renderSheet() {
    if (!sheet) { host.innerHTML = ''; return; }
    let h = '', title = '', foot = '<button type="button" class="st-b" data-h="close">Done</button>', search = true;
    if (sheet.type === 'slot') { title = sfm() ? 'Who is on safety for Qual ' + sheet.q0 + '?' : 'Who scouts Qual ' + sheet.q0 + ' ' + SN[sheet.k0] + '?'; h = (sheet.warn ? `<div class="st-recip warn st-sw2" role="alert"><span class="st-wt"><b>${bx(sheet.warn.l1)}</b><span>${bx(sheet.warn.l2)}</span></span><span class="st-row2"><button type="button" class="st-b pri" data-h="force">Place anyway</button><button type="button" class="st-b" data-h="unwarn">Choose someone else</button></span></div>` : '') + `<p class="st-help helptx">Dimmed names are drive team members who are busy with a match then.</p><label class="st-chk"><input type="checkbox" id="stAll" ${sheet.all ? 'checked' : ''}> Show everyone, including pit crew and people marked away</label>`; }
    else if (sheet.type === 'auto') { search = false; const sp = sheet.sf ? sfPlan(ui.n) : null, pl = sp ? sp.pl : planAuto(ui.n); title = (sheet.sf ? 'Fill safety for the next ' : 'Auto-fill the next ') + N() + ' matches'; h = `<label class="st-chk">Matches to fill <input type="number" class="st-in st-num" min="1" max="60" id="stAutoN" value="${N()}"></label><p class="st-recip" id="stAutoTxt" role="status">${bx(sp ? sp.txt : autoText(pl))}</p>`; foot = `<button type="button" class="st-b" data-h="close">Cancel</button><button type="button" class="st-b pri" id="stAutoGo" data-h="autoGo" ${pl.fills.length ? '' : 'disabled'}>Apply</button>`; }
    else if (sheet.type === 'clearall') { search = false; const cc = clearCounts(); title = sfm() ? 'Clear all safety assignments?' : 'Clear all scouting assignments?'; h = `<p class="st-help">This clears ${cc.slots} ${sfm() ? 'safety' : 'stands'} slot${cc.slots === 1 ? '' : 's'} across ${cc.rows} match${cc.rows === 1 ? '' : 'es'}${cc.ps ? ' and removes ' + cc.ps + (cc.ps === 1 ? ' person' : ' people') + ' from pit scouting' : ''}. People stay on the list. Pit shifts and the drive team are not touched. You can undo this.</p>`; foot = '<button type="button" class="st-b" data-h="close" id="stCancel">Cancel</button><button type="button" class="st-b dng2" data-h="doclear">Clear all</button>'; }
    else if (sheet.type === 'shp') title = 'Who is on ' + areaName(sheet.pend.a) + ' for Qual ' + sheet.pend.q + '?';
    else if (sheet.type === 'area') { search = false; title = 'New area'; h = '<p class="st-help helptx">A column on the Pit board, for example Inspection or Battery cart.</p><input class="st-in" id="stAreaName" maxlength="24" placeholder="Area name" autocomplete="off" aria-label="Area name">'; foot = '<button type="button" class="st-b" data-h="close">Cancel</button><button type="button" class="st-b pri" data-h="areago">Add area</button>'; }
    else if (sheet.type === 'areadel') { search = false; const n = Object.keys(S.sh).filter(k => S.sh[k].a === sheet.a).length; title = 'Remove ' + areaName(sheet.a) + '?'; h = `<p class="st-help">This removes the column and its ${n} shift${n === 1 ? '' : 's'}. People stay on the list. You can undo this.</p>`; foot = '<button type="button" class="st-b" data-h="close" id="stCancel">Cancel</button><button type="button" class="st-b dng2" data-h="areadelgo">Remove</button>'; }
    else if (sheet.type === 'clearsh') { search = false; const n = Object.keys(S.sh).length + Object.keys(S.sf).length; title = 'Clear all pit shifts?'; h = `<p class="st-help">This removes ${n} shift${n === 1 ? '' : 's'} on every day, in every area. People and areas stay. You can undo this.</p>`; foot = '<button type="button" class="st-b" data-h="close" id="stCancel">Cancel</button><button type="button" class="st-b dng2" data-h="clearshgo">Clear all</button>'; }
    else if (sheet.type === 'link') title = 'Link ' + nm(sheet.pid) + ' to a login';
    else if (sheet.type === 'tags') { search = false; const p = S.p[sheet.pid]; title = 'Tags for ' + p.n; const all = [...new Set([...PRESET_TAGS, ...Object.keys(S.p).flatMap(i => S.p[i].t || [])])]; h = `<div class="st-chips">${all.map(t => `<button type="button" class="st-chip ${(p.t || []).includes(t) ? 'sel' : ''}" data-h="tag" data-t="${bx(t)}"><b>${bx(t)}</b></button>`).join('')}</div><div class="st-row2"><input class="st-in" id="stNewTag" maxlength="20" placeholder="New tag" autocomplete="off"><button type="button" class="st-b pri" data-h="newtag">Add tag</button></div>`; }
    else if (sheet.type === 'msg') {
      search = false; const r = recips(sheet.ids), net = canNet(); title = 'Message ' + sheet.title;
      h = `<p class="st-recip ${r.linked.length === r.total ? '' : 'warn'}" id="stRecip">${net ? `<b>${r.linked.length} of ${r.total}</b> will see this${r.linked.length ? ' (' + r.online + ' online now)' : ''}.${r.linked.length < r.total ? ' The rest have no linked login, so tell them in person.' : ''}` : 'Sign in to your team on royaleventmonitor.com to send messages.'}</p>
        <div class="st-chips">${PRESETS.map(t => `<button type="button" class="st-chip" data-h="preset" data-t="${bx(t)}"><b>${bx(t)}</b></button>`).join('')}</div>
        <textarea id="stMsg" class="st-in st-ta" rows="2" maxlength="280" placeholder="Type a message (280 characters max)">${bx(sheet.text || '')}</textarea>
        <div class="st-row2"><button type="button" class="st-b pri" data-h="send" id="stSend" ${net && r.linked.length ? '' : 'disabled'}>Send to ${r.linked.length}</button><span class="st-help" id="stSendNote"></span></div>`;
      foot = '<button type="button" class="st-b" data-h="close">Cancel</button>';
    }
    host.innerHTML = `<div class="st-modal" data-h="bg"><div class="st-sheet" role="dialog" aria-label="${bx(title)}"><h3>${bx(title)}</h3>${search ? `<input type="search" class="st-in" id="stShQ" placeholder="Search" value="${bx(sheet.q || '')}" autocomplete="off" data-lpignore="true">` : ''}${h}${search ? `<div class="st-chips st-shl" id="stShL">${sheetList()}</div>` : ''}<div class="st-foot">${foot}</div></div></div>`;
    if (sheet.type === 'clearall' || sheet.type === 'areadel' || sheet.type === 'clearsh') { const c = host.querySelector('#stCancel'); if (c) c.focus(); return; }
    const f = host.querySelector('#stMsg') || host.querySelector('#stShQ') || host.querySelector('#stNewTag') || host.querySelector('#stAreaName'); if (f && !matchMedia('(max-width:700px)').matches) f.focus();
  }
  host.addEventListener('input', e => {
    if (!sheet) return;
    if (e.target.id === 'stShQ') { sheet.q = e.target.value; host.querySelector('#stShL').innerHTML = sheetList(); }
    else if (e.target.id === 'stMsg') sheet.text = e.target.value;
    else if (e.target.id === 'stAutoN') { ui.n = Math.max(1, Math.min(60, +e.target.value || 1)); saveUI(); const sp = sheet.sf ? sfPlan(ui.n) : null, pl = sp ? sp.pl : planAuto(ui.n); host.querySelector('#stAutoTxt').textContent = sp ? sp.txt : autoText(pl); host.querySelector('#stAutoGo').disabled = !pl.fills.length; host.querySelector('h3').textContent = (sheet.sf ? 'Fill safety for the next ' : 'Auto-fill the next ') + N() + ' matches'; }
  });
  host.addEventListener('change', e => { if (e.target.id === 'stAll' && sheet) { sheet.all = e.target.checked; renderSheet(); } });
  host.addEventListener('click', async e => {
    const b = e.target.closest('[data-h]'); if (!b || !sheet) return; const h = b.dataset.h;
    if (h === 'bg') { if (e.target === b) closeSheet(); return; }
    if (h === 'close') { closeSheet(); return; }
    if (h === 'doclear') { const cc = clearCounts(); closeSheet(); T.selB = null; hideRefuse(); act('Cleared ' + cc.slots + ' slot' + (cc.slots === 1 ? '' : 's') + (cc.ps ? ' and ' + cc.ps + ' pit scout' + (cc.ps === 1 ? '' : 's') : '') + '.', () => { S[SK] = {}; }); return; }
    if (h === 'pick' || h === 'force') {
      const { q0, k0 } = sheet, id = h === 'force' ? sheet.warn.pid : b.dataset.pid, rr = QL.find(x => x.n == q0), bz = rr && busyFor(id, rr, idxOf(rr.n));
      const hd = rr && hardFor(id, rr); if (hd) { closeSheet(); showRefuse(hd.l1, hd.l2); return; }
      if (h === 'pick' && bz) { sheet.warn = { pid:id, l1:bz.l1, l2:bz.l2 }; renderSheet(); return; }
      closeSheet(); hideRefuse(); act('Placed ' + nm(id) + ' in Qual ' + q0 + ' ' + SN[k0] + (bz ? ' (while busy on the drive team)' : ''), () => place(q0, k0, id)); return; }
    if (h === 'unwarn') { sheet.warn = null; renderSheet(); return; }
    if (h === 'autoGo') { const isSf = sheet.sf; closeSheet(); if (isSf) sfAutofill(N()); else autofill(N()); return; }
    if (h === 'shpick') { const id = b.dataset.pid, sh0 = sheet; closeSheet(); addCell(id, sh0.pend.a, sh0.pend.q); return; }
    if (h === 'areago') { const v = (host.querySelector('#stAreaName').value || '').replace(/\s+/g, ' ').trim().slice(0, 24); if (!v) return; closeSheet(); act('Added the area ' + v, () => { S.ar['a' + rid()] = { n:v }; }); return; }
    if (h === 'areadelgo') { const a = sheet.a; closeSheet(); act('Removed the area ' + areaName(a), () => { delete S.ar[a]; Object.keys(S.sh).forEach(k => { if (S.sh[k].a === a) delete S.sh[k]; }); }); return; }
    if (h === 'clearshgo') { closeSheet(); T.selS = null; act('Cleared all pit shifts', () => { S.sh = {}; S.sf = {}; }); return; }
    if (h === 'dolink') { const id = sheet.pid; closeSheet(); link(id, b.dataset.l); return; }
    if (h === 'tag') { const id = sheet.pid, t = b.dataset.t; act('Changed tags', () => { const a = new Set(S.p[id].t || []); if (a.has(t)) a.delete(t); else a.add(t); if (a.size) S.p[id].t = [...a]; else delete S.p[id].t; }); renderSheet(); return; }
    if (h === 'newtag') { const t = host.querySelector('#stNewTag').value.trim().slice(0, 20), id = sheet.pid; if (!t) return; act('Added tag ' + t, () => { S.p[id].t = [...new Set([...(S.p[id].t || []), t])]; }); renderSheet(); return; }
    if (h === 'preset') { sheet.text = b.dataset.t; host.querySelector('#stMsg').value = sheet.text; host.querySelector('#stMsg').focus(); return; }
    if (h === 'send') {
      const text = (host.querySelector('#stMsg').value || '').trim(), r = recips(sheet.ids), note = host.querySelector('#stSendNote');
      if (!text) { note.textContent = 'Type a message or tap a preset.'; return; }
      b.disabled = true; note.textContent = 'Sending...';
      try { await window.teamCall('/api/msgs', { method:'POST', body:JSON.stringify({ to:r.linked, text }) }); closeSheet(); showUndo('Sent to ' + r.linked.length + ' ' + (r.linked.length === 1 ? 'person' : 'people') + ' (' + r.online + ' online now).'); undoBar.querySelector('button').hidden = true; }
      catch (er) { note.textContent = er.message || 'Could not send.'; b.disabled = false; }
    }
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && sheet) { closeSheet(); e.stopPropagation(); } }, true);

  // message bar: big, two lines, never a tiny toast (busy drive-team person, drag stopped)
  let refBar = null, refRun = null, refT = 0;
  function hideRefuse() { refRun = null; clearTimeout(refT); if (refBar) refBar.hidden = true; }
  function showRefuse(l1, l2, run) {
    if (!refBar) { refBar = document.createElement('div'); refBar.className = 'st-refuse'; refBar.setAttribute('role', 'alert'); document.body.appendChild(refBar);
      refBar.addEventListener('click', e => { const b = e.target.closest('[data-s]'); if (!b) return; const r = refRun; hideRefuse(); if (b.dataset.s === 'force' && r) r(); }); }
    refRun = run || null; refBar.innerHTML = `<div class="st-rt"><b>${bx(l1)}</b>${l2 ? '<span>' + bx(l2) + '</span>' : ''}</div><div class="st-ra">${run ? '<button type="button" data-s="force">Place anyway</button><button type="button" data-s="cancel" class="alt">Cancel</button>' : '<button type="button" data-s="cancel">OK</button>'}</div>`;
    refBar.hidden = false; clearTimeout(refT); refT = setTimeout(hideRefuse, run ? 20000 : 9000);
  }
  // place `id` in a stands slot; a busy drive-team person is refused unless the user taps "Place anyway"
  function putGuard(q, k, id, label, doIt) {
    const r = QL.find(x => x.n == q), bz = r && busyFor(id, r, idxOf(r.n)), hd = r && hardFor(id, r);
    if (hd) { showRefuse(hd.l1, hd.l2); return false; }
    if (bz) { showRefuse(bz.l1, bz.l2, () => act(label + ' (while busy on the drive team)', doIt)); return false; }
    hideRefuse(); return act(label, doIt);
  }

  // popovers: Tools, Options, legend, warnings, Who's where (side drawer), person menu
  const popHost = document.createElement('div'); popHost.id = 'stPop'; document.body.appendChild(popHost);
  function closePop() { pop = null; popHost.innerHTML = ''; }
  function openPop(type, el, extra) {
    if (pop && pop.type === type && (!extra || extra.pid === pop.pid)) { closePop(); return; }
    closeSheet(); hideRefuse(); pop = Object.assign({ type, r:el ? el.getBoundingClientRect() : null }, extra || {}); renderPop();
  }
  function renderPop() {
    if (!pop) { popHost.innerHTML = ''; return; }
    const t = pop.type, map = { opts:optsPop, key:keyPop, warn:warnPop, who:whoPop, pm:pmPop }, h = map[t] ? map[t]() : '';
    if (!h) { closePop(); return; }
    popHost.innerHTML = `<div class="st-pop ${t === 'who' ? 'st-drawer' : ''}" role="dialog" aria-label="${t}">${h}</div>`;
    const el = popHost.firstChild;
    if (t !== 'who' && pop.r && !phone()) { const r = pop.r, left = Math.max(8, Math.min(r.left, innerWidth - el.offsetWidth - 8)), h2 = Math.min(el.offsetHeight, innerHeight - 16); let top = r.bottom + 4; if (top + h2 > innerHeight - 8) top = r.top - 4 - h2 >= 8 ? r.top - 4 - h2 : Math.max(8, innerHeight - 8 - h2); el.style.left = left + 'px'; el.style.top = top + 'px'; el.style.maxHeight = (innerHeight - top - 8) + 'px'; }
  }
  function popRefresh() { if (!pop) return; const a = document.activeElement; if (a && popHost.contains(a) && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)) return; renderPop(); }
  document.addEventListener('pointerdown', e => { if (pop && !e.target.closest('#stPop') && !e.target.closest('[data-p]')) closePop(); }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && pop) { closePop(); e.stopPropagation(); } }, true);
  popHost.addEventListener('click', e => { const b = e.target.closest('button[data-s]'); if (!b) return; handle(b); closePop(); });
  popHost.addEventListener('change', e => onChange(e.target));
  popHost.addEventListener('input', e => { const t = e.target; if (t.id === 'stN') { ui.n = Math.max(1, Math.min(9999, +t.value || 1)); saveUI(); document.querySelectorAll('.stn').forEach(s => { s.textContent = ui.n; }); } });

  // clicks on the board
  view.addEventListener('click', e => {
    if (justDragged) { e.preventDefault(); e.stopPropagation(); return; }
    if (e.target.closest('.st-hnd')) return;
    const b = e.target.closest('[data-s]'); if (!b || !view.contains(b) || b.tagName === 'INPUT' || b.tagName === 'SELECT') return;
    handle(b);
  });
  function handle(b) {
    const a = b.dataset.s, id = b.dataset.pid, ro = isRO();
    if (a === 'sec') { setSec(b.dataset.v); saveUI(); view.scrollTop = 0; if (typeof layUI === 'function') layUI(); T.scrolled = false; T.selB = null; T.brush = null; closeSheet(); closePop(); hideRefuse(); if (ui.sec !== 'drive') fetchPres(); window.driveRedraw && window.driveRedraw(); return; }
    if (a === 'undo') return doUndo(); if (a === 'redo') return doRedo();
    if (a === 'jump') { const el = view.querySelector('.st-r.next') || view.querySelector('.st-r'); if (el) el.scrollIntoView({ block:'center', behavior:'smooth' }); return; }
    if (a === 'pjump') { const el = view.querySelector('.pm-r.nx') || view.querySelector('.pm-r'); if (el) el.scrollIntoView({ block:'center', behavior:'smooth' }); return; }
    if (a === 'pop') { openPop(b.dataset.p, b, { pid:id }); return; }
    if (a === 'popx') { closePop(); return; }
    if (ro) return;
    if (a === 'sel') { T.brush = T.brush === id ? null : id; hideRefuse(); redraw(); return; }
    if (a === 'pcol') { T.pcol = b.dataset.v || ''; redraw(); return; }
    if (a === 'pfocus') { T.pfo = +b.dataset.q; redraw(); return; }
    if (a === 'pcopy1') return pitCopy(1); if (a === 'pcopyN') return pitCopy(N()); if (a === 'pclrN') return pitCopy(N(), true);
    if (a === 'pcx') { const sid = b.dataset.sid; if (sid.startsWith('sf:')) { const q = sid.slice(3), p = (S.sf[q] || {}).sf; if (p) act('Removed ' + nm(p) + ' from Safety for Qual ' + q, () => { delete S.sf[q]; }); return; } const x = S.sh[sid]; if (!x) return; act('Removed ' + nm(x.p) + ' from ' + areaName(x.a) + ' for Qual ' + x.q, () => { delete S.sh[b.dataset.sid]; }); return; }
    if (a === 'pcell') { const q = +b.dataset.q, ar = b.dataset.a; T.pfo = q; if (T.brush && S.p[T.brush]) { addCell(T.brush, ar, q); return; } openSheet({ type:'shp', pend:{ a:ar, q }, q:'' }); return; }
    if (a === 'areaadd') { openSheet({ type:'area' }); return; }
    if (a === 'areadel') { openSheet({ type:'areadel', a:b.dataset.a }); return; }
    if (a === 'sfdel') { const i = idxOf(+b.dataset.q), n = +b.dataset.n, rows = QL.slice(i, i + n), p = (S.sf[b.dataset.q] || {}).sf; if (i >= 0 && p) act('Removed ' + nm(p) + ' from Safety for ' + (n > 1 ? 'Qual ' + rows[0].n + '-' + rows[rows.length - 1].n : 'Qual ' + rows[0].n), () => rows.forEach(r => { if ((S.sf[r.n] || {}).sf === p) delete S.sf[r.n]; })); return; }
    if (a === 'clearsh') { if (Object.keys(S.sh).length || Object.keys(S.sf).length) openSheet({ type:'clearsh' }); return; }
    if (a === 'pfillsf') { openSheet({ type:'auto', sf:true }); return; }
    if (a === 'pf') { T.pf = b.dataset.v; redraw(); return; }
    if (a === 'slot') {
      const q = b.dataset.q, k = b.dataset.k, cur = (S[SK][q] || {})[k];
      const wp = T.brush || (T.selB && S.p[T.selB.pid] ? T.selB.pid : null);
      if (wp && wp !== cur) { const bid = wp; putGuard(q, k, bid, 'Placed ' + nm(bid) + ' in Qual ' + q + ' ' + SN[k], () => place(q, k, bid)); }
      else if (cur) act('Cleared Qual ' + q + ' ' + SN[k], () => clearSlot(q, k));
      else openSheet({ type:'slot', q0:q, k0:k, q:'' });
      return;
    }
    if (a === 'blk') { T.selB = b.classList.contains('sel') ? null : { pid:id, k:b.dataset.k, q:+b.dataset.q }; redraw(); return; }
    if (a === 'focus') { T.focus = +b.dataset.q; T.fu = true; redraw(); return; }
    if (a === 'gotoq') { const q = +b.dataset.q, i = idxOf(q); if (i >= 0) { T.limit = Math.max(T.limit, i - ctx.ni + 6); T.focus = q; T.fu = true; redraw(); const el = view.querySelector('[data-rq="' + q + '"]'); if (el) el.scrollIntoView({ block:'center' }); } return; }
    if (a === 'more') { T.limit += 30; redraw(); return; }
    if (a === 'played') { T.played = true; redraw(); return; }
    if (a === 'copy1') return copyFocus(1); if (a === 'copyN') return copyFocus(N());
    if (a === 'auto') { openSheet({ type:'auto' }); return; }
    if (a === 'shiftL') return shift(1); if (a === 'shiftE') return shift(-1);
    if (a === 'clrN') return clearRange(N());
    if (a === 'clearall') { if (clearCounts().slots || clearCounts().ps) openSheet({ type:'clearall' }); return; }
    if (a === 'msg') { const w = b.dataset.w; const ids = msgIds(w); closePop(); openSheet({ type:'msg', ids, title:w === 'now' ? 'everyone assigned now' : w === 'drive' ? 'the drive team' : w.startsWith('p:') ? nm(w.slice(2)) : w.startsWith('q:') ? 'Qual ' + w.slice(2) + ' scouts' : w.startsWith('s:') ? 'Qual ' + w.slice(2) + ' safety' : areaName(w.slice(2)) + ' (on shift now)', text:'' }); return; }
    if (a === 'iam') { try { localStorage.setItem(MEK, id === 'reset' ? '' : id); } catch {} redraw(); return; }
    if (a === 'addnames') { const t = view.querySelector('#stAdd'), n = addNames(t.value, (view.querySelector('#stAddTag') || {}).value); if (n || !t.value.trim()) { const el = view.querySelector('#stAdd'); if (el) { el.value = ''; el.focus(); } } return; }
    if (a === 'import') { const d = dd(), have = new Set(Object.keys(S.p).map(i => lc(S.p[i].n))); const l = [...new Set([...d.ROLES.flatMap(([r]) => d.D.roster[r] || []), ...(d.D.pool || [])])].filter(x => x && !have.has(lc(x))); addNames(l.join('\n'), ''); return; }
    if (a === 'linkall') { act('Linked people to logins', () => { Object.keys(S.p).forEach(i => { const m = suggest(i); if (m) S.p[i].l = m.name_id; }); }); return; }
    if (a === 'flt') { T.flt = b.dataset.v; T.tag = ''; redraw(); return; }
    if (a === 'tags') { openSheet({ type:'tags', pid:id }); return; }
    if (a === 'undrive') { const fn = full(id); act('Removed ' + nm(id) + ' from the drive team', () => { S.p[id].t = (S.p[id].t || []).filter(x => x !== 'Drive'); }); if (window.driveForget) window.driveForget(fn); closePop(); redraw(); return; }
    if (a === 'away') { act('Marked ' + nm(id) + (S.p[id].s === 'away' ? ' here' : ' away'), () => { if (S.p[id].s === 'away') delete S.p[id].s; else S.p[id].s = 'away'; }); return; }
    if (a === 'spool') { act((inSP(id) ? 'Removed ' : 'Added ') + nm(id) + (inSP(id) ? ' from' : ' to') + ' the scout pool', () => { const t = (S.p[id].t || []).filter(x => x !== SPT); if (!inSP(id)) t.push(SPT); if (t.length) S.p[id].t = t; else delete S.p[id].t; }); return; }
    if (a === 'poolall' || a === 'poolclr') { const on = a === 'poolall'; act(on ? 'Added everyone to the scout pool' : 'Cleared the scout pool', () => Object.keys(S.p).forEach(i => { const t = (S.p[i].t || []).filter(x => x !== SPT); if (on) t.push(SPT); if (t.length) S.p[i].t = t; else delete S.p[i].t; })); return; }
    if (a === 'link') { fetchPres(true); openSheet({ type:'link', pid:id, q:'' }); return; }
    if (a === 'dolink') return link(id, b.dataset.l);
    if (a === 'unlink') return link(id, '');
    if (a === 'del') { const fn = full(id); act('Removed ' + nm(id), () => removePerson(id)); if (window.driveForget) window.driveForget(fn); return; }
  }
  function onChange(t) {
    if (t.id === 'stRem') { try { localStorage.setItem(ROFF, t.checked ? '' : '1'); } catch {} return; }
    const a = t.dataset.s; if (!a) return;
    if (a === 'disp') { disp[t.dataset.f] = t.checked ? 1 : 0; try { localStorage.setItem(DISK, JSON.stringify(disp)); } catch {} redraw(); return; }
    if (isRO()) return;
    if (a === 'name') { const v = t.value.replace(/\s+/g, ' ').trim().slice(0, 40), id = t.dataset.pid; if (!v) { t.value = full(id); return; } act('Renamed ' + nm(id), () => { S.p[id].n = v; }); }
    else if (a === 'shrole') { const sid = T.selS; if (S.sh[sid]) act('Changed the shift note', () => { S.sh[sid].r = t.value.trim().slice(0, 24); }); }
    else if (a === 'cfg') { const f = t.dataset.f, mx = f === 'bf' || f === 'af' ? 180 : 20; act(f === 'bf' || f === 'af' ? 'Changed the drive team buffer' : 'Changed the rotation setting', () => { S.cfg[f] = Math.max(f === 'on' ? 1 : 0, Math.min(mx, +t.value || 0)); }); }
    else if (a === 'cfgon') { const f = t.dataset.f; act('Changed the auto length setting', () => { if (t.checked) S.cfg[f] = 1; else delete S.cfg[f]; }); }
    else if (a === 'cfgb') { const f = t.dataset.f; act(f === 'sg' ? 'Changed the stagger setting' : 'Changed the scout pool setting', () => { if (t.checked) delete S.cfg[f]; else S.cfg[f] = 0; }); }
    else if (a === 'qn') { act('Set the number of quals', () => { S.cfg.q = Math.max(0, Math.min(200, +t.value || 0)); }); }
  }
  view.addEventListener('change', e => onChange(e.target));
  view.addEventListener('input', e => {
    const t = e.target;
    if (t.id === 'stN') { ui.n = Math.max(1, Math.min(9999, +t.value || 1)); saveUI(); document.querySelectorAll('.stn').forEach(x => { x.textContent = ui.n; }); }
    else if (t.id === 'stPoolQ') { T.pq = t.value; const el = view.querySelector('#stPool'); if (el) el.innerHTML = poolHTML(ui.sec === 'pit'); }
    else if (t.id === 'stPQ') { T.q = t.value; const el = view.querySelector('#stPeople'); if (el) el.innerHTML = peopleList(); }
  });
  view.addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && (e.target.classList.contains('st-chip') || e.target.classList.contains('st-blk')) && e.target.dataset.s) { e.preventDefault(); e.target.click(); return; }
    if (e.target.id === 'stAdd' && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); view.querySelector('[data-s="addnames"]').click(); }
    else if (e.key === 'Enter' && e.target.matches('input.st-in')) e.target.blur();
  });
  document.addEventListener('keydown', e => {
    if (!open() || isRO()) return; const a = document.activeElement;
    if (e.key === 'Escape' && !sheet && (T.brush || refRun || T.selB || T.selS)) { T.brush = null; T.selB = null; T.selS = null; hideRefuse(); redraw(); return; }
    if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && T.selS && ui.sec === 'pit' && !sheet && S.sh[T.selS]) { e.preventDefault(); const sid = T.selS, x = S.sh[sid]; T.selS = null; act('Removed ' + nm(x.p) + ' from ' + areaName(x.a), () => { delete S.sh[sid]; }); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && T.selB && isBd() && !sheet) { const el = view.querySelector('.st-blk.sel'); e.preventDefault(); if (!el) { T.selB = null; return; } const k = el.dataset.k, i = idxOf(+el.dataset.q), rows = QL.slice(i, i + (+el.dataset.n)), who = nm(el.dataset.pid); T.selB = null; act('Cleared ' + who + ' from ' + rows.length + ' match' + (rows.length === 1 ? '' : 'es'), () => rows.forEach(r => clearSlot(r.n, k))); return; }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); doRedo(); }
  });

  // drag-paint (pointer events + pointer capture)
  // Drag a name (list chip, or the grip of a filled slot) over slots: every slot passed over gets that person. One undo step on release.
  // Touch: only the grip (touch-action:none) drags; chips need a 0.3 s press; everything else uses tap / brush mode.
  let ghost = null, raf = 0;
  const clean = d => { if (d) clearTimeout(d.timer); if (ghost) ghost.remove(); ghost = null; cancelAnimationFrame(raf); raf = 0; view.querySelectorAll('.st-pv,.st-pvx,.st-over,.moving').forEach(x => x.classList.remove('st-pv', 'st-pvx', 'st-over', 'moving')); document.body.classList.remove('st-dragging'); };
  const cellEl = c => view.querySelector(`[data-drop="slot"][data-q="${bx(c.q)}"][data-k="${bx(c.k)}"]`);
  const same2 = (a, b) => !!(a && b && a.q === b.q && a.k === b.k);
  function paintGhost() { if (!ghost || !drag) return; const d = drag, n = d.b ? (d.mode === 'rs' ? d.b.end - d.b.i0 + 1 : 0) : d.path.length + (d.move ? 1 : 0); ghost.classList.toggle('stop', !!d.stop); ghost.textContent = nm(d.pid) + (d.stop ? ' \u2022 stopped: ' + d.stop.l1 : n ? ' \u2022 ' + n + (d.b ? ' match' + (n === 1 ? '' : 'es') : ' slot' + (n === 1 ? '' : 's')) : ''); }
  // continuous blocks: resize by the bottom edge, move by the body (geometry of the overlay grid)
  const geo = () => { const bl = view.querySelector('.st-bl'); if (!bl) return null; return { top:bl.getBoundingClientRect().top, rows:[...view.querySelectorAll('.st-body .st-r')].map(el => { const b = el.getBoundingClientRect(); return { bottom:b.bottom, pos:+el.dataset.pos }; }), first:+bl.dataset.first, cnt:+bl.dataset.cnt, hs:[...view.querySelectorAll('.st-hd span')].slice(1).map(x => x.getBoundingClientRect()) }; };
  const rowAt = (g, y) => { let i = 0; while (i < g.rows.length - 1 && y > g.rows[i].bottom + 1.5) i++; return g.first + i; };
  const posOf = (g, i) => (g.rows[i - g.first] || g.rows[0]).pos;
  const colAt = (g, x) => { let b = 0, bd = 1e9; g.hs.forEach((r, i) => { const dd2 = x < r.left ? r.left - x : x > r.right ? x - r.right : 0; if (dd2 < bd) { bd = dd2; b = i; } }); return b; };
  function okCell(pid, q, k, own) {
    const r = QL.find(x => x.n === q); if (!r) return { l1:'That match is not on the board.', l2:'' };
    const row = S[SK][q] || {}, cur = row[k];
    if (cur && cur !== pid && S.p[cur]) return { l1:nm(cur) + ' is already in Qual ' + q + ' ' + SN[k], l2:'Clear or move that block first.' };
    const o = SL.find(x => x !== k && row[x] === pid && !own.has(q + '|' + x)); if (o) return { l1:nm(pid) + ' is already in Qual ' + q + ' (' + SN[o] + ')', l2:'One person can only scout one robot per match.' };
    const hd = hardFor(pid, r); if (hd) return hd;
    const bz = busyFor(pid, r, idxOf(q)); if (bz) return { l1:bz.l1, l2:bz.l2, busy:true };
    return null;
  }
  function updateBlk(d, x, y) {
    const g = geo(), b = d.b; if (!g || !b) return;
    if (d.mode === 'rs') {
      const t = Math.max(b.i0, Math.min(g.first + g.cnt - 1, rowAt(g, y))); let end = b.i1; d.stop = null;
      if (t > b.i1) { for (let i = b.i1 + 1; i <= t; i++) { const bk = okCell(d.pid, QL[i].n, b.k, b.own); if (bk) { d.stop = Object.assign({ c:{ q:QL[i].n, k:b.k } }, bk); break; } end = i; } } else end = t;
      b.end = end; b.el.style.gridRow = posOf(g, b.i0) + ' / span ' + (posOf(g, end) - posOf(g, b.i0) + 1);
    } else {
      const n = b.i1 - b.i0 + 1, ts = Math.max(g.first, Math.min(g.first + g.cnt - n, rowAt(g, y) - b.off)), tc = colAt(g, x); let bad = null;
      for (let i = ts; i < ts + n && !bad; i++) { bad = okCell(d.pid, QL[i].n, SL[tc], b.own); if (bad) bad.c = { q:QL[i].n, k:SL[tc] }; }
      if (bad) d.stop = bad; else { d.stop = null; b.ts = ts; b.tc = tc; }
      b.el.style.gridRow = posOf(g, b.ts) + ' / span ' + (posOf(g, b.ts + n - 1) - posOf(g, b.ts) + 1); b.el.style.gridColumn = String(b.tc + 2); b.el.classList.toggle('r', SL[b.tc][0] === 'r'); b.el.classList.toggle('b', SL[b.tc][0] === 'b');
    }
    paintGhost();
  }
  // pit board: paint one person down a column (Pit crew, Pit scouting, Safety, own areas); d.path = the matches covered
  function updatePit(d, x, y) {
    const t = document.elementFromPoint(x, y), el = t && t.closest ? t.closest('.pm-c') : null; if (!el) return;
    if (!d.col) { d.col = el.dataset.a; d.q0 = +el.dataset.q; } if (el.dataset.a !== d.col) return;
    const a = idxOf(d.q0), b = idxOf(+el.dataset.q); if (a < 0 || b < 0) return;
    d.path = QL.slice(Math.min(a, b), Math.max(a, b) + 1).map(r => ({ q:r.n, k:d.col })); d.stop = null;
    view.querySelectorAll('.pm-c.st-pv').forEach(c => c.classList.remove('st-pv'));
    d.path.forEach(c => { const e = view.querySelector(`.pm-c[data-a="${bx(d.col)}"][data-q="${bx(c.q)}"]`); if (e) e.classList.add('st-pv'); });
    paintGhost();
  }
  // pit board Safety box: resize by the bottom handle, move by the body (rows are the pit rows under the pointer)
  function updatePitBlk(d, x, y) {
    const t = document.elementFromPoint(x, y), el = t && t.closest ? t.closest('.pm-r [data-q]') : null, b = d.b; if (!b) return;
    const ri = el ? idxOf(+el.dataset.q) : -1;
    if (ri >= 0) {
      d.stop = null;
      if (d.mode === 'rs') {
        let end = b.i1; const to = Math.max(b.i0, ri);
        if (to > b.i1) { for (let i = b.i1 + 1; i <= to; i++) { if (QL[i].dk !== QL[b.i0].dk) break; const pr = sfProb(d.pid, QL[i], b.own); if (pr) { d.stop = Object.assign({ c:{ q:QL[i].n } }, pr); break; } end = i; } } else end = to;
        b.end = end;
      } else {
        const n = b.i1 - b.i0 + 1, ts = Math.max(0, Math.min(QL.length - n, ri - b.off)); let bad = null;
        for (let i = ts; i < ts + n && !bad; i++) { bad = sfProb(d.pid, QL[i], b.own); if (bad) bad.c = { q:QL[i].n }; }
        if (bad) d.stop = bad; else b.ts = ts;
      }
    }
    const a = d.mode === 'rs' ? b.i0 : b.ts, z = d.mode === 'rs' ? b.end : b.ts + (b.i1 - b.i0);
    view.querySelectorAll('.pm-c.st-pv,.pm-c.st-pvx').forEach(c => c.classList.remove('st-pv', 'st-pvx'));
    for (let i = a; i <= z; i++) { const c = view.querySelector(`.pm-c[data-a="sf"][data-q="${bx(QL[i].n)}"]`); if (c) c.classList.add('st-pv'); }
    if (d.stop) { const c = view.querySelector(`.pm-c[data-a="sf"][data-q="${bx(d.stop.c.q)}"]`); if (c) c.classList.add('st-pvx'); }
    paintGhost();
  }
  const updAny = (d, x, y) => d.mode ? (d.pit ? updatePitBlk(d, x, y) : updateBlk(d, x, y)) : ui.sec === 'pit' ? updatePit(d, x, y) : updatePaint(d, x, y);
  function startDrag() {
    drag.on = true; drag.path = []; drag.stop = null; drag.move = null; drag.over = null; drag.last = drag.src === 'slot' ? { q:drag.q, k:drag.k } : null;
    ghost = document.createElement('div'); ghost.className = 'st-ghost'; ghost.style.transform = `translate(${drag.px + 12}px,${drag.py + 12}px)`; document.body.appendChild(ghost); document.body.classList.add('st-dragging');
    if (drag.mode && drag.pit) { const el = drag.el, i0 = idxOf(+el.dataset.r0), n = +el.dataset.n, own = new Set(), rw = view.querySelector(`.pm-c[data-a="sf"][data-q="${bx(drag.q)}"]`);
      for (let x = 0; x < n; x++) own.add('sf:' + QL[i0 + x].n);
      const at = rw ? idxOf(drag.q) : i0; drag.b = { el, k:'sf', i0, i1:i0 + n - 1, end:i0 + n - 1, own, ts:i0, tc:0, off:Math.max(0, Math.min(n - 1, at - i0)) };
      view.querySelectorAll(`.pm-c[data-a="sf"][data-r0="${bx(el.dataset.r0)}"]`).forEach(c => c.classList.add('moving')); }
    else if (drag.mode) { const el = drag.el, q = +el.dataset.q, n = +el.dataset.n, k = el.dataset.k, i0 = idxOf(q), own = new Set(), g = geo(); for (let x = 0; x < n; x++) own.add(QL[i0 + x].n + '|' + k);
      drag.b = { el, k, i0, i1:i0 + n - 1, end:i0 + n - 1, own, ts:i0, tc:SL.indexOf(k), off:g ? Math.max(0, Math.min(n - 1, rowAt(g, drag.sy) - i0)) : 0 }; el.classList.add('moving'); }
    try { drag.el.setPointerCapture(drag.id); } catch {}
    paintGhost(); loop();
  }
  // cells between the last cell and c along a column (same slot, other matches) or along a row; otherwise just c
  function between(last, c) {
    if (!last) return [c]; if (same2(last, c)) return [];
    const a = idxOf(last.q), b = idxOf(c.q);
    if (last.k === c.k && a >= 0 && b >= 0) { const s = b > a ? 1 : -1, o = []; for (let i = a + s; i !== b + s; i += s) o.push({ q:QL[i].n, k:c.k }); return o; }
    if (last.q === c.q) { const a2 = SL.indexOf(last.k), b2 = SL.indexOf(c.k), s = b2 > a2 ? 1 : -1, o = []; for (let i = a2 + s; i !== b2 + s; i += s) o.push({ q:c.q, k:SL[i] }); return o; }
    return [c];
  }
  // why this slot cannot take the dragged person (null = fine)
  function cellBlock(d, c) {
    const r = QL.find(x => x.n === c.q); if (!r) return { l1:'That match is not on the board.', l2:'' };
    const row = S[SK][c.q] || {}, painted = d.path.filter(p => p.q === c.q).map(p => p.k), o = SL.find(x => x !== c.k && (row[x] === d.pid || painted.includes(x)));
    if (o) return { l1:nm(d.pid) + ' is already in Qual ' + c.q + ' (' + SN[o] + ')', l2:'One person can only scout one robot per match.' };
    const hd = hardFor(d.pid, r); if (hd) return hd;
    const bz = busyFor(d.pid, r, idxOf(c.q)); if (bz) return { l1:bz.l1, l2:bz.l2, busy:true };
    return null;
  }
  function paintPreview(d) {
    view.querySelectorAll('.st-pv,.st-pvx').forEach(x => x.classList.remove('st-pv', 'st-pvx'));
    d.path.forEach(c => { const e = cellEl(c); if (e) e.classList.add('st-pv'); });
    if (d.move) { const e = cellEl(d.move); if (e) e.classList.add('st-pv'); }
    if (d.stop) { const e = cellEl(d.stop.c); if (e) e.classList.add('st-pvx'); }
    paintGhost();
  }
  function setOver(d, el) { if (d.over === el) return; if (d.over) d.over.classList.remove('st-over'); d.over = el; if (el) el.classList.add('st-over'); }
  function updatePaint(d, x, y) {
    const t = document.elementFromPoint(x, y), el = t && t.closest ? t.closest('[data-drop]') : null;
    if (!el || el.dataset.drop !== 'slot') { setOver(d, el); return; }
    setOver(d, null);
    // no trail: only the cell under the pointer is previewed, and only that cell is filled on release
    const s = { q:+el.dataset.q, k:el.dataset.k }; d.last = s; d.path = []; d.stop = null; d.move = null;
    if (d.src === 'slot' && s.q === d.q && s.k !== d.k) d.move = s;   // along the same match = move
    else if ((S[SK][s.q] || {})[s.k] !== d.pid) { const bk = cellBlock(d, s); if (bk) d.stop = Object.assign({ c:s }, bk); else d.path.push(s); }
    paintPreview(d);
  }
  function loop() {
    raf = requestAnimationFrame(() => {
      if (!drag || !drag.on) return;
      const r = view.getBoundingClientRect(), bd = view.querySelector('#stBoard'), br = bd && bd.getBoundingClientRect(), top = r.top + (parseFloat(getComputedStyle(view).paddingTop) || 0) + (parseFloat(view.style.getPropertyValue('--sbh')) || 0) + 90, bot = r.bottom - 70; let dy = 0;
      if (br && drag.px >= br.left && drag.px <= br.right) { if (drag.py < top) dy = -Math.ceil((top - drag.py) / 5); else if (drag.py > bot) dy = Math.ceil((drag.py - bot) / 5); }
      dy = Math.max(-30, Math.min(30, dy));
      if (dy) { view.scrollTop += dy; updAny(drag, drag.px, drag.py); }
      loop();
    });
  }
  function showStop(d) { const s = d.stop; showRefuse(s.l1, s.l2, s.busy ? () => act('Placed ' + nm(d.pid) + ' in Qual ' + s.c.q + ' ' + SN[s.c.k] + ' (while busy on the drive team)', () => place(s.c.q, s.c.k, d.pid)) : null); }
  view.addEventListener('pointerdown', e => {
    if (isRO() || (e.button != null && e.button > 0) || e.target.closest('input,textarea,select')) return;
    if (ui.sec === 'pit' && T.brush && S.p[T.brush]) { const c = e.target.closest('.pm-c'); if (c && !e.target.closest('u')) { drag = { mode:'', pid:T.brush, src:'brush', q:0, k:'', sx:e.clientX, sy:e.clientY, px:e.clientX, py:e.clientY, id:e.pointerId, el:c, on:false, touch:e.pointerType === 'touch', grip:true, timer:0, col:c.dataset.a, q0:+c.dataset.q }; return; } }
    const el = e.target.closest('[data-pid][data-src]'); if (!el || !S.p[el.dataset.pid]) return;
    const grip = !!e.target.closest('.st-hnd,.st-rs,.pm-rs'), touch = e.pointerType === 'touch';
    if (touch && el.dataset.src === 'slot' && !grip) return;
    if (el.dataset.src === 'sfb' && e.target.closest('u[data-s]')) return;
    drag = { pit:el.dataset.src === 'sfb', mode:e.target.closest('.st-rs,.pm-rs') ? 'rs' : el.dataset.src === 'blk' || el.dataset.src === 'sfb' ? 'mv' : '', pid:el.dataset.pid, src:el.dataset.src, q:+el.dataset.q || 0, k:el.dataset.k, sx:e.clientX, sy:e.clientY, px:e.clientX, py:e.clientY, id:e.pointerId, el, on:false, touch, grip, timer:0 };
    if (touch && !grip) drag.timer = setTimeout(() => { if (drag && !drag.on) { startDrag(); if (navigator.vibrate) try { navigator.vibrate(15); } catch {} } }, 320);
  });
  document.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    drag.px = e.clientX; drag.py = e.clientY;
    if (!drag.on) { if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < (drag.touch && !drag.grip ? 10 : 5)) return; if (drag.touch && !drag.grip) { clean(drag); drag = null; return; } startDrag(); }
    if (ghost) ghost.style.transform = `translate(${e.clientX + 12}px,${e.clientY + 12}px)`;
    updAny(drag, e.clientX, e.clientY);
  });
  document.addEventListener('touchmove', e => { if (drag && drag.on && e.cancelable) e.preventDefault(); }, { passive:false });
  const finish = (e, ok) => {
    if (!drag || e.pointerId !== drag.id) return; const d = drag; drag = null;
    if (!d.on) { clean(d); return; }
    if (ok) updAny(d, e.clientX, e.clientY);
    if (d.mode) {
      const b = d.b; clean(d); justDragged = true; setTimeout(() => { justDragged = false; }, 60);
      if (ok && b && d.pit) {
        if (d.mode === 'rs') {
          if (b.end > b.i1) act('Extended ' + nm(d.pid) + ' on Safety to Qual ' + QL[b.end].n, () => { for (let i = b.i1 + 1; i <= b.end; i++) S.sf[QL[i].n] = { sf:d.pid }; });
          else if (b.end < b.i1) act('Shortened ' + nm(d.pid) + ' on Safety to end at Qual ' + QL[b.end].n, () => { for (let i = b.end + 1; i <= b.i1; i++) delete S.sf[QL[i].n]; });
        } else if (b.ts !== b.i0) { const n = b.i1 - b.i0 + 1; act('Moved ' + nm(d.pid) + ' on Safety to Qual ' + QL[b.ts].n, () => { for (let x = 0; x < n; x++) delete S.sf[QL[b.i0 + x].n]; for (let x = 0; x < n; x++) S.sf[QL[b.ts + x].n] = { sf:d.pid }; }); }
        if (d.stop) showRefuse(d.stop.l1, d.stop.l2);
      } else if (ok && b) {
        if (d.mode === 'rs') {
          if (b.end > b.i1) act('Extended ' + nm(d.pid) + ' to Qual ' + QL[b.end].n, () => { for (let i = b.i1 + 1; i <= b.end; i++) place(QL[i].n, b.k, d.pid); });
          else if (b.end < b.i1) act('Shortened ' + nm(d.pid) + ' to end at Qual ' + QL[b.end].n, () => { for (let i = b.end + 1; i <= b.i1; i++) clearSlot(QL[i].n, b.k); });
          if (d.stop) showStop(d);
        } else {
          const n = b.i1 - b.i0 + 1, nk = SL[b.tc];
          if (b.ts !== b.i0 || nk !== b.k) { act('Moved ' + nm(d.pid) + ' to Qual ' + QL[b.ts].n + ' ' + SN[nk], () => { for (let x = 0; x < n; x++) clearSlot(QL[b.i0 + x].n, b.k); for (let x = 0; x < n; x++) place(QL[b.ts + x].n, nk, d.pid); }); T.selB = { pid:d.pid, k:nk, q:QL[b.ts].n }; }
          if (d.stop) showRefuse(d.stop.l1, d.stop.l2);
        }
      }
      redraw(); return;
    }
    const card = d.over && d.over.dataset.drop; clean(d); justDragged = true; setTimeout(() => { justDragged = false; }, 60);
    if (!ok) return;
    if (ui.sec === 'pit' && (d.src === 'pool' || d.src === 'brush')) { if (d.path && d.path.length) paintCells(d.pid, d.col, d.path.map(c => c.q)); else pitDrop(d.pid, e.clientX, e.clientY); return; }
    if (d.move) { const { q, k } = d.move, cur = (S[SK][q] || {})[k]; putGuard(q, k, d.pid, 'Moved ' + nm(d.pid) + ' to Qual ' + q + ' ' + SN[k], () => { if (cur) place(d.q, d.k, cur); else clearSlot(d.q, d.k); place(q, k, d.pid); }); return; }
    if (d.path.length) {
      const c = d.path, qs = c.map(x => x.q), lo = Math.min(...qs), hi = Math.max(...qs); hideRefuse();
      act('Placed ' + nm(d.pid) + ' in ' + (c.length === 1 ? 'Qual ' + c[0].q + ' ' + SN[c[0].k] : c.length + ' slots (Qual ' + lo + (hi !== lo ? '-' + hi : '') + ')'), () => c.forEach(x => place(x.q, x.k, d.pid)));
      if (d.stop) showStop(d); return;
    }
    if (d.stop) { showStop(d); return; }
    if (card === 'pool' && d.src === 'slot') act('Moved ' + nm(d.pid) + ' to the stands pool', () => { clearSlot(d.q, d.k); });
  };
  document.addEventListener('pointerup', e => finish(e, true));
  document.addEventListener('pointercancel', e => finish(e, false));
  view.addEventListener('dragstart', e => e.preventDefault());

  // pit board: dropping a name from the list onto a cell
  function pitDrop(pid, x, y) { const el = document.elementFromPoint(x, y), c = el && el.closest && el.closest('.pm-c'); if (c && S.p[pid]) addCell(pid, c.dataset.a, +c.dataset.q); }

  // person schedule drawer: one person's whole schedule by day (opens from any name or chip)
  const drHost = document.createElement('div'); drHost.id = 'sdDrawer'; document.body.appendChild(drHost); let drRef = null;
  const refId = ref => String(ref).startsWith('n:') ? (byName(ref.slice(2))[0] || null) : (S.p[ref] ? ref : null);
  const lm = x => ((x % 1440) + 1440) % 1440;
  function schedBuild(id, name) {
    const items = [], L = lc(name), api = window.driveApi, nowL = SD.lin(schedNow()), bf = BF(), af = AF();
    if (api) api.list().forEach(m => { const t = whenSched(m); api.ROLES.forEach(([r, rn]) => { if (lc(api.who(r, m.key)) !== L) return; const la = t ? SD.lin(t) : null; items.push({ kind:'drive', d:t ? SD.key(t) : '', la, lb:la == null ? null : la + 5, n:m.match_number || 0, txt:(r === 'safety' ? 'Safety for ' : rn + ' in ') + label(m), pad:true }); }); });
    if (id) [[SLS, S.st], [SLF, S.sf]].forEach(([sl, mp]) => sl.forEach(k => { let x = 0; while (x < QL.length) { const r = QL[x]; if ((mp[r.n] || {})[k] !== id) { x++; continue; } let y = x; while (y + 1 < QL.length && (mp[QL[y + 1].n] || {})[k] === id && QL[y + 1].dk === r.dk) y++;
      const teams = []; for (let z = x; z <= y; z++) { const tm = teamAt(QL[z], k); if (tm) teams.push(tm); }
      items.push({ kind:'scout', d:r.dk, la:r.t ? SD.lin(r.t) : null, lb:QL[y].t ? SD.lin(QL[y].t) + 5 : null, n:r.n, txt:(k === 'sf' ? 'Safety' : 'Scouting ' + SN[k] + (x === y && teams[0] ? ' team ' + teams[0] : '')) + ' in Qual ' + r.n + (y > x ? '\u2013' + QL[y].n : ''), sub:y > x && teams.length ? 'Teams ' + teams.join(', ') : '', pad:false }); x = y + 1; } }));
    if (id) shiftsOf(id).forEach(x => items.push({ kind:'pit', d:x.d, la:SD.linK(x.d, x.s), lb:SD.linK(x.d, x.e), n:0, txt:areaName(x.a) + (x.q != null ? ', Qual ' + x.q : ' shift ' + shTxt(x)), sub:x.r || '', pad:false }));
    items.sort((a, b) => (a.la == null) - (b.la == null) || (a.la || 0) - (b.la || 0) || a.n - b.n);
    items.forEach((a, i) => { if (a.la == null) return; const wa = a.pad ? [a.la - bf, a.lb + af] : [a.la, a.lb];
      for (let j = 0; j < items.length; j++) { const b = items[j]; if (j === i || b.la == null) continue; const wb = b.pad ? [b.la - bf, b.lb + af] : [b.la, b.lb]; if ((a.pad || b.pad) ? (wa[0] < wb[1] && wb[0] < wa[1]) : (a.la < b.lb && b.la < a.lb)) { if (a.kind === b.kind && a.kind === 'drive' && a.la !== b.la) continue; a.conf = b.txt; break; } }
      a.now = a.la <= nowL && nowL <= a.lb; a.past = a.lb < nowL; });
    const nx = items.find(a => a.la != null && a.la > nowL); if (nx) nx.next = true;
    const groups = []; items.forEach(a => { let g = groups[groups.length - 1]; if (!g || g.d !== a.d) { g = { d:a.d, rows:[] }; groups.push(g); } g.rows.push(a); });
    return groups;
  }
  const tmOf = a => a.la == null ? '' : SD.hm(lm(a.la));
  function schedText(name, groups) {
    return name + ' \u2014 schedule\n' + (groups.length ? groups.map(g => '\n' + (g.d ? SD.dayK(g.d) : 'Time not posted yet') + '\n' + g.rows.map(a => '  ' + (tmOf(a) ? tmOf(a) + '  ' : '') + a.txt + (a.sub ? ' (' + a.sub + ')' : '')).join('\n')).join('\n') : '\nNothing scheduled yet.');
  }
  function renderDrawer() {
    if (!drRef) { drHost.innerHTML = ''; return; } mkCtx();
    const id = refId(drRef), name = id ? nm(id) : String(drRef).slice(2), p = id ? S.p[id] : null, ro = isRO(), net = canNet() && !ro, groups = schedBuild(id, name), keep = (drHost.querySelector('.sd-body') || {}).scrollTop || 0;
    const tags = [ctx.DS.has(lc(name)) ? '<span class="st-badge drive">Drive team</span>' : '', ...((p && p.t) || []).filter(t => t !== 'Drive').map(t => `<span class="st-badge">${bx(t)}</span>`), p && p.s === 'away' ? '<span class="st-badge away">Away</span>' : '', p && p.l ? `<span class="st-badge">${dot(id)} ${bx(memName(p.l))}</span>` : ''].join('');
    const act2 = [id && net ? '<button type="button" class="st-b" data-sd="msg">Message</button>' : '', id && net ? `<button type="button" class="st-b" data-sd="link">${p.l ? 'Change login' : 'Link login'}</button>` : '', id && !ro ? `<button type="button" class="st-b" data-sd="away">${p.s === 'away' ? 'Mark as here' : 'Mark away'}</button>` : '', !id && !ro ? '<button type="button" class="st-b" data-sd="addp">Add to people list</button>' : '', '<button type="button" class="st-b pri" data-sd="copy">Copy schedule</button>'].join('');
    const today = SD.key(schedNow());
    const body = groups.length ? groups.map(g => { let prev = null; return `<section class="sd-g"><h4 class="sd-dh">${bx(g.d ? SD.dayK(g.d) : 'Time not posted yet')}${g.d === today ? ' <em>today</em>' : ''}</h4>${g.rows.map(a => { let gap = ''; if (prev != null && a.la != null && a.la - prev >= 45) gap = `<div class="sd-gap">Free ${bx(SD.hm(lm(prev)))} \u2013 ${bx(SD.hm(lm(a.la)))}</div>`; if (a.lb != null) prev = Math.max(prev || 0, a.lb);
      return gap + `<div class="sd-it ${a.kind} ${a.now ? 'now' : ''} ${a.next ? 'next' : ''} ${a.past ? 'past' : ''} ${a.conf ? 'conf' : ''}"><span class="tm">${bx(tmOf(a))}</span><span class="wh">${bx(a.txt)}${a.sub ? `<small>${bx(a.sub)}</small>` : ''}${a.conf ? `<em class="sd-cf">Overlaps: ${bx(a.conf)}</em>` : ''}${a.now ? '<em class="sd-nw">NOW</em>' : a.next ? '<em class="sd-nx">NEXT</em>' : ''}</span></div>`; }).join('')}</section>`; }).join('') : '<p class="st-empty">Nothing scheduled yet. Drive roles, scouting, safety and pit shifts show up here.</p>';
    drHost.innerHTML = `<aside class="sd-dr" role="dialog" aria-label="${bx(name)} schedule"><header class="sd-hd"><div><h3>${bx(window.shortName(name))}</h3><div class="sd-tags">${tags}</div></div><button type="button" class="st-x sd-x" data-sd="x" aria-label="Close">\u00d7</button></header><div class="sd-act">${act2}</div><div class="sd-body">${body}</div></aside>`;
    const b = drHost.querySelector('.sd-body'); if (b) { b.scrollTop = keep; if (!keep) { const n = b.querySelector('.now,.next'); if (n) n.scrollIntoView({ block:'nearest' }); } }
  }
  function openDrawer(ref) { closePop(); drRef = ref; renderDrawer(); const x = drHost.querySelector('.sd-x'); if (x) x.focus({ preventScroll:true }); }
  function closeDrawer() { drRef = null; drHost.innerHTML = ''; }
  window.staffDrawerRefresh = () => { if (drRef) renderDrawer(); };
  window.staffOpenPerson = openDrawer;
  document.addEventListener('click', e => { const w = e.target.closest && e.target.closest('[data-who]'); if (!w || justDragged || Date.now() - (window.sdJust || 0) < 80) return; e.preventDefault(); e.stopPropagation(); openDrawer(w.dataset.who); }, true);
  document.addEventListener('pointerdown', e => { if (drRef && !e.target.closest('#sdDrawer,#stHost,#stPop,.st-undo,.st-refuse,[data-who]')) closeDrawer(); }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && drRef && !sheet && !pop) { closeDrawer(); e.stopPropagation(); } }, true);
  drHost.addEventListener('click', async e => {
    const b = e.target.closest('[data-sd]'); if (!b || !drRef) return; const a = b.dataset.sd, id = refId(drRef), name = id ? nm(id) : String(drRef).slice(2);
    if (a === 'x') closeDrawer();
    else if (a === 'msg' && id) openSheet({ type:'msg', ids:[id], title:name, text:'' });
    else if (a === 'link' && id) { fetchPres(true); openSheet({ type:'link', pid:id, q:'' }); }
    else if (a === 'away' && id) act((S.p[id].s === 'away' ? 'Marked ' : 'Marked ') + name + (S.p[id].s === 'away' ? ' here' : ' away'), () => { if (S.p[id].s === 'away') delete S.p[id].s; else S.p[id].s = 'away'; });
    else if (a === 'addp') { addNames(name, 'Drive'); drRef = id ? drRef : 'n:' + name; renderDrawer(); }
    else if (a === 'copy') { mkCtx(); const txt = schedText(name, schedBuild(id, name)); let ok = false; try { await navigator.clipboard.writeText(txt); ok = true; } catch {} if (!ok) { const t = document.createElement('textarea'); t.value = txt; t.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(t); t.select(); try { ok = document.execCommand('copy'); } catch {} t.remove(); } showUndo(ok ? 'Schedule copied. Paste it into a text.' : 'Could not copy. Select the list and copy it by hand.'); undoBar.querySelector('button').hidden = true; }
  });

  // hooks for the Drive grid, stands day label
  window.staffNames = () => { mkCtx(); return Object.keys(S.p).map(id => ({ n:S.p[id].n, id, drive:ctx.DS.has(lc(S.p[id].n)) || (S.p[id].t || []).includes('Drive') })); };
  window.staffAddPerson = (n, tag) => addNames(n, tag);
  window.staffToast = (t, redo) => showUndo(t, !!redo, !redo);
  const curDay2 = () => { const c = view.querySelector('#sdCur2'); if (!c || c.dataset.multi !== '1') return; const hd = view.querySelector('.st-hd'); if (!hd) return; const y = hd.getBoundingClientRect().bottom; let t = ''; view.querySelectorAll('.sd-day').forEach(d => { if (d.getBoundingClientRect().top <= y + 2) t = d.textContent; }); c.textContent = t ? t.replace(/^(\w{3})\w*,/, '$1,') : 'Qual'; };
  view.addEventListener('scroll', () => { if (open() && isBd()) curDay2(); }, { passive:true });
  // gentle reminders for linked scouts (this device only, once per assignment)
  function remind() {
    const m = me(); if (!m || m.fam || !remOn() || !open0()) return;
    const id = myId(); if (!id) return; mkCtx();
    const done0 = J(REMK) || {}, nowT = Date.now(); let ch = false;
    Object.keys(done0).forEach(k => { if (nowT - done0[k] > 864e5) { delete done0[k]; ch = true; } });
    for (let i = ctx.ni; i < QL.length && i <= ctx.ni + 2; i++) {
      const r = QL[i], a = S.st[r.n] || {}, k = SLS.find(x => a[x] === id) || ((S.sf[r.n] || {}).sf === id ? 'sf' : null); if (!k) continue; const key = r.n + k + id;
      if (done0[key]) continue; done0[key] = nowT; ch = true;
      const mins = r.t ? Math.round((r.t - nowT / 1000) / 60) : null, tm = teamAt(r, k);
      try { showToast((k === 'sf' ? "You're on safety" : "You're scouting " + SN[k]) + (tm ? ' (team ' + tm + ')' : '') + ' in Qual ' + r.n + (mins != null && mins > 0 ? ', about ' + mins + ' min' : '') + '.', true); } catch {}
      break;
    }
    if (ch) { try { localStorage.setItem(REMK, JSON.stringify(done0)); } catch {} }
  }
  const open0 = () => !document.hidden;
  setInterval(() => { try { remind(); } catch {} }, 15000);
  setInterval(() => { if (open() && ui.sec !== 'drive' && !document.hidden) fetchPres(); }, 20000);
  window.staffRemind = remind;
  window.staffOpened = () => { fetchPres(true); T.scrolled = false; };
})();
