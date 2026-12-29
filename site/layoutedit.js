// CUSTOM LAYOUTS: move, resize, hide and add the boxes of a tab. Saved on this device only, per tab, per screen number and per orientation.
// Nothing in the page is moved: a small style sheet places the boxes on a fine grid. A tab without a saved layout is left alone.
// Two kinds of tab: 'fit' fills the window (its rows share the height, boxes always tile it), 'flow' scrolls (2px rows, boxes stack upwards).
(() => {
  const KEY = 'frcTracker.tablayout.v1', SNAPK = 'frcTracker.lesnap.v1', COLS = 480, ROWS = 240, U = 2, WIDE = 820, KX = 10, KY = 5, KU = 16, NEAR = 10;   // KX, KY, KU: one key press; NEAR: how close (px) an edge has to be to snap
  const D = document, B = D.body, q = (id) => D.getElementById(id);
  // box: [id, name, selector, options]. Options: w/h smallest size in px, grow (height always follows the content), fixed (starts with a set height),
  // x (an extra box from boxes.js, only there when somebody added it), side (joins as a column on the right when it is switched on), pin (always full width on top, not editable), stick (its column stays free below it so it can follow the scroll)
  const TABS = {
    match:{ name:'Match Tracker', mode:'fit', m:4, slot:'m', view:'#main', root:'#main', flat:'.side', strips:['#safety', '#nxNews'], host:['next', 'teams', 'cur'], ex:['ours', 'rank', 'opp', 'clock', 'fix', 'bat'], boxes:[
      ['stream', 'Video', '#stream', { w:300, h:170 }], ['next', 'Next match', '#nextCard', { w:200, h:130 }], ['cur', 'On the field now', '#curCard', { w:180, h:90 }],
      ['teams', 'Teams', '#teamsCard', { w:230, h:150 }], ['chk', 'Checklist', '#chk', { w:100, h:150, side:130 }], ['safe', 'Safety', '#safety', { w:150, h:50 }]] },
    prac:{ name:'Practice view', m:5, view:'#pracView', root:'#pracView .pv-wrap', flat:'.pv-mid', ex:['ours', 'rank', 'clock'], boxes:[
      ['head', 'Title', '[data-sec="head"]', { w:300 }], ['top', 'Next practice match', '[data-sec="top"]', { w:560 }], ['insp', 'Inspection', '[data-sec="insp"]', { w:200 }], ['tests', 'Things to test', '[data-sec="tests"]', { w:280 }],
      ['fix', 'Fix list', '[data-sec="fix"]', { w:240 }], ['drive', 'Drive team', '[data-sec="drive"]', { w:200 }], ['bat', 'Battery', '[data-sec="bat"]', { w:200 }], ['list', 'Practice matches', '[data-sec="list"]', { w:420 }], ['foot', 'Notes', '[data-sec="foot"]', { w:300 }]] },
    pit:{ name:'Pit Map', mode:'fit', m:4, shadow:'pitHost', view:'main', root:'main', flat:'#side', boxes:[
      ['map', 'Map', '#mapWrap', { w:320, h:220 }], ['next', 'Next match', '#nextCard', { w:200, h:90 }], ['sel', 'Selected team', '#selCard', { w:200, h:90 }], ['leg', 'Legend', '#legCard', { w:180, h:80 }]] },
    pitparts:{ name:'Pit Map, part requests', mode:'fit', m:4, shadow:'pitHost', view:'main', root:'main', flat:'#side', boxes:[
      ['map', 'Map', '#mapWrap', { w:320, h:220 }], ['parts', 'Part requests', '#partsCard', { w:220, h:120 }]] },
    scout:{ name:'Data', m:5, view:'#scoutView', root:'#scoutView .sc-wrap', ex:['ours', 'rank', 'clock', 'fix', 'bat'], boxes:[['ours', 'Our next match', '#scOurs', { w:420 }], ['tools', 'Tools', '#scTools', { w:460 }]] },
    chk:{ name:'Checklists', m:5, view:'#ckView', root:'#ckView .ck-wrap', ex:['ours', 'opp', 'clock', 'bat'], boxes:[
      ['list', 'Pit checklist', '.sc-card:nth-child(1)', { w:320 }], ['fix', 'Fix list', '.sc-card:nth-child(2)', { w:300 }], ['rem', 'Team reminders', '.sc-card:nth-child(3)', { w:320 }]] },
    bat:{ name:'Batteries', m:4, view:'#batView', root:'#batView .bt-main', flat:'.bt-col', css:'#batView .bt-wrap { height:auto !important; }', ex:['ours', 'clock', 'fix'], boxes:[
      ['beak', 'Battery Beak', '.bt-sec-beak', { w:330 }], ['robot', 'On the robot', '.bt-sec-robot', { w:300, h:150, fixed:1 }], ['rank', 'Battery rankings', '.bt-col:nth-child(2) > .sc-card:nth-child(1)', { w:280, h:130, fixed:1 }],
      ['perf', 'Match performance', '.bt-col:nth-child(2) > .sc-card:nth-child(2)', { w:360, h:260, fixed:1 }], ['charger', 'Charger', '.bt-sec-charger', { w:240, h:130, fixed:1 }], ['stored', 'Stored', '.bt-sec-stored', { w:240, h:130, fixed:1 }]] },
    bot:{ name:'Robot Stats', m:5, view:'#botView', root:'#botView .bt-wrap', boxes:[
      ['top', 'Overview', '#btTop', { w:620 }], ['fuel', 'Fuel path', '#btFuel', { w:620 }], ['body', 'Body and range', '#btBody', { w:620 }], ['caps', "Can and can't", '#btCaps', { w:320 }],
      ['play', 'Auto and endgame', '#btPlay', { w:620 }], ['team', 'Drive team and pit', '#btTeam', { w:460 }], ['sheet', 'Full pit sheet', '#btSheet', { w:460 }]] },
    rob:{ name:'Robot Stats', m:5, view:'#robView', root:'#robView .rv-wrap', flat:':is(.rv-hero,.rv-secs)', boxes:[
      ['bar', 'Edit bar', '.rv-bar', { w:300 }], ['photo', 'Photo', '.rv-photo', { w:320 }], ['tiles', 'Robot facts', '.rv-tiles', { w:320 }],
      ['score', 'How it scores', '.rv-sec:nth-child(1)', { w:240 }], ['strong', 'Strengths', '.rv-sec:nth-child(2)', { w:240 }], ['notes', 'Notes', '.rv-sec:nth-child(3)', { w:240 }]] },
    team:{ name:'Team Hub', m:5, view:'#teamView', root:'#teamView .tm-grid', flat:'.tm-col', ex:['ours', 'rank', 'clock'], boxes:[
      ['mem', 'Team', '#tmMembers', { w:380 }], ['phone', 'Open on a phone', '#tmPhone', { w:320 }], ['inv', 'Family links', '#tmInv', { w:320 }], ['dev', 'This device', '#tmDevice', { w:300 }], ['hist', 'Change history', '#tmHistCard', { w:460 }]] },
    drive:{ name:'Schedule, Drive', m:6, view:'#driveView', root:'#driveView .dv-wrap', boxes:[['grid', 'Drive team', '.dg-main', { w:560, grow:1 }], ['plan', 'Match plan', '.dv-side', { w:260, grow:1 }]] },
    sdPit:{ name:'Schedule, Pit', m:6, view:'#driveView', root:'#driveView .st-two', boxes:[['pool', 'Names', ':not(.st-main):not(.st-brush)', { w:220, grow:1, stick:1 }], ['main', 'Pit schedule', '.st-main', { w:560, grow:1 }]], kids:1 },
    sdScout:{ name:'Schedule, Scouting', m:6, view:'#driveView', root:'#driveView .st-scout', boxes:[['brush', '', '.st-brush', { pin:1 }], ['pool', 'Names', '.st-side', { w:220, grow:1, stick:1 }], ['main', 'Scouting schedule', '.st-main', { w:560, grow:1 }]], kids:1 },
    sdPeople:{ name:'Schedule, People', m:6, view:'#driveView', root:'#driveView .st-ppl', css:'#driveView .st-ppl { max-width:none !important; }', boxes:[['add', 'Add people', '#stAddCard', { w:300, grow:1 }], ['list', 'People', '#stPplCard', { w:520, grow:1 }]] }
  };
  for (const k in TABS) { const t = TABS[k]; t.key = k; t.slot = t.slot || 't'; t.by = {}; (t.ex || []).forEach(x => t.boxes.push(['x_' + x, xBoxes.KINDS[x].name, '.xb-' + x, { w:t.mode ? 200 : 260, h:100, x }])); t.boxes = t.boxes.map(([id, name, sel, o]) => (t.by[id] = { id, name, sel, o })); }
  const clone = o => JSON.parse(JSON.stringify(o)), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const xhit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w, yhit = (a, b) => a.y < b.y + b.h && b.y < a.y + a.h;

  // which tab is open
  const pitH = q('pitHost'), root = t => t.shadow ? pitH.shadowRoot : D;
  function keyOf(t) {   // tab name (as used by the Layout list) to the name its custom layout is saved under
    if (t === 'pit') return pitH.getAttribute('data-mode') === 'parts' ? 'pitparts' : 'pit';
    if (t === 'bot') return window.robIsOpen && window.robIsOpen() ? 'rob' : 'bot';
    if (t === 'drive') return layKey('drive');
    return TABS[t] ? t : '';
  }
  const curKey = () => { if (B.classList.contains('fanon')) return ''; const v = B.dataset.view || 'match'; return v === 'match' && window.pracIsOn && window.pracIsOn() ? 'prac' : keyOf(v); };
  const allowed = () => innerWidth > WIDE && !B.classList.contains('ob-tour');

  // saved layouts
  const slotName = k => (SCR || 0) + '|' + k + '|' + (isPort() ? 'port' : 'land');
  function readAll() { try { const o = JSON.parse(localStorage.getItem(KEY)); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch { return {}; } }
  let all = readAll();
  function clean(t, e) {   // anything damaged or out of range means: use the normal layout
    if (!e || typeof e !== 'object' || (e.v !== 1 && e.v !== 2) || !e.it || typeof e.it !== 'object') return null;
    const it = {}, int = (v, a, b) => Number.isInteger(v) && v >= a && v <= b, fit = t.mode === 'fit', up = e.v === 1 ? [40, fit ? 5 : 4] : [1, 1];   // version 1 used a coarser grid
    for (const b of t.boxes) { let r = e.it[b.id]; if (r === undefined || b.o.pin) continue; if (Array.isArray(r)) r = r.map((n, i) => n * up[i % 2]);
      if (!Array.isArray(r) || !int(r[0], 0, COLS - 1) || !int(r[2], 1, COLS) || r[0] + r[2] > COLS || !int(r[1], 0, fit ? ROWS - 1 : 400000) || !int(r[3], fit ? 1 : 0, fit ? ROWS : 8000) || (fit && r[1] + r[3] > ROWS)) return null;
      it[b.id] = { x:r[0], y:r[1], w:r[2], h:r[3] }; }
    const ids = Object.keys(it); if (Array.isArray(e.off)) e.off.forEach(i => { if (typeof i === 'string' && Object.hasOwn(t.by, i) && !t.by[i].o.pin && !it[i]) it[i] = { off:1 }; });   // boxes somebody hid on purpose
    if (!ids.length) return null;
    if (fit) for (const a of ids) for (const b of ids) if (a < b && !t.by[a].o.side && !t.by[b].o.side && hit(it[a], it[b])) return null;
    return { on:e.on !== false, it };
  }
  const saved = (k, name) => TABS[k] ? clean(TABS[k], all[name || slotName(k)]) : null;
  function store(name, val) {   // another window may have saved its own screen in the meantime, so read first
    all = readAll(); if (val) all[name] = val; else delete all[name];
    try { if (Object.keys(all).length) localStorage.setItem(KEY, JSON.stringify(all)); else localStorage.removeItem(KEY); return true; } catch { return false; }
  }
  const offs = it => Object.keys(it).filter(id => it[id].off), plc = it => Object.keys(it).filter(id => !it[id].off);
  const pack1 = (it, on) => ({ v:2, on, off:offs(it), it:Object.fromEntries(plc(it).map(id => [id, [it[id].x, it[id].y, it[id].w, it[id].h]])) });

  // geometry: tabs that fill the window
  const ints = (v, max) => { const n = v.length, r = []; v.forEach((e, i) => { r[i] = Math.max(Math.round(e), i ? r[i - 1] + 1 : 0); }); for (let i = n - 1; i >= 0; i--) r[i] = Math.min(r[i], max - (n - 1 - i)); return r[0] < 0 ? null : r; };
  function grow(R, ok) {   // let boxes take over free cells (all of them, or only the ones in ok) so no hole is left
    const ids = Object.keys(R), busy = new Uint8Array(COLS * ROWS), at = (x, y) => y * COLS + x, mark = r => { for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) busy[at(x, y)] = 1; };
    ids.forEach(i => mark(R[i]));
    const free = (x0, y0, w, h) => { if (x0 < 0 || y0 < 0 || x0 + w > COLS || y0 + h > ROWS) return false; for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (busy[at(x, y)] || (ok && !ok(x, y))) return false; return true; };
    for (let go = true, n = 0; go && n < 900; n++) { go = false;
      for (const i of ids) { const r = R[i];
        if (free(r.x, r.y + r.h, r.w, 1)) r.h++; else if (free(r.x, r.y - 1, r.w, 1)) { r.y--; r.h++; } else if (free(r.x + r.w, r.y, 1, r.h)) r.w++; else if (free(r.x - 1, r.y, 1, r.h)) { r.x--; r.w++; } else continue;
        mark(r); go = true; } }
    return R;
  }
  function squeeze(R, side, size) {   // make room for a full-length strip on one side by scaling the rest
    const hor = side === 'l' || side === 'r', a = hor ? 'x' : 'y', s = hor ? 'w' : 'h', max = hor ? COLS : ROWS, to = max - size, off = side === 'l' || side === 't' ? size : 0;
    const E = [...new Set([0, max, ...Object.values(R).flatMap(r => [r[a], r[a] + r[s]])])].sort((x, y) => x - y), I = ints(E.map(e => e * to / max), to); if (!I) return null;
    const m = new Map(E.map((e, i) => [e, I[i] + off])), out = {}; for (const i in R) { const r = R[i], p = m.get(r[a]), e = m.get(r[a] + r[s]); out[i] = Object.assign({}, r, { [a]:p, [s]:e - p }); }
    return { R:out, strip:hor ? { x:side === 'l' ? 0 : to, y:0, w:size, h:ROWS } : { x:0, y:side === 't' ? 0 : to, w:COLS, h:size } };
  }
  const plain = ids => { const R = {}, n = ids.length - 1; ids.forEach((id, i) => { R[id] = !n ? { x:0, y:0, w:COLS, h:ROWS } : i ? { x:360, y:Math.round((i - 1) * ROWS / n), w:120, h:Math.round(i * ROWS / n) - Math.round((i - 1) * ROWS / n) } : { x:0, y:0, w:360, h:ROWS }; }); return R; };
  function shown(a, vis) {   // the saved places turned into what is really on screen: hidden boxes give their space away, new ones get some
    const t = a.t, R = {}, late = [];
    vis.forEach(id => { const r = a.it[id]; if (!r || Object.keys(R).some(o => hit(R[o], r))) late.push(id); else R[id] = Object.assign({}, r); });
    const gone = plc(a.it).filter(id => !vis.includes(id)).map(id => a.it[id]);
    let out = gone.length ? grow(R, (x, y) => gone.some(r => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h)) : R;
    late.forEach(id => { const side = t.by[id].o.side, s = side ? squeeze(out, 'r', clamp(Math.ceil(side / a.cw), 40, 160)) : squeeze(out, 'b', 50); if (s) { out = s.R; out[id] = s.strip; } else out = plain(vis); });
    return out;
  }
  const minOf = (a, id, r) => { const o = a.t.by[id].o, w = Math.ceil(((o.w || 160) + 2 * a.t.m) / a.cw), h = Math.ceil(((o.h || 90) + 2 * a.t.m) / a.ch); return { w:Math.min(w, r ? r.w : COLS), h:Math.min(h, r ? r.h : ROWS) }; };
  const okSize = (a, id, r) => { const m = minOf(a, id); return r.w >= m.w && r.h >= m.h; };
  const okNear = (a, id, r, r0) => { const m = minOf(a, id); return r.w >= Math.min(m.w, Math.floor(r0.w * .8)) && r.h >= Math.min(m.h, Math.floor(r0.h * .8)); };   // a box that was already small may give up a little more
  function line(a, R0, id, edge, to) {   // drag one edge: every box that touches that line follows, so nothing overlaps and no gap opens
    const hor = edge === 'r' || edge === 'l', p = hor ? 'x' : 'y', s = hor ? 'w' : 'h', cross = hor ? yhit : xhit, max = hor ? COLS : ROWS, R = clone(R0), r = R[id], L = edge === 'r' || edge === 'b' ? r[p] + r[s] : r[p];
    if (L <= 0 || L >= max) return R0;
    const bef = new Set(), aft = new Set(); (edge === 'r' || edge === 'b' ? bef : aft).add(id);
    for (let go = true; go;) { go = false; for (const i in R) { const c = R[i];
      if (!bef.has(i) && c[p] + c[s] === L && [...aft].some(j => cross(R[j], c))) { bef.add(i); go = true; }
      if (!aft.has(i) && c[p] === L && [...bef].some(j => cross(R[j], c))) { aft.add(i); go = true; } } }
    let lo = 0, hi = max; bef.forEach(i => { lo = Math.max(lo, R[i][p] + minOf(a, i, R[i])[s]); }); aft.forEach(i => { hi = Math.min(hi, R[i][p] + R[i][s] - minOf(a, i, R[i])[s]); });
    to = clamp(to, Math.min(lo, L), Math.max(hi, L)); if (to === L) return R0;
    bef.forEach(i => { R[i][s] = to - R[i][p]; }); aft.forEach(i => { const e = R[i][p] + R[i][s]; R[i][p] = to; R[i][s] = e - to; });
    for (const i in R) for (const j in R) if (i < j && hit(R[i], R[j])) return R0;
    return R;
  }
  const swap = (a, R0, i, j) => { const R = clone(R0), k = R[i]; R[i] = R[j]; R[j] = k; return okSize(a, i, R[i]) && okSize(a, j, R[j]) ? R : null; };
  function drop(a, R0, id, px, py) {   // px, py in cells: where the pointer is
    const rest = clone(R0); delete rest[id]; if (!Object.keys(rest).length) return R0;
    const ex = 22 / a.cw, ey = 36 / a.ch, m = minOf(a, id), me = R0[id], side = px < ex ? 'l' : px > COLS - ex ? 'r' : py < ey ? 't' : py > ROWS - ey ? 'b' : '';
    if (side) { const hor = side === 'l' || side === 'r', base = grow(rest), lo = hor ? m.w : m.h;
      for (let n = hor ? clamp(me.w, lo, Math.max(lo, 160)) : clamp(me.h, lo, Math.max(lo, 90)); n >= lo; n--) {   // a slimmer strip when the others would get too small
        const s = squeeze(base, side, n); if (s && Object.keys(s.R).every(i => okNear(a, i, s.R[i], R0[i]))) { s.R[id] = s.strip; return s.R; } }
      return null; }
    const over = Object.keys(R0).find(i => { const r = R0[i]; return px >= r.x && px < r.x + r.w && py >= r.y && py < r.y + r.h; });
    if (!over || over === id) return R0;
    const T0 = R0[over], u = (px - T0.x) / T0.w, v = (py - T0.y) / T0.h;
    if (Math.abs(u - .5) < .2 && Math.abs(v - .5) < .2) return swap(a, R0, id, over);
    const R = grow(rest), T = R[over], d = [['l', u], ['r', 1 - u], ['t', v], ['b', 1 - v]].sort((x, y) => x[1] - y[1])[0][0], hor = d === 'l' || d === 'r', p = hor ? 'x' : 'y', s = hor ? 'w' : 'h';
    const mt = minOf(a, over), n = clamp(Math.min(me[s], Math.round(T[s] / 2)), m[s], T[s] - mt[s]), N = Object.assign({}, T, { [s]:n }); if (n < m[s] || T[s] - n < 1) return swap(a, R0, id, over);
    if (d === 'l' || d === 't') T[p] += n; else N[p] = T[p] + T[s] - n; T[s] -= n; R[id] = N;
    return okSize(a, id, N) && okSize(a, over, T) ? R : swap(a, R0, id, over);
  }

  // geometry: tabs that scroll
  function stack(L) {   // L is in order; each box goes as high as the ones before it allow
    const H = new Array(COLS).fill(0); L.forEach(r => { let y = 0; for (let x = r.x; x < r.x + r.w; x++) y = Math.max(y, H[x]); r.y = y; for (let x = r.x; x < r.x + r.w; x++) H[x] = y + r.n; }); return Math.max(...H);
  }
  function flow(a, vis) {   // current boxes as a list with real widths and heights (n = rows of 2px)
    let end = 360000; const L = [];
    vis.forEach(id => { const o = a.t.by[id].o; if (o.pin) { L.push({ id, x:0, y:-1, w:COLS, h:0 }); return; }
      const r = (a.it[id] && !a.it[id].off && a.it[id]) || { x:0, y:end++, w:Math.max(240, minOf(a, id).w), h:0 }, w = clamp(Math.max(r.w, minOf(a, id).w), 1, COLS); L.push({ id, x:Math.min(r.x, COLS - w), y:r.y, w, h:o.grow ? 0 : r.h }); });
    return L.sort((p, s) => p.y - s.y || p.x - s.x);
  }

  // placing the boxes
  const act = { m:null, t:null }, styles = {};
  const px = v => parseFloat(v) || 0;
  function sheet(t, text) {
    const id = t.shadow ? 'shadow' : t.slot; let s = styles[id];
    if (!s) { if (!text) return; s = styles[id] = D.createElement('style'); (t.shadow ? pitH.shadowRoot : D.head).appendChild(s); }
    if (s.textContent !== text) s.textContent = text;
  }
  const pre = t => t.shadow ? ':host([data-le]) ' : `body[data-le${t.slot}="${t.key}"][data-le${t.slot}][data-le${t.slot}] `;
  const boxSel = (t, b) => pre(t) + t.root + (t.kids ? ' > ' : ' ') + b.sel;
  const elOf = (t, b) => { const r = root(t).querySelector(t.root); return r && r.querySelector((t.kids ? ':scope > ' : '') + b.sel); };
  const seen = e => !!e && e.getClientRects().length > 0;
  function measure(a) {
    const r = root(a.t).querySelector(a.t.root); if (!seen(r)) return null;
    const cs = getComputedStyle(r), c = r.getBoundingClientRect(), l = c.left + px(cs.borderLeftWidth) + px(cs.paddingLeft), tp = c.top + px(cs.borderTopWidth) + px(cs.paddingTop);
    a.root = r; a.W = r.clientWidth - px(cs.paddingLeft) - px(cs.paddingRight); a.H = r.clientHeight - px(cs.paddingTop) - px(cs.paddingBottom); a.L = l; a.T = tp; a.cw = a.W / COLS; a.ch = a.t.mode === 'fit' ? a.H / ROWS : U;
    return a.W > 50 ? a : null;
  }
  const place = r => `grid-area:${r.y + 1} / ${r.x + 1} / span ${r.h} / span ${r.w} !important;`;
  const BASE = 'min-width:0 !important; max-width:none !important; order:0 !important; flex:none !important;';
  function head(t) {
    const P = pre(t), fit = t.mode === 'fit';
    return `${P}${t.root} { display:grid !important; grid-template-areas:none !important; grid-template-columns:repeat(${COLS},minmax(0,1fr)) !important; gap:0 !important; justify-content:stretch !important; ${fit
      ? `grid-template-rows:repeat(${ROWS},minmax(0,1fr)) !important; padding:4px !important; align-content:stretch !important;` : `margin-bottom:var(--lep,0px) !important; grid-template-rows:none !important; grid-auto-rows:${U}px !important; align-content:start !important; align-items:start !important; flex:none !important; height:auto !important;`} }\n`
      + (t.flat ? `${P}${t.root} ${t.flat} { display:contents !important; }\n` : '') + (t.css ? P + t.css + '\n' : '');
  }
  function paint(a) {
    const t = a.t; busy = true;
    try {
      extras(t, a.it);
      const els = t.boxes.map(b => [b, elOf(t, b)]), hid = offs(a.it).filter(id => !t.by[id].o.x).map(id => `${boxSel(t, t.by[id])} { display:none !important; }\n`).join('');
      if (a.hid !== hid) { a.hid = hid; a.css = a.wide = null; }
      sheet(t, (a.css = a.css || head(t) + hid));   // the grid itself first, so the measurements below are the right ones
      const vis = els.filter(x => seen(x[1]) && !(x[0].id === 'safe' && !a.it.safe)).map(x => x[0].id);   // a layout saved before the safety box could be moved keeps it as a strip
      a.els = els; watch(a);
      if (!vis.length || !measure(a)) return;
      a.vis = vis; const m = t.m; let css = head(t) + hid;
      if (t.mode === 'fit') {
        const R = a.R = shown(a, vis);
        vis.forEach(id => { const r = R[id], b = t.by[id], e = els.find(x => x[0].id === id)[1];
          if (id === 'stream') {   // the video keeps 16:9 in the middle of its place
            const cs = getComputedStyle(e), bx = px(cs.borderLeftWidth) + px(cs.borderRightWidth), by = px(cs.borderTopWidth) + px(cs.borderBottomWidth), aw = r.w * a.cw - 2 * m, ah = r.h * a.ch - 2 * m, w = Math.floor(Math.min(aw, (ah - by) * 16 / 9 + bx));
            css += `${boxSel(t, b)} { ${place(r)} ${BASE} margin:0 !important; min-height:0 !important; place-self:center !important; aspect-ratio:auto !important; width:${w}px !important; height:${Math.floor((w - bx) * 9 / 16 + by)}px !important; }\n`; return;
          }
          css += `${boxSel(t, b)} { ${place(r)} ${BASE} margin:${m}px !important; width:auto !important; height:auto !important; min-height:0 !important; max-height:none !important; place-self:stretch !important;${t.shadow && id !== 'map' ? ' overflow:auto !important;' : ''} }\n`; });
        if (a.it.safe && !a.it.safe.off && !vis.includes('safe')) css += `${boxSel(t, t.by.safe)} { ${place(a.it.safe)} ${BASE} margin:${m}px !important; }\n`;   // ready for when somebody is on safety again
        shapes(a);
        if (t.strips) css += strips(a, css);
      } else {
        const L = a.L1 = flow(a, vis), line = r => `${boxSel(t, t.by[r.id])} { grid-column:${r.x + 1} / span ${r.w} !important; ${BASE} margin:${m}px !important; width:auto !important; align-self:start !important; justify-self:stretch !important; ${r.h ? `height:${r.h * U - 2 * m}px !important; min-height:0 !important; overflow:auto !important;` : 'height:auto !important;'}`;
        const wide = css + L.map(r => line(r) + ' }').join('\n');
        if (a.wide !== wide) { a.wide = wide; sheet(t, wide); }   // widths changed: heights have to be read with the new widths
        L.forEach(r => { r.n = r.h || Math.max(1, Math.ceil((els.find(x => x[0].id === r.id)[1].offsetHeight + 2 * m) / U)); });
        const total = stack(L);
        css += L.map(r => { let n = r.n; if (t.by[r.id].o.stick) { const nx = L.filter(o => o !== r && o.y >= r.y + r.n && xhit(o, r)).map(o => o.y); n = (nx.length ? Math.min(...nx) : total) - r.y; } return line(r) + ` grid-row:${r.y + 1} / span ${n} !important; }`; }).join('\n');
      }
      sheet(t, css); a.css = css;
      if (t.key === 'match') { const c = a.R.chk, sig = c ? [c.w, c.h, Math.round(a.cw), Math.round(a.ch)].join() : ''; if (sig !== a.ck) { a.ck = sig; if (c && window.ckScale) window.ckScale(); } fitStage(); }
      if (t.shadow) { const sig = JSON.stringify(a.R.map) + Math.round(a.W) + 'x' + Math.round(a.H); if (sig !== a.mapSig) { a.mapSig = sig; dispatchEvent(new Event('resize')); } }
    } finally { busy = false; quiet(); if (ed && ed.a === a) frames(); }
  }
  const xel = {};
  function extras(t, it) {   // added boxes are made the first time they are used and wait hidden after that
    t.boxes.forEach(b => { if (!b.o.x) return; const id = t.key + b.id, on = !!it && !!it[b.id] && !it[b.id].off && xBoxes.can(b.o.x); let e = xel[id];
      if (!e) { if (!on) return; e = xel[id] = xBoxes.make(b.o.x); }
      const r = on && root(t).querySelector(t.root); if (r && e.parentNode !== r) r.appendChild(e);
      if (e.hidden === on) e.hidden = !on; if (on) xBoxes.draw(e); });
  }
  const SHAPE = { next:r => r >= 3.1 ? 'w3' : r >= 1.75 ? 'w2' : r <= .62 ? 't' : '', cur:r => r >= 2.2 ? 'w2' : r <= .62 ? 't' : '', teams:r => r >= 7 ? 'w2' : '', chk:r => r >= 1.2 ? 'w2' : '', safe:r => r >= 3.2 ? 'w2' : 'b' };
  function shapes(a) {   // wide boxes put their parts side by side, tall ones wrap: the style sheet does it from this mark
    for (const id in SHAPE) { const e = a.t.by[id] && elOf(a.t, a.t.by[id]), r = a.R[id]; if (!e) continue; const v = r && a.t.key === 'match' ? SHAPE[id]((r.w * a.cw - 2 * a.t.m) / (r.h * a.ch - 2 * a.t.m)) : ''; if ((e.dataset.les || '') !== v) { if (v) e.dataset.les = v; else delete e.dataset.les; } }
  }
  const quiet = () => { if (window.sbQuiet) sbQuiet(!!(act.m && act.m.it.stream && act.m.it.stream.off)); };
  function strips(a, css) {   // the safety reminder and the event news sit on top of a card and take their space from it only while they show
    const t = a.t, m = t.m, list = a.it.safe ? t.strips.slice(1) : t.strips, on = list.map(s => D.querySelector(s)).filter(seen); let cand = t.host.filter(id => a.R[id]); if (!cand.length) cand = Object.keys(a.R).filter(id => id !== 'safe').slice(-1); if (!cand.length) cand = Object.keys(a.R);
    if (!on.length) return list.map(s => `${pre(t)}#main ${s} { ${place(a.R[cand[0]])} ${BASE} align-self:start !important; margin:${m}px !important; }\n`).join('');   // ready for the moment one shows up
    const put = (h, off) => on.map((e, i) => `${pre(t)}#main #${e.id} { ${place(a.R[h])} ${BASE} align-self:start !important; justify-self:stretch !important; margin:${m + (off ? off[i] : 0)}px ${m}px 0 !important; }\n`).join('');
    const calc = h => { sheet(t, css + put(h)); let y = 0; const off = on.map(e => { const o = y; y += e.offsetHeight + 2 * m; return o; }); return { h, off, y, left:a.R[h].h * a.ch - 2 * m - y }; };
    let best = null; for (const h of cand) { const c = calc(h); if (!best || c.left > best.left) best = c; if (c.left >= t.by[h].o.h) { best = c; break; } }
    return put(best.h, best.off) + (best.h === 'stream' ? '' : `${boxSel(t, t.by[best.h])} { margin-top:${m + best.y}px !important; }\n`);
  }

  // keep up with changes
  let busy = false, raf = 0; const ro = window.ResizeObserver ? new ResizeObserver(() => later()) : { observe() {}, disconnect() {} }, mo = new MutationObserver(() => { sync(); if (act.t && !busy) later(); });
  const later = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; ['m', 't'].forEach(s => { if (act[s]) paint(act[s]); }); }); };
  let watched = [];
  function watch() {   // look at sizes and at boxes being redrawn; only while a custom layout is in use
    const W = []; ['m', 't'].forEach(s => { const a = act[s]; if (!a) return; const r = root(a.t).querySelector(a.t.root); if (r) W.push(r); (a.els || []).forEach(x => { if (x[1]) W.push(x[1]); }); (a.t.strips || []).forEach(x => W.push(D.querySelector(x))); });
    if (W.length === watched.length && W.every((e, i) => e === watched[i])) return;
    watched = W; ro.disconnect(); W.forEach(e => ro.observe(e));
  }
  function show(slot, t, it) {
    const old = act[slot]; if (!t && !old) return;
    const swapTab = !old || !t || old.t !== t; if (t && !swapTab && old.it === it) return;
    if (old && (!t || old.t.shadow !== t.shadow)) { if (old.t.shadow) pitH.removeAttribute('data-le'); sheet(old.t, ''); }
    if (old && swapTab) { extras(old.t, null); if (slot === 'm') D.querySelectorAll('[data-les]').forEach(e => { delete e.dataset.les; }); }
    act[slot] = t ? { t, it } : null;
    if (t) { B.setAttribute('data-le' + slot, t.key); if (t.shadow) pitH.setAttribute('data-le', t.key); paint(act[slot]); } else B.removeAttribute('data-le' + slot);
    if (!t) { watch(); quiet(); }
    if (swapTab && ((old && old.t.key === 'match') || (t && t.key === 'match'))) applyLook();   // the match screen's own layout rules step aside, or come back
    if (old && old.t.shadow && (!t || !t.shadow)) dispatchEvent(new Event('resize'));
  }
  let sig = '', queued = false;
  function sync(force) {
    const k = curKey(), ok = allowed();
    if (ed && (!ok || k !== ed.t.key || slotName(k) !== ed.name)) finish(true, true);
    const nm = ok && k ? slotName(k) : '', s2 = [ok, k, nm, slotName('match'), ed ? 1 : 0].join('~');
    if (s2 === sig && !force) return;
    sig = s2;
    if (!(ed && ed.t.slot === 'm')) { const e = ok ? saved('match') : null; show('m', e && e.on ? TABS.match : null, e && e.it); }
    if (!(ed && ed.t.slot === 't')) { const e = ok && k && k !== 'match' ? saved(k) : null; show('t', e && e.on ? TABS[k] : null, e && e.it); }
    window.leUI();
  }
  new MutationObserver(() => sync()).observe(B, { attributes:true, attributeFilter:['data-view', 'data-orient', 'class'] });
  new MutationObserver(() => sync()).observe(pitH, { attributes:true, attributeFilter:['data-mode'] });
  new MutationObserver(() => { if (q('dlg').open && ed) finish(true, true); }).observe(q('dlg'), { attributes:true, attributeFilter:['open'] });
  ['driveView', 'ckView', 'robView', 'botView', 'pracView'].forEach(id => { const v = q(id); if (v) mo.observe(v, { childList:true }); });
  addEventListener('resize', e => { if (e.isTrusted) sync(); });
  addEventListener('storage', e => { if (e.key === KEY || e.key === null) { all = readAll(); if (!ed) { sig = ''; sync(true); } } });
  addEventListener('pagehide', () => { if (ed) keep(); });

  // hooks for the Appearance menu and the match screen
  window.leRedraw = () => later();   // a feature was switched on or off: added boxes come and go with it
  window.leOn = k => !!(act.m && act.m.t.key === k) || !!(act.t && act.t.t.key === k);
  window.leWide = () => { const a = act.m, r = a && a.R && a.R.teams; return !!r && r.w * a.cw > r.h * a.ch * 1.6; };   // teams side by side when their box is wide
  window.leSaved = t => { if (!allowed()) return ''; const e = saved(keyOf(t)); return e ? e.on ? 'on' : 'off' : ''; };
  window.leUse = (t, on) => {
    const k = keyOf(t), nm = slotName(k), e = saved(k); if (!e) return;
    if (ed) finish(true);
    store(nm, pack1(e.it, on)); sync(true);
    if (on) showToast('Your custom layout is on for ' + TABS[k].name + '.', true); else showToast('Your custom layout for ' + TABS[k].name + ' is off, not deleted. To bring it back, pick "My custom layout" in the Appearance menu.', true);
  };
  window.leUI = () => {
    const g = q('leGrp'), k = curKey(); if (!g) return;
    if (!queued) { queued = true; queueMicrotask(() => { queued = false; sync(); }); }   // the screen number may have changed
    g.hidden = !(allowed() && k); const s = q('sSize'), c = window.leOn('match'); if (s) { s.disabled = c; s.title = c ? 'Your custom layout sets the video size' : ''; }
  };

  // editing
  let ed = null, lay = null, bar = null, drag = null, menu = null;
  function seed(t) {   // start from what is on screen now
    const a = { t, it:{} }; if (!measure(a)) return null;
    const L = t.boxes.filter(b => !b.o.pin).map(b => [b, elOf(t, b)]).filter(x => seen(x[1])).map(([b, e]) => { const r = e.getBoundingClientRect(), m = t.m; return { id:b.id, o:b.o, l:r.left - a.L - m, r:r.right - a.L + m, t:r.top - a.T - m, b:r.bottom - a.T + m }; });
    if (!L.length) return null;
    if (t.mode !== 'fit') { L.forEach(r => { const x = clamp(Math.round(r.l / a.cw), 0, COLS - 1), w = clamp(Math.round(r.r / a.cw) - x, 1, COLS - x); a.it[r.id] = { x, y:Math.max(0, Math.round(r.t / U)), w, h:r.o.fixed ? Math.max(1, Math.round((r.b - r.t) / U)) : 0 }; });
      L.sort((p, s) => p.l - s.l).forEach(r => { const o = a.it[r.id], end = o.x + o.w, w = minOf(a, r.id).w; if (o.w >= w || o.x + w >= COLS) return; o.w = w;   // a narrow column keeps its neighbour beside it
        L.forEach(n => { const p = a.it[n.id]; if (n !== r && p.x >= end && p.x < o.x + w && n.t < r.b && r.t < n.b) { const e = p.x + p.w; p.x = Math.min(o.x + w, e - 1); p.w = e - p.x; } }); });
      L.forEach(r => L.forEach(n => { const o = a.it[r.id], p = a.it[n.id], over = o.x + o.w - p.x; if (n !== r && p.x > o.x && over > 0 && over * a.cw < 24 && n.t < r.b && r.t < n.b) o.w -= over; }));   // side by side stays side by side
      return a.it; }
    const HH = Math.max(a.H, ...L.map(r => r.b)), lines = (vals, unit, tol, max) => {   // edges that nearly line up become one grid line
      const v = [0, max * unit, ...vals].map(e => clamp(e, 0, max * unit)).sort((p, s) => p - s), G = []; v.forEach(e => { const g = G[G.length - 1]; if (g && e - g[0] <= tol) g.push(e); else G.push([e]); });
      const I = ints(G.map((g, i) => i ? i === G.length - 1 ? max : g[0] / unit : 0), max); return I && (e => { e = clamp(e, 0, max * unit); return I[G.findIndex(g => e >= g[0] - .01 && e <= g[g.length - 1] + .01)]; }); };
    const fx = lines(L.flatMap(r => [r.l, r.r]), a.cw, 20, COLS), fy = lines(L.flatMap(r => [r.t, r.b]), HH / ROWS, 28, ROWS), R = {};
    if (fx && fy) L.forEach(r => { const x = fx(r.l), y = fy(r.t); R[r.id] = { x, y, w:fx(r.r) - x, h:fy(r.b) - y }; });
    const ids = L.map(r => r.id), bad = !fx || !fy || ids.some(i => !(R[i].w > 0 && R[i].h > 0) || ids.some(j => i < j && hit(R[i], R[j])));
    return level(a, grow(bad ? plain(ids) : R));
  }
  function level(a, R) {   // boxes that are nearly empty right now would start as slivers: share their column out more evenly
    const G = {}; for (const i in R) (G[R[i].x + '|' + R[i].w] = G[R[i].x + '|' + R[i].w] || []).push(i);
    Object.values(G).forEach(g => { g.sort((p, s) => R[p].y - R[s].y); const y0 = R[g[0]].y, tot = g.reduce((n, i) => n + R[i].h, 0), last = R[g[g.length - 1]]; if (g.length < 2 || last.y + last.h - y0 !== tot || g.every(i => okSize(a, i, R[i]))) return;
      const W = g.map(i => Math.max(R[i].h, minOf(a, i).h)), sum = W.reduce((p, s) => p + s, 0); let c = 0; const E = ints([0, ...W.map(w => (c += w) * tot / sum)], tot); if (E) g.forEach((i, n) => { R[i].y = y0 + E[n]; R[i].h = E[n + 1] - E[n]; }); });
    return R;
  }
  const now = () => JSON.stringify(ed.a.it);
  const merge = (it, R) => { const o = clone(it); for (const i in R) o[i] = { x:R[i].x, y:R[i].y, w:R[i].w, h:R[i].h }; return o; };
  const rects = () => { if (ed.t.mode === 'fit') return clone(ed.a.R); const o = {}; ed.a.L1.forEach(r => { if (!ed.t.by[r.id].o.pin) o[r.id] = Object.assign({}, r); }); return o; };
  function put(it) { ed.a.it = it; paint(ed.a); }
  function start() {
    const k = curKey(), t = TABS[k]; if (ed || !t || !allowed()) return;
    const name = slotName(k), s = saved(k); closeLook();
    if (k === 'match' && feat('drive') && !famSession()) B.classList.add('le-samp');   // shows a sample when nobody is on safety, so the box can be placed
    const n = t.boxes.filter(b => !b.o.pin && seen(elOf(t, b))).length;
    if (n < 1 || (n < 2 && !t.ex && !(s && offs(s.it).length))) { B.classList.remove('le-samp'); showToast('There is nothing to move here yet. Open this tab once it has content.'); return; }
    let it = s ? s.it : seed(t); if (!it) { B.classList.remove('le-samp'); return; }
    if (s && B.classList.contains('le-samp') && !it.safe) it = addSafe(t, it);
    ed = { t, name, undo:[], reset:!s, had:s, from:'' };
    build(); act[t.slot] = null; show(t.slot, t, it); ed.a = act[t.slot]; paint(ed.a);
    ed.a.it = merge(ed.a.it, rects()); act[t.slot].it = ed.a.it; ed.from = now(); ed.vis = ed.a.vis; frames(); say(''); sig = '';
    const f = lay.querySelector('.le-f'); if (f) f.focus({ preventScroll:true });
  }
  function addSafe(t, it) {   // older layouts had safety as a strip on top of another box: give it that same place as its own box
    const a = { t, it:clone(it) }, I = a.it; if (!measure(a)) return it;
    const n = Math.ceil((58 + 2 * t.m) / a.ch), h = t.host.find(i => I[i] && !I[i].off && I[i].h - n >= minOf(a, i).h);
    if (h) { I.safe = { x:I[h].x, y:I[h].y, w:I[h].w, h:n }; I[h].y += n; I[h].h -= n; } return I;
  }
  function keep() {   // write the layout being edited, unless it is still the normal one
    if (ed.reset) return store(ed.name, null);
    if (now() === ed.from && ed.had) return store(ed.name, pack1(ed.had.it, true));
    if (now() === ed.from) return true;
    return store(ed.name, pack1(ed.a.it, true));
  }
  function finish(save, auto) {
    if (!ed) return; if (drag) endDrag(false);
    const e = ed, changed = now() !== e.from || (e.reset && e.had), ok = save ? keep() : true; ed = null;
    lay.remove(); bar.remove(); lay = bar = menu = null; B.classList.remove('le-on', 'le-samp'); B.style.removeProperty('--lep'); e.lock.forEach(x => { x.inert = false; });
    if (e.scroll) e.scroll.removeEventListener('scroll', frames);
    show(e.t.slot, null); sig = ''; sync(true);
    if (!ok) showToast('This browser did not let the site save your layout.'); else if (auto && changed) showToast('Your new layout for ' + e.t.name + ' was saved.', true);
    if (!auto) q('btnLook').focus({ preventScroll:true });
  }
  const say = m => { if (bar) bar.querySelector('.le-msg').textContent = m || (ed.t.mode === 'fit' ? 'Drag a box by its name onto another box: the middle swaps them, a side splits the space. Drag an edge to resize, or press \u00d7 to hide a box.' : 'Drag a box by its name to move it. Drag its edges to resize, or press \u00d7 to hide it.'); if (ed && bar) { bar.querySelector('[data-l="undo"]').disabled = !ed.undo.length; bar.querySelector('[data-l="reset"]').disabled = ed.reset; } };
  function commit(before, wasReset) { if (JSON.stringify(before) === now()) return false; ed.undo.push([before, wasReset]); ed.reset = false; if (ed.t.mode !== 'fit') ed.a.it = merge(ed.a.it, rects()); say(''); return true; }
  function undo() { const u = ed.undo.pop(); if (!u) return; ed.reset = u[1]; put(u[0]); say('Undone.'); }
  // hiding and adding boxes
  const live = () => ed.a.vis.filter(id => !ed.t.by[id].o.pin);
  const frameOf = id => lay.querySelector(`.le-f[data-id="${id}"]`);
  function hide(id) {
    if (!ed || drag || !live().includes(id)) return; if (!live().some(i => i !== id && i !== 'safe')) return say('At least one box has to stay.');   // the safety box alone would be an empty screen
    const b = clone(ed.a.it), w = ed.reset, R = rects(), it = clone(b); delete R[id]; if (ed.t.by[id].o.x) delete it[id]; else it[id] = { off:1 };
    put(ed.t.mode === 'fit' ? merge(it, grow(R)) : it); commit(b, w); say(ed.t.by[id].name + ' is hidden. Press Add a box to bring it back.');
    const f = lay.querySelector('.le-f'); if (f) f.focus({ preventScroll:true });
  }
  function room(id) {   // where a new box goes: half of the biggest box, not the video if that can be helped
    const a = ed.a, R0 = rects(), m = minOf(a, id), px2 = r => r.w * a.cw * r.h * a.ch, big = Object.keys(R0).filter(i => i !== 'safe').sort((p, s) => px2(R0[s]) - px2(R0[p]));
    const half = i => { const r = R0[i], q2 = minOf(a, i), hor = () => { if (r.w < m.w + q2.w) return null; const n = clamp(Math.round(r.w / 2), m.w, r.w - q2.w), R = clone(R0); R[i].w -= n; R[id] = { x:r.x + r.w - n, y:r.y, w:n, h:r.h }; return r.h >= m.h ? R : null; },
      ver = () => { if (r.h < m.h + q2.h) return null; const n = id === 'safe' ? m.h : clamp(Math.round(r.h / 2), m.h, r.h - q2.h), R = clone(R0); R[i].h -= n; R[id] = { x:r.x, y:r.y + r.h - n, w:r.w, h:n }; return r.w >= m.w ? R : null; };
      return id !== 'safe' && r.w * a.cw > r.h * a.ch * 1.4 ? hor() || ver() : ver() || hor(); };
    const strip = () => { const s = squeeze(R0, 'b', Math.max(m.h, 60)); if (!s || !Object.keys(s.R).every(i => okNear(a, i, s.R[i], R0[i]))) return null; s.R[id] = s.strip; return s.R; };
    for (const i of big) if (i !== 'stream') { const R = half(i); if (R) return R; }
    return strip() || (R0.stream ? half('stream') : null);
  }
  function add(id) {
    if (!ed || drag) return; const b = clone(ed.a.it), w = ed.reset, it = clone(b), o = ed.t.by[id].o, nm = ed.t.by[id].name;
    if (ed.t.mode === 'fit') { const R = room(id); if (!R) return say('There is not enough room for ' + nm + '. Make another box smaller or hide one first.'); put(merge(it, R)); }
    else { const W = Math.max(240, minOf(ed.a, id).w); it[id] = { x:0, y:399990, w:W, h:o.x || o.fixed ? 144 : 0 }; put(it); }
    commit(b, w); const f = frameOf(id); say(f ? nm + ' was added. Drag it where you want it.' : nm + ' was added. It is empty right now, so it shows up once it has something in it.');
    if (f) { f.focus({ preventScroll:true }); intoView(f); }
  }
  function choices() {
    const t = ed.t, it = ed.a.it, A = offs(it).filter(id => !(id === 'chk' && !B.classList.contains('hasck')) && !(id === 'safe' && !B.classList.contains('le-samp'))).map(id => [id, t.by[id].name, 'Hidden box']);
    return A.concat(t.boxes.filter(b => b.o.x && !it[b.id] && xBoxes.can(b.o.x)).map(b => [b.id, b.name, xBoxes.KINDS[b.o.x].info]));
  }
  function menuSet(on) {
    const btn = bar.querySelector('[data-l="add"]'); btn.setAttribute('aria-expanded', String(on)); if (menu) { menu.remove(); menu = null; } if (!on) return;
    const L = choices(); menu = EL('div', 'le-menu', L.length ? L.map(([id, n, d]) => `<button type="button" role="menuitem" data-add="${id}"><b>${n}</b><small>${d}</small></button>`).join('') : '<p>Every box is already on this tab.</p>');
    menu.setAttribute('role', 'menu'); menu.setAttribute('aria-label', 'Add a box'); { const r = bar.getBoundingClientRect(); menu.style.maxHeight = Math.max(120, (bar.classList.contains('up') ? innerHeight - r.bottom : r.top) - 20) + 'px'; } bar.appendChild(menu); const f = menu.querySelector('button'); if (f) f.focus({ preventScroll:true });
  }
  function reset() {
    const before = clone(ed.a.it), was = ed.reset; if (was) return;
    show(ed.t.slot, null); const it = seed(ed.t); act[ed.t.slot] = null; show(ed.t.slot, ed.t, it || before); ed.a = act[ed.t.slot]; paint(ed.a);
    ed.undo.push([before, was]); ed.reset = !!it; say('Back to the normal layout. Press Done to keep it, or Undo.');
  }
  const EL = (tag, cls, html) => { const e = D.createElement(tag); e.className = cls; if (html) e.innerHTML = html; return e; };
  let snap = true, barAt = null; try { snap = localStorage.getItem(SNAPK) !== '0'; } catch {}
  const snapUI = () => { const b = bar.querySelector('[data-l="snap"]'); b.textContent = 'Snap: ' + (snap ? 'on' : 'off'); b.setAttribute('aria-pressed', String(snap)); };
  const barTop = () => { const r = bar.getBoundingClientRect(); return r.top > innerHeight / 2 ? r.top : innerHeight; };   // the toolbar can be anywhere; it only limits scrolling when it is at the bottom
  function barPut() {   // the toolbar floats over the page, so the boxes keep the shape they really have
    if (!barAt) return; const w = bar.offsetWidth, h = bar.offsetHeight, x = clamp(barAt.x, 8, Math.max(8, innerWidth - w - 8)), y = clamp(barAt.y, 8, Math.max(8, innerHeight - h - 8));
    Object.assign(bar.style, { left:x + 'px', top:y + 'px', bottom:'auto', transform:'none' }); bar.classList.toggle('up', y + h / 2 < innerHeight / 2);
  }
  function barDrag() {
    let g = null; const b = bar;
    b.addEventListener('pointerdown', e => { if (e.button > 0 || e.target.closest('button,.le-menu')) return; const r = b.getBoundingClientRect(); g = { id:e.pointerId, dx:e.clientX - r.left, dy:e.clientY - r.top }; b.style.width = r.width + 'px'; b.setPointerCapture(e.pointerId); e.preventDefault(); menuSet(false); });
    b.addEventListener('pointermove', e => { if (!g || e.pointerId !== g.id) return; barAt = { x:e.clientX - g.dx, y:e.clientY - g.dy }; barPut(); });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(t => b.addEventListener(t, () => { if (g) { g = null; b.style.width = ''; } }));
  }
  // snapping: v and the edges are in cells, k is the size of a cell in px
  const near = (v, edges, k) => { if (!snap) return null; let best = null; edges.forEach(e => { const d = Math.abs(e - v) * k; if (d <= NEAR && (best === null || d < Math.abs(best - v) * k)) best = e; }); return best; };
  const edgesOf = (R, id, hor) => Object.keys(R).filter(i => i !== id).flatMap(i => hor ? [R[i].x, R[i].x + R[i].w] : [R[i].y, R[i].y + (R[i].n || R[i].h)]);
  function guides(x, y) {   // a line where an edge has snapped
    [['x', x], ['y', y]].forEach(([k, v]) => { let g = lay.querySelector('.le-s.' + k); if (v == null) { if (g) g.remove(); return; } if (!g) { g = EL('div', 'le-s ' + k); lay.appendChild(g); } const b = lay.getBoundingClientRect(); if (k === 'x') g.style.left = ed.a.L + v * ed.a.cw - b.left - 1 + 'px'; else g.style.top = ed.a.T + v * ed.a.ch - b.top - 1 + 'px'; });
  }
  function build() {
    B.classList.add('le-on'); lay = EL('div', 'le-lay'); bar = EL('div', 'le-bar'); bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', 'Layout editor');
    bar.innerHTML = `<div class="le-txt"><b>Editing layout: ${ed.t.name}</b><span class="le-msg" role="status"></span></div><div class="le-btns"><button type="button" data-l="snap" title="Line edges up with the edges of other boxes while you drag"></button><button type="button" data-l="undo">Undo</button><button type="button" data-l="reset">Reset this tab</button><button type="button" data-l="add" aria-haspopup="true" aria-expanded="false">Add a box</button><button type="button" data-l="cancel">Cancel</button><button type="button" data-l="done" class="pri">Done</button></div>`;
    B.appendChild(lay); B.appendChild(bar); say(''); B.style.setProperty('--lep', bar.offsetHeight + 16 + 'px'); snapUI(); barPut(); barDrag();
    bar.addEventListener('click', e => { const p = e.target.closest('[data-add]'); if (p && !drag) { menuSet(false); add(p.dataset.add); return; } const b = e.target.closest('[data-l]'); if (!b || drag) return; if (b.dataset.l !== 'add') menuSet(false); ({ undo, snap:() => { snap = !snap; try { localStorage.setItem(SNAPK, snap ? '1' : '0'); } catch {} snapUI(); say(snap ? 'Edges now line up with other boxes when you get close.' : 'Snapping is off. Boxes go exactly where you drag them.'); }, add:() => menuSet(!menu), reset, cancel:() => finish(false), done:() => finish(true) })[b.dataset.l](); });
    const v = ed.t.shadow ? pitH : D.querySelector(ed.t.view); ed.lock = [v]; v.inert = true;
    ed.scroll = ed.t.mode === 'fit' ? null : v; if (ed.scroll) ed.scroll.addEventListener('scroll', frames, { passive:true });
    lay.addEventListener('click', e => { const x = e.target.closest('.le-x'); if (x) hide(x.parentNode.dataset.id); });
    lay.addEventListener('pointerdown', down); lay.addEventListener('pointermove', move); lay.addEventListener('pointerup', e => { if (drag && e.pointerId === drag.pid) { drag.cx = e.clientX; drag.cy = e.clientY; drag.raf = drag.raf || 1; endDrag(true); } }); lay.addEventListener('pointercancel', () => endDrag(false));
    lay.addEventListener('lostpointercapture', () => endDrag(true));
    lay.addEventListener('dblclick', e => { const f = e.target.closest('[data-e="b"],[data-e="rb"]'), id = f && f.parentNode.dataset.id; if (!id || ed.t.mode === 'fit' || ed.t.by[id].o.x || !ed.a.it[id] || !ed.a.it[id].h) return; const b = clone(ed.a.it), w = ed.reset, it = clone(b); it[id].h = 0; put(it); if (commit(b, w)) say('The height now follows the content.'); });
    lay.addEventListener('wheel', e => { if (ed.scroll) { ed.scroll.scrollTop += e.deltaMode === 1 ? e.deltaY * 32 : e.deltaY; e.preventDefault(); } }, { passive:false });
    lay.addEventListener('contextmenu', e => e.preventDefault());
  }
  function cell(id) {   // where a box's place is on screen
    const a = ed.a, m = a.t.m, r = a.t.mode === 'fit' ? a.R[id] : a.L1.find(x => x.id === id), h = a.t.mode === 'fit' ? r.h : r.n; return { x:a.L + r.x * a.cw + m, y:a.T + r.y * a.ch + m, w:r.w * a.cw - 2 * m, h:h * a.ch - 2 * m };
  }
  function frames() {   // line the outlines up with the boxes
    if (!ed || !ed.a || !lay || !measure(ed.a) || !ed.a.vis) return; const a = ed.a, fit = a.t.mode === 'fit';
    const c = (ed.scroll || a.root).getBoundingClientRect(), top = Math.max(0, ed.scroll ? c.top + px(getComputedStyle(ed.scroll).paddingTop) : c.top), hdrH = B.classList.contains('autohide') || B.classList.contains('fs') ? 0 : (q('toolbar').offsetHeight || 0), y0 = Math.max(top, hdrH);
    Object.assign(lay.style, { left:c.left + 'px', top:y0 + 'px', width:c.width + 'px', height:Math.max(0, innerHeight - y0) + 'px' });
    const ids = a.vis.filter(id => !a.t.by[id].o.pin); [...lay.querySelectorAll('.le-f')].forEach(f => { if (!ids.includes(f.dataset.id)) f.remove(); });
    ids.forEach(id => { const b = a.t.by[id], r = cell(id), R = fit ? a.R[id] : a.L1.find(x => x.id === id); let f = lay.querySelector(`.le-f[data-id="${id}"]`);
      if (!f) { f = EL('div', 'le-f', `<div class="le-h"><svg viewBox="0 0 10 16" width="10" height="16" fill="currentColor" aria-hidden="true"><circle cx="2" cy="3" r="1.5"/><circle cx="8" cy="3" r="1.5"/><circle cx="2" cy="8" r="1.5"/><circle cx="8" cy="8" r="1.5"/><circle cx="2" cy="13" r="1.5"/><circle cx="8" cy="13" r="1.5"/></svg><span>${b.name}</span></div><button type="button" class="le-x" title="Hide ${b.name}" aria-label="Hide ${b.name}"><b aria-hidden="true">&times;</b></button><i data-e="l"></i><i data-e="t"></i><i data-e="r"></i><i data-e="b"></i><i data-e="rb"></i>`);
        f.dataset.id = id; f.tabIndex = 0; f.setAttribute('role', 'group'); f.setAttribute('aria-label', b.name + '. Arrow keys move this box, Shift and arrow keys resize it, Delete hides it.'); lay.appendChild(f); }
      Object.assign(f.style, { left:r.x - c.left + 'px', top:r.y - y0 + 'px', width:r.w + 'px', height:r.h + 'px' });
      const can = { l:R.x > 0, r:R.x + R.w < COLS, t:fit && R.y > 0, b:fit ? R.y + R.h < ROWS : !b.o.grow }; can.rb = can.r && can.b; if (!fit) { can.r = R.x + R.w < COLS || R.w > minOf(a, id).w; can.rb = can.r && can.b; }
      f.querySelectorAll('[data-e]').forEach(h => { h.hidden = !can[h.dataset.e]; }); });
  }

  // pointer
  function down(e) {
    if (!ed || drag || (e.button != null && e.button > 0) || e.target.closest('.le-x')) return; if (menu) menuSet(false); const f = e.target.closest('.le-f'), h = e.target.closest('[data-e]'), grip = e.target.closest('.le-h');
    e.preventDefault(); if (f) f.focus({ preventScroll:true });
    const pan = !f || (!h && !grip && e.pointerType !== 'mouse'); if (pan && !(ed.scroll && e.pointerType !== 'mouse')) return;
    try { lay.setPointerCapture(e.pointerId); } catch {}
    const id = f && f.dataset.id; drag = { pan, id, edge:h ? h.dataset.e : '', pid:e.pointerId, x:e.clientX, y:e.clientY, cx:e.clientX, cy:e.clientY, st:ed.scroll ? ed.scroll.scrollTop : 0, before:clone(ed.a.it), was:ed.reset, raf:0, last:'' };
    if (pan) return;
    drag.R0 = rects(); drag.c0 = cell(id); drag.f = f;
  }
  function move(e) { if (!drag || e.pointerId !== drag.pid) return; drag.cx = e.clientX; drag.cy = e.clientY; if (!drag.raf) drag.raf = requestAnimationFrame(tick); }
  function tick() {
    const d = drag; if (!d) return; d.raf = 0;
    if (d.pan) { ed.scroll.scrollTop = d.st - (d.cy - d.y); return; }
    if (!d.on) { if (Math.hypot(d.cx - d.x, d.cy - d.y) < 5) return; d.on = true; lay.classList.add('le-drag'); d.f.classList.add('le-now'); if (!d.edge) { d.g = EL('div', 'le-g'); d.g.textContent = ed.t.by[d.id].name; lay.appendChild(d.g); } }
    if (ed.scroll) { const b = lay.getBoundingClientRect(), bt = barTop(), v = d.cy < b.top + 40 ? -10 : d.cy > bt - 40 ? 10 : 0; if (v) { const s = ed.scroll.scrollTop; ed.scroll.scrollTop += v; if (ed.scroll.scrollTop !== s) d.raf = requestAnimationFrame(tick); } }
    const a = ed.a, sc = ed.scroll ? ed.scroll.scrollTop - d.st : 0, dx = d.cx - d.x, dy = d.cy - d.y + sc; measure(a);
    if (d.g) { const b = lay.getBoundingClientRect(); Object.assign(d.g.style, { left:d.c0.x + dx - b.left + 'px', top:d.c0.y + d.cy - d.y - b.top + 'px', width:d.c0.w + 'px', height:d.c0.h + 'px' }); }
    let R, gx = null, gy = null; const r = d.R0[d.id];
    if (a.t.mode === 'fit') {
      if (!d.edge) R = drop(a, d.R0, d.id, (d.cx - a.L) / a.cw, (d.cy - a.T) / a.ch);
      else { R = d.R0;
        const pull = (e, hor) => { const p = hor ? 'x' : 'y', s = hor ? 'w' : 'h', far = e === 'r' || e === 'b', L = far ? r[p] + r[s] : r[p], v = L + (hor ? dx / a.cw : dy / a.ch), n = near(v, edgesOf(d.R0, d.id, hor).filter(i => i !== L), hor ? a.cw : a.ch);
          R = line(a, R, d.id, e, n === null ? Math.round(v) : n); const q2 = R[d.id]; if (n !== null && (far ? q2[p] + q2[s] : q2[p]) === n) { if (hor) gx = n; else gy = n; } };
        if (d.edge[0] === 'r') pull('r', 1); if (d.edge === 'l') pull('l', 1); if (d.edge === 't') pull('t', 0); if (d.edge.includes('b')) pull('b', 0); }
      const no = !R; if (no !== d.no) { d.no = no; say(no ? 'There is not enough room there for these boxes.' : ''); } R = R || d.R0;
    } else {
      const E = edgesOf(d.R0, d.id, 1).concat(0, COLS);
      if (d.edge) {
        const L = d.edge === 'l' ? r.x : r.x + r.w, vx = L + dx / a.cw, nx1 = d.edge === 'b' ? null : near(vx, E, a.cw), B0 = r.y + r.n, vy = B0 + dy / U, beside = {}; for (const i in d.R0) if (!xhit(d.R0[i], r)) beside[i] = d.R0[i];
        const ny = d.edge.includes('b') ? near(vy, edgesOf(beside, d.id, 0), U) : null; gx = nx1; gy = ny;
        R = size(a, d.R0, d.id, d.edge, (nx1 === null ? Math.round(vx) : nx1) - L, (ny === null ? Math.round(vy) : ny) - B0);
        const o = R[d.id]; if (gx !== null && (d.edge === 'l' ? o.x : o.x + o.w) !== gx) gx = null; if (gy !== null && o.y + o.n !== gy) gy = null;
      } else {
        const v = clamp(r.x + dx / a.cw, 0, COLS - r.w), n1 = near(v, E, a.cw), n2 = near(v + r.w, E, a.cw), right = n2 !== null && (n1 === null || Math.abs(n2 - v - r.w) < Math.abs(n1 - v)), x = right ? n2 - r.w : n1 === null ? Math.round(v) : n1;
        gx = right ? n2 : n1; R = shift(d.R0, d.id, clamp(x, 0, COLS - r.w), r.y + dy / U);
      }
    }
    const key = JSON.stringify(R); if (key !== d.last) { d.last = key; put(merge(d.before, R)); }
    guides(gx, gy);
  }
  function endDrag(ok) {
    const d = drag; if (!d) return; if (d.raf) { cancelAnimationFrame(d.raf); if (ok) { tick(); cancelAnimationFrame(d.raf); } } drag = null; try { lay.releasePointerCapture(d.pid); } catch {}
    if (d.pan) return;
    lay.classList.remove('le-drag'); d.f.classList.remove('le-now'); if (d.g) d.g.remove(); guides(null, null);
    if (!ok) put(d.before); else commit(d.before, d.was); say(ok && d.no ? 'There is not enough room there for these boxes.' : '');
  }
  function shift(R0, id, x, y) {   // scrolling tabs: put a box at column x and height y, the others close up around it
    const R = clone(R0), me = R[id], o = R0[id], L = Object.values(R).filter(r => r.id !== id).sort((p, s) => p.y - s.y || p.x - s.x); me.x = x;
    let i = L.findIndex(b => { if (!xhit(b, me)) return false; const mid = b.y + b.n / 2; return y > o.y && b.y >= o.y && xhit(b, o) ? y + o.n < mid : y < mid; }); if (i < 0) i = L.length;
    L.splice(i, 0, me); stack(L); return R;
  }
  function size(a, R0, id, edge, cx, cy) {
    const R = clone(R0), r = R[id], m = minOf(a, id, r);
    if (edge[0] === 'r') r.w = clamp(r.w + cx, m.w, COLS - r.x); if (edge === 'l') { const e = r.x + r.w; r.x = clamp(r.x + cx, 0, e - m.w); r.w = e - r.x; }
    if (edge.includes('b') && !a.t.by[id].o.grow && cy) { const o = a.t.by[id].o; r.n = Math.max(Math.ceil(((o.h || 90) + 2 * a.t.m) / U), r.n + cy); r.h = r.n; }
    const L = Object.values(R).sort((p, s) => (p.y - (p.id === id ? .5 : 0)) - (s.y - (s.id === id ? .5 : 0)) || p.x - s.x); stack(L); return R;
  }

  // keyboard
  function nudge(id, k, big) {
    const a = ed.a, R0 = rects(), r = R0[id], fit = a.t.mode === 'fit', hor = k === 'ArrowLeft' || k === 'ArrowRight', fwd = k === 'ArrowRight' || k === 'ArrowDown', d = fwd ? 1 : -1, before = clone(a.it), was = ed.reset; let R = null, why = ''; const kx = d * KX;
    if (big) {
      if (fit) { R = line(a, R0, id, hor ? 'r' : 'b', (hor ? r.x + r.w : r.y + r.h) + d * (hor ? KX : KY)); if (R === R0) R = line(a, R0, id, hor ? 'l' : 't', (hor ? r.x : r.y) - d * (hor ? KX : KY)); }
      else { if (!hor && a.t.by[id].o.grow) why = 'The height of this box follows its content.'; R = size(a, R0, id, hor ? 'r' : 'b', kx, d * KU); if (hor && R[id].w === r.w) R = size(a, R0, id, 'l', -kx, 0); }
      why = why || 'This box can\u2019t get any ' + (hor ? fwd ? 'wider' : 'narrower' : fwd ? 'taller' : 'shorter') + ' here.';
    } else if (fit) {
      const best = Object.keys(R0).filter(i => i !== id).map(i => { const o = R0[i], t = hor ? (fwd ? o.x === r.x + r.w : o.x + o.w === r.x) && yhit(o, r) : (fwd ? o.y === r.y + r.h : o.y + o.h === r.y) && xhit(o, r); return [i, t ? hor ? Math.min(o.y + o.h, r.y + r.h) - Math.max(o.y, r.y) : Math.min(o.x + o.w, r.x + r.w) - Math.max(o.x, r.x) : 0]; }).sort((p, s) => s[1] - p[1])[0];
      if (!best || !best[1]) why = 'This box is already at the edge.'; else { R = swap(a, R0, id, best[0]); why = 'There is not enough room to swap these boxes.'; }
    } else if (hor) { const x = clamp(r.x + kx, 0, COLS - r.w); R = x === r.x ? null : shift(R0, id, x, r.y); why = 'This box is already at the edge.'; }
    else {
      const n = Object.values(R0).filter(o => o.id !== id && xhit(o, r) && (fwd ? o.y >= r.y + r.n : o.y + o.n <= r.y)).sort((p, s) => d * (p.y - s.y))[0]; why = 'This box is already at the ' + (fwd ? 'bottom.' : 'top.');
      if (n) R = shift(R0, id, r.x, fwd ? n.y + n.n / 2 - r.n + .5 : n.y + n.n / 2 - .5);
    }
    if (R) put(merge(before, R)); if (!R || !commit(before, was)) say(why);
    intoView(frameOf(id));
  }
  function intoView(f) {
    if (f && ed.scroll) { const b = f.getBoundingClientRect(), t = lay.getBoundingClientRect().top, bt = barTop(); if (b.top < t) ed.scroll.scrollTop -= t - b.top + 10; else if (b.top > bt - 60) ed.scroll.scrollTop += b.top - bt + 120; }
  }
  addEventListener('keydown', e => {   // while editing, the site's own shortcuts are off
    if (!ed || q('dlg').open) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); if (!q('lookMenu').hidden) closeLook(); else if (menu) { menuSet(false); bar.querySelector('[data-l="add"]').focus(); } else if (drag) endDrag(false); else finish(false); return; }
    if (e.target.closest && e.target.closest('input,select,textarea')) return;
    e.stopImmediatePropagation();
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (!drag) undo(); return; }
    if (menu && menu.contains(e.target) && /^Arrow(Up|Down)$/.test(e.key)) { e.preventDefault(); const L = [...menu.querySelectorAll('button')], i = L.indexOf(e.target); L[(i + (e.key === 'ArrowDown' ? 1 : L.length - 1)) % L.length].focus(); return; }
    const f = e.target.closest && e.target.closest('.le-f'); if (f && !drag && e.key === 'Delete') { e.preventDefault(); hide(f.dataset.id); return; }
    if (f && !drag && /^Arrow/.test(e.key) && !e.ctrlKey && !e.altKey && !e.metaKey) { e.preventDefault(); nudge(f.dataset.id, e.key, e.shiftKey); }
  }, true);

  q('leBtn').onclick = start;
  sync(true);
})();
