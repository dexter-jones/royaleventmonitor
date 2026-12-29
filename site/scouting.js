// SCOUTING view: every data source in one place, weighted the way the team wants.
// Sources: TBA (rankings, OPR/DPR/CCWM), Statbotics (EPA, plus EPA at the start of the event = past events),
// The Purple Warehouse (our scouts / other teams' scouts, read by our server) and The Purple Standard (other apps).
// Each source can be switched off and weighted; one combined rating per team drives win chances, the table and the pick list.
(() => {
  const view = document.getElementById('scoutView');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const PKEY = 'frcTracker.pick.v1';
  const readPick = () => { let j = null; try { j = JSON.parse(localStorage.getItem(PKEY)); } catch {} return Object.assign({ ev:'', taken:{}, dnp:{}, order:{}, notes:{} }, j); };
  let pick = readPick();
  const savePick = () => { try { localStorage.setItem(PKEY, JSON.stringify(pick)); } catch {} };
  // the saved list for the event on screen. Nothing is written until somebody changes it, so opening another event does not wipe the team's list.
  const freshPick = () => { pick = readPick(); if (pick.ev !== evKey()) pick = { ev:evKey(), taken:{}, dnp:{}, order:{}, notes:{} }; return pick; };
  syncOn(PKEY, () => { pick = readPick(); if (view && !view.hidden && (S.tool === 'pick' || S.tool === 'brief')) rTools(matchCtx()); }, view);

  // sources and weights (saved on this device)
  const SRC = [
    { id:'tba', name:'The Blue Alliance', what:'Rankings, record, OPR', w:40 },
    { id:'sb', name:'Statbotics', what:'EPA', w:100 },
    { id:'ours', name:'Purple Warehouse', what:'Our scouts', w:80, scout:true },
    { id:'shared', name:'Purple Warehouse', what:'Other teams\u2019 scouts', w:40, scout:true },
    { id:'tps', name:'Purple Standard', what:'Other scouting apps', w:30, scout:true },
    // these two have their own columns (from a config or a file header), so they are kept apart from the sources above
    { id:'qr', name:'QRScout', what:'Our scanned codes', w:60 },
    { id:'other', get name() { return otherName(); }, what:'Imported by our team', w:60 },
    // FieldScout sends per-team event averages (no single entries), so it is a rating source like EPA. Starts at weight 0.
    { id:'fs', name:'FieldScout', what:'Projected EPA', w:0 }
  ];
  const XIDS = ['qr', 'other'];
  const APPOF = { tba:'tba', sb:'sb', ours:'tpw', shared:'shared', tps:'tpw', qr:'qr', other:'other', fs:'fs' };   // which switch in Choose data sources each source follows
  const famUser = () => !!(window.teamMe && window.teamMe() && window.teamMe().fam);
  const appOn = a => a === 'fs' ? !!window.scoutApps && window.scoutApps.on('fs') && !famUser() : !window.scoutApps || (window.scoutApps.on(a) && (a !== 'shared' || window.scoutApps.on('tpw')));
  const otherName = () => window.scoutApps ? window.scoutApps.otherName() : 'Other app';
  const SCOUTS = SRC.filter(s => s.scout).map(s => s.id);
  const WKEY = 'frcTracker.scoutSrc.v1';
  const W = (() => { let x = {}; try { x = JSON.parse(localStorage.getItem(WKEY)) || {}; } catch {}
    SRC.forEach(s => { x[s.id] = Object.assign({ on:true, w:s.w }, x[s.id]); });
    x.past = Object.assign({ auto:true, c:60 }, x.past); return x; })();
  let wT = 0; const saveW = () => { clearTimeout(wT); wT = setTimeout(() => { try { localStorage.setItem(WKEY, JSON.stringify(W)); } catch {} }, 300); };
  const on = id => !!W[id] && W[id].on !== false && (!APPOF[id] || appOn(APPOF[id]));
  const wt = id => on(id) ? Math.max(0, +W[id].w || 0) / 100 : 0;

  const S = { ctx:'', loaded:false, loading:false, loadedAt:0, t:{}, ver:0, rankName:'RP', fields:[], entries:0, skipped:0, cnt:{},
              sort:{ k:'rank', d:1 }, filter:'', pickBy:'pow', pickChosen:false, pickAll:false, briefM:'', st:{}, sig:'', panel:null, openM:null, scale:null, pts:false, c:.6, tpwOn:false,
              x:{}, xm:{}, xst:{}, xraw:'', unitName:'' };
  const evKey = () => (cfg.demo ? cfg.demoEvent : cfg.event) || '';
  const ctxKey = () => [evKey(), cfg.tpw || '', cfg.key, appOn('tpw'), appOn('shared'), appOn('sb'), appOn('tba')].join('|');
  const T = n => S.t[n] || (S.t[n] = { n, ents:[] });
  const nickOf = n => (S.t[n] && S.t[n].nick) || (teamCache[n] && teamCache[n].nick) || '';
  const fmt = (v, d = 1) => v == null || !isFinite(v) ? '--' : Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(d);
  const fin = v => typeof v === 'number' && isFinite(v) ? v : null;

  // loading
  async function jget(url) {
    const r = await fetch(url);
    if (!r.ok) { const e = new Error('HTTP ' + r.status); e.status = r.status; throw e; }
    return r.json();
  }
  const errText = (e, what) => e && e.off ? '' : e instanceof TypeError ? `${what}: blocked or offline` :
    (e.status === 401 || e.status === 403) ? `${what}: bad key or missing permission` : e.status === 404 ? `${what}: not found for this event` :
    e.status >= 500 ? `${what} is having problems on their end right now (server error ${e.status})` : `${what}: ${e.message}`;
  // last good Statbotics answer per event, so an outage on their side doesn't wipe out EPA mid-event
  const SBC = 'frcTracker.sbCache.v1';
  const sbSave = (ev, list) => { try { const c = JSON.parse(localStorage.getItem(SBC) || '{}'); c[ev] = { at:Date.now(), list }; const ks = Object.keys(c).sort((a, b) => c[b].at - c[a].at); ks.slice(3).forEach(k => delete c[k]); localStorage.setItem(SBC, JSON.stringify(c)); } catch {} };
  const sbLoad = ev => { try { return (JSON.parse(localStorage.getItem(SBC) || '{}'))[ev] || null; } catch { return null; } };

  function epaOf(te) {
    const e = te.epa || {}, tp = e.total_points;
    return { mean: fin(tp && tp.mean) ?? fin(tp) ?? fin(e.breakdown && e.breakdown.total_points) ?? fin(e.mean), sd: fin(tp && tp.sd) ?? fin(e.sd) };
  }

  // --- Purple Standard entries -> per-team averages. The field names are whatever your scouting app records,
  //     so everything numeric/boolean under abilities / counters / data / ratings / timers is picked up automatically.
  const parseTeam = v => typeof v === 'number' ? String(v) : typeof v === 'string' ? ((v.match(/\d{1,5}/) || [])[0] || null)
    : (v && typeof v === 'object') ? parseTeam(v.number ?? v.key ?? v.team) : null;
  function entryTeam(e) {
    const m = (e && e.metadata) || {}, c = [m.team, m.teamNumber, m.team_number, m.robot, m.match && m.match.team, e && e.team];
    for (const v of c) { const n = parseTeam(v); if (n) return n; }
    return null;
  }
  const matchLabelOf = e => {
    const m = e && e.metadata && e.metadata.match; if (!m) return '';
    return m.level === 'qm' ? 'Q' + m.number : m.level ? `${m.level.toUpperCase()}${m.set || ''}-${m.number}` : '';
  };
  const entryTime = e => fin(e && e.server && e.server.timestamp) ?? fin(e && e.metadata && e.metadata.timestamp) ?? 0;
  function flat(o, path, out, notes) {
    for (const k of Object.keys(o)) {
      const v = o[k], p = path + '.' + k;
      if (typeof v === 'number' && isFinite(v)) out[p] = { t:'n', v };
      else if (typeof v === 'boolean') out[p] = { t:'b', v:v ? 1 : 0 };
      else if (typeof v === 'string') { if (/note|comment|remark/i.test(p) && v.trim()) notes.push(v.trim()); }
      else if (Array.isArray(v)) { if (v.length && v.every(x => typeof x === 'number' && isFinite(x))) out[p] = { t:'n', v:v.reduce((a, b) => a + b, 0) }; }
      else if (v && typeof v === 'object') flat(v, p, out, notes);
    }
  }
  const SECS = ['abilities', 'counters', 'data', 'ratings', 'timers'];
  const fieldLabel = p => { const [sec, ...rest] = p.split('.'); return rest.join(' ').replace(/[_-]+/g, ' ').trim() + (sec === 'ratings' ? ' (rating)' : sec === 'timers' ? ' (time)' : ''); };


  // scouting entries are kept per team with their source, so switching a source off or re-weighting it needs no reload
  function ingest(list) {
    const known = Object.keys(S.t).length > 0;
    S.entries = 0; S.skipped = 0; S.cnt = {};
    const fields = {};
    for (const e of list) {
      const tn = entryTeam(e), src = e._src || 'tps';
      if (!tn || (known && !S.t[tn])) { S.skipped++; continue; }
      const out = {}, notes = [];
      for (const sec of SECS) if (e[sec] && typeof e[sec] === 'object') flat(e[sec], sec, out, notes);
      const mm = e.metadata && e.metadata.match;
      T(tn).ents.push({ src, m:matchLabelOf(e), mn:(mm && +mm.number) || 0, ts:entryTime(e), out, notes, who:e._who || '', wteam:e._wteam || '' });
      S.entries++; S.cnt[src] = (S.cnt[src] || 0) + 1;
      for (const p of Object.keys(out)) {
        const f = fields[p] = fields[p] || { p, sec:p.split('.')[0], bool:true, srcs:{}, teams:new Set() };
        if (out[p].t !== 'b') f.bool = false; f.srcs[src] = 1; f.teams.add(tn);
      }
    }
    const pri = { counters:0, ratings:1, timers:2, data:3, abilities:4 };
    S.fields = Object.values(fields).map(f => Object.assign(f, { label:fieldLabel(f.p), teams:f.teams.size }))
      .sort((a, b) => pri[a.sec] - pri[b.sec] || b.teams - a.teams || a.p.localeCompare(b.p));
  }
  const fieldsOn = () => S.fields.filter(f => SCOUTS.some(s => f.srcs[s] && on(s)));
  // "Overall": every scoring count and rating, each compared with the rest of the event, averaged. Works for any season's fields.
  const OVERALL = { p:'__overall', label:'Overall scouting score', bool:false, sec:'counters', srcs:{} };
  const overallFields = () => fieldsOn().filter(f => !f.bool && (f.sec === 'counters' || f.sec === 'ratings' || f.sec === 'data'));
  const fieldOf = p => p === '__overall' ? OVERALL : S.fields.find(f => f.p === p);
  const hasTPW = () => !!cfg.tpw || S.tpwOn;
  function metricPath() {
    const fs = fieldsOn(), want = cfg.tpwMetric || '__overall';
    if (want === '__overall' && overallFields().length) return '__overall';
    if (want && fs.some(f => f.p === want)) return want;
    if (overallFields().length) return '__overall';
    const f = fs.find(x => !x.bool) || fs[0];
    return f ? f.p : '';
  }
  // fields most teams use to judge robots: shown first in the Scouting stat list
  const COMMON = /auto|teleop|endgame|climb|total|scor|point|cycle|driver|defen|speed|piece|game ?piece|fuel|coral|algae|note|cone|cube|ball|hang|park|dock|charge/i;
  // average of one scouting field for a team, over the switched-on scouting sources, each entry counted by its source's weight
  function agg(t, p, only) {
    if (p === '__overall') return overallOf(t, only);
    if (!t || !t.ents || !p) return null; let s = 0, n = 0;
    for (const e of t.ents) { if (only ? e.src !== only : !wt(e.src)) continue; const v = e.out[p]; if (!v) continue; const w = only ? 1 : wt(e.src); s += w * v.v; n += w; }
    return n ? s / n : null;
  }
  function overallOf(t, only) {
    if (!t || !t.ents || !S.ostat) return null; let s = 0, n = 0;
    for (const p in S.ostat) { const v = agg(t, p, only); if (v == null) continue; s += (v - S.ostat[p].m) / S.ostat[p].sd; n++; }
    return n ? s / n : null;
  }
  const mval = (t, p) => agg(t, p || metricPath());
  const mfmt = (v, p) => { const q = p || metricPath(), f = fieldOf(q); return v == null ? '--' : q === '__overall' ? (v >= 0 ? '+' : '') + v.toFixed(2) : f && f.bool ? Math.round(v * 100) + '%' : fmt(v, v < 10 ? 1 : 0); };
  const entsOn = t => (t && t.ents ? t.ents.filter(e => wt(e.src)) : []);

  // QRScout and the team's other app: entries kept on this device (and shared with the team)
  const XALL = { k:'__overall', l:'Overall score', bool:false };
  const XNONE = { count:0, fields:[], teams:{}, tc:-1, covered:0 };
  const xOf = id => S.x[id] || XNONE;
  const xName = id => id === 'qr' ? 'QRScout' : otherName();
  const xNum = id => xOf(id).fields.filter(f => !f.bool && !f.timer);   // what the overall score is made of
  const xField = (id, k) => k === '__overall' ? XALL : xOf(id).fields.find(f => f.k === k);
  const xOn = id => on(id) && !!S.xm[id];   // switched on and has something to show
  const xLabel = id => { const f = S.xm[id] && xField(id, S.xm[id]); return f ? xName(id) + ': ' + f.l : xName(id); };
  // average of one field over a team's entries; with "before", only matches earlier than that one
  function xVal(id, t, k = S.xm[id], before = 0) {
    const ents = t && t.x && t.x[id];
    if (!ents || !k) return null;
    let s = 0, n = 0;
    if (k === '__overall') {
      for (const f of xNum(id)) { const st = (S.xst[id] || {})[f.k]; if (!st) continue; const v = xVal(id, t, f.k, before); if (v == null) continue; s += (v - st.m) / st.sd; n++; }
    } else for (const e of ents) { if (before && (!e.mn || e.mn >= before)) continue; const v = e.v['$' + k]; if (v == null) continue; s += v; n++; }
    return n ? s / n : null;
  }
  const xFmt = (id, v, k = S.xm[id]) => { const f = xField(id, k); return v == null ? '--' : k === '__overall' ? (v >= 0 ? '+' : '') + v.toFixed(2) : f && f.bool ? Math.round(v * 100) + '%' : fmt(v, v < 10 ? 1 : 0); };
  const xCount = (id, t) => t && t.x && t.x[id] ? t.x[id].length : 0;
  const xMetric = id => (cfg.xMetric || {})[id];
  function applyExtra() {
    S.xraw = window.scoutApps ? window.scoutApps.raw() : '';
    S.x = {}; S.xm = {}; S.xst = {};
    // teams only these entries know about are made only when nothing else lists the event's teams
    Object.keys(S.t).forEach(n => { delete S.t[n].x; if (S.t[n].xOnly) delete S.t[n]; });
    const known = Object.keys(S.t).length > 0;
    for (const id of XIDS) {
      if (!window.scoutApps || !appOn(id)) continue;
      const q = S.x[id] = window.scoutApps.summary(id, evKey());
      let covered = 0, entries = 0;
      for (const n of Object.keys(q.teams)) {
        if (!S.t[n]) { if (known) continue; T(n).xOnly = true; }
        (S.t[n].x = S.t[n].x || {})[id] = q.teams[n]; covered++; entries += q.teams[n].length;
      }
      q.covered = covered;
      const num = q.count === 1 ? '1 entry' : `${q.count} entries`;
      S.st[id] = !q.count ? { txt:id === 'qr' ? (q.hasCfg ? '0 entries: add some in the QRScout tool' : 'Load your config in Choose data sources, then add entries in the QRScout tool') : '0 entries: import a file in Choose data sources', info:true }
        : q.tc < 0 ? { txt:`${num}: choose the team number column ${id === 'qr' ? 'in the QRScout tool' : 'in Choose data sources'}`, info:true }
        : { txt:`${num}, ${covered} ${covered === 1 ? 'team' : 'teams'} covered${entries < q.count ? ` (${q.count - entries} not matched to a team here)` : ''}${q.hasCfg ? '' : '. Load your config to name the columns'}`, info:entries < q.count || !q.hasCfg };
    }
    const teams = Object.values(S.t);
    for (const id of XIDS) {
      S.xst[id] = {};
      xNum(id).forEach(f => { const st = stat(teams.map(t => xVal(id, t, f.k))); if (st) S.xst[id][f.k] = st; });
      const q = xOf(id), has = k => k === '__overall' ? xNum(id).length > 0 : q.fields.some(f => f.k === k);
      const first = q.fields.find(f => !f.bool) || q.fields[0], want = xMetric(id);
      S.xm[id] = !q.covered ? '' : want && has(want) ? want : has('__overall') ? '__overall' : first ? first.k : '';
    }
  }

  // FieldScout summaries (fieldscout.js keeps them in memory only)
  const fsFields = [['Matches', 'matches', String, 0], ['Projected EPA', 'projectedEPA', v => fmt(v), 1], ['Auto', 'averageAuto', v => fmt(v), 1], ['Teleop', 'averageTeleop', v => fmt(v), 1],
    ['Endgame', 'averageEndgame', v => fmt(v), 1], ['Offense', 'averageOffense', v => fmt(v), 1], ['Defense', 'averageDefense', v => fmt(v), 1], ['Breakdown rate', 'breakdownRate', v => Math.round(v * 100) + '%', -1]];
  function applyFS() {
    Object.values(S.t).forEach(t => { delete t.fs; delete t.fsEPA; });
    S.hasFS = false; delete S.st.fs;
    const F = window.fieldScout; if (!F || !appOn('fs')) return;
    const known = Object.values(S.t).some(t => !t.xOnly);   // only add teams of its own when nothing else lists the event's teams
    F.numbers().forEach(n => {
      if (!S.t[n]) { if (known) return; T(n).xOnly = true; }
      const r = F.summary(n); if (!r) return;
      S.t[n].fs = r; S.t[n].fsEPA = r.projectedEPA; S.hasFS = true;
    });
    S.st.fs = F.status();
  }
  const fsOn = () => S.hasFS && on('fs');

  // Purple Warehouse's own scouting table (CSV) -> the same entry shape as TPS, so ingest() handles both
  // Their columns change every season (config/scouting/<year>/index.ts formatData), so nothing here is tied to one game.
  function csvRows(t) {
    const rows = [], n = t.length; let row = [], cur = '', q = false;
    for (let i = 0; i < n; i++) {
      const c = t[i];
      if (q) {   // their text columns are written with JSON.stringify, so \" and \n escapes show up inside quotes
        if (c === '\\' && i + 1 < n) { const x = t[++i]; cur += x === 'n' ? '\n' : x === 't' ? '\t' : x; }
        else if (c === '"') { if (t[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
      else if (c === '"') q = true;
      else if (c === ',') { row.push(cur); cur = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
      else cur += c;
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return rows.filter(r => r.some(x => x.trim() !== ''));
  }
  const TPW_SKIP = /^(entry|match|team|alliance|color|scouter|timestamp|accuracy)$/i;
  const TPW_CODES = { fsa:'scored', fp:'passed' };   // their short codes for this season's actions
  function tpwEntries(csv) {
    const rows = csvRows(csv || ''); if (rows.length < 2) return [];
    const head = rows[0].map(h => h.trim().toLowerCase()), col = k => head.indexOf(k);
    const iTeam = col('team'), iMatch = col('match'), iTime = col('timestamp'), iWho = col('scouter'), us = String(curTeam());
    if (iTeam < 0) return [];
    const isList = v => /^\[.*\]$/.test(v.trim());
    const codes = {};   // every code seen in each list column, so a match without one counts as 0, not missing
    rows.slice(1).forEach(r => head.forEach((h, i) => { const v = (r[i] || '').trim(); if (isList(v)) v.slice(1, -1).split(/,\s*/).filter(Boolean).forEach(c => (codes[h] = codes[h] || new Set()).add(c)); }));
    return rows.slice(1).map(r => {
      const e = { metadata:{ team:(r[iTeam] || '').trim(), match:{ level:'qm', number:+(r[iMatch] || 0) || 0 }, timestamp:+(r[iTime] || 0) || 0 }, abilities:{}, counters:{}, ratings:{}, timers:{}, data:{} };
      const who = (r[iWho] || '').trim(), wt = /\((\d+)\)\s*$/.exec(who);   // "name (5842)": which team's scout entered it
      e._src = wt && wt[1] === us ? 'ours' : 'shared'; e._who = who.replace(/\s*\(\d+\)\s*$/, ''); e._wteam = wt ? wt[1] : '';
      head.forEach((h, i) => {
        if (TPW_SKIP.test(h)) return;
        const v = (r[i] || '').trim();
        if (/comment|note/.test(h)) { if (v && !/redacted/i.test(v)) e.data.notes = v; return; }
        if (v === 'true' || v === 'false') { e.abilities[h] = v === 'true'; return; }
        if (isList(v) || codes[h]) {
          const list = isList(v) ? v.slice(1, -1).split(/,\s*/).filter(Boolean) : [];
          const base = h.replace(/\s+scoring$/, '');   // "auto fuel scoring" + scored -> "auto fuel scored"
          (codes[h] || []).forEach(c => { e.counters[base + ' ' + (TPW_CODES[c] || c)] = list.filter(x => x === c).length; });
          return;
        }
        const x = parseFloat(v); if (v === '' || !isFinite(x)) return;
        if (/time/.test(h)) e.timers[h] = Math.round(x / 100) / 10;            // stored in milliseconds
        else if (/skill|speed|stability|consistency|rating/.test(h)) e.ratings[h] = x + 1;   // stored 0-4, shown as 1-5 stars in their app
        else e.counters[h] = x;
      });
      return e;
    });
  }
  window.tpwEntries = tpwEntries;   // for testing


  async function load() {
    const ev = evKey();
    if (!ev || !cfg.key) { S.st = { tba:{ txt:'Add an API key and an event in Settings.', bad:true } }; S.loaded = true; render(); return; }
    S.loading = true;
    // a team that never switched Purple Warehouse on or off gets it on if it is already connected
    if (window.scoutApps && window.scoutApps.stored('tpw') === undefined && !cfg.tpw && !LOCALCOPY && window.teamCall) {
      try { window.scoutApps.setPurple(!!(await window.teamCall('/api/tpw/login')).connected); } catch {}
    }
    const tpwApp = appOn('tpw');
    S.ctx = ctxKey(); render();
    const ctx = S.ctx;
    const [rk, op, tm, sb, tp, tw] = await Promise.allSettled([
      tba(`/event/${ev}/rankings`), tba(`/event/${ev}/oprs`), tba(`/event/${ev}/teams/simple`),
      !appOn('sb') ? Promise.reject({ off:true }) : jget(`https://api-statbotics.popcornpenguins.com/v3/team_events?event=${encodeURIComponent(ev)}&limit=1000`),
      tpwApp && cfg.tpw ? jget(`https://api.thepurplestandard.com/v1/entry/list/event/${encodeURIComponent(ev)}?key=${encodeURIComponent(cfg.tpw)}`) : Promise.reject({ off:true }),
      !tpwApp ? Promise.reject(new Error('Not connected')) : LOCALCOPY ? Promise.reject(new Error('Not connected: only on royaleventmonitor.com (this local copy has no server)'))
        : window.teamCall ? window.teamCall('/api/tpw/data?event=' + encodeURIComponent(ev)) : Promise.reject(new Error('Not signed in to a team'))
    ]);
    if (ctx !== ctxKey()) return;   // settings changed while loading
    S.t = {}; S.fields = []; S.entries = 0; S.skipped = 0; S.st = {};
    S.evTeams = tm.status === 'fulfilled' && Array.isArray(tm.value) ? tm.value.map(x => String(x.team_number)) : [];
    const bad = [];
    if (tm.status === 'fulfilled') tm.value.forEach(x => { const t = T(String(x.team_number)); t.nick = x.nickname; t.name = x.name; t.city = [x.city, x.state_prov, x.country].filter(Boolean).join(', '); });
    if (rk.status === 'fulfilled') {
      const d = rk.value || {};
      S.rankName = (d.sort_order_info && d.sort_order_info[0] && d.sort_order_info[0].name) || 'RP';
      S.sortNames = (d.sort_order_info || []).map(x => x.name);
      (d.rankings || []).forEach(r => {
        const t = T(String(r.team_key).replace('frc', '')), rec = r.record || {};
        t.rank = r.rank; t.rec = r.record ? `${rec.wins}-${rec.losses}-${rec.ties}` : '';
        const g = (rec.wins || 0) + (rec.losses || 0) + (rec.ties || 0); t.winPct = g ? ((rec.wins || 0) + .5 * (rec.ties || 0)) / g : null;
        t.rp = fin(r.sort_orders && r.sort_orders[0]); t.played = r.matches_played; t.sorts = r.sort_orders || []; t.dq = r.dq;
      });
    } else bad.push(errText(rk.reason, 'Rankings'));
    if (op.status === 'fulfilled') {
      const d = op.value || {};
      Object.keys(d.oprs || {}).forEach(k => { const t = T(k.replace('frc', '')); t.opr = fin(d.oprs[k]); t.dpr = fin((d.dprs || {})[k]); t.ccwm = fin((d.ccwms || {})[k]); });
    } else bad.push(errText(op.reason, 'OPR'));
    const nT = Object.keys(S.t).length;
    S.st.tba = bad.length ? { txt:bad.join('; '), bad:true } : { txt:`${nT} teams` };
    const useSb = list => { let n = 0; (Array.isArray(list) ? list : []).forEach(te => {
        const k = String(te.team ?? te.team_number ?? '').replace(/\D/g, ''); if (!k || !S.t[k]) return;
        const e = epaOf(te); if (e.mean == null) return;
        const t = S.t[k], ep = te.epa || {};
        t.epa = e.mean; t.epaSd = e.sd; t.sb = te;
        t.epaStart = fin(ep.stats && ep.stats.start) ?? fin(ep.stats && ep.stats.pre_elim) ?? null;
        n++; }); return n; };
    if (sb.status === 'fulfilled') {
      const n = useSb(sb.value); if (n) sbSave(ev, sb.value);
      S.st.sb = n ? { txt:`EPA for ${n} teams` } : { txt:'No EPA yet for this event', bad:true };
    } else {
      const old = sbLoad(ev), n = old ? useSb(old.list) : 0;
      S.st.sb = { txt:errText(sb.reason, 'Statbotics') + (n ? ` (showing EPA saved ${HM.format(new Date(old.at))}${new Date(old.at).toDateString() === new Date().toDateString() ? '' : ' on ' + new Date(old.at).toLocaleDateString()})` : ''), bad:true, warn:!!n };
    }
    // Purple Warehouse (our server signs in with the team's access token) and TPS entries
    let list = [];
    S.tpwOn = tw.status === 'fulfilled';
    if (S.tpwOn) list = list.concat(tpwEntries(tw.value.csv).filter(e => e._src !== 'shared' || appOn('shared')));
    if (tp.status === 'fulfilled') {
      const v = tp.value, l = Array.isArray(v) ? v : (v && ((v.body && v.body.entries && v.body.entries.map(x => x.entry || x)) || v.entries || v.data || v.results)) || [];
      if (Array.isArray(l)) list = list.concat(l.map(x => Object.assign({}, x, { _src:'tps' })));
    }
    ingest(list);
    const twErr = tw.status === 'rejected' ? (tw.reason && tw.reason.message) || 'error' : '';
    const offMsg = /local copy/.test(twErr) ? 'Only on royaleventmonitor.com (this local copy has no server)' : /not connected|not signed in/i.test(twErr) ? 'Not connected (Choose data sources)' : twErr;
    S.st.ours = S.tpwOn ? { txt:`${S.cnt.ours || 0} entries` } : { txt:offMsg, bad:!/^Not connected|^Only on/.test(offMsg), off:true };
    S.st.shared = !S.tpwOn ? { txt:offMsg, bad:!/^Not connected|^Only on/.test(offMsg), off:true }
      : S.cnt.shared ? { txt:`${S.cnt.shared} entries` }
      : S.cnt.ours ? { txt:'0 entries: no other team scouted this event in Purple Warehouse', info:true }
      : { txt:'0 entries: Purple Warehouse only shares other teams\' scouting once your team scouts this event (all of it after 10 entries)', info:true };
    if (S.tpwOn && !S.cnt.ours) S.st.ours = { txt:'0 entries: your team hasn\'t scouted this event in Purple Warehouse', info:true };
    S.st.tps = tp.status === 'fulfilled' ? { txt:`${S.cnt.tps || 0} entries` } : tp.reason && tp.reason.off ? { txt:'No TPS key', off:true } : { txt:errText(tp.reason, 'TPS'), bad:true };
    S.loading = false; S.loaded = true; S.loadedAt = Date.now(); S.ver++;
    compute(); render();
    loadPast(ctx);   // earlier events load in the background, then everything re-rates
  }

  // past events: this season's earlier events for every team at this one
  // TBA: each earlier event's OPR (asked once per event, shared by every team that was there).
  // Purple Warehouse: per-team averages from earlier events (only events our team scouted come back).
  // Finished events never change, so they're kept on this device; team event lists are re-checked twice a day.
  const PSK = 'frcTracker.past.v1';
  let PAST = (() => { try { const x = JSON.parse(localStorage.getItem(PSK)); if (x && x.v === 1) return x; } catch {} return { v:1, te:{}, ev:{}, opr:{}, tpw:{} }; })();
  let pastT = 0; const savePast = () => { clearTimeout(pastT); pastT = setTimeout(() => {
    try { localStorage.setItem(PSK, JSON.stringify(PAST)); }
    catch { // too big: drop the oldest events and try again
      ['opr', 'tpw'].forEach(k => { const ks = Object.keys(PAST[k]).sort((a2, b2) => PAST[k][a2].at - PAST[k][b2].at); ks.slice(0, Math.ceil(ks.length / 2)).forEach(x => delete PAST[k][x]); });
      try { localStorage.setItem(PSK, JSON.stringify(PAST)); } catch {} } }, 800); };
  async function pool(items, n, fn) { let i = 0; const run = async () => { while (i < items.length) { const it = items[i++]; try { await fn(it); } catch {} } }; await Promise.all(Array.from({ length:Math.min(n, items.length) }, run)); }
  function pastKeysOf(n) { const y = String(evKey()).slice(0, 4), r = PAST.te[y + ':' + n]; return r ? r.e : []; }
  async function loadPast(ctx) {
    const ev = evKey(), y = ev.slice(0, 4); if (!/^\d{4}/.test(ev) || !cfg.key) return;
    S.pastSt = { busy:true, done:0, total:0 }; rBarPast();
    let start = PAST.ev[ev];
    if (!start) { try { const e = await tba(`/event/${ev}/simple`); start = PAST.ev[ev] = e.start_date || ''; } catch { start = ''; } }
    const teams = Object.keys(S.t), now = Date.now();
    const needTe = teams.filter(n => { const r = PAST.te[y + ':' + n]; return !r || now - r.at > 12 * 3600e3; });
    const tick = () => { S.pastSt.done++; if (S.pastSt.done % 8 === 0) rBarPast(); };
    S.pastSt.total = needTe.length;
    await pool(needTe, 4, async n => {
      if (ctx !== S.ctx) return;
      const l = await tba(`/team/frc${n}/events/${y}/simple`) || [];
      PAST.te[y + ':' + n] = { at:Date.now(), e:l.filter(e => e.key !== ev && (e.event_type == null || e.event_type <= 6) && (!start || (e.end_date || e.start_date || '') < start)).map(e => e.key) };
      tick();
    });
    if (ctx !== S.ctx) return;
    const keys = Array.from(new Set(teams.flatMap(pastKeysOf)));
    const needO = keys.filter(k => !PAST.opr[k]);
    const needT = S.tpwOn ? keys.filter(k => !PAST.tpw[k] || (PAST.tpw[k].sh !== false) !== appOn('shared') || (PAST.tpw[k].empty && now - PAST.tpw[k].at > 24 * 3600e3)) : [];
    S.pastSt.total += needO.length + needT.length;
    await pool(needO, 4, async k => {
      if (ctx !== S.ctx) return;
      const d = await tba(`/event/${k}/oprs`) || {}, o = {};
      Object.keys(d.oprs || {}).forEach(x => { const v = d.oprs[x]; if (isFinite(v)) o[x.replace('frc', '')] = Math.round(v * 10) / 10; });
      PAST.opr[k] = { at:Date.now(), o };
      tick();
    });
    await pool(needT, 2, async k => {
      if (ctx !== S.ctx) return;
      const d = await window.teamCall('/api/tpw/data?event=' + encodeURIComponent(k));
      const sh = appOn('shared'), ents = tpwEntries(d.csv).filter(e => e._src !== 'shared' || sh), per = {};
      ents.forEach(e => { const n = entryTeam(e); if (!n) return; const out = {}; for (const sec of SECS) if (e[sec]) flat(e[sec], sec, out, []);
        const r = per[n] = per[n] || {}; for (const q in out) { if (out[q].t === 'b' || /^timers\./.test(q)) continue; const a2 = r[q] = r[q] || [0, 0]; a2[0] += out[q].v; a2[1]++; } });
      const t2 = {}, f2 = {};
      Object.keys(per).forEach(n => { t2[n] = {}; for (const q in per[n]) t2[n][q] = Math.round(per[n][q][0] / per[n][q][1] * 100) / 100; });
      const fieldsHere = new Set(Object.values(t2).flatMap(Object.keys));
      fieldsHere.forEach(q => { const st = stat(Object.values(t2).map(x => x[q])); if (st) f2[q] = { m:Math.round(st.m * 100) / 100, sd:Math.round(st.sd * 1000) / 1000 }; });
      PAST.tpw[k] = ents.length ? { at:Date.now(), t:t2, f:f2, sh } : { at:Date.now(), empty:true, sh };
      tick();
    });
    savePast();
    if (ctx !== S.ctx) return;
    S.pastSt = { busy:false, events:keys.length, opr:keys.filter(k => PAST.opr[k] && Object.keys(PAST.opr[k].o).length).length, tpw:keys.filter(k => PAST.tpw[k] && !PAST.tpw[k].empty).length };
    compute(); render();
  }
  // a team's past numbers: average OPR at earlier events, and scouting z-score at earlier events (vs the other teams there)
  function pastOpr(n) { const v = pastKeysOf(n).map(k => PAST.opr[k] && PAST.opr[k].o[n]).filter(x => x != null); return v.length ? v.reduce((a2, b2) => a2 + b2, 0) / v.length : null; }
  function pastScoutZ(n, p) {
    const zs = [];
    pastKeysOf(n).forEach(k => { const e = PAST.tpw[k]; if (!e || e.empty || !e.t[n]) return; const r = e.t[n];
      const z = q => r[q] != null && e.f[q] && e.f[q].sd > 0 ? (r[q] - e.f[q].m) / e.f[q].sd : null;
      if (p && p !== '__overall') { const v = z(p); if (v != null) zs.push(v); return; }
      const all = Object.keys(e.f).filter(q => /^(counters|ratings|data)\./.test(q)).map(z).filter(x => x != null); if (all.length) zs.push(all.reduce((a2, b2) => a2 + b2, 0) / all.length); });
    return zs.length ? zs.reduce((a2, b2) => a2 + b2, 0) / zs.length : null;
  }

  // one combined rating per team
  // Each switched-on source gives a team a score relative to the rest of the event (how many standard deviations above average).
  // Those are blended by weight, then "past events" (Statbotics EPA at the start of this event) is mixed in by the slider,
  // and the result is turned back into points using the event's EPA (or OPR) spread, so alliances can be added up.
  const COMP = { tba:t => t.opr, sb:t => t.epa };
  SCOUTS.forEach(s => { COMP[s] = t => agg(t, S.metric, s); });
  XIDS.forEach(id => { COMP[id] = t => xVal(id, t); });
  COMP.fs = t => t.fsEPA;
  const stat = vals => { const v = vals.filter(x => x != null && isFinite(x)); if (v.length < 2) return null;
    const m = v.reduce((a, b) => a + b, 0) / v.length, sd = Math.sqrt(v.reduce((a, b) => a + (b - m) * (b - m), 0) / v.length); return sd > 1e-9 ? { m, sd } : null; };
  function autoShare() {   // how far into the event we are: 0 matches -> all past events, ~8 matches -> mostly this event
    const pl = Object.values(S.t).map(t => t.played ?? (t.sb && t.sb.record && t.sb.record.qual && t.sb.record.qual.count)).filter(x => x != null).sort((a, b) => a - b);
    const med = pl.length ? pl[Math.floor(pl.length / 2)] : 0;
    return Math.min(.9, med / (med + 3));
  }
  function compute() {
    applyExtra();
    applyFS();
    const teams = Object.values(S.t);
    S.ostat = {};   // event average and spread of every field the Overall score uses (over the scouting sources that are on)
    overallFields().forEach(f => { const st = stat(teams.map(t => agg(t, f.p))); if (st) S.ostat[f.p] = st; });
    S.metric = metricPath();
    const st = {}; Object.keys(COMP).forEach(k => { st[k] = on(k) ? stat(teams.map(COMP[k])) : null; });
    const past = on('sb') ? stat(teams.map(t => t.epaStart)) : null;
    teams.forEach(t => { t.pastOpr = pastOpr(t.n); });
    const pastO = on('tba') ? stat(teams.map(t => t.pastOpr)) : null;
    const scaleSrc = (on('sb') && stat(teams.map(t => t.epa))) ? 'sb' : (on('tba') && stat(teams.map(t => t.opr))) ? 'tba' : (wt('fs') && stat(teams.map(t => t.fsEPA))) ? 'fs' : null;
    const scoutScale = S.metric ? stat(teams.map(t => mval(t, S.metric))) : null;   // no EPA/OPR: speak in the scouting stat's own units
    let xScale = null, xUnit = '';
    if (!scoutScale) for (const id of XIDS) { if (xScale || !xOn(id)) continue; xScale = stat(teams.map(t => xVal(id, t))); if (xScale) xUnit = xLabel(id); }
    S.unitName = scoutScale || (!xScale && S.metric) ? fieldOf(S.metric).label : xUnit;
    S.scale = scaleSrc === 'sb' ? stat(teams.map(t => t.epa)) : scaleSrc === 'tba' ? stat(teams.map(t => t.opr)) : scaleSrc === 'fs' ? stat(teams.map(t => t.fsEPA)) : scoutScale || xScale || { m:0, sd:1 };
    S.pts = !!scaleSrc; S.scaleSrc = scaleSrc;
    S.c = W.past.auto ? autoShare() : W.past.c / 100;
    S.pastOk = teams.some(t => t.zPast != null) || !!past || !!pastO;
    for (const t of teams) {
      const parts = {}; let zc = 0, wc = 0;
      for (const k of Object.keys(COMP)) {
        if (!st[k] || !wt(k)) continue; const v = COMP[k](t); if (v == null) continue;
        const z = (v - st[k].m) / st[k].sd; parts[k] = z; zc += wt(k) * z; wc += wt(k);
      }
      const zCur = wc ? zc / wc : null;
      // past events: Statbotics EPA at the start of this event, TBA OPR at earlier events, our scouting at earlier events
      const pp = {}; let zp = 0, wp = 0;
      if (past && t.epaStart != null && wt('sb')) { pp.sb = (t.epaStart - past.m) / past.sd; zp += wt('sb') * pp.sb; wp += wt('sb'); }
      if (pastO && t.pastOpr != null && wt('tba')) { pp.tba = (t.pastOpr - pastO.m) / pastO.sd; zp += wt('tba') * pp.tba; wp += wt('tba'); }
      const ws = Math.max(wt('ours'), wt('shared')), psz = ws ? pastScoutZ(t.n, S.metric) : null;
      if (psz != null) { pp.scout = psz; zp += ws * psz; wp += ws; }
      const zPast = wp ? zp / wp : null; t.pastParts = pp;
      const z = zCur != null && zPast != null ? S.c * zCur + (1 - S.c) * zPast : zCur ?? zPast;
      t.parts = parts; t.zCur = zCur; t.zPast = zPast; t.pz = z;
      t.pow = z == null ? null : S.scale.m + z * S.scale.sd;
    }
    S.avail = Object.keys(st).filter(k => st[k]);
    S.pastOk = teams.some(t => t.zPast != null);   // sources that actually have numbers for this event
    S.hasPow = teams.some(t => t.pow != null);
    computeAcc();
    S.wver = (S.wver || 0) + 1;
  }

  // how often each source would have called played matches
  // Scouting sources only use scouting from matches BEFORE the one being checked, so it's a fair test.
  // OPR and current EPA already include those matches (hindsight); EPA at the start of the event does not.
  function aggBefore(t, p, src, N) {
    if (p === '__overall') { if (!S.ostat) return null; let s2 = 0, n = 0;
      for (const q in S.ostat) { const v = aggBefore(t, q, src, N); if (v == null) continue; s2 += (v - S.ostat[q].m) / S.ostat[q].sd; n++; } return n ? s2 / n : null; }
    let s2 = 0, n = 0;
    for (const e of t.ents) { if (e.src !== src || !e.mn || e.mn >= N) continue; const v = e.out[p]; if (!v) continue; s2 += v.v; n++; }
    return n ? s2 / n : null;
  }
  function computeAcc() {
    const ms = sortMatches(lastMatches).filter(m => m.comp_level === 'qm' && done(m));
    const val = { tba:t => t.opr, sb:t => t.epa, fs:t => t.fsEPA, past:t => t.zPast, pow:t => t.pow };
    SCOUTS.forEach(sid => { val[sid] = (t, m) => aggBefore(t, S.metric, sid, m.match_number); });
    XIDS.forEach(id => { val[id] = (t, m) => xVal(id, t, S.xm[id], m.match_number); });
    const acc = {};
    for (const k of Object.keys(val)) {
      let ok = 0, n = 0;
      for (const m of ms) {
        const rs = m.alliances.red.score, bs = m.alliances.blue.score, win = m.winning_alliance || (rs > bs ? 'red' : bs > rs ? 'blue' : '');
        if (!win) continue;
        const side = col => { const v = (m.alliances[col].team_keys || []).map(x => { const t = S.t[num(x)]; return t ? val[k](t, m) : null; }).filter(x => x != null && isFinite(x));
          return v.length >= 2 ? v.reduce((a2, b2) => a2 + b2, 0) / v.length : null; };   // needs at least 2 known robots per side
        const r = side('red'), b = side('blue'); if (r == null || b == null || r === b) continue;
        n++; if ((r > b ? 'red' : 'blue') === win) ok++;
      }
      acc[k] = n ? { ok, n } : null;
    }
    S.acc = acc;
  }
  const accTxt = k => { const a = S.acc && S.acc[k]; return a ? `${Math.round(a.ok / a.n * 100)}% right (${a.ok} of ${a.n})` : ''; };
  const ACC_TIP = { fs:'Projected EPA already includes these matches, so this is with hindsight.', tba:'OPR is worked out from these same matches, so this is with hindsight.', sb:'Current EPA already includes these matches, so this is with hindsight.',
    ours:'Uses only our scouting from matches before each one: a fair test.', shared:'Uses only other teams\u2019 scouting from matches before each one: a fair test.', tps:'Uses only entries from matches before each one: a fair test.',
    qr:'Uses only QRScout entries from matches before each one: a fair test.', other:'Uses only imported rows from matches before each one: a fair test.' };

  // math
  const erf = x => { const s = Math.sign(x), a = Math.abs(x), t = 1 / (1 + .3275911 * a);
    return s * (1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - .284496736) * t + .254829592) * t * Math.exp(-a * a)); };
  const Phi = z => .5 * (1 + erf(z / Math.SQRT2));
  function strength(keys) {
    let mean = 0, v2 = 0, miss = 0; const sc = S.scale || { m:0, sd:1 };
    keys.forEach(k => {
      const t = S.t[num(k)], v = t && t.pow;
      if (v == null) { miss++; mean += sc.m; v2 += sc.sd * sc.sd; return; }   // unknown team: count as an average robot, with more doubt
      mean += v; const sd = sc.sd * .55; v2 += sd * sd;
    });
    return { mean, sd:Math.sqrt(v2) || 1, miss };
  }
  const winProb = (a, b) => Phi((a.mean - b.mean) / Math.sqrt(a.sd * a.sd + b.sd * b.sd));
  const heat = p => `hsl(${Math.round(p * 120)}, 70%, 52%)`;
  const pct = p => p == null ? '--' : Math.round(p * 100) + '%';

  function matchCtx() {
    const us = String(curTeam()), ms = sortMatches(lastMatches), mine = ms.filter(m => sideOf(m, us));
    const rest = mine.filter(m => !done(m)), past = mine.filter(done);
    return { us, ms, rest, past, next:rest[0] || null };
  }
  function sidesOf(m, us) {
    const me = sideOf(m, us); if (!me) return null;
    const opp = me.color === 'red' ? 'blue' : 'red';
    return { ourC:me.color, oppC:opp, ours:m.alliances[me.color].team_keys, theirs:m.alliances[opp].team_keys };
  }
  const tn = (k, cls = '') => { const n = num(k); return `<button type="button" class="sc-tn ${cls} ${n === String(curTeam()) ? 'us' : ''}" data-team="${esc(n)}">${esc(n)}</button>`; };

  // source bar
  const srcList = () => SRC.filter(s => (!APPOF[s.id] || appOn(APPOF[s.id])) && (s.id !== 'tps' || cfg.tpw || S.cnt.tps));
  function share(id) {   // this source's slice of the "this event" part of the rating
    const ids = (S.avail || []).filter(k => wt(k));
    const tot = ids.reduce((a, k) => a + wt(k), 0); return tot && wt(id) ? wt(id) / tot : 0;
  }
  function rBar() {
    const el = $('scBar');
    const chips = srcList().map(s => {
      const st = S.st[s.id] || {}, isOn = on(s.id), sh = share(s.id);
      return `<div class="sx ${isOn ? 'on' : 'off'}" data-src="${esc(s.id)}" role="button" tabindex="0" aria-pressed="${isOn}" title="Click to turn ${isOn ? 'off' : 'on'}">
        <div class="sx-top"><span class="sx-dot"></span><b>${esc(s.name)}</b></div>
        <div class="sx-what">${esc(s.what)}</div>
        <div class="sx-st ${st.bad ? (st.warn ? 'warn' : 'bad') : st.info ? 'info' : ''}">${S.loading ? 'Loading...' : esc(st.txt || '--')}</div>
        ${accTxt(s.id) ? `<div class="sx-acc" title="How often this source alone would have picked the winner of played qualification matches. ${esc(ACC_TIP[s.id] || '')}">Called ${accTxt(s.id)}${s.id === 'tba' || s.id === 'sb' || s.id === 'fs' ? '*' : ''}</div>` : ''}
        <label class="sx-w" title="How much this source counts"><input type="range" min="0" max="100" step="5" value="${W[s.id].w}" data-w="${esc(s.id)}" ${isOn ? '' : 'disabled'} aria-label="${esc(s.name + ' ' + s.what)} weight"><span data-wl="${esc(s.id)}">${!isOn ? 'off' : (S.avail || []).includes(s.id) ? Math.round(sh * 100) + '%' : 'no data'}</span></label>
      </div>`;
    }).join('');
    const fs = fieldsOn(), p = S.metric;
    const opt = f => `<option value="${esc(f.p)}" ${f.p === p ? 'selected' : ''}>${esc(f.label)}${f.bool ? ' (yes/no)' : ''}</option>`;
    const com = fs.filter(f => !f.bool && COMMON.test(f.label)), rest = fs.filter(f => !com.includes(f));
    const stat = !appOn('tpw') ? '' : `<div class="sx sx-stat"><div class="sx-top"><b>Scouting stat</b></div><div class="sx-what">What our scouting rates teams by</div>` +
      (fs.length ? `<select data-sel="metric" aria-label="Scouting stat">${overallFields().length ? `<optgroup label="Best overall">${opt(OVERALL)}</optgroup>` : ''}` +
        (com.length ? `<optgroup label="Common">${com.map(opt).join('')}</optgroup>` : '') + (rest.length ? `<optgroup label="Everything else">${rest.map(opt).join('')}</optgroup>` : '') + `</select>` +
        (p === '__overall' ? `<div class="sx-what">Every count and rating, compared with the rest of the event and averaged (${overallFields().length} fields).</div>` : '')
      : `<div class="sx-st info">${LOCALCOPY ? 'Needs Purple Warehouse, which only works on royaleventmonitor.com.' : 'No scouting data yet for this event.'}</div>`) + `</div>`;
    const c = Math.round(S.c * 100);
    const past = `<div class="sx sx-past ${S.pastOk ? '' : 'dim'}">
        <div class="sx-top"><b>Past events vs this event</b><label class="sx-auto"><input type="checkbox" data-auto ${W.past.auto ? 'checked' : ''}> Auto</label></div>
        <div class="sx-pv"><span>Past</span><input type="range" min="0" max="100" step="5" value="${c}" data-past aria-label="Share of the rating from this event"><span>This event</span></div>
        <div class="sx-what" data-pl>${S.pastOk ? `${100 - c}% past events, ${c}% this event${W.past.auto ? ' (auto: grows as teams play more matches)' : ''}` : (() => { const from = [['sb', 'Statbotics (EPA at the start of this event)'], ['tba', 'TBA (OPR at earlier events)'], ['tpw', 'Purple Warehouse (scouting at earlier events)']].filter(x => appOn(x[0])).map(x => x[1]); return from.length ? `Past events come from ${from.join(', ')}. Turn a source on to use them.` : 'No source of past events is turned on.'; })()}</div>
        <div class="sx-st info" data-pst>${pastStatus()}</div>
        ${accTxt('past') ? `<div class="sx-acc" title="How often EPA from before this event would have picked the winner of played matches here.">Past events called ${accTxt('past')}</div>` : ''}
      </div>`;
    const xstat = XIDS.filter(id => S.xm[id]).map(id => {
      const xo = f => `<option value="${esc(f.k)}" ${f.k === S.xm[id] ? 'selected' : ''}>${esc(f.l)}${f.bool ? ' (yes/no)' : ''}</option>`;
      return `<div class="sx sx-stat"><div class="sx-top"><b>${esc(xName(id))} stat</b></div><div class="sx-what">What ${esc(xName(id))} rates teams by</div>` +
        `<select data-sel="x:${esc(id)}" aria-label="${esc(xName(id))} stat">${xNum(id).length ? `<optgroup label="Best overall">${xo(XALL)}</optgroup>` : ''}<optgroup label="Fields">${xOf(id).fields.map(xo).join('')}</optgroup></select>` +
        (S.xm[id] === '__overall' ? `<div class="sx-what">Every number field except timers, compared with the rest of the event and averaged (${xNum(id).length} fields).</div>` : '') + `</div>`;
    }).join('');
    el.innerHTML = chips + stat + xstat + past;
    const hint = $('saHint');
    if (hint) hint.textContent = ['tpw', 'qr', 'fs', 'other'].some(appOn) ? '' : 'No scouting app is turned on. Open Choose data sources to pick the ones your team uses.';
  }
  function pastStatus() {
    const P = S.pastSt; if (!P) return '';
    if (P.busy) return `Loading earlier events... ${P.done}${P.total ? ' of ' + P.total : ''}`;
    const bits = []; if (on('sb')) bits.push('Statbotics'); if (on('tba') && P.opr) bits.push(`TBA (${P.opr} event${P.opr === 1 ? '' : 's'})`);
    if ((on('ours') || on('shared')) && P.tpw) bits.push(`Purple Warehouse (${P.tpw} event${P.tpw === 1 ? '' : 's'})`);
    return bits.length ? 'From ' + bits.join(', ') : '';
  }
  function rBarPast() { const el = view.querySelector('[data-pst]'); if (el) el.textContent = pastStatus(); }
  function paintShares() {   // while a slider is dragged: update the numbers only, so the slider isn't rebuilt under the finger
    srcList().forEach(s => { const l = view.querySelector(`[data-wl="${s.id}"]`); if (l) l.textContent = !on(s.id) ? 'off' : (S.avail || []).includes(s.id) ? Math.round(share(s.id) * 100) + '%' : 'no data'; });
    const pl = view.querySelector('[data-pl]'), c = Math.round(S.c * 100);
    if (pl && S.pastOk) pl.textContent = `${100 - c}% past events, ${c}% this event${W.past.auto ? ' (auto: grows as teams play more matches)' : ''}`;
  }

  // our matches (next match + everything left)
  function aggField(keys, f) {
    const vals = keys.map(k => mval(S.t[num(k)], f.p)), have = vals.filter(v => v != null);
    const v = !have.length ? null : f.sec === 'ratings' || f.bool ? have.reduce((a, b) => a + b, 0) / have.length : have.reduce((a, b) => a + b, 0);
    return { v, miss:vals.length - have.length };
  }
  const unit = () => S.pts ? 'pts' : S.unitName || 'rating';
  const ptsLbl = () => S.pts ? 'projected points' : S.unitName ? 'projected ' + S.unitName : 'rating';
  function teamLine(k, us) {
    const n = num(k), t = S.t[n] || {}, bits = [];
    if (on('tba') && t.rank != null) bits.push(`#${t.rank}`);
    if (S.hasPow && t.pow != null) bits.push(`<b>${fmt(t.pow)}</b> ${S.pts ? 'pts' : 'rating'}`);
    if (on('sb') && t.epa != null) bits.push(`EPA ${fmt(t.epa)}`);
    if (on('fs') && t.fsEPA != null) bits.push(`FS EPA ${fmt(t.fsEPA)}`);
    if (on('tba') && t.opr != null) bits.push(`OPR ${fmt(t.opr)}`);
    const p = S.metric; if (p && entsOn(t).length) bits.push(`${esc(p === '__overall' ? 'Scouting' : fieldOf(p).label)} ${mfmt(mval(t, p), p)}`);
    XIDS.forEach(id => { if (xOn(id) && xCount(id, t)) bits.push(`${esc(xLabel(id))} ${xFmt(id, xVal(id, t))}`); });
    return `<div class="sc-trow ${n === us ? 'us' : ''}">${tn(k)}<span class="sc-nick">${esc(nickOf(n))}</span><span class="sc-bits">${bits.map(b => `<span class="sc-chip">${b}</span>`).join('')}</span></div>`;
  }
  // one detailed view of a match: projected points, win chance, every team, alliance vs alliance scouting
  function matchDetail(m, sd, A, B, p, us, names = ['Our alliance', 'Opponents']) {
    const cv = k => `var(--${k})`;
    let cmp = '';
    const fs = fieldsOn().filter(f => !f.bool).slice(0, 6);
    if (fs.length) {
      cmp = `<div class="sc-cmpw">` + fs.map(f => {
        const a = aggField(sd.ours, f), b = aggField(sd.theirs, f), av = a.v || 0, bv = b.v || 0, tot = Math.abs(av) + Math.abs(bv) || 1, star = x => x.miss ? '*' : '';
        return `<div class="sc-cf"><div class="sc-cl">${esc(f.label)}</div><div class="sc-cmp"><span style="color:${cv(sd.ourC)}">${mfmt(a.v, f.p)}${star(a)}</span>` +
          `<div class="sc-cbar"><span style="width:${(Math.abs(av) / tot * 100).toFixed(1)}%;background:${cv(sd.ourC)}"></span><span style="width:${(Math.abs(bv) / tot * 100).toFixed(1)}%;background:${cv(sd.oppC)}"></span></div>` +
          `<span style="color:${cv(sd.oppC)}">${mfmt(b.v, f.p)}${star(b)}</span></div></div>`;
      }).join('') + `</div><div class="sc-legend">Scouting totals per alliance (ratings are averaged). * = a team has no scouting from the sources that are on.</div>`;
    } else if (appOn('tpw')) cmp = `<div class="sc-legend">${LOCALCOPY ? 'Scouting comparisons need Purple Warehouse, which only works on royaleventmonitor.com.' : hasTPW() ? 'No scouting entries from the sources that are on yet.' : 'Connect Purple Warehouse in Choose data sources to compare scouting stats here.'}</div>`;
    return `<div class="sc-vs">
        <div class="sc-sidebox" style="--c:${cv(sd.ourC)}"><div class="sc-t">${names[0]} (${sd.ourC})</div><div class="sc-pts">${S.hasPow ? fmt(A.mean, 0) : '--'}<small>${esc(ptsLbl())}</small></div>${sd.ours.map(k => teamLine(k, us)).join('')}</div>
        <div class="sc-prob"><span class="sc-mute sc-small">Win chance</span><b style="color:${p == null ? 'inherit' : `color-mix(in srgb, ${heat(p)} 62%, var(--text))`}">${pct(p)}</b>
          <div class="sc-pbar"><span style="width:${p == null ? 50 : p * 100}%;background:${cv(sd.ourC)}"></span><span style="width:${p == null ? 50 : (1 - p) * 100}%;background:${cv(sd.oppC)}"></span></div>
          <span class="sc-mute sc-small">${p == null ? 'no ratings yet' : (A.miss || B.miss) ? `${A.miss + B.miss} team${A.miss + B.miss > 1 ? 's' : ''} unrated` : 'estimate'}</span></div>
        <div class="sc-sidebox" style="--c:${cv(sd.oppC)}"><div class="sc-t">${names[1]} (${sd.oppC})</div><div class="sc-pts">${S.hasPow ? fmt(B.mean, 0) : '--'}<small>${esc(ptsLbl())}</small></div>${sd.theirs.map(k => teamLine(k, us)).join('')}</div>
      </div>${cmp}`;
  }
  function rOurs(c) {
    const el = $('scOurs');
    const rec = c.past.reduce((a, m) => { const sd = sidesOf(m, c.us); if (!sd) return a; const us = m.alliances[sd.ourC].score, th = m.alliances[sd.oppC].score;
      if (m.winning_alliance === sd.ourC || (!m.winning_alliance && us > th)) a.w++; else if (m.winning_alliance || us < th) a.l++; else a.t++; return a; }, { w:0, l:0, t:0 });
    let exp = 0, nP = 0;
    const probs = c.rest.map(m => { const sd = sidesOf(m, c.us), A = strength(sd.ours), B = strength(sd.theirs), p = S.hasPow ? winProb(A, B) : null; if (p != null) { exp += p; nP++; } return { m, sd, A, B, p }; });
    const head = `<div class="sc-head"><h2>Our matches</h2><div class="sc-sum">
        <span><small>Record</small><b>${rec.w}-${rec.l}-${rec.t}</b></span>
        <span><small>Left</small><b>${c.rest.length}</b></span>
        <span><small>Expected wins left</small><b>${nP ? exp.toFixed(1) : '--'}</b></span>
        ${S.acc && S.acc.pow ? `<span title="How often the combined rating picks the winner of played qualification matches (with hindsight)"><small>Rating called</small><b>${Math.round(S.acc.pow.ok / S.acc.pow.n * 100)}%</b></span>` : ''}
        <span><small>Projected finish</small><b>${nP ? `${Math.round(rec.w + exp)}-${Math.round(rec.l + (nP - exp))}-${rec.t}` : '--'}</b></span></div></div>`;
    if (!c.next) { el.innerHTML = head + `<div class="sc-empty">No upcoming match for team ${esc(c.us)}. This fills in once the schedule is posted.</div>`; return; }
    // which match is opened up: the next one, until someone picks another (picking the open one closes it)
    if (S.openM !== '' && !c.rest.some(m => m.key === S.openM)) S.openM = c.next.key;
    const openIdx = probs.findIndex(x => x.m.key === S.openM), lim = S.allM ? probs.length : Math.max(8, openIdx + 3);
    const rows = probs.slice(0, lim).map(({ m, sd, A, B, p }, i) => {
      const open = S.openM === m.key, t = when(m);
      return `<div class="sc-mr ${open ? 'open' : ''} ${i === 0 ? 'next' : ''}" style="--oc:var(--${sd.ourC})">
        <div class="sc-mrow" data-openm="${esc(m.key)}" role="button" tabindex="0" aria-expanded="${open}">
          <span class="m"><b>${esc(label(m))}</b><small>${t ? esc(HM.format(new Date(t * 1000))) : 'time TBA'}${i === 0 ? ' &middot; next' : ''}</small></span>
          <span class="w"><span class="sc-mute">with</span> ${sd.ours.filter(k => num(k) !== c.us).map(k => tn(k)).join('')}<span class="sc-mute">vs</span> ${sd.theirs.map(k => tn(k, 'opp')).join('')}</span>
          <span class="sc-sc">${S.hasPow ? `${fmt(A.mean, 0)}<i>-</i>${fmt(B.mean, 0)}` : ''}</span>
          <span class="sc-win" style="--g:${p == null ? 'var(--line)' : heat(p)}">${pct(p)}</span>
          <span class="sc-chev" aria-hidden="true">${open ? '\u25B4' : '\u25BE'}</span>
        </div>
        ${open ? `<div class="sc-mx"><div class="sc-nh"><b>${esc(label(m))}</b><span class="sc-mute">${esc(fmtTime(t))}</span></div>${matchDetail(m, sd, A, B, p, c.us)}</div>` : ''}
      </div>`;
    }).join('');
    const more = probs.length > lim ? `<button type="button" class="sc-more" data-act="allm">Show all ${probs.length} matches (${probs.length - lim} more)</button>` : S.allM && probs.length > 8 ? `<button type="button" class="sc-more" data-act="allm">Show fewer</button>` : '';
    el.innerHTML = head + `<div class="sc-ml">${rows}</div>${more}<div class="sc-legend helptx">Click a match to open it. Click a team number for everything we know about that team.</div>`;
  }

  // team table
  const COLS = [
    ['rank', '#', t => t.rank, 1, 'tba'],
    ['team', 'Team', t => +t.n, 1],
    ['rec', 'W-L-T', t => t.winPct, -1, 'tba'],
    ['rp', null, t => t.rp, -1, 'tba'],
    ['pow', 'Rating', t => t.pow, -1, 'pow'],
    ['epa', 'EPA', t => t.epa, -1, 'sb'],
    ['fs', 'FS EPA', t => t.fsEPA, -1, 'fs'],
    ['opr', 'OPR', t => t.opr, -1, 'tba'],
    ['dpr', 'DPR', t => t.dpr, 1, 'tba'],
    ['tpw', null, t => mval(t), -1, 'scout'],
    ['ent', 'Scouted', t => entsOn(t).length, -1, 'scout']
  ].concat(...XIDS.map(id => [
    ['x-' + id, null, t => xVal(id, t), -1, 'x:' + id],
    ['n-' + id, null, t => xCount(id, t), -1, 'x:' + id]
  ]));
  const colOn = c => !c[4] || (c[4] === 'pow' ? S.hasPow : c[4] === 'scout' ? SCOUTS.some(on) && fieldsOn().length : c[4].startsWith('x:') ? xOn(c[4].slice(2)) : c[4] === 'fs' ? fsOn() : on(c[4]));
  function rTable(c) {
    const el = $('scTableCard'), prev = el.querySelector('.sc-scroll'), keep = prev ? prev.scrollTop : 0;
    const p = S.metric, pf = p ? fieldOf(p) : null;
    const sd = c.next ? sidesOf(c.next, c.us) : null;
    const ally = {}; if (sd) { sd.ours.forEach(k => ally[num(k)] = sd.ourC); sd.theirs.forEach(k => ally[num(k)] = sd.oppC); }
    const cols = COLS.filter(colOn);
    let col = cols.find(x => x[0] === S.sort.k); if (!col) { col = cols.find(x => x[0] === 'pow') || cols[0]; S.sort = { k:col[0], d:col[3] }; }
    let rows = Object.values(S.t).filter(t => t.rank != null || t.opr != null || t.epa != null || t.ents.length || t.x || t.fs);
    const q = S.filter.trim().toLowerCase();
    if (q) rows = rows.filter(t => t.n.includes(q) || nickOf(t.n).toLowerCase().includes(q));
    rows.sort((a, b) => { const x = col[2](a), y = col[2](b); if (x == null && y == null) return +a.n - +b.n; if (x == null) return 1; if (y == null) return -1; return (x - y) * S.sort.d || (+a.n - +b.n); });
    const powMax = Math.max(...rows.map(t => t.pow ?? -Infinity)), powMin = Math.min(...rows.map(t => t.pow ?? Infinity));
    const th = cc => { const k = cc[0], name = k === 'rp' ? S.rankName : k === 'tpw' ? (pf ? pf.label : 'Scouting') : k.startsWith('x-') ? xLabel(k.slice(2)) : k.startsWith('n-') ? xName(k.slice(2)) + ' entries' : cc[1];
      return `<th class="${k === 'team' ? 'l' : ''} ${S.sort.k === k ? 'on' : ''}" data-sort="${k}">${esc(name)}${S.sort.k === k ? (S.sort.d > 0 ? ' \u25b2' : ' \u25bc') : ''}</th>`; };
    const cell = (cc, t) => { if (cc[0].startsWith('x-')) return `<td>${xFmt(cc[0].slice(2), xVal(cc[0].slice(2), t))}</td>`;
      if (cc[0].startsWith('n-')) return `<td>${xCount(cc[0].slice(2), t)}</td>`;
      switch (cc[0]) {
      case 'rank': return `<td>${t.rank ?? '--'}</td>`;
      case 'team': return `<td class="l tnm"><span class="nmw"><b>${esc(t.n)}</b> <span class="sc-mute">${esc(nickOf(t.n))}</span></span></td>`;
      case 'rec': return `<td>${esc(t.rec || '--')}</td>`;
      case 'rp': return `<td>${fmt(t.rp, 2)}</td>`;
      case 'pow': { const f = t.pow == null || !isFinite(powMax) || powMax === powMin ? 0 : (t.pow - powMin) / (powMax - powMin);
        return `<td class="pw"><span class="sc-pw" style="--f:${(f * 100).toFixed(0)}%">${fmt(t.pow)}</span></td>`; }
      case 'epa': return `<td>${fmt(t.epa)}</td>`;
      case 'fs': return `<td>${fmt(t.fsEPA)}</td>`;
      case 'opr': return `<td>${fmt(t.opr)}</td>`;
      case 'dpr': return `<td>${fmt(t.dpr)}</td>`;
      case 'tpw': return `<td>${p ? mfmt(mval(t, p), p) : '--'}</td>`;
      case 'ent': return `<td>${entsOn(t).length}</td>`;
    } };
    const body = rows.map(t => `<tr class="${[t.n === c.us ? 'us' : '', ally[t.n] ? 'ally-' + ally[t.n] : '', S.panel === t.n ? 'sel' : ''].join(' ')}" data-team="${esc(t.n)}" tabindex="0">${cols.map(cc => cell(cc, t)).join('')}</tr>`).join('');
    el.innerHTML = `<div class="sc-head"><h2>Team table</h2>
        <input id="scFilter" placeholder="Filter team # or name" value="${esc(S.filter)}" autocomplete="off"><button data-act="find">Find us</button></div>
      <div class="sc-scroll"><table id="scTable" class="sc-tbl"><thead><tr>${cols.map(th).join('')}</tr></thead><tbody>${body || `<tr><td colspan="${cols.length}" class="sc-empty l">No team data yet.</td></tr>`}</tbody></table></div>
      <div class="sc-legend helptx">Click a team for everything we know about it. Click a heading to sort. <span class="sc-sw" style="background:var(--text)"></span>us${sd ? `<span class="sc-sw" style="background:var(--${sd.ourC})"></span>partners<span class="sc-sw" style="background:var(--${sd.oppC})"></span>opponents` : ''} (next match).${on('tba') ? ' DPR: lower is better defense.' : ''}</div>`;
    const sc = el.querySelector('.sc-scroll'); if (sc) sc.scrollTop = keep;
  }

  function rLead(c) {
    const el = $('scLead'), p = S.metric, pf = p ? fieldOf(p) : null;
    const all = Object.values(S.t);
    const top = (fn, asc) => all.map(t => [t, fn(t)]).filter(x => x[1] != null).sort((a, b) => asc ? a[1] - b[1] : b[1] - a[1]).slice(0, 5);
    const list = (title, arr, f) => `<div><h3>${esc(title)}</h3><ol>${arr.length ? arr.map(([t, v]) => `<li class="${t.n === c.us ? 'us' : ''}" data-team="${esc(t.n)}"><span><b>${esc(t.n)}</b> <span class="sc-mute sc-small">${esc(nickOf(t.n).slice(0, 14))}</span></span><span>${f(v)}</span></li>`).join('') : '<li class="sc-mute">--</li>'}</ol></div>`;
    const L = [];
    if (S.hasPow) L.push(list('Top combined rating', top(t => t.pow), v => fmt(v)));
    if (on('sb')) L.push(list('Top EPA', top(t => t.epa), v => fmt(v)));
    if (fsOn()) L.push(list('Top FieldScout EPA', top(t => t.fsEPA), v => fmt(v)));
    if (on('tba')) L.push(list('Top OPR', top(t => t.opr), v => fmt(v)), list('Best defense (DPR)', top(t => t.dpr, true), v => fmt(v)));
    if (pf) L.push(list('Top ' + pf.label, top(t => mval(t, p)), v => mfmt(v, p)));
    XIDS.forEach(id => { if (xOn(id)) L.push(list('Top ' + xLabel(id), top(t => xVal(id, t)), v => xFmt(id, v))); });
    el.innerHTML = `<div class="sc-head"><h2>Leaders</h2></div><div class="sc-lb">${L.join('') || '<div class="sc-empty">Turn on a source to see leaders.</div>'}</div>`;
  }

  const PICKS = [['pow', 'Combined rating', 'pow'], ['epa', 'EPA', 'sb'], ['fsEPA', 'FieldScout EPA', 'fs'], ['opr', 'OPR', 'tba'], ['ccwm', 'CCWM', 'tba'], ['tpw', 'Scouting stat', 'scout'], ['x-qr', 'QRScout stat', 'x:qr'], ['x-other', 'Other app stat', 'x:other'], ['rank', 'Current rank', 'tba'], ['mine', 'Our order', 'mine']];
  const pickOn = x => x[2] === 'mine' ? true : x[2] === 'pow' ? S.hasPow : x[2] === 'scout' ? !!S.metric : x[2].startsWith('x:') ? xOn(x[2].slice(2)) : x[2] === 'fs' ? fsOn() : on(x[2]);
  function pickVal(t, by = S.pickBy) { return by === 'tpw' ? mval(t) : by.startsWith('x-') ? xVal(by.slice(2), t) : by === 'rank' ? (t.rank == null ? null : -t.rank) : t[by]; }
  // every team but us, best first. "Our order" is the team's own numbering; teams not numbered yet follow by rating.
  function ranking(us, by = S.pickBy) {
    const all = teamList().filter(t => t.n !== us);
    if (by !== 'mine') return all.filter(t => pickVal(t, by) != null).sort((a, b) => pickVal(b, by) - pickVal(a, by));
    const at = t => pick.order[t.n] || 1e9, pw = t => t.pow == null ? -1e12 : t.pow;
    return all.sort((a, b) => at(a) - at(b) || pw(b) - pw(a) || +a.n - +b.n);
  }
  const stillOpen = t => !pick.taken[t.n] && !pick.dnp[t.n];
  const pickShow = t => S.pickBy === 'mine' ? (t.pow == null ? '--' : fmt(t.pow)) : S.pickBy === 'rank' ? '#' + t.rank : S.pickBy === 'tpw' ? mfmt(mval(t), S.metric) : S.pickBy.startsWith('x-') ? xFmt(S.pickBy.slice(2), pickVal(t)) : fmt(t[S.pickBy]);
  const pitSections = n => window.pitScout && window.pitScout.sections ? window.pitScout.sections(n, evKey()) : [];
  // one short line from the pit answers: the first robot answer and the first climb answer
  const pitLine = n => pitSections(n).filter(s => s.name === 'Robot' || s.name === 'Climb').map(s => `${esc(s.items[0][0])}: <b>${esc(s.items[0][1])}</b>`).join(' &middot; ');
  function setOrder(list) { pick.order = {}; list.forEach((t, i) => { pick.order[t.n] = i + 1; }); }
  function pickAct(a, n) {
    if (window.pageLocked && window.pageLocked('data')) return;
    freshPick();
    const us = String(curTeam());
    if (a === 'taken') pick.taken[n] = 1; else if (a === 'dnp') pick.dnp[n] = 1; else if (a === 'untaken') delete pick.taken[n]; else if (a === 'undnp') delete pick.dnp[n];
    else if (a === 'up' || a === 'down') {   // swap with the neighbor that is still on the list
      const all = ranking(us, 'mine'), vis = all.filter(stillOpen), i = vis.findIndex(t => t.n === n), other = vis[i + (a === 'up' ? -1 : 1)];
      if (i < 0 || !other) return;
      const at = all.indexOf(vis[i]), to = all.indexOf(other); all[to] = vis[i]; all[at] = other; setOrder(all);
    } else if (a === 'seed') {
      if (Object.keys(pick.order).length && !confirm('Replace our pick order with this ranking for the whole team?')) return;
      const all = ranking(us), listed = new Set(all.map(t => t.n));
      setOrder(all.concat(teamList().filter(t => t.n !== us && !listed.has(t.n)))); S.pickBy = 'mine'; S.pickChosen = true;
    } else if (a === 'clear') {
      if (!confirm('Clear our pick order for the whole team? Notes and Taken or DNP marks stay.')) return;
      pick.order = {};
    } else return;
    savePick(); rTools(matchCtx());
  }
  function rPick(c) {
    const el = $('scPick'), typing = document.activeElement;
    if (typing && typing.classList.contains('sc-pnote') && el.contains(typing)) return;   // don't redraw under somebody typing a note
    freshPick();
    const opts = PICKS.filter(pickOn);
    if (!S.pickChosen) S.pickBy = Object.keys(pick.order).length ? 'mine' : 'pow';
    if (!opts.some(x => x[0] === S.pickBy)) S.pickBy = opts[0][0];
    const mine = S.pickBy === 'mine', ro = !!(window.pageLocked && window.pageLocked('data'));
    const all = ranking(c.us).filter(stillOpen), cand = mine || S.pickAll ? all : all.slice(0, 12);
    const chips = (obj, kind) => Object.keys(obj).filter(k => obj[k]).map(n => `<button data-pick="un${kind}" data-t="${esc(n)}" title="Put back on the list">${esc(n)} &times;</button>`).join(' ');
    const tk = chips(pick.taken, 'taken'), dn = chips(pick.dnp, 'dnp');
    const row = (t, i) => { const note = pick.notes[t.n] || '', pit = pitLine(t.n);
      return `<div class="sc-pk"><span class="i">${i + 1}</span>${tn(t.n)}<span class="pnm">${esc(nickOf(t.n))}</span><span class="v">${pickShow(t)}</span><button data-pick="taken" data-t="${esc(t.n)}" title="Already picked by another alliance">Taken</button><button data-pick="dnp" data-t="${esc(t.n)}" title="Do not pick">DNP</button>` +
        (pit ? `<div class="sc-ppit">${pit}</div>` : '') + `<div class="sc-pline">` +
        (mine && !ro ? `<button type="button" data-pick="up" data-t="${esc(t.n)}" aria-label="Move ${esc(t.n)} up" ${i ? '' : 'disabled'}>\u25B2</button><button type="button" data-pick="down" data-t="${esc(t.n)}" aria-label="Move ${esc(t.n)} down" ${i < cand.length - 1 ? '' : 'disabled'}>\u25BC</button>` : '') +
        `<input class="sc-pnote" data-qed data-pnote="${esc(t.n)}" maxlength="160" value="${esc(note)}" placeholder="Note on ${esc(t.n)}" aria-label="Pick note for team ${esc(t.n)}" autocomplete="off" ${ro ? 'readonly' : ''}></div></div>`; };
    el.innerHTML = `<div class="sc-head"><h2>Pick list</h2><label class="sc-mute sc-small">Rank by <select data-sel="pickBy">${opts.map(([k, n]) => `<option value="${k}" ${k === S.pickBy ? 'selected' : ''}>${k === 'x-other' ? esc(otherName() + ' stat') : n}</option>`).join('')}</select></label>
        ${!ro && !mine && all.length ? '<button type="button" data-pick="seed" title="Copy this ranking, then move teams up and down yourself">Use as our order</button>' : ''}
        ${!ro && mine && Object.keys(pick.order).length ? '<button type="button" data-pick="clear">Clear our order</button>' : ''}
        <button type="button" data-act="printpick">Print</button></div>` +
      (cand.length ? cand.map(row).join('') : '<div class="sc-empty">No teams to list yet. Set the event in Settings and turn on a data source.</div>') +
      (!mine && all.length > 12 ? `<button type="button" class="sc-more" data-act="allpick">${S.pickAll ? 'Show the top 12 only' : `Show all ${all.length} teams`}</button>` : '') +
      (tk ? `<div class="sc-legend">Taken: <span class="sc-chips">${tk}</span></div>` : '') + (dn ? `<div class="sc-legend">Do not pick: <span class="sc-chips">${dn}</span></div>` : '') +
      `<div class="sc-legend">${mine ? 'The number on the right is the combined rating. Use the arrows to set our order. ' : ''}Mark teams as taken during alliance selection and the list updates. Order, notes and marks are shared with your team when you are signed in.</div>`;
  }

  // printing: only the sheet is printed
  function printSheet(html) {
    let el = $('printSheet');
    if (!el) { el = document.createElement('div'); el.id = 'printSheet'; document.body.appendChild(el); }
    el.innerHTML = html;
    document.body.classList.add('printing');
    addEventListener('afterprint', () => { document.body.classList.remove('printing'); el.innerHTML = ''; }, { once:true });
    window.print();
  }
  function printPick() {
    freshPick();
    const us = String(curTeam()), list = ranking(us).filter(stillOpen);
    const out = obj => Object.keys(obj).filter(k => obj[k]).join(', ');
    printSheet(`<h1>Pick list &middot; Team ${esc(us)} &middot; ${esc(evKey())}</h1>
      <table><thead><tr><th>#</th><th>Team</th><th>Rating</th><th>Pit scouting</th><th>Note</th></tr></thead><tbody>${list.map((t, i) =>
        `<tr><td>${i + 1}</td><td><b>${esc(t.n)}</b> ${esc(nickOf(t.n))}</td><td>${t.pow == null ? '--' : fmt(t.pow)}</td><td>${pitLine(t.n)}</td><td>${esc(pick.notes[t.n] || '')}</td></tr>`).join('')}</tbody></table>
      ${out(pick.taken) ? `<p><b>Taken:</b> ${esc(out(pick.taken))}</p>` : ''}${out(pick.dnp) ? `<p><b>Do not pick:</b> ${esc(out(pick.dnp))}</p>` : ''}`);
  }

  // match briefing: our partners and opponents for one match, on one page
  const drivePlan = key => { try { return String(((JSON.parse(localStorage.getItem('frcTracker.drive.v1')) || {}).plan || {})[key] || '').trim(); } catch { return ''; } };
  function briefTeam(n, role) {
    const t = S.t[n] || { n, ents:[] }, kv = [];
    const add = (k, v) => { if (v != null && v !== '' && v !== '--') kv.push(`<span>${esc(k)}</span><b>${v}</b>`); };
    if (on('tba')) { add('Rank', t.rank == null ? null : '#' + t.rank); add('Record', t.rec ? esc(t.rec) : null); }
    if (S.hasPow) add('Combined rating', fmt(t.pow));
    if (on('sb')) add('EPA', fmt(t.epa));
    if (on('fs') && t.fs) { add('FieldScout EPA', fmt(t.fsEPA)); add('Breakdown rate', Math.round(t.fs.breakdownRate * 100) + '%'); }
    if (on('tba')) add('OPR', fmt(t.opr));
    fieldsOn().filter(f => f.sec !== 'timers').slice(0, 5).forEach(f => add(f.label, mfmt(agg(t, f.p), f.p)));
    XIDS.forEach(id => { if (xOn(id)) add(xLabel(id), xFmt(id, xVal(id, t))); });
    const pit = pitSections(n);
    const notes = entsOn(t).filter(e => e.notes.length).sort((a, b) => b.ts - a.ts).slice(0, 3);
    return `<section class="sc-bt"><div class="sc-bth">${tn(n)}<b>${esc(nickOf(n))}</b><span>${role}</span></div>
      ${kv.length ? `<div class="sp-kv">${kv.join('')}</div>` : '<div class="sc-empty">No numbers for this team yet.</div>'}
      ${pit.length ? `<h4>Pit scouting</h4><dl>${pit.map(s => s.items.map(p => `<div><dt>${esc(p[0])}</dt><dd>${window.pitScout.answerHTML(p[1])}</dd></div>`).join('')).join('')}</dl>` : role === 'Us' ? '' : '<div class="sc-empty">Not pit scouted yet.</div>'}
      ${notes.length ? `<h4>Latest notes</h4>${notes.map(e => `<p>${esc(e.notes.join(' / '))} <i>${esc(e.m)}</i></p>`).join('')}` : ''}</section>`;
  }
  function briefHTML(c, m) {
    const sd = sidesOf(m, c.us), A = strength(sd.ours), B = strength(sd.theirs), p = S.hasPow ? winProb(A, B) : null, plan = drivePlan(m.key), t = when(m);
    return `<div class="sc-bsum"><b>${esc(label(m))}</b> <span>${esc(fmtTime(t))}</span> <span>We are ${sd.ourC}</span>
        ${p == null ? '' : `<span>Predicted ${fmt(A.mean, 0)} to ${fmt(B.mean, 0)}, win chance ${pct(p)}</span>`}</div>
      ${plan ? `<p class="sc-bplan"><b>Plan:</b> ${esc(plan)}</p>` : ''}
      <h3>Our alliance</h3><div class="sc-bg">${sd.ours.map(k => briefTeam(num(k), num(k) === c.us ? 'Us' : 'Partner')).join('')}</div>
      <h3>Opponents</h3><div class="sc-bg">${sd.theirs.map(k => briefTeam(num(k), 'Opponent')).join('')}</div>`;
  }
  function briefMatch(c) {
    const mine = c.ms.filter(m => sideOf(m, c.us));
    return { mine, m:mine.find(x => x.key === S.briefM) || c.next || mine[mine.length - 1] || null };
  }
  function rBrief(c) {
    const el = $('scBrief'), { mine, m } = briefMatch(c);
    if (!m) { el.innerHTML = `<div class="sc-head"><h2>Match briefing</h2></div><div class="sc-empty">No match for team ${esc(c.us)} yet. This fills in once the schedule is posted.</div>`; return; }
    const keep = mine.some(x => x.key === S.briefM) ? S.briefM : '';
    el.innerHTML = `<div class="sc-head"><h2>Match briefing</h2>
        <select data-sel="brief" aria-label="Match to brief"><option value="">${c.next ? 'Next match (' + esc(label(c.next)) + ')' : 'Last match'}</option>${mine.map(x => `<option value="${esc(x.key)}" ${x.key === keep ? 'selected' : ''}>${esc(label(x))}${done(x) ? ' (played)' : ''}</option>`).join('')}</select>
        <button type="button" data-act="printbrief">Print</button></div>${briefHTML(c, m)}
      <div class="sc-legend">Ratings and pit answers for all six robots. A plan written in Schedule, Drive team, shows at the top.</div>`;
  }

  function rNotes(c) {
    const el = $('scNotes');
    if (!hasTPW()) { el.innerHTML = `<div class="sc-head"><h2>Scouting notes</h2></div><div class="sc-empty">Connect Purple Warehouse in Choose data sources to see notes on the teams in your next match.</div>`; return; }
    const sd = c.next ? sidesOf(c.next, c.us) : null;
    const keys = sd ? sd.ours.concat(sd.theirs).map(num).filter(n => n !== c.us) : [];
    const rows = keys.map(n => entsOn(S.t[n]).filter(e => e.notes.length).sort((a, b) => b.ts - a.ts).slice(0, 2)
      .map(e => `<div class="sc-note">${tn(n)}${esc(e.notes.join(' / '))}<i>${esc(e.m)}</i></div>`).join('')).join('');
    const all = [];
    Object.values(S.t).forEach(t => entsOn(t).forEach(e => { if (e.notes.length) all.push([t.n, e]); }));
    all.sort((a, b) => b[1].ts - a[1].ts);
    const latest = all.slice(0, 40).map(([n, e]) => `<div class="sc-note">${tn(n)}${esc(e.notes.join(' / '))}<i>${esc(e.m)}</i></div>`).join('');
    el.innerHTML = `<div class="sc-head"><h2>Scouting notes</h2><span class="sc-mute sc-small">${all.length} written notes</span></div><h3>Teams in our next match</h3>${rows || `<div class="sc-empty">${c.next ? 'No written notes on these teams yet.' : 'No next match yet.'}</div>`}<h3 style="margin-top:12px">Latest from every team</h3>${latest || '<div class="sc-empty">No notes yet.</div>'}`;
  }

  function rCover(c) {
    const el = $('scCover');
    if (!hasTPW()) { el.innerHTML = `<div class="sc-head"><h2>Scouting coverage</h2></div><div class="sc-empty">Connect Purple Warehouse in Choose data sources.</div>`; return; }
    const teams = Object.values(S.t).filter(t => t.rank != null || t.opr != null || t.ents.length || t.epa != null);
    const have = teams.filter(t => entsOn(t).length).length, n = teams.reduce((a, t) => a + entsOn(t).length, 0);
    const sd = c.next ? sidesOf(c.next, c.us) : null, nextSet = new Set(sd ? sd.ours.concat(sd.theirs).map(num) : []);
    const low = teams.slice().sort((a, b) => entsOn(a).length - entsOn(b).length || +a.n - +b.n).slice(0, 16);
    el.innerHTML = `<div class="sc-head"><h2>Scouting coverage</h2><span class="sc-mute sc-small">${have}/${teams.length} teams, ${n} entries</span></div>
      <div class="sc-small sc-mute" style="margin-bottom:6px">Least-scouted teams (outlined = in our next match):</div>
      <div class="sc-chips">${low.map(t => `<button type="button" class="sc-chip" data-team="${esc(t.n)}" style="${nextSet.has(t.n) ? 'outline:2px solid var(--accent)' : ''}">${esc(t.n)}: ${entsOn(t).length}</button>`).join('')}</div>`;
  }

  function rFoot() {
    const fs = fieldsOn();
    const fields = fs.length ? `<details><summary>Scouting fields found (${fs.length})</summary>${fs.map(f => `<div>${esc(f.label)} <span class="sc-mute">${f.bool ? 'yes/no' : 'number'}, ${f.teams} teams</span></div>`).join('')}</details>` : '';
    const srcs = srcList().map(x => { const st = S.st[x.id] || {}; return `<div class="${st.bad ? 'bad' : ''}"><b>${esc(x.name)} (${esc(x.what)})</b>: ${on(x.id) ? 'on' : 'off'} &middot; ${esc(st.txt || '--')}</div>`; }).join('');
    let newest = 0, newestSrc = ''; Object.values(S.t).forEach(t => t.ents.forEach(e => { if ((e.ts || 0) > newest) { newest = e.ts; newestSrc = e.src; } }));
    const when2 = ms => `${HM.format(new Date(ms))}${new Date(ms).toDateString() === new Date().toDateString() ? '' : ' on ' + new Date(ms).toLocaleDateString()}`;
    const times = `<div class="sc-times"><span><small>Last checked for new data</small><b>${S.loadedAt ? when2(S.loadedAt) : '--'}</b>${S.loadedAt ? `<i>${esc(ago(S.loadedAt))}</i>` : ''}</span>` +
      (appOn('tpw') ? `<span><small>Newest scouting entry posted</small><b>${newest ? when2(newest) : '--'}</b>${newest ? `<i>${esc(ago(newest))} &middot; ${esc(SRCN[newestSrc] || '')}</i>` : ''}</span>` : '') +
      (appOn('sb') ? `<span><small>Statbotics data</small><b>${S.st.sb && S.st.sb.warn ? 'saved copy' : S.loadedAt && !(S.st.sb || {}).bad ? 'live' : '--'}</b></span>` : '') + `</div>`;
    $('scFoot').innerHTML = `<div class="sc-head"><h2>Data &amp; sources</h2></div>` + times + srcs + (S.loading ? '<div>Loading...</div>' : '') +
      `<div>${S.hasPow ? `Win chances use the combined rating${S.pts ? `, in points on the ${S.scaleSrc === 'sb' ? 'EPA' : S.scaleSrc === 'fs' ? 'FieldScout EPA' : 'OPR'} scale` : S.unitName ? `, in units of ${esc(S.unitName)} (TBA and Statbotics are off)` : ''}.` : 'Turn on a source with ratings to get win chances.'}</div>` +
      (S.loadedAt ? `<div>Updated ${HM.format(new Date(S.loadedAt))}. Refreshes every minute.</div>` : '') + fields +
      (S.entries === 0 && S.skipped ? '<div class="bad">Scouting entries came back but no team number was recognised.</div>' : '');
  }

  // tools: one tabbed area across the bottom
  const TOOLS = [['table', 'Team table'], ['brief', 'Match briefing'], ['pitsc', 'Pit scouting'], ['compare', 'Compare teams'], ['ally', 'Alliance builder'], ['matches', 'All matches'], ['stand', 'Projected standings'],
    ['pick', 'Pick list'], ['lead', 'Leaders'], ['notes', 'Scouting notes'], ['qr', 'QRScout'], ['cover', 'Coverage'], ['recent', 'Recent entries'], ['data', 'Data & sources']];
  const TOOLAPP = { stand:'tba', notes:'tpw', cover:'tpw', recent:'tpw', qr:'qr' };   // tools that belong to one scouting app
  const TKEY = 'frcTracker.scoutTool.v1';
  try { S.tool = localStorage.getItem(TKEY) || 'table'; } catch { S.tool = 'table'; }
  if (!TOOLS.some(t => t[0] === S.tool)) S.tool = 'table';
  const teamList = () => Object.values(S.t).filter(t => t.rank != null || t.opr != null || t.epa != null || t.ents.length || t.x || t.fs).sort((a, b) => +a.n - +b.n);
  // the event's team numbers: the official list, or whoever is in the match schedule
  const eventTeams = () => (S.evTeams && S.evTeams.length ? S.evTeams.slice()
    : [...new Set(lastMatches.flatMap(m => ['red', 'blue'].flatMap(c => ((m.alliances && m.alliances[c] && m.alliances[c].team_keys) || []).map(k => String(k).replace('frc', '')))))]).filter(n => /^\d+$/.test(n)).sort((a, b) => a - b);
  const datalist = () => `<datalist id="scTeamsDL">${teamList().map(t => `<option value="${esc(t.n)}">${esc(nickOf(t.n))}</option>`).join('')}</datalist>`;
  function rTools(c) {
    const el = $('scTools');
    const fam = !!(window.teamMe && window.teamMe() && window.teamMe().fam);
    const tools = TOOLS.filter(([k]) => (!TOOLAPP[k] || appOn(TOOLAPP[k])) && !(k === 'pitsc' && (fam || !window.pitScout)) && !(fam && (k === 'pick' || k === 'brief'))), list = tools.map(t => t[0]).join();
    if (!tools.some(t => t[0] === S.tool)) S.tool = 'table';
    if (!el.querySelector('.sc-tabs') || el.dataset.tools !== list) el.dataset.tools = list, el.innerHTML = `<div class="sc-tabs" role="tablist" aria-label="Scouting tools">${tools.map(([k, n]) => `<button type="button" role="tab" data-tool="${k}">${n}</button>`).join('')}</div><div class="sc-tb" id="scTB" role="tabpanel"></div>`;
    el.querySelectorAll('[data-tool]').forEach(b => { const on2 = b.dataset.tool === S.tool; b.classList.toggle('on', on2); b.setAttribute('aria-selected', on2); });
    const tb = $('scTB'), box = id => { if (!tb.firstElementChild || tb.firstElementChild.id !== id) tb.innerHTML = `<div id="${id}"></div>`; };
    switch (S.tool) {
      case 'table': box('scTableCard'); rTable(c); break;
      case 'pitsc': box('scPitS'); window.pitScout.render($('scPitS'), evKey(), eventTeams(), nickOf); break;
      case 'brief': box('scBrief'); rBrief(c); break;
      case 'recent': box('scRecent'); rRecent(c); break;
      case 'compare': box('scCmp'); rCompare(c); break;
      case 'ally': box('scAlly'); rAlly(c); break;
      case 'matches': box('scAllM'); rAllMatches(c); break;
      case 'stand': box('scStand'); rStand(c); break;
      case 'pick': box('scPick'); rPick(c); break;
      case 'lead': box('scLead'); rLead(c); break;
      case 'notes': box('scNotes'); rNotes(c); break;
      case 'cover': box('scCover'); rCover(c); break;
      case 'data': box('scFoot'); rFoot(); break;
      case 'qr': box('scQR'); if (window.qrScout) window.qrScout.render($('scQR'), evKey()); break;
    }
  }

  // Recent entries: what scouts have put in lately, newest first
  const ago = ms => { const d = Math.max(0, Date.now() - ms) / 1000; return d < 60 ? 'just now' : d < 3600 ? Math.floor(d / 60) + ' min ago' : d < 86400 ? Math.floor(d / 3600) + ' h ago' : new Date(ms).toLocaleDateString([], { month:'short', day:'numeric' }) + ' ' + HM.format(new Date(ms)); };
  const SRCN = { ours:'Our scouts', shared:'Other team', tps:'Other app' };
  const realName = w => w && !/^[a-f0-9]{16}$/i.test(w) ? w : '';   // other teams' scout names come back scrambled by Purple Warehouse
  function rRecent(c) {
    const el = $('scRecent'), F = S.recF || { src:'all', who:'', q:'' };
    const all = [];
    Object.values(S.t).forEach(t => t.ents.forEach(e => all.push([t.n, e])));
    all.sort((a, b) => (b[1].ts || 0) - (a[1].ts || 0) || b[1].mn - a[1].mn);
    const list = all.filter(([n, e]) => (F.src === 'all' || e.src === F.src) && (!F.who || realName(e.who) === F.who) && (!F.q || n.includes(F.q) || (e.m || '').toLowerCase().includes(F.q.toLowerCase())));
    // who has been scouting: our scouts by name, today and in the last hour
    const now = Date.now(), day = new Date().toDateString(), by = {};
    all.forEach(([, e]) => { const w = realName(e.who); if (!w || e.src !== 'ours') return; const r = by[w] = by[w] || { n:0, today:0, hour:0, last:0 };
      r.n++; if (e.ts && new Date(e.ts).toDateString() === day) r.today++; if (e.ts && now - e.ts < 3600000) r.hour++; r.last = Math.max(r.last, e.ts || 0); });
    const scouts = Object.entries(by).sort((a, b) => b[1].last - a[1].last);
    const keyF = fieldsOn().filter(f => !f.bool).slice(0, 6);
    const rows = list.slice(0, 150).map(([n, e]) => `<tr class="${e.src === 'ours' ? '' : 'oth'}" data-team="${esc(n)}"><td class="l nowr">${e.ts ? esc(ago(e.ts)) : '--'}</td><td class="l"><b>${esc(e.m || '?')}</b></td><td class="l"><b>${esc(n)}</b> <span class="sc-mute">${esc(nickOf(n).slice(0, 18))}</span></td>
        <td class="l"><span class="sp-src s-${e.src}">${SRCN[e.src]}${e.src === 'shared' && e.wteam && e.wteam !== '0' ? ' ' + esc(e.wteam) : ''}</span> ${esc(realName(e.who))}</td>
        ${keyF.map(f => `<td>${e.out[f.p] ? mfmt(e.out[f.p].v, f.p) : '<span class="sc-mute">--</span>'}</td>`).join('')}
        <td class="l rnote">${e.notes.length ? esc(e.notes.join(' / ')) : ''}</td></tr>`).join('');
    const seg = (k, n) => `<button type="button" data-recsrc="${k}" class="${F.src === k ? 'on' : ''}">${n}</button>`;
    el.innerHTML = `<div class="sc-head"><h2>Recent entries</h2><span class="sc-seg">${seg('all', 'All')}${seg('ours', 'Our scouts')}${appOn('shared') ? seg('shared', 'Other teams') : ''}${S.cnt.tps ? seg('tps', 'Other apps') : ''}</span>
        <input id="scRecQ" placeholder="Team # or match" value="${esc(F.q)}" autocomplete="off">
        ${F.who ? `<button data-recwho="">${esc(F.who)} &times;</button>` : ''}<button data-act="recload">Refresh now</button></div>
      ${scouts.length ? `<div class="sc-scouts">${scouts.map(([w, r]) => `<button type="button" class="sc-sct ${F.who === w ? 'on' : ''}" data-recwho="${esc(w)}"><b>${esc(w)}</b><span>${r.hour} last hour &middot; ${r.today} today &middot; ${r.n} total</span><small>last ${r.last ? esc(ago(r.last)) : '--'}</small></button>`).join('')}</div>` : ''}
      ${all.length ? `<div class="sc-scroll"><table class="sc-tbl sc-rec"><thead><tr><th class="l">When</th><th class="l">Match</th><th class="l">Team</th><th class="l">Scout</th>${keyF.map(f => `<th>${esc(f.label)}</th>`).join('')}<th class="l">Notes</th></tr></thead><tbody>${rows || `<tr><td colspan="${keyF.length + 5}" class="sc-empty l">Nothing matches.</td></tr>`}</tbody></table></div>
        <div class="sc-legend">${list.length > 150 ? `Showing the newest 150 of ${list.length}. ` : `${list.length} entries. `}Updates every minute. Click a row for everything on that team. Click a scout to see only their entries.</div>`
      : `<div class="sc-empty">${LOCALCOPY ? 'Purple Warehouse only works on royaleventmonitor.com.' : hasTPW() ? 'No scouting entries for this event yet.' : 'Connect Purple Warehouse in Choose data sources to see entries here.'}</div>`}`;
  }

  // Compare teams: every number we have, side by side; the best in each row is marked
  function rCompare(c) {
    const el = $('scCmp');
    if (!S.cmp) { const sd = c.next && sidesOf(c.next, c.us); S.cmp = sd ? [c.us].concat(sd.theirs.map(num)) : [c.us]; }
    const ts = S.cmp.map(n => S.t[n] || { n, ents:[] });
    const R = [];   // [label, value fn, format fn, better: 1 high / -1 low / 0]
    if (S.hasPow) R.push(['Combined rating', t => t.pow, v => fmt(v), 1]);
    if (on('tba')) R.push(['Rank', t => t.rank, v => '#' + v, -1], ['Record', t => t.winPct, (v, t) => esc(t.rec || '--'), 1], [S.rankName, t => t.rp, v => fmt(v, 2), 1]);
    if (on('sb')) R.push(['EPA now', t => t.epa, v => fmt(v), 1], ['EPA at start (past events)', t => t.epaStart, v => fmt(v), 1]);
    if (on('tba')) R.push(['OPR', t => t.opr, v => fmt(v), 1], ['DPR (lower = better defense)', t => t.dpr, v => fmt(v), -1], ['CCWM', t => t.ccwm, v => fmt(v), 1]);
    if (overallFields().length) R.push(['Overall scouting score', t => agg(t, '__overall'), v => mfmt(v, '__overall'), 1]);
    fieldsOn().forEach(f => R.push([f.label, t => agg(t, f.p), v => mfmt(v, f.p), f.sec === 'timers' ? 0 : 1]));
    if (SCOUTS.some(on)) R.push(['Matches scouted', t => entsOn(t).length, v => v, 0]);
    if (fsOn()) fsFields.forEach(([lab, k, f, dir]) => R.push(['FieldScout: ' + lab, t => t.fs ? t.fs[k] : null, f, dir]));
    XIDS.forEach(id => {
      if (!xOn(id)) return;
      if (xNum(id).length) R.push([xName(id) + ': Overall score', t => xVal(id, t, '__overall'), v => xFmt(id, v, '__overall'), 1]);
      xOf(id).fields.forEach(f => R.push([xName(id) + ': ' + f.l, t => xVal(id, t, f.k), v => xFmt(id, v, f.k), f.timer ? 0 : 1]));
      R.push([xName(id) + ' entries', t => xCount(id, t), v => v, 0]);
    });
    const body = R.map(([lab, fn, f, dir]) => {
      const vals = ts.map(fn), nums = vals.filter(v => v != null && isFinite(v));
      const best = dir && nums.length > 1 ? (dir > 0 ? Math.max(...nums) : Math.min(...nums)) : null;
      return `<tr><th class="l">${esc(lab)}</th>${ts.map((t, i) => { const v = vals[i]; return `<td class="${best != null && v === best ? 'best' : ''}">${v == null ? '--' : f(v, t)}</td>`; }).join('')}</tr>`;
    }).join('');
    const pits = ts.map(t => { const o = new Map(); pitSections(t.n).forEach(s => s.items.forEach(p => o.set(p[0], p[1]))); return o; });
    const asked = [...new Set([].concat(...pits.map(o => [...o.keys()])))];
    const pitBody = asked.length ? `<tr><th class="l" colspan="${ts.length + 1}">Pit scouting</th></tr>` + asked.map(q => `<tr><th class="l wrap">${esc(q)}</th>${pits.map(o => `<td class="wrap">${o.has(q) ? window.pitScout.answerHTML(o.get(q)) : '--'}</td>`).join('')}</tr>`).join('') : '';
    el.innerHTML = `<div class="sc-head"><h2>Compare teams</h2>
        <input id="scCmpAdd" list="scTeamsDL" placeholder="Add a team #" autocomplete="off" inputmode="numeric" ${ts.length >= 6 ? 'disabled' : ''}>
        <button data-act="cmpnext">Next match</button><button data-act="cmpclear">Clear</button>${datalist()}</div>
      ${ts.length ? `<div class="sc-scroll"><table class="sc-tbl sc-cmpt"><thead><tr><th class="l">Stat</th>${ts.map(t => `<th><span class="sc-th2">${tn(t.n)}<button type="button" class="sc-x" data-cmprm="${esc(t.n)}" aria-label="Remove ${esc(t.n)}">&times;</button></span><small>${esc(nickOf(t.n).slice(0, 16))}</small></th>`).join('')}</tr></thead><tbody>${body}${pitBody}</tbody></table></div>` : '<div class="sc-empty">Add teams to compare (up to 6).</div>'}
      <div class="sc-legend">Highlighted = best in that row. Up to 6 teams.</div>`;
  }

  // Alliance builder: any three teams against any three
  function rAlly(c) {
    const el = $('scAlly');
    if (!S.ally) { const sd = c.next && sidesOf(c.next, c.us); S.ally = { A:sd ? sd.ours.map(num) : [c.us, '', ''], B:sd ? sd.theirs.map(num) : ['', '', ''] }; }
    const keys = a => a.filter(n => n && S.t[n]).map(n => 'frc' + n);
    const kA = keys(S.ally.A), kB = keys(S.ally.B);
    const inp = (side, i) => `<input data-ally="${side}${i}" list="scTeamsDL" value="${esc(S.ally[side][i] || '')}" placeholder="Team #" autocomplete="off" inputmode="numeric">`;
    let res = '<div class="sc-empty">Fill in at least one team on each side.</div>';
    if (kA.length && kB.length) {
      const A = strength(kA), B = strength(kB), p = S.hasPow ? winProb(A, B) : null;
      res = matchDetail(null, { ourC:'blue', oppC:'red', ours:kA, theirs:kB }, A, B, p, c.us, ['Alliance A', 'Alliance B']);
    }
    el.innerHTML = `<div class="sc-head"><h2>Alliance builder</h2><button data-act="allynext">Our next match</button><button data-act="allypick">Us + best picks</button><button data-act="allyswap">Swap sides</button>${datalist()}</div>
      <div class="sc-ab"><div class="sc-abs" style="--c:var(--blue)"><b>Alliance A</b>${[0, 1, 2].map(i => inp('A', i)).join('')}</div><span class="sc-mute">vs</span><div class="sc-abs" style="--c:var(--red)"><b>Alliance B</b>${[0, 1, 2].map(i => inp('B', i)).join('')}</div></div>
      ${res}<div class="sc-legend">Try playoff alliances before picking. "Us + best picks" uses the top of the pick list (teams marked taken or DNP are skipped).</div>`;
  }

  // All matches at the event, predicted; played ones show whether the prediction was right
  function rAllMatches(c) {
    const el = $('scAllM'), f = S.allF || 'up';
    let ms = c.ms.filter(m => (m.alliances.red.team_keys || []).length);
    if (f === 'up') ms = ms.filter(m => !done(m)); else if (f === 'ours') ms = ms.filter(m => sideOf(m, c.us)); else if (f === 'played') ms = ms.filter(done);
    let right = 0, cnt = 0;
    const rows = ms.map(m => {
      const R = strength(m.alliances.red.team_keys), B = strength(m.alliances.blue.team_keys), p = S.hasPow ? winProb(R, B) : null, isDone = done(m);
      const rs = m.alliances.red.score, bs = m.alliances.blue.score, win = isDone ? (m.winning_alliance || (rs > bs ? 'red' : bs > rs ? 'blue' : '')) : '';
      const pick2 = p == null ? '' : p >= .5 ? 'red' : 'blue', ok = isDone && win && pick2 ? win === pick2 : null;
      if (ok != null) { cnt++; if (ok) right++; }
      const mine = !!sideOf(m, c.us), side = (k, col) => `<span class="sc-al ${col}">${m.alliances[col].team_keys.map(x => tn(x, col === 'red' ? 'r' : 'b')).join('')}</span>`;
      return `<tr class="${mine ? 'mine' : ''}"><td class="l"><b>${esc(label(m))}</b></td><td class="l">${side(0, 'red')}</td>
        <td class="sc-sco"><span class="r">${isDone ? rs : S.hasPow ? fmt(R.mean, 0) : '--'}</span><i>${isDone ? 'final' : 'pred.'}</i><span class="b">${isDone ? bs : S.hasPow ? fmt(B.mean, 0) : '--'}</span></td>
        <td class="l">${side(0, 'blue')}</td>
        <td><span class="sc-split"><span style="width:${p == null ? 50 : p * 100}%"></span></span><small>${p == null ? '--' : `Red ${Math.round(p * 100)}%`}</small></td>
        <td>${ok == null ? (isDone ? '' : esc(when(m) ? HM.format(new Date(when(m) * 1000)) : '')) : ok ? '<span class="ok">called it</span>' : '<span class="no">upset</span>'}</td></tr>`;
    }).join('');
    const fb = (k, n) => `<button type="button" data-allf="${k}" class="${f === k ? 'on' : ''}">${n}</button>`;
    el.innerHTML = `<div class="sc-head"><h2>All matches</h2><span class="sc-seg">${fb('up', 'Upcoming')}${fb('ours', 'Ours')}${fb('played', 'Played')}${fb('all', 'All')}</span>
        ${cnt ? `<span class="sc-mute sc-small">Predictions right on ${right} of ${cnt} played (${Math.round(right / cnt * 100)}%)</span>` : ''}</div>
      <div class="sc-scroll"><table class="sc-tbl sc-allm"><thead><tr><th class="l">Match</th><th class="l">Red</th><th>Score</th><th class="l">Blue</th><th>Win chance</th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="6" class="sc-empty l">No matches here.</td></tr>'}</tbody></table></div>
      <div class="sc-legend">Predictions use today's ratings with the sources and weights above, so played matches are judged with hindsight.</div>`;
  }

  // Projected standings: current record plus the expected wins from each team's matches still to play
  function rStand(c) {
    const el = $('scStand');
    const qm = c.ms.filter(m => m.comp_level === 'qm' && !done(m));
    const rows = teamList().filter(t => t.rank != null || t.rec).map(t => {
      const [w, l, ti] = String(t.rec || '0-0-0').split('-').map(Number);
      let exp = 0, left = 0;
      qm.forEach(m => { const sd = sidesOf(m, t.n); if (!sd) return; left++; if (S.hasPow) exp += winProb(strength(sd.ours), strength(sd.theirs)); });
      return { t, w:w || 0, l:l || 0, ti:ti || 0, left, exp, pw:(w || 0) + exp };
    });
    rows.sort((a, b) => b.pw - a.pw || (a.t.rank ?? 999) - (b.t.rank ?? 999));
    const maxW = Math.max(1, ...rows.map(r => r.pw));
    el.innerHTML = `<div class="sc-head"><h2>Projected standings</h2><span class="sc-mute sc-small">${qm.length} qualification matches left</span></div>
      <div class="sc-scroll"><table class="sc-tbl"><thead><tr><th>Proj.</th><th class="l">Team</th><th>Now</th><th>Record</th><th>Left</th><th>Exp. wins left</th><th class="l">Projected wins</th></tr></thead><tbody>${rows.map((r, i) => {
        const d = r.t.rank != null ? r.t.rank - (i + 1) : 0;
        return `<tr class="${r.t.n === c.us ? 'us' : ''}" data-team="${esc(r.t.n)}"><td><b>${i + 1}</b></td><td class="l"><b>${esc(r.t.n)}</b> <span class="sc-mute">${esc(nickOf(r.t.n))}</span></td>
          <td>${r.t.rank != null ? '#' + r.t.rank : '--'} <span class="${d > 0 ? 'up' : d < 0 ? 'dn' : 'eq'}">${d > 0 ? '\u25B2' + d : d < 0 ? '\u25BC' + -d : ''}</span></td><td>${r.w}-${r.l}-${r.ti}</td><td>${r.left}</td><td>${S.hasPow ? r.exp.toFixed(1) : '--'}</td>
          <td class="l"><span class="sc-wb"><i style="width:${(r.pw / maxW * 100).toFixed(1)}%"></i><b>${r.pw.toFixed(1)}</b></span></td></tr>`; }).join('') || '<tr><td colspan="7" class="sc-empty l">No rankings yet.</td></tr>'}</tbody></table></div>
      <div class="sc-legend">Sorted by projected wins. Ranking points also count bonus RPs, so the real order can differ.</div>`;
  }

  // side panel: everything about one team
  // robot photo from The Blue Alliance (this season first, then last season); asked once per team
  const PH = {};
  async function photoFor(n) {
    if (PH[n]) return; PH[n] = { loading:true };
    const y = +String(evKey()).slice(0, 4) || new Date().getFullYear(), out = { url:null };
    for (const yr of [y, y - 1]) {
      try {
        const r = await tba(`/team/frc${n}/media/${yr}`) || [];
        if (!out.av) { const a = r.find(x => x.type === 'avatar' && x.details && x.details.base64Image); if (a) out.av = 'data:image/png;base64,' + a.details.base64Image; }
        const ims = r.filter(x => x.type !== 'avatar' && x.type !== 'youtube' && /^https?:\/\//i.test(x.direct_url || '') && !/\.(mp4|webm)$/i.test(x.direct_url));
        const m = ims.find(x => x.preferred) || ims[0];
        if (m && !out.url) { out.url = m.direct_url; out.view = m.view_url || m.direct_url; out.yr = yr; }
      } catch {}
      if (out.url) break;
    }
    PH[n] = out;
    if (S.panel === n) rPanel();
  }
  const pretty = k => String(k).replace(/_/g, ' ').replace(/\brp\b/i, 'RP').replace(/^./, c => c.toUpperCase());
  function rPanel() {
    const el = $('scPanel'), n = S.panel;
    view.classList.toggle('sc-panel-open', !!n);
    if (!n) { el.hidden = true; el.innerHTML = ''; return; }
    const t = S.t[n] || { n, ents:[] }, us = String(curTeam());
    const sec = (title, src, body) => `<section class="sp-sec ${src && !on(src) ? 'off' : ''}"><h3>${title}${src && !on(src) ? '<span class="sp-off">turned off, not counted</span>' : ''}</h3>${body}</section>`;
    const kv = pairs => `<div class="sp-kv">${pairs.filter(x => x[1] != null && x[1] !== '').map(([k, v]) => `<span>${esc(k)}</span><b>${v}</b>`).join('')}</div>`;
    // rating breakdown
    const parts = Object.keys(COMP).filter(k => t.parts && t.parts[k] != null), name = k => ({ tba:'OPR (TBA)', sb:'EPA (Statbotics)', ours:'Our scouts', shared:'Other teams\u2019 scouts', tps:'Other apps', qr:'QRScout', other:esc(otherName()), fs:'EPA (FieldScout)' }[k]);
    const bar = z => `<span class="sp-z"><i style="left:${50 + Math.max(-48, Math.min(48, z * 16))}%"></i></span>`;
    const rating = sec('Combined rating', null, t.pow == null ? '<div class="sc-empty">No rating: none of the sources that are on know this team yet.</div>' :
      `<div class="sp-big">${fmt(t.pow)}<small>${S.pts ? 'points' : esc(unit())}${t.pz != null ? ` &middot; ${t.pz >= 0 ? '+' : ''}${t.pz.toFixed(2)} vs event average` : ''}</small></div>` +
      `<div class="sp-parts">${parts.map(k => `<span>${name(k)}</span>${bar(t.parts[k])}<b>${(t.parts[k] >= 0 ? '+' : '') + t.parts[k].toFixed(2)}</b>`).join('')}` +
      Object.entries({ sb:'Past: EPA at start of event', tba:`Past: OPR at earlier events`, scout:'Past: scouting at earlier events' }).filter(([k]) => t.pastParts && t.pastParts[k] != null)
        .map(([k, nm]) => `<span>${nm}</span>${bar(t.pastParts[k])}<b>${(t.pastParts[k] >= 0 ? '+' : '') + t.pastParts[k].toFixed(2)}</b>`).join('') + `</div>` +
      `<div class="sc-legend">Bars show how far above (right) or below (left) the average team at this event each source puts them.</div>`);
    // their matches here
    const ms = sortMatches(lastMatches).filter(m => sideOf(m, n));
    const mrow = m => { const sd = sidesOf(m, n), isDone = done(m), my = m.alliances[sd.ourC].score, th = m.alliances[sd.oppC].score;
      const res = !isDone ? '' : (m.winning_alliance === sd.ourC || (!m.winning_alliance && my > th)) ? 'W' : (m.winning_alliance || my < th) ? 'L' : 'T';
      const withUs = sd.ours.map(num).includes(us) && n !== us, vsUs = sd.theirs.map(num).includes(us);
      return `<div class="sp-m ${res}" style="--c:var(--${sd.ourC})"><b>${esc(label(m))}</b><span class="sp-res">${isDone ? `${res} ${my}-${th}` : when(m) ? esc(HM.format(new Date(when(m) * 1000))) : 'time TBA'}</span>` +
        `<span class="sp-w">${sd.ours.filter(k => num(k) !== n).map(k => tn(k)).join('')}<span class="sc-mute">vs</span>${sd.theirs.map(k => tn(k, 'opp')).join('')}</span>${withUs ? '<em>with us</em>' : vsUs ? '<em class="vs">vs us</em>' : ''}</div>`; };
    const matches = sec(`Matches here (${ms.filter(done).length} played, ${ms.filter(m => !done(m)).length} left)`, null, ms.length ? ms.map(mrow).join('') : '<div class="sc-empty">No matches for this team in the schedule yet.</div>');
    // TBA
    const sorts = (S.sortNames || []).map((nm, i) => [nm, t.sorts && t.sorts[i] != null ? fmt(t.sorts[i], 2) : null]);
    const pk = pastKeysOf(n), pastEv = pk.length ? `<div class="sp-sub">Earlier events this season</div>` + kv(pk.map(k => [k, [PAST.opr[k] && PAST.opr[k].o[n] != null ? 'OPR ' + fmt(PAST.opr[k].o[n]) : null, appOn('tpw') && PAST.tpw[k] && !PAST.tpw[k].empty && PAST.tpw[k].t[n] ? 'scouted' : null].filter(Boolean).join(' &middot; ') || '--'])) : '';
    const tbaSec = !appOn('tba') ? '' : sec('The Blue Alliance', 'tba', (t.rank == null && t.opr == null) ? `<div class="sc-empty">${esc((S.st.tba || {}).txt || 'No data')}</div>` :
      kv([['Rank', t.rank != null ? `#${t.rank}` : null], ['Record', t.rec || null], ['Played', t.played ?? null], ['OPR', fmt(t.opr)], ['DPR', fmt(t.dpr)], ['CCWM', fmt(t.ccwm)]].concat(sorts)) + pastEv);
    // Statbotics
    const sbd = t.sb, bd = sbd && sbd.epa && sbd.epa.breakdown, q = sbd && sbd.record && sbd.record.qual;
    const sbSec = !appOn('sb') ? '' : sec('Statbotics', 'sb', !sbd ? `<div class="sc-empty">${esc((S.st.sb || {}).txt || 'No EPA for this team here yet')}</div>` :
      kv([['EPA now', fmt(t.epa)], ['EPA at start (past events)', fmt(t.epaStart)], ['EPA rank here', null], q ? ['Qual record', `${q.wins}-${q.losses}-${q.ties || 0}`] : ['', null], q && q.rank ? ['Statbotics rank', '#' + q.rank] : ['', null]]) +
      (bd ? `<div class="sp-sub">EPA breakdown</div>` + kv(Object.keys(bd).filter(k => k !== 'total_points' && fin(bd[k]) != null).map(k => [pretty(k), fmt(bd[k], Math.abs(bd[k]) < 1 ? 2 : 1)])) : ''));
    // scouting: one compact table, a column per scouting source, next to the event average
    const fs = S.fields, SN = { ours:'Our scouts', shared:'Other teams', tps:'Other apps' };
    const srcHere = SCOUTS.filter(sid => t.ents.some(e => e.src === sid));
    const evAvg = {}; fs.forEach(f => { const v = Object.values(S.t).map(x => agg(x, f.p)).filter(x => x != null); evAvg[f.p] = v.length ? v.reduce((a2, b2) => a2 + b2, 0) / v.length : null; });
    let scoutBlock;
    if (!srcHere.length) scoutBlock = sec('Purple Warehouse scouting', null, `<div class="sc-empty">${LOCALCOPY ? 'Purple Warehouse only works on royaleventmonitor.com.' : !S.tpwOn && !cfg.tpw ? esc((S.st.ours || {}).txt || 'Not connected') : 'No scouting entries for this team yet.'}</div>`);
    else {
      const cnt = sid => t.ents.filter(e => e.src === sid).length;
      const cell = (f, sid) => { const v = agg(t, f.p, sid); if (v == null) return `<td class="na ${on(sid) ? '' : 'off'}">--</td>`;
        const a2 = evAvg[f.p], d = a2 ? (v - a2) / Math.max(Math.abs(a2), 1e-9) : 0, cls = f.sec === 'timers' ? '' : d > .15 ? 'hi' : d < -.15 ? 'lo' : '';
        return `<td class="${cls} ${on(sid) ? '' : 'off'}">${mfmt(v, f.p)}${f.sec === 'ratings' ? '<i class="st">\u2605</i>' : ''}</td>`; };
      const groups = [['Scoring & counts', f => !f.bool && (f.sec === 'counters' || f.sec === 'data')], ['Ratings (out of 5)', f => f.sec === 'ratings'], ['Times (seconds)', f => f.sec === 'timers']];
      const rows = groups.map(([g, fn]) => { const gf = fs.filter(f => fn(f) && srcHere.some(sid => agg(t, f.p, sid) != null)); if (!gf.length) return '';
        return `<tr class="grp"><th class="l" colspan="${srcHere.length + 2}">${g}</th></tr>` + gf.map(f => `<tr><th class="l">${esc(f.label.replace(/ \((rating|time)\)$/, ''))}</th>${srcHere.map(sid => cell(f, sid)).join('')}<td class="avg">${evAvg[f.p] == null ? '--' : mfmt(evAvg[f.p], f.p)}</td></tr>`).join(''); }).join('');
      const abil = fs.filter(f => f.bool).map(f => { const v = agg(t, f.p); return v == null ? '' : `<span class="sp-ab ${v >= .5 ? 'yes' : 'no'}">${esc(f.label)} <b>${Math.round(v * 100)}%</b></span>`; }).join('');
      const ov = agg(t, '__overall'), allOv = Object.values(S.t).map(x => agg(x, '__overall')).filter(x => x != null).sort((a2, b2) => b2 - a2);
      const ovLine = ov != null ? `<div class="sp-ov"><span>Overall scouting score</span><b>${mfmt(ov, '__overall')}</b><span class="sc-mute">#${allOv.indexOf(ov) + 1} of ${allOv.length} scouted teams</span></div>` : '';
      scoutBlock = sec(`Purple Warehouse scouting <span class="sp-n">${srcHere.map(sid => `${cnt(sid)} by ${SN[sid].toLowerCase()}`).join(', ')}</span>`, null,
        ovLine + `<div class="sp-tw"><table class="sc-tbl sp-st"><thead><tr><th class="l"></th>${srcHere.map(sid => `<th class="${on(sid) ? '' : 'off'}">${SN[sid]}${on(sid) ? '' : ' (off)'}</th>`).join('')}<th>Event avg</th></tr></thead><tbody>${rows}</tbody></table></div>` +
        (abil ? `<div class="sp-sub">Can do (share of matches)</div><div class="sp-abs">${abil}</div>` : '') +
        `<div class="sc-legend"><span class="hi-k">green</span> = 15%+ above the event average, <span class="lo-k">red</span> = 15%+ below.</div>`);
    }
    if (!appOn('tpw')) scoutBlock = '';
    const xSec = XIDS.filter(id => appOn(id) && xCount(id, t)).map(id => {
      const c = xCount(id, t);
      return sec(`${esc(xName(id))} <span class="sp-n">${c} ${c === 1 ? 'entry' : 'entries'}</span>`, id, `<div class="sp-kv">${xOf(id).fields.map(f => { const v = xVal(id, t, f.k); return v == null ? '' : `<span>${esc(f.l)}</span><b>${xFmt(id, v, f.k)}</b>`; }).join('')}</div>`);
    }).join('');
    const fsSec = !appOn('fs') || !t.fs ? '' : sec('FieldScout', 'fs', kv(fsFields.map(([lab, k, f]) => [lab, f(t.fs[k])])) + `<div class="sc-legend">Event averages. ${esc((S.st.fs || {}).txt || '')}</div>`);
    // match by match entries
    const ents = t.ents.slice().sort((a, b) => b.mn - a.mn || b.ts - a.ts);
    const keyF = fs.filter(f => !f.bool).slice(0, 5);
    const entSec = !ents.length ? '' : sec(`Match by match`, null,
      `<details class="sp-det"><summary>Show every scouting entry (${ents.length})</summary><div class="sp-ents">${ents.map(e => `<div class="sp-e ${wt(e.src) ? '' : 'off'}"><div class="sp-eh"><b>${esc(e.m || 'Match ?')}</b><span class="sp-src s-${e.src}">${{ ours:'Our scouts', shared:'Other team', tps:'Other app' }[e.src]}</span>${e.who && !/^[a-f0-9]{16}$/.test(e.who) ? `<span class="sc-mute">${esc(e.who)}</span>` : ''}</div>` +
        `<div class="sp-ev">${keyF.filter(f => e.out[f.p]).map(f => `<span>${esc(f.label)} <b>${mfmt(e.out[f.p].v, f.p)}</b></span>`).join('')}${fs.filter(f => f.bool && e.out[f.p] && e.out[f.p].v).map(f => `<span class="yes">${esc(f.label)}</span>`).join('')}</div>` +
        (e.notes.length ? `<div class="sp-note">${esc(e.notes.join(' / '))}</div>` : '') + `</div>`).join('')}</div></details>`);
    el.hidden = false;
    const prevScroll = el.querySelector('.sp-body') ? el.querySelector('.sp-body').scrollTop : 0, same = el.dataset.n === n;
    el.dataset.n = n;
    if (appOn('tba') && !PH[n]) photoFor(n);
    const ph = PH[n] || { loading:true };
    const photo = !appOn('tba') ? '' : `<div class="sp-photo">${ph.loading ? '<span class="sc-mute">Loading robot photo...</span>' : ph.url ? `<a href="${esc(/^https?:\/\//i.test(ph.view) ? ph.view : "#")}" target="_blank" rel="noopener" title="Open the full photo"><img src="${esc(ph.url)}" alt="Team ${esc(n)} robot" referrerpolicy="no-referrer" onerror="this.closest('.sp-photo').innerHTML='<span class=&quot;sc-mute&quot;>Robot photo could not load.</span>'"></a><span class="sp-cap">${esc(ph.yr)} robot &middot; from The Blue Alliance</span>` : '<span class="sc-mute">No robot photo on The Blue Alliance yet.</span>'}</div>`;
    el.innerHTML = `<div class="sp-head">${ph.av ? `<img class="sp-av" src="${esc(ph.av)}" alt="">` : ''}<div><b class="sp-num">${esc(n)}</b><span class="sp-name">${esc(t.nick || nickOf(n) || '')}</span>${t.city ? `<span class="sc-mute sc-small">${esc(t.city)}</span>` : ''}</div>
        <button type="button" class="sp-x" data-act="close" aria-label="Close">&times;</button></div>
      <div class="sp-body">${photo}${rating}${window.pitScout ? window.pitScout.panelHTML(n, evKey()) : ''}${scoutBlock}${xSec}${fsSec}${entSec}${sbSec}${tbaSec}${matches}</div>`;
    if (same) el.querySelector('.sp-body').scrollTop = prevScroll;
  }
  function openPanel(n) { S.panel = n && S.panel !== n ? n : (n ? n : null); rPanel(); view.querySelectorAll('#scTable tr.sel').forEach(r => r.classList.remove('sel')); if (S.panel) { const r = view.querySelector(`#scTable tr[data-team="${S.panel}"]`); if (r) r.classList.add('sel'); } }

  function render() {
    const c = matchCtx();
    rBar(); rOurs(c); rTools(c); rPanel();
    S.sig = sigNow();
  }
  function renderData() { const c = matchCtx(); rOurs(c); rTools(c); rPanel(); S.sig = sigNow(); }
  const sigNow = () => { const c = matchCtx(); return [S.ver, S.wver, S.loading, lastMatches.filter(done).length, c.next && c.next.key, S.sort.k, S.sort.d, S.filter, S.pickBy, cfg.tpwMetric, JSON.stringify(cfg.xMetric || {}), S.panel, S.tool].join('|'); };
  let rq = 0; const soon = () => { if (!rq) rq = requestAnimationFrame(() => { rq = 0; compute(); renderData(); paintShares(); }); };

  // events
  view.addEventListener('click', e => {
    if (e.target.closest('[data-act="close"]')) { S.panel = null; rPanel(); view.querySelectorAll('#scTable tr.sel').forEach(r => r.classList.remove('sel')); return; }
    if (e.target.closest('[data-act="allm"]')) { S.allM = !S.allM; rOurs(matchCtx()); return; }
    const tl = e.target.closest('[data-tool]');
    if (tl) { S.tool = tl.dataset.tool; try { localStorage.setItem(TKEY, S.tool); } catch {} rTools(matchCtx()); S.sig = sigNow(); return; }
    const af = e.target.closest('[data-allf]'); if (af) { S.allF = af.dataset.allf; rTools(matchCtx()); return; }
    const rs2 = e.target.closest('[data-recsrc]'); if (rs2) { S.recF = Object.assign({ src:'all', who:'', q:'' }, S.recF, { src:rs2.dataset.recsrc }); rTools(matchCtx()); return; }
    const rw = e.target.closest('[data-recwho]'); if (rw) { const w = rw.dataset.recwho; S.recF = Object.assign({ src:'all', who:'', q:'' }, S.recF); S.recF.who = S.recF.who === w ? '' : w; rTools(matchCtx()); return; }
    if (e.target.closest('[data-act="recload"]')) { load(); return; }
    const cr = e.target.closest('[data-cmprm]'); if (cr) { S.cmp = (S.cmp || []).filter(n => n !== cr.dataset.cmprm); rTools(matchCtx()); return; }
    const act = e.target.closest('[data-act]'), A = act && act.dataset.act, c0 = matchCtx();
    if (A === 'cmpnext') { const sd = c0.next && sidesOf(c0.next, c0.us); S.cmp = sd ? sd.ours.concat(sd.theirs).map(num) : [c0.us]; rTools(c0); return; }
    if (A === 'allpick') { S.pickAll = !S.pickAll; rTools(c0); return; }
    if (A === 'printpick') { printPick(); return; }
    if (A === 'printbrief') { const m = briefMatch(c0).m; if (m) printSheet(`<h1>Match briefing &middot; Team ${esc(c0.us)}</h1>` + briefHTML(c0, m)); return; }
    if (A === 'cmpclear') { S.cmp = []; rTools(c0); return; }
    if (A === 'allynext') { S.ally = null; rTools(c0); return; }
    if (A === 'allyswap') { S.ally = { A:S.ally.B, B:S.ally.A }; rTools(c0); return; }
    if (A === 'allypick') { freshPick(); const best = ranking(c0.us, Object.keys(pick.order).length ? 'mine' : 'pow').filter(stillOpen).slice(0, 2).map(t => t.n);
      S.ally = { A:[c0.us].concat(best), B:(S.ally || { B:['', '', ''] }).B }; rTools(c0); return; }
    const om = e.target.closest('[data-openm]');
    if (om && !e.target.closest('[data-team]')) { const k = om.dataset.openm; S.openM = S.openM === k ? '' : k; rOurs(matchCtx()); S.sig = sigNow(); return; }
    const sx = e.target.closest('.sx[data-src]');
    if (sx && !e.target.closest('input,label,select')) { const id = sx.dataset.src; W[id].on = !on(id); saveW(); compute(); render(); return; }
    const th = e.target.closest('[data-sort]');
    if (th) { const k = th.dataset.sort, col = COLS.find(x => x[0] === k); S.sort = S.sort.k === k ? { k, d:-S.sort.d } : { k, d:col[3] }; rTools(matchCtx()); S.sig = sigNow(); return; }
    const pk = e.target.closest('[data-pick]');
    if (pk) { pickAct(pk.dataset.pick, pk.dataset.t); return; }
    if (e.target.closest('[data-act="find"]')) {
      S.filter = ''; rTools(matchCtx());
      const row = view.querySelector('#scTable tr.us'); if (row) row.scrollIntoView({ block:'center' });
      return;
    }
    const tm = e.target.closest('[data-team]');
    if (tm) { const n = tm.dataset.team; if (tm.tagName === 'TR' && S.panel === n) openPanel(null); else { S.panel = n; openPanel(n); } }
  });
  view.addEventListener('keydown', e => {
    e.stopPropagation();   // typing in the filter must not trigger shortcuts
    if (e.key === 'Escape' && S.panel) { S.panel = null; rPanel(); return; }
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.sx[data-src], #scTable tr[data-team], [data-openm]')) { e.preventDefault(); e.target.click(); }
  });
  view.addEventListener('input', e => {
    const w = e.target.closest('[data-w]');
    if (w) { W[w.dataset.w].w = +w.value; saveW(); soon(); return; }
    if (e.target.matches('[data-past]')) { W.past.auto = false; W.past.c = +e.target.value; const a = view.querySelector('[data-auto]'); if (a) a.checked = false; saveW(); soon(); return; }
    if (e.target.id === 'scRecQ') { S.recF = Object.assign({ src:'all', who:'', q:'' }, S.recF, { q:e.target.value.trim() }); const pos = e.target.selectionStart; rTools(matchCtx()); const i = $('scRecQ'); if (i) { i.focus(); try { i.setSelectionRange(pos, pos); } catch {} } return; }
    if (e.target.id !== 'scFilter') return;
    S.filter = e.target.value; const pos = e.target.selectionStart;
    rTable(matchCtx()); const f = $('scFilter'); f.focus(); try { f.setSelectionRange(pos, pos); } catch {}
    S.sig = sigNow();
  });
  view.addEventListener('change', e => {
    if (e.target.matches('[data-pnote]')) {
      if (window.pageLocked && window.pageLocked('data')) return;
      freshPick(); const n = e.target.dataset.pnote, v = e.target.value.trim().slice(0, 160);
      if (v) pick.notes[n] = v; else delete pick.notes[n];
      savePick(); return;
    }
    if (e.target.id === 'scCmpAdd') { const n = (e.target.value.match(/\d{1,5}/) || [])[0]; if (n && S.t[n]) { S.cmp = (S.cmp || []).filter(x => x !== n).concat(n).slice(-6); rTools(matchCtx()); setTimeout(() => { const i = $('scCmpAdd'); if (i) i.focus(); }, 0); } else if (n) e.target.value = ''; return; }
    if (e.target.matches('[data-ally]')) { const k = e.target.dataset.ally, n = (e.target.value.match(/\d{1,5}/) || [''])[0]; S.ally[k[0]][+k[1]] = n; rTools(matchCtx()); return; }
    if (e.target.matches('[data-auto]')) { W.past.auto = e.target.checked; if (!W.past.auto) W.past.c = Math.round(S.c * 100); saveW(); compute(); render(); return; }
    if (e.target.matches('[data-w],[data-past]')) { compute(); render(); return; }   // slider let go: rebuild everything once
    const s = e.target.closest('[data-sel]'); if (!s) return;
    if (s.dataset.sel === 'metric') { cfg.tpwMetric = s.value; persist(); compute(); render(); }
    else if (s.dataset.sel.startsWith('x:')) { cfg.xMetric = Object.assign({}, cfg.xMetric, { [s.dataset.sel.slice(2)]:s.value }); persist(); compute(); render(); }
    else if (s.dataset.sel === 'pickBy') { S.pickBy = s.value; S.pickChosen = true; rTools(matchCtx()); }
    else if (s.dataset.sel === 'brief') { S.briefM = s.value; rTools(matchCtx()); }
  });

  // entries, a config or an imported file changed (here, or synced from another device)
  addEventListener('qr-changed', () => {
    if (!scoutOpen || !S.loaded || S.loading || !cfg.key || !evKey() || !window.scoutApps || window.scoutApps.raw() === S.xraw) return;
    compute(); render();
  });
  addEventListener('scoutapps-changed', () => window.scoutInvalidate());
  addEventListener('fs-changed', () => {
    if (!S.loaded || S.loading) return;
    const a = document.activeElement; if (a && view.contains(a) && a.matches('input[type=range],select')) return;   // the 5 second check picks it up
    compute(); if (scoutOpen) render();
  });
  addEventListener('pit-changed', () => { if (scoutOpen && S.loaded && !S.loading) { rPanel(); if (['brief', 'compare', 'pick'].indexOf(S.tool) >= 0) rTools(matchCtx()); } });
  addEventListener('adm-changed', () => { if (scoutOpen && S.loaded && !S.loading) rTools(matchCtx()); });

  function setOpen(v) {
    scoutOpen = !!v; view.hidden = !scoutOpen; syncViewTabs(); syncHH();
    if (!scoutOpen) return;
    if (!S.loaded || S.ctx !== ctxKey()) load(); else render();
  }
  // hover EPA, OPR, DPR or CCWM anywhere on the site: what it means and how it looks at this event
  const STATS = {
    epa:['EPA', 'Expected Points Added', 'How many points Statbotics expects this team to add to its alliance in a match. It updates after every match.', 'Higher is better.', t => t.epa],
    fs:['FieldScout EPA', 'Projected Expected Points Added', 'How many points FieldScout expects this team to add to its alliance in a match, based on what scouts recorded.', 'Higher is better.', t => t.fsEPA],
    opr:['OPR', 'Offensive Power Rating', 'About how many points this team adds to its alliance per match, worked out from the alliance scores at the event. It is a rough guess until teams have played several matches.', 'Higher is better.', t => t.opr],
    dpr:['DPR', 'Defensive Power Rating', 'About how many points opponents score when this team is on the field. A low number can mean good defense, or just weaker opponents.', 'Lower is better.', t => t.dpr],
    ccwm:['CCWM', 'Calculated Contribution to Winning Margin', 'OPR minus DPR: about how many points this team adds to the winning margin.', 'Higher is better.', t => t.ccwm]
  };
  const tipEl = document.createElement('div'); tipEl.id = 'statTip'; tipEl.setAttribute('role', 'tooltip'); tipEl.setAttribute('popover', 'manual'); document.body.appendChild(tipEl);   // a popover shows above open dialogs
  let tipT = 0, tipKey = '';
  const tipHide = () => { clearTimeout(tipT); tipKey = ''; try { tipEl.hidePopover(); } catch {} };
  const statIn = (txt, w) => { const k = w.toLowerCase(); return k === 'epa' && /\b(FS|FieldScout|Projected)\b/i.test(txt) ? 'fs' : k; };
  function statAt(el, x, y) {   // the stat under the pointer: { k, team }
    const td = el.closest('td'), tr = td && td.closest('tr[data-team]');
    if (tr && td.closest('#scTable')) { const h = td.closest('table').tHead.rows[0].cells[td.cellIndex], k = h && h.dataset.sort; return STATS[k] ? { k, team:tr.dataset.team } : null; }
    const pv = el.tagName === 'B' && el.previousElementSibling, lab = pv && pv.tagName === 'SPAN' && pv.textContent.length < 40 && /\b(EPA|OPR|DPR|CCWM)\b/.exec(pv.textContent);
    if (lab) return { k:statIn(pv.textContent, lab[1]) };   // the number beside a label
    for (const nd of el.childNodes) {
      if (nd.nodeType !== 3 || nd.data.length > 1500) continue;
      for (const m of nd.data.matchAll(/\b(EPA|OPR|DPR|CCWM)\b/g)) {
        const r = document.createRange(); r.setStart(nd, m.index); r.setEnd(nd, m.index + m[1].length);
        if (nd.data.trim().length < 32 || [...r.getClientRects()].some(b => x >= b.left - 3 && x <= b.right + 3 && y >= b.top - 3 && y <= b.bottom + 3)) return { k:statIn(nd.data.slice(Math.max(0, m.index - 14), m.index), m[1]) };
      }
    }
    return null;
  }
  function tipShow(h, x, y) {
    const [ab, full, what, dir, get] = STATS[h.k], low = h.k === 'dpr';
    const vs = Object.values(S.t).map(t => [t.n, get(t)]).filter(v => v[1] != null && isFinite(v[1])).sort((a, b) => low ? a[1] - b[1] : b[1] - a[1]);
    const mine = h.team && vs.findIndex(v => v[0] === h.team), avg = vs.reduce((a, v) => a + v[1], 0) / vs.length;
    tipEl.innerHTML = `<b>${ab}: ${full}</b><p>${what} <strong>${dir}</strong></p>` + (vs.length > 1 ? `<small>${mine >= 0 && h.team ? `Team ${esc(h.team)}: ${fmt(vs[mine][1])}, ${low ? 'lowest' : 'highest'} #${mine + 1} of ${vs.length}<br>` : ''}At this event: average ${fmt(avg)}, best ${fmt(vs[0][1])} (team ${esc(vs[0][0])})</small>` : '');
    try { tipEl.showPopover(); } catch { return; }
    const w = tipEl.offsetWidth, ht = tipEl.offsetHeight;
    tipEl.style.left = Math.max(8, Math.min(innerWidth - w - 8, x + 12)) + 'px'; tipEl.style.top = (y + 18 + ht > innerHeight - 8 ? Math.max(8, y - ht - 12) : y + 18) + 'px';
  }
  document.addEventListener('mousemove', e => {
    const h = e.target instanceof Element && !e.buttons ? statAt(e.target, e.clientX, e.clientY) : null, k = h ? h.k + '|' + (h.team || '') : '';
    if (k === tipKey) return;
    tipHide(); if (!h) return;
    tipKey = k; tipT = setTimeout(() => tipShow(h, e.clientX, e.clientY), 250);
  }, { passive:true });
  document.addEventListener('mouseleave', tipHide); addEventListener('scroll', tipHide, { capture:true, passive:true }); addEventListener('keydown', tipHide);
  window.scoutSet = setOpen;
  window.scoutReload = () => load();
  window.scoutInvalidate = () => { S.loaded = false; S.ctx = ''; if (scoutOpen) load(); };
  window.scoutRender = () => { if (scoutOpen && S.loaded) render(); };
  setInterval(() => {
    if (!scoutOpen || S.loading || document.hidden) return;
    if (Date.now() - S.loadedAt > 60000) { load(); return; }
    if (sigNow() !== S.sig || Date.now() % 20000 < 5000) { const a = document.activeElement; if (a && view.contains(a) && a.matches('input[type=range],select')) return; compute(); render(); }
  }, 5000);
})();

