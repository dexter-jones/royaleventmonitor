// BATTERIES view: robot battery, charger stack, stored batteries, one-tap swaps, Battery Beak checks, best-battery pick.
// Events: in / out (robot), chg / off (charger), chk (Beak reading, no move). Fields: p % charge (up to ~130),
// v volts, r resistance in OHMS (typical 0.015-0.025), f match low volts (for field data later). All optional.
(() => {
  const view = $('batView'), KEY = 'frcBatteries', CH = 6, ORDER = ['qP', 'qR', 'qF'];
  let D = { bats:[], log:[] }, sel = '';
  try { const j = JSON.parse(localStorage.getItem(KEY)); if (j && Array.isArray(j.bats) && Array.isArray(j.log)) D = j; } catch {}
  D.log.forEach(e => { if (!e.k) e.k = e.d; if (e.r != null && e.r >= 1) e.r = e.r / 1000; });   // old entries: d=in/out, resistance in milliohms
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(D)); } catch { showToast('Could not save the battery log (browser storage is blocked).'); } };
  syncOn(KEY, () => { const j = JSON.parse(localStorage.getItem(KEY)); if (!j || !Array.isArray(j.bats) || !Array.isArray(j.log)) return; D = j; D.log.forEach(e => { if (!e.k) e.k = e.d; }); if (!D.bats.some(b => b.id === sel)) sel = ''; render(); }, view);
  const bx = s => String(s).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const num = (v, hi) => { const n = parseFloat(String(v).replace(',', '.')); return isFinite(n) && n >= 0 && n <= hi ? n : null; };   // blank/invalid -> skipped
  const ohm = v => { let n = parseFloat(String(v).replace(',', '.')); if (isFinite(n) && n >= 1) n /= 1000; return isFinite(n) && n > 0 && n <= 0.5 ? n : null; };   // 17 or .017
  const fx = d => v => v == null ? '--' : v.toFixed(d), f2 = fx(2), f3 = fx(3), f0 = v => v == null ? '--' : String(Math.round(v));
  const HI = 0.025, nameOf = id => (D.bats.find(b => b.id === id) || { name:'?' }).name;
  const when = t => { const d = new Date(t); return (d.toDateString() === new Date().toDateString() ? '' : d.toLocaleDateString([], { month:'short', day:'numeric' }) + ' ') + HM.format(d); };
  const msg = t => { const m = $('batMsg'); m.textContent = t; m.classList.remove('helptx'); };
  const clock = ms => { const t = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60); return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(t % 60).padStart(2, '0'); };
  const act = () => D.bats.filter(x => !x.retired);

  function stats(b) {
    const L = D.log.filter(e => e.b === b.id), M = L.filter(e => ['in', 'out', 'chg', 'off'].includes(e.k)), last = M[M.length - 1];   // chk readings never move a battery
    const lv = k => { const a = L.filter(e => e[k] != null); return a.length ? a[a.length - 1][k] : null; };
    const av = k => { const a = L.filter(e => e[k] != null).slice(-3); return a.length ? a.reduce((x, e) => x + e[k], 0) / a.length : null; };
    return { loc: !last ? 'cart' : last.k === 'in' ? 'robot' : last.k === 'chg' ? last.c : 'cart', since: last ? last.t : null,
             p:lv('p'), v:lv('v'), r:lv('r'), f:lv('f'), rAvg:av('r'), fAvg:av('f'), aAvg:av('a'), n:L.filter(e => e.k === 'mat').length, br:L.filter(e => e.k === 'mat').slice(-5).reduce((x, e) => x + (e.br || 0), 0) };
  }
  // Heuristic pick: lower resistance, higher match low-voltage and higher charge are better; missing values are skipped.
  // A battery still on a charger ignores its old % and takes a small penalty. Weights are a starting guess to tune with field data.
  function score(s) {   // resistance + match low voltage matter most; avg match voltage and charge help; recent brownouts cost points
    const c = [], cl = x => Math.min(1, Math.max(0, x)), chg = typeof s.loc === 'number';
    if (!chg && s.p != null) c.push([cl(s.p / 130), 2]);
    if (s.rAvg != null) c.push([cl((0.030 - s.rAvg) / 0.020), 3]);
    if (s.fAvg != null) c.push([cl((s.fAvg - 7) / 4), 3]);
    if (s.aAvg != null) c.push([cl((s.aAvg - 10.5) / 2), 1]);
    if (!c.length) return null;
    return Math.max(0, c.reduce((a, x) => a + x[0] * x[1], 0) / c.reduce((a, x) => a + x[1], 0) - (chg ? 0.1 : 0) - Math.min(0.4, 0.15 * s.br));
  }
  const why = s => [s.rAvg != null && f3(s.rAvg) + ' &Omega; avg', s.fAvg != null && 'match low ' + f2(s.fAvg) + ' V', s.br ? s.br + ' recent brownout' + (s.br > 1 ? 's' : '') : '', typeof s.loc === 'number' ? 'still charging' : s.p != null && f0(s.p) + '% last logged'].filter(Boolean).join(' &middot; ');
  const rank = () => act().filter(b => stats(b).loc !== 'robot').map(b => { const s = stats(b); return { b, s, sc:score(s) }; }).sort((x, y) => (y.sc == null ? -1 : y.sc) - (x.sc == null ? -1 : x.sc));
  const inRobot = () => act().find(b => stats(b).loc === 'robot');
  const freeCh = () => { const u = new Set(act().map(b => stats(b).loc)), r = []; for (let n = 1; n <= CH; n++) if (!u.has(n)) r.push(n); return r; };

  const star = id => { const t = rank().find(x => x.sc != null); return t && t.b.id === id ? ' <span class="bt-star" title="Best pick right now">&#9733;</span>' : ''; };
  const nm = b => `<span class="nm" data-a="sel" data-id="${bx(b.id)}" title="Tap to check this battery with the Beak">${bx(b.name)}${star(b.id)}</span>`;
  const DIR = { r:-1, rAvg:-1, br:-1, f:1, fAvg:1, aAvg:1, p:1, sc:1 };   // -1 = lower is better
  let RG = {};
  function calcRG() {
    RG = {}; const ss = act().map(b => { const s = stats(b); return { ...s, sc:score(s) }; });
    for (const k in DIR) { const v = ss.map(s => s[k]).filter(x => x != null); if (v.length > 1) RG[k] = [Math.min(...v), Math.max(...v)]; }
  }
  const glowC = (v, lo, hi, d) => { if (v == null || !(hi - lo > 1e-9)) return null; const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo))); return `hsl(${Math.round((d < 0 ? 1 - t : t) * 120)} 95% 55%)`; };
  const gc = (k, v) => RG[k] ? glowC(v, RG[k][0], RG[k][1], DIR[k]) : null;
  const gs = c => c ? ` style="color:${c};text-shadow:0 0 7px ${c},0 0 16px ${c}"` : '';
  const glow = (k, v) => gs(gc(k, v));
  const rs = s => `<span class="rs"${glow('r', s.r)}>${f3(s.r)} &Omega;</span>`;
  const PACK = on => `<svg class="bt-svg2${on ? ' on' : ' ghost'}" viewBox="0 0 400 270" aria-hidden="true">
    <rect x="52" y="12" width="22" height="34" rx="2" fill="#c8ccd1" stroke="#7d838b" stroke-width="2"/><circle cx="63" cy="24" r="4" fill="#4a4f55"/>
    <rect x="326" y="12" width="22" height="34" rx="2" fill="#c8ccd1" stroke="#7d838b" stroke-width="2"/><circle cx="337" cy="24" r="4" fill="#4a4f55"/>
    <rect x="40" y="42" width="46" height="20" rx="3" fill="#1d1f23"/><rect x="314" y="42" width="46" height="20" rx="3" fill="#d9363e"/>
    <rect x="20" y="58" width="360" height="34" rx="5" fill="#bfc2c5" stroke="#80858a" stroke-width="2"/>
    <rect x="132" y="58" width="136" height="22" fill="#9da1a5" stroke="#80858a" stroke-width="2"/><rect x="150" y="58" width="100" height="22" fill="#8a8e92"/>
    <rect x="20" y="92" width="360" height="168" rx="6" fill="#d0d2d4" stroke="#80858a" stroke-width="2"/>
    <path d="M22 100 H378" stroke="#a4a8ac" stroke-width="3"/>
    <rect x="46" y="112" width="48" height="26" rx="3" fill="#1c1c1e"/><ellipse cx="70" cy="127" rx="46" ry="12" fill="none" stroke="#1c1c1e" stroke-width="3"/>
    <g fill="#8f9398"><rect x="38" y="154" width="120" height="5" rx="2"/><rect x="38" y="165" width="96" height="5" rx="2"/><rect x="38" y="176" width="108" height="5" rx="2"/></g>
    <g fill="none" stroke="#3a3d42" stroke-width="2.5"><circle cx="64" cy="218" r="20"/><path d="M48 202 L80 234"/><circle cx="116" cy="218" r="14"/></g>
    <rect x="222" y="112" width="140" height="52" fill="none" stroke="#3a3d42" stroke-width="2"/><g stroke="#3a3d42" stroke-width="1.5"><path d="M222 129 H362 M222 146 H362 M268 112 V164 M316 112 V164"/></g>
    <rect x="222" y="174" width="140" height="44" fill="none" stroke="#1c1c1e" stroke-width="2.5"/><rect x="222" y="174" width="140" height="12" fill="#1c1c1e"/>
    <g fill="#3a3d42"><rect x="230" y="194" width="18" height="16"/><rect x="254" y="194" width="18" height="16"/><rect x="278" y="194" width="18" height="16"/><rect x="302" y="194" width="50" height="16"/></g>
    <g fill="#1c1c1e"><rect x="222" y="228" width="3" height="22"/><rect x="228" y="228" width="1.5" height="22"/><rect x="232" y="228" width="4" height="22"/><rect x="239" y="228" width="2" height="22"/><rect x="244" y="228" width="3" height="22"/><rect x="250" y="228" width="1.5" height="22"/><rect x="254" y="228" width="4" height="22"/><rect x="261" y="228" width="2" height="22"/><rect x="266" y="228" width="3" height="22"/><rect x="272" y="228" width="1.5" height="22"/><rect x="276" y="228" width="4" height="22"/><rect x="283" y="228" width="2" height="22"/></g>
    <g fill="#1c1c1e"><rect x="316" y="228" width="8" height="8"/><rect x="328" y="228" width="8" height="8"/><rect x="340" y="228" width="8" height="8"/><rect x="316" y="240" width="8" height="8"/><rect x="340" y="240" width="8" height="8"/><rect x="352" y="232" width="6" height="6"/><rect x="328" y="244" width="8" height="6"/></g>
  </svg>`;
  function rRobot() {
    const b = inRobot(), best = rank().find(x => x.sc != null), el = $('btRobot'), s = b && stats(b);
    const swap = best ? `<button class="pri" data-a="in" data-id="${best.b.id}" type="button">${b ? 'Swap in' : 'Put in'} ${bx(best.b.name)} (best pick)</button><span class="bt-sub">${why(best.s)}</span>` : '';
    const tiles = b ? `<div class="bt-tiles"><div class="bt-tile"><b${glow('r', s.r)}>${f3(s.r)}</b><small>&Omega;${s.r > HI ? ' HIGH' : ''}</small></div>${s.f != null ? `<div class="bt-tile"><b${glow('f', s.f)}>${f2(s.f)}</b><small>LOWEST V</small></div>` : ''}${s.n ? `<div class="bt-tile"><b>${s.n}</b><small>MATCHES</small></div>` : ''}</div>` : '';
    el.innerHTML = `<div class="sc-head"><h2>Robot</h2></div><div class="bt-rcard"><div class="bt-big">${b ? bx(b.name) : 'No battery'}</div><div class="bt-pack">${PACK(!!b)}</div><div class="bt-pk-t">${b ? `<b data-since="${s.since}">${clock(Date.now() - s.since)}</b><small>TIME IN ROBOT</small>` : '<small>TAP ROBOT ON A BATTERY</small>'}</div></div>${tiles}</div><div class="bt-acts">${b ? `<button data-a="out" data-id="${bx(b.id)}" type="button">Take out</button>` : ''}${swap}</div>`;
  }
  function rCh() {
    const own = {}; act().forEach(b => { const s = stats(b); if (typeof s.loc === 'number') own[s.loc] = { b, s }; });
    let h = ''; for (let n = 1; n <= CH; n++) { const o = own[n];
      h += o ? `<div class="bt-slab on${o.b.id === sel ? ' selb' : ''}"><span class="n">${n}</span>${nm(o.b)}${rs(o.s)}<span class="tm" data-since="${o.s.since}">${clock(Date.now() - o.s.since)}</span><button class="pri" data-a="in" data-id="${bx(o.b.id)}" type="button">Robot</button><button data-a="off" data-id="${bx(o.b.id)}" type="button">Off</button><button data-a="edit" data-id="${bx(o.b.id)}" type="button" title="Rename or remove">&#9998;</button></div>`
             : `<div class="bt-slab empty"><span class="n">${n}</span><span class="nm">Empty</span></div>`; }
    $('btCh').innerHTML = h; $('btChN').textContent = Object.keys(own).length + ' of ' + CH + ' in use';
  }
  function rStored() {
    const free = freeCh(), st = act().filter(b => stats(b).loc === 'cart'); let h = '';
    st.forEach(b => { h += `<div class="bt-slab${b.id === sel ? ' selb' : ''}">${nm(b)}${rs(stats(b))}<button class="pri" data-a="in" data-id="${bx(b.id)}" type="button">Robot</button><button data-a="chg" data-id="${bx(b.id)}" data-c="${free[0] || ''}" type="button"${free.length ? '' : ' disabled'}>Charge${free.length ? ' &rarr; ' + free[0] : ''}</button><button data-a="edit" data-id="${bx(b.id)}" type="button" title="Rename or remove">&#9998;</button></div>`; });
    for (let i = st.length; i < Math.max(6, st.length + 1); i++) h += `<div class="bt-slab empty add" data-a="add"><span class="n">${i + 1}</span><span class="nm">Empty &middot; tap to add</span></div>`;
    $('btStored').innerHTML = h; $('btStN').textContent = st.length + ' stored';
  }
  function rChips() { $('btChips').innerHTML = act().map(b => `<button class="${b.id === sel ? 'sel' : ''}" data-a="sel" data-id="${bx(b.id)}" type="button">${bx(b.name)}</button>`).join('') || '<span class="bt-sub">Add a battery first.</span>'; }
  const BAT_T = { check:10, replace:15 };   // minutes in the robot before "check battery" and "replace battery"
  function nextStatus() {
    const w = $('bsWord'); if (!w) return;
    const b = inRobot(), box = $('batStat'), i = $('bsInfo');
    const T = (el, v) => { if (el.textContent !== v) el.textContent = v; }, L = v => { if (box.dataset.lv !== v) box.dataset.lv = v; };   // only touch the page when the words change
    if (!b) { T(w, 'No battery logged'); L('none'); T(i, ''); return; }
    const ms = Date.now() - stats(b).since, m = ms / 60000, lv = m >= BAT_T.replace ? 'replace' : m >= BAT_T.check ? 'check' : 'ok';
    T(w, { ok:'Battery OK', check:'Check battery', replace:'Replace battery' }[lv]); L(lv);
    const nx = lv !== 'ok' ? rank().find(x => x.sc != null) : null;   // when it's time to swap, say which battery to grab
    T(i, nx && nx.b.id !== b.id ? 'Grab ' + nx.b.name + ' next' : b.name + ' is in the robot');
  }
  function render() { calcRG(); if (!act().some(b => b.id === sel)) { const c = inRobot() || act()[0]; sel = c ? c.id : ''; } rRobot(); rCh(); rStored(); rChips(); rData(); nextStatus(); }

  function saveCheck() {
    const b = D.bats.find(x => x.id === sel); if (!b) { msg('Tap a battery first.'); return; }
    const q = { r:ohm($('qR').value), p:num($('qP').value, 150), f:num($('qF').value, 16) }, e = { t:Date.now(), b:b.id, k:'chk' };
    for (const x in q) if (q[x] != null) e[x] = q[x];
    if (Object.keys(e).length < 4) { msg('Nothing to save. Type at least one reading (or check the numbers).'); return; }
    D.log.push(e); save(); ORDER.forEach(x => { $(x).value = ''; });
    msg('Saved ' + b.name + ': ' + [q.r != null && f3(q.r) + ' \u03a9' + (q.r > HI ? ' (above typical)' : ''), q.p != null && f0(q.p) + '%', q.f != null && 'low ' + f2(q.f) + ' V'].filter(Boolean).join(', '));
    render(); $('qP').focus();
  }
  function move(k, id, c) {
    const b = D.bats.find(x => x.id === id), t = Date.now(), cur = inRobot();
    if (k === 'in' && cur && cur.id !== id) D.log.push({ t, b:cur.id, k:'out' });
    D.log.push({ t, b:id, k, ...(c ? { c } : {}) });
    sel = id; $('qP').focus();
    msg({ in:'Put ' + b.name + ' in the robot. Check it with the Beak and type the readings.', out:'Took ' + b.name + ' out. Type its Beak readings when you have them.', chg:'Charging ' + b.name + '.', off:'Took ' + b.name + ' off the charger. Check it with the Beak.' }[k]);
  }
  view.addEventListener('keydown', e => {
    e.stopPropagation();   // typing must not trigger tracker shortcuts
    const i = ORDER.indexOf(e.target.id);
    if (e.key === 'Enter' && i >= 0) { e.preventDefault(); if (i < ORDER.length - 1) $(ORDER[i + 1]).focus(); else saveCheck(); }
  });
  view.addEventListener('click', e => {
    const a = e.target.closest('[data-a]'); if (!a) return;
    const k = a.dataset.a, id = a.dataset.id;
    if (k === 'add') { $('btAdd').click(); return; }
    const b = D.bats.find(x => x.id === id); if (!b) return;
    if (k === 'sel') { sel = id; render(); $('qP').focus(); return; }
    if (k === 'edit') { const n = (prompt('New name for ' + b.name + '\n(type REMOVE to take it off the list; its history is kept)', b.name) || '').trim(); if (!n) return; if (n === 'REMOVE') b.retired = true; else b.name = n; }
    else move(k, id, +a.dataset.c || 0);
    save(); render();
  });

  function rData() {
    const all = act().map(b => { const s = stats(b); return { b, s, sc:score(s) }; }).sort((x, y) => (y.sc == null ? -1 : y.sc) - (x.sc == null ? -1 : x.sc));
    const bestId = (rank().find(x => x.sc != null) || { b:{} }).b.id;
    const sp = (k, v, t) => v == null ? '' : `<span${glow(k, v)}>${t}</span>`;
    $('btRank').innerHTML = all.map((o, i) => {
      const { b, s, sc } = o, p = sc == null ? 0 : Math.round(sc * 100), col = gc('sc', sc) || (p > 66 ? '#30d158' : p > 40 ? '#ffc72c' : '#e5484d');
      const loc = s.loc === 'robot' ? 'in robot' : typeof s.loc === 'number' ? 'charger ' + s.loc : 'stored';
      const d = [sp('rAvg', s.rAvg, f3(s.rAvg) + ' &Omega; avg'), sp('fAvg', s.fAvg, 'low ' + f2(s.fAvg) + ' V'), sp('aAvg', s.aAvg, 'avg ' + f2(s.aAvg) + ' V'), s.n ? s.n + ' match' + (s.n > 1 ? 'es' : '') : '', s.n ? sp('br', s.br, s.br + ' brownout' + (s.br === 1 ? '' : 's')) : ''].filter(Boolean).join(' &middot; ') || 'No readings yet';
      return `<div class="bt-rk${b.id === bestId ? ' best' : ''}"><span class="no">${i + 1}</span><span class="t">${nm(b)} <small class="bt-sub">${loc}</small></span><span class="sc"${gs(gc('sc', sc))}>${sc == null ? '--' : p}</span><div class="bar"><i style="width:${p}%;background:${col};box-shadow:0 0 8px ${col}"></i></div><div class="sm">${d}</div></div>`;
    }).join('') || '<span class="bt-sub">Add a battery first.</span>';
    $('btMN').textContent = D.log.filter(e => e.k === 'mat').length + ' logged';
    rChart(); rLog();
  }
  const EVT = e => ({ in:'Put in the robot', out:'Taken out of the robot', chg:'On charger' + (e.c ? ' ' + e.c : ''), off:'Off the charger',
    chk:'Beak check: ' + [e.r != null && f3(e.r) + ' \u03a9', e.p != null && f0(e.p) + '%', e.f != null && 'low ' + f2(e.f) + ' V'].filter(Boolean).join(', '),
    mat:'Match: low ' + f2(e.f) + ' V' + (e.a != null ? ', avg ' + f2(e.a) + ' V' : '') + ', ' + (e.br || 0) + ' brownout' + (e.br === 1 ? '' : 's') }[e.k] || e.k);
  function rLog() {
    const el = $('btMatches'), rows = D.log.map((e, i) => ({ e, i })).filter(x => !lf || x.e.b === lf).sort((x, y) => y.e.t - x.e.t || y.i - x.i);
    if (lf && !D.bats.some(b => b.id === lf)) lf = '';
    const opts = '<option value="">All batteries</option>' + D.bats.map(b => `<option value="${bx(b.id)}"${b.id === lf ? ' selected' : ''}>${bx(b.name)}${b.retired ? ' (removed)' : ''}</option>`).join('');
    const bar = `<div class="lg-bar"><select id="lgF" aria-label="Show one battery">${opts}</select>${lf ? '<button type="button" data-g="wipeb">Delete all data for this battery</button><button type="button" data-g="killb">Remove battery and its data</button>' : ''}${D.log.length ? '<button type="button" data-g="wipe">Delete everything</button>' : ''}<span class="bt-sub">${rows.length} entr${rows.length === 1 ? 'y' : 'ies'}</span></div>`;
    if (!rows.length) { el.innerHTML = bar + '<div class="bt-sub">Nothing logged' + (lf ? ' for this battery' : '') + ' yet. Import a log file, or open Data tools and add demo data to see how the rankings react.</div>'; return; }
    el.innerHTML = bar + '<table class="bt-tbl"><tr><th>When</th><th>Battery</th><th>What happened</th><th></th></tr>' + rows.slice(0, lmax).map(({ e, i }) => `<tr><td>${when(e.t)}</td><td>${bx(nameOf(e.b))}${e.x ? ' <small class="bt-sub">dummy</small>' : ''}</td><td class="ev">${bx(EVT(e))}</td><td><button type="button" class="lgx" data-g="del" data-i="${i}" title="Delete this entry" aria-label="Delete this entry">&times;</button></td></tr>`).join('') + '</table>' + (rows.length > lmax ? `<div class="lg-bar" style="margin-top:8px"><button type="button" data-g="more">Show ${Math.min(100, rows.length - lmax)} more</button><span class="bt-sub">${rows.length - lmax} older not shown</span></div>` : '');
  }
  $('btMatches').addEventListener('change', e => { if (e.target.id === 'lgF') { lf = e.target.value; lmax = 100; rLog(); } });
  $('btMatches').addEventListener('click', e => {
    const x = e.target.closest('[data-g]'); if (!x) return; const g = x.dataset.g, b = D.bats.find(y => y.id === lf);
    if (g === 'more') { lmax += 100; rLog(); return; }
    if (g === 'del') { D.log.splice(+x.dataset.i, 1); }
    else if (g === 'wipeb' && b) { const n = D.log.filter(y => y.b === b.id).length; if (!confirm('Delete all ' + n + ' log entries for ' + b.name + '? The battery stays on your list.')) return; D.log = D.log.filter(y => y.b !== b.id); }
    else if (g === 'killb' && b) { if (!confirm('Remove ' + b.name + ' and every log entry for it? This cannot be undone.')) return; D.log = D.log.filter(y => y.b !== b.id); D.bats = D.bats.filter(y => y.id !== b.id); iso.delete(b.id); if (sel === b.id) sel = null; lf = ''; }
    else if (g === 'wipe') { if (!confirm('Delete ALL battery log data (' + D.log.length + ' entries)? Your battery list stays. This cannot be undone.')) return; D.log = []; iso.clear(); }
    else return;
    save(); render();
  });
  function batAt(T) { let cur = null; D.log.filter(e => e.t <= T && ['in', 'out', 'chg', 'off'].includes(e.k)).forEach(e => { if (e.k === 'in') cur = e.b; else if (e.b === cur) cur = null; }); return cur; }
  function importRows(rows, dummy) {
    let ok = 0, bad = 0;
    rows.forEach(m => {
      const bt = m.battery ? act().find(b => b.name.toLowerCase() === String(m.battery).toLowerCase()) : D.bats.find(b => b.id === batAt(m.t));
      if (!bt || !m.t || !(m.mn >= 0 && m.mn <= 16)) { bad++; return; }
      D.log.push({ t:m.t, b:bt.id, k:'mat', f:m.mn, ...(m.av >= 0 ? { a:m.av } : {}), br:m.br || 0, d:m.d || 0, ...(dummy ? { x:1 } : {}) }); ok++;
    });
    D.log.sort((a, b) => a.t - b.t); save(); render();
    msg('Imported ' + ok + ' match' + (ok === 1 ? '' : 'es') + (bad ? ', skipped ' + bad + ' (no battery matched, or bad data)' : '') + '.');
  }
  function parseLog(txt, name) {
    let rows;
    if (/\.csv$/i.test(name)) { const L = txt.trim().split(/\r?\n/), h = L.shift().split(',').map(x => x.trim().toLowerCase()); rows = L.map(l => { const c = l.split(','), o = {}; h.forEach((k, i) => { o[k] = (c[i] || '').trim(); }); return o; }); }
    else { const j = JSON.parse(txt); rows = Array.isArray(j) ? j : j.matches || []; }
    return rows.map(r => {
      const g = (...ks) => { for (const k of ks) { const key = Object.keys(r).find(y => y.toLowerCase() === k); if (key != null && r[key] !== '' && r[key] != null) return r[key]; } return null; };
      const st = g('start', 'time', 't');
      return { battery:g('battery', 'name'), t:typeof st === 'number' ? st : Date.parse(st), mn:parseFloat(g('minv', 'min', 'low')), av:parseFloat(g('avgv', 'avg')), br:parseInt(g('brownouts', 'brownout')) || 0, d:parseFloat(g('seconds', 'duration')) || 0 };
    });
  }
  function sample() {   // fake matches: each battery gets a health profile [min V, avg V, brownouts, resistance]
    const names = act().map(b => b.name), P = [[10.9, 12.1, 0, .013], [10.1, 11.7, 0, .016], [8.6, 11.0, 1, .031], [9.4, 11.3, 0, .021]], now = Date.now(), out = [];
    if (!names.length) names.push('Battery A', 'Battery B', 'Battery C');
    names.forEach((n, i) => { const p = P[i % 4]; for (let k = 0; k < 4; k++) out.push({ battery:n, start:new Date(now - (k * 4 + i + 1) * 1200000).toISOString(), minV:+(p[0] - Math.random() * .6).toFixed(2), avgV:+(p[1] - Math.random() * .3).toFixed(2), brownouts:p[2] && k < 2 ? 1 : 0, seconds:150 }); });
    return out;
  }
    let ct = 'ch', cm = 'r', xm = 't', lf = '', lmax = 100; const iso = new Set();
  const COLS = ['#ff4d6d', '#ffb703', '#06d6a0', '#4cc9f0', '#b388ff', '#f72585', '#90be6d', '#ff9f1c'];
  const CM = { r:{ t:'Resistance (\u03a9)', d:3, line:HI, lt:'typical limit', h:'Lower is better.' }, f:{ t:'Lowest voltage in a match (V)', d:2, h:'Higher is better. Under 7 V risks a brownout.', line:7, lt:'brownout zone' }, a:{ t:'Average voltage in matches (V)', d:2, h:'Higher is better.' } };
  const mShort = m => ({ pm:'P', qm:'Q', f:'F' }[m.comp_level] || (m.comp_level === 'sf' || m.comp_level === 'qf' || m.comp_level === 'ef' ? m.comp_level.toUpperCase() + m.set_number : 'PO' + m.set_number)) + (m.comp_level === 'pm' || m.comp_level === 'qm' || m.comp_level === 'f' ? m.match_number : '');
  // our matches on a number line: 0 = our first match, 1 = our second ... a battery used between two matches lands between them
  function matchAxis() {
    let ours = []; try { ours = sortMatches(lastMatches).filter(m => sideOf(m, curTeam())); } catch {}
    const L = ours.map(m => ({ m, t:((m.actual_time || whenSched(m)) || 0) * 1000 })).filter(x => x.t > 0).sort((x, y) => x.t - y.t);
    if (!L.length) return null;
    const gaps = []; for (let i = 1; i < L.length; i++) if (L[i].t > L[i - 1].t) gaps.push(L[i].t - L[i - 1].t);
    const gap = Math.max(300000, gaps.length ? gaps.reduce((x, y) => x + y, 0) / gaps.length : 1200000), n = L.length;
    const soft = d => 1.5 * (1 - Math.exp(-d / 1.5));   // far-away times keep their order but never run off the chart
    const idx = t => { if (t <= L[0].t) return -soft((L[0].t - t) / gap); if (t >= L[n - 1].t) return n - 1 + soft((t - L[n - 1].t) / gap);
      let i = 0; while (i < n - 2 && t >= L[i + 1].t) i++; return i + (t - L[i].t) / Math.max(1, L[i + 1].t - L[i].t); };
    return { idx, n, lab:i => mShort(L[i].m) };
  }
  function rChart() {
    const el = $('btChart'); $('btMet').hidden = ct !== 'ch'; el.hidden = ct !== 'ch'; $('btMatches').hidden = ct === 'ch';
    $('btTabs').querySelectorAll('button').forEach(x => x.classList.toggle('sel', x.dataset.t ? x.dataset.t === ct : x.dataset.m ? x.dataset.m === cm : x.dataset.x === xm));
    if (ct !== 'ch') return;
    const c = CM[cm], allS = act().map((b, i) => ({ b, col:COLS[i % COLS.length], pts:D.log.filter(e => e.b === b.id && e[cm] != null).map(e => ({ t:e.t, v:e[cm] })).sort((x, y) => x.t - y.t) })).filter(x => x.pts.length);
    [...iso].forEach(id => { if (!allS.some(x => x.b.id === id)) iso.delete(id); });
    if (!allS.length) { el.innerHTML = '<div class="bt-sub">No data for ' + c.t + ' yet. Save a Beak check, or open Data tools to import logs or add demo data.</div>'; return; }
    const ser = iso.size ? allS.filter(x => iso.has(x.b.id)) : allS, all = ser.flatMap(x => x.pts), W = 600, H = 300, L = 48, R = 14, T = 16, B = 28;
    const ax = xm === 'm' ? matchAxis() : null; let note = '';
    if (xm === 'm' && !ax) note = 'No match times for our team yet, so points are spaced evenly in the order they were logged.';
    let order = null; if (xm === 'm' && !ax) { const ts = [...new Set(allS.flatMap(x => x.pts.map(p => p.t)))].sort((x, y) => x - y); order = new Map(ts.map((t, i) => [t, i])); }
    const xv = t => ax ? ax.idx(t) : order ? order.get(t) : t;
    let t0 = Math.min(...all.map(p => xv(p.t))), t1 = Math.max(...all.map(p => xv(p.t)));
    if (ax && !(Math.ceil(t0 - 1e-9) <= Math.min(ax.n - 1, Math.floor(t1 + 1e-9)) && Math.floor(t1 + 1e-9) >= 0)) { const cn = Math.max(0, Math.min(ax.n - 1, Math.round((t0 + t1) / 2))); t0 = Math.min(t0, cn); t1 = Math.max(t1, cn); }
    if (xm === 't' && t1 - t0 < 60000) { t0 -= 60000; t1 += 60000; } else if (xm === 'm' && t1 - t0 < .5) { t0 -= .5; t1 += .5; }
    let lo = Math.min(...all.map(p => p.v), c.line ?? Infinity), hi = Math.max(...all.map(p => p.v), c.line ?? -Infinity); const pad = (hi - lo || 1) * .1; lo -= pad; hi += pad;
    const X = t => L + (xv(t) - t0) / (t1 - t0) * (W - L - R), XV = v => L + (v - t0) / (t1 - t0) * (W - L - R), Y = v => T + (1 - (v - lo) / (hi - lo)) * (H - T - B), fm = t => HM.format(new Date(t));
    let g = '<defs><filter id="chGlow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>' + ser.map((x, i) => `<linearGradient id="chG${i}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${x.col}" stop-opacity=".35"/><stop offset="1" stop-color="${x.col}" stop-opacity="0"/></linearGradient>`).join('') + '</defs>';
    for (let i = 0; i <= 4; i++) { const v = lo + (hi - lo) * i / 4, y = Y(v); g += `<line class="ch-g" x1="${L}" x2="${W - R}" y1="${y}" y2="${y}"/><text class="ch-t" x="${L - 6}" y="${y + 4}" text-anchor="end">${v.toFixed(c.d)}</text>`; }
    if (ax) {
      const lo2 = Math.max(0, Math.ceil(t0 - 1e-9)), hi2 = Math.min(ax.n - 1, Math.floor(t1 + 1e-9)), step = Math.max(1, Math.ceil((hi2 - lo2 + 1) / 8));
      for (let i = lo2; i <= hi2; i += step) g += `<line class="ch-g" x1="${XV(i)}" x2="${XV(i)}" y1="${T}" y2="${H - B}" opacity=".45"/><text class="ch-t" x="${XV(i)}" y="${H - 8}" text-anchor="middle">${bx(ax.lab(i))}</text>`;
    } else if (order) {
      g += `<text class="ch-t" x="${L}" y="${H - 8}" text-anchor="start">oldest</text><text class="ch-t" x="${W - R}" y="${H - 8}" text-anchor="end">newest</text>`;
    } else for (let i = 0; i <= 3; i++) { const t = t0 + (t1 - t0) * i / 3; g += `<text class="ch-t" x="${XV(t)}" y="${H - 8}" text-anchor="${i === 0 ? 'start' : i === 3 ? 'end' : 'middle'}">${fm(t)}</text>`; }
    if (c.line != null) g += `<line x1="${L}" x2="${W - R}" y1="${Y(c.line)}" y2="${Y(c.line)}" stroke="#ff3b30" stroke-width="1.5" stroke-dasharray="6 5" opacity=".8"/><text class="ch-t" x="${W - R}" y="${Y(c.line) - 5}" text-anchor="end" style="fill:#ff6b60">${c.lt}</text>`;
    ser.forEach((x, i) => {
      const P = x.pts.map(p => [X(p.t), Y(p.v)]), line = P.map((p, j) => (j ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
      if (P.length > 1) g += `<path d="${line} L${P[P.length - 1][0].toFixed(1)} ${H - B} L${P[0][0].toFixed(1)} ${H - B}Z" fill="url(#chG${i})"/><path d="${line}" fill="none" stroke="${x.col}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round" filter="url(#chGlow)"/>`;
      P.forEach((p, j) => { g += `<circle cx="${p[0]}" cy="${p[1]}" r="${j === P.length - 1 ? 5 : 3.5}" fill="${x.col}" filter="url(#chGlow)">${j === P.length - 1 ? '<animate attributeName="r" values="4;7;4" dur="1.8s" repeatCount="indefinite"/>' : ''}</circle>`; });
    });
    el.innerHTML = `<div class="bt-sub">${c.t}. ${c.h || ''}${note ? ' &middot; ' + note : ''}</div><svg class="bt-chsvg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${c.t} ${xm === 'm' ? 'by match' : 'over time'}">${g}</svg><div class="bt-leg">${allS.map(x => `<span data-id="${bx(x.b.id)}" class="${iso.size && !iso.has(x.b.id) ? 'off' : iso.has(x.b.id) ? 'on1' : ''}" style="color:${x.col}" title="Click to show only this battery"><i style="background:${x.col};box-shadow:0 0 8px ${x.col}"></i>${bx(x.b.name)} <b>${f(x.pts[x.pts.length - 1].v, c.d)}</b></span>`).join('')}${iso.size ? '<button type="button" data-all="1">Show all</button>' : allS.length > 1 ? '<span class="bt-sub helptx">Click a battery to isolate it</span>' : ''}</div>`;
  }
  const f = (v, d) => v.toFixed(d);
  $('btTabs').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.t) ct = b.dataset.t; if (b.dataset.m) cm = b.dataset.m; if (b.dataset.x) xm = b.dataset.x; rChart(); };
  $('btChart').onclick = e => { if (e.target.closest('[data-all]')) { iso.clear(); rChart(); return; } const l = e.target.closest('.bt-leg span[data-id]'); if (!l) return; const id = l.dataset.id; if (iso.has(id)) iso.delete(id); else iso.add(id); rChart(); };
  $('btImp').onclick = () => $('btFile').click();
  $('btFile').onchange = async e => {
    for (const f of e.target.files) { try { importRows(parseLog(await f.text(), f.name), false); } catch { msg('Could not read ' + f.name + '. Use the sample file as a guide.'); } }
    e.target.value = '';
  };
  $('btSample').onclick = () => { const l = document.createElement('a'); l.href = URL.createObjectURL(new Blob([JSON.stringify({ matches:sample() }, null, 2)], { type:'application/json' })); l.download = 'battery-sample-log.json'; l.click(); setTimeout(() => URL.revokeObjectURL(l.href), 1000); };
  $('btDummy').onclick = () => {
    if (!act().length) { msg('Add a battery first.'); return; }
    const R = [.013, .016, .031, .021]; act().forEach((b, i) => { for (let k = 0; k < 4; k++) D.log.push({ t:Date.now() - (k * 4 + i + 1) * 1200000 - 60000, b:b.id, k:'chk', r:+(R[i % 4] * (1.1 - .067 * k) * (1 + Math.random() * .06)).toFixed(4), p:105, x:1 }); });
    importRows(parseLog(JSON.stringify(sample()), 'x.json'), true);
  };
  $('btTools').addEventListener('click', e => { if (e.target.closest('button')) $('btTools').open = false; });
  $('btClr').onclick = () => { D.log = D.log.filter(e => !e.x); save(); render(); msg('Removed the demo data.'); };
  const BST = [['sections', 'Color-coded'], ['neon', 'Neon arcade'], ['blueprint', 'Blueprint'], ['terminal', 'Retro terminal'], ['hazard', 'Pit hazard'], ['paper', 'Clipboard']], sb = $('sBat');
  let bs = 'sections'; try { bs = localStorage.getItem('frcBatStyle') || bs; } catch {}
  if (!BST.some(x => x[0] === bs)) bs = 'sections';
  sb.innerHTML = BST.map(x => `<option value="${x[0]}">${x[1]}</option>`).join(''); sb.value = bs; view.dataset.bstyle = bs;
  sb.onchange = () => { view.dataset.bstyle = sb.value; try { localStorage.setItem('frcBatStyle', sb.value); } catch {} };
  syncOn('frcBatStyle', () => { const v = localStorage.getItem('frcBatStyle') || 'sections'; view.dataset.bstyle = v; sb.value = v; });
  $('btSave').onclick = saveCheck;
  $('btAdd').onclick = () => {
    let n = 1; while (D.bats.some(b => b.name === 'Battery ' + n)) n++;
    const name = (prompt('Battery name', 'Battery ' + n) || '').trim(); if (!name) return;
    const id = 'b' + Date.now().toString(36); D.bats.push({ id, name }); sel = id; save(); render(); $('qP').focus();
  };
  $('btUndo').onclick = () => { if (!D.log.pop()) return; save(); render(); msg('Undid the last entry.'); };
  $('batExp').onclick = () => {
    const q = s => '"' + String(s).replace(/"/g, '""') + '"';
    const csv = ['time,battery,event,charger,percent,volts,ohms,match_low_volts,match_avg_volts,brownouts'].concat(D.log.map(e => [new Date(e.t).toISOString(), q(nameOf(e.b)), e.k, e.c || '', e.p ?? '', e.v ?? '', e.r ?? '', e.f ?? '', e.a ?? '', e.br ?? ''].join(','))).join('\n');
    const l = document.createElement('a'); l.href = URL.createObjectURL(new Blob([csv], { type:'text/csv' })); l.download = 'battery-log.csv'; l.click(); setTimeout(() => URL.revokeObjectURL(l.href), 1000);
  };
  window.batNow = () => { const b = feat('bat') && inRobot(); return b ? { name:b.name, since:stats(b).since } : null; };
  window.batSet = v => { batOpen = !!v; view.hidden = !batOpen; syncViewTabs(); if (batOpen) render(); };
  nextStatus(); setInterval(nextStatus, 1000);
  setInterval(() => { if (batOpen) view.querySelectorAll('[data-since]').forEach(el => { el.textContent = clock(Date.now() - +el.dataset.since); }); }, 1000);   // live timers only, so the glow never restarts
})();

