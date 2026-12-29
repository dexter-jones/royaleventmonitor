// Saved per event in frcTracker.practice.v1 (shared): { '<event>': { tests:[{id,m,txt,who,ok,t}], res:{ pm7:{v,note,t,fx} }, extra:[{id,t}] } }.  m = 'pm7', an extra match's id, or 'any'.
// In an event replay the same shape is kept under PRACK_DEMO, on this device only, plus fix:[] so a replay never touches the real fix list.
(() => {
  const KEY = 'frcTracker.practice.v1', DEMO = 'frcPractice.replay.v1', PREF = 'frcPractice.view.v1', view = $('pracView');
  const V = { ok:'Worked', tune:'Needs tuning', broke:'Broke' };
  const get = k => { try { const j = JSON.parse(localStorage.getItem(k)); return j && typeof j === 'object' && !Array.isArray(j) ? j : {}; } catch { return {}; } };
  const uid = p => p + Date.now().toString(36) + Math.floor(Math.random() * 1e5).toString(36);
  const evKey = () => String((cfg.demo ? cfg.demoEvent : cfg.event) || '').trim().toLowerCase();
  const slot = () => (cfg.demo ? String(curTeam() || '') + ':' : '') + evKey();
  const empty = () => ({ tests:[], res:{}, extra:[] });
  const data = () => { const b = get(cfg.demo ? DEMO : KEY)[slot()] || {}; return { tests:Array.isArray(b.tests) ? b.tests : [], res:b.res || {}, extra:Array.isArray(b.extra) ? b.extra : [], fix:Array.isArray(b.fix) ? b.fix : [] }; };
  const RO = () => !!(window.teamMe?.()?.fam || window.pageLocked?.('tracker'));
  function change(fn) {   // always starts from what is saved right now, so nothing that arrived a moment ago is lost
    if (RO() || !evKey()) return;
    const k = cfg.demo ? DEMO : KEY, all = get(k), b = all[slot()] = Object.assign(empty(), all[slot()]);
    if (fn(b) === false) return;
    try { localStorage.setItem(k, JSON.stringify(all)); } catch { return; }
    draw();
  }
  syncOn(KEY, () => draw(), document.createElement('i'));   // draw() itself waits while somebody is typing here

  // when it shows
  const all = () => sortMatches(lastMatches || []), pracs = ms => ms.filter(m => m.comp_level === 'pm');
  function state() {
    if (!evKey() || !feat('prac') || SCR || window.__remSandbox || document.body.classList.contains('fanon') || window.fanIsOpen?.()) return { can:false, on:false };
    const ms = all(), pr = pracs(ms), begun = qualsBegun(ms);
    if (begun) return { can:false, on:false };
    const active = pr.some(m => !done(m));
    let near = false;
    if (!cfg.demo && eventInfo && eventInfo.start_date) {   // no practice schedule: can still be opened from the day before until quals are posted
      const s = new Date(eventInfo.start_date + 'T00:00:00').getTime(), e = new Date((eventInfo.end_date || eventInfo.start_date) + 'T23:59:59').getTime();
      near = Date.now() > s - 86400000 && Date.now() < e && !ms.some(m => m.comp_level !== 'pm');
    }
    const can = active || pr.length > 0 || near, p = get(PREF), pref = p.k === (cfg.demo ? 'demo:' : '') + evKey() ? p.v : '';
    return { can, on:can && (pref === 'on' || (active && pref !== 'off')) };
  }
  const setPref = v => { try { localStorage.setItem(PREF, JSON.stringify({ k:(cfg.demo ? 'demo:' : '') + evKey(), v })); } catch {} draw(); };
  let on = false;
  window.pracIsOn = () => on;
  $('btnPrac').onclick = () => setPref(on ? 'off' : 'on');
  $('pvPill').onclick = () => setPref('on');

  // inspection
  const insp = { ev:'', at:0, v:null };
  const INS = { hold:['On hold', 'warn'], 'in-progress':['Inspection in progress', 'warn'], complete:['Passed inspection', 'good'], reinspection:['Needs reinspection', 'bad'], queued:['In line for inspection', 'warn'], 'not-started':['Not inspected yet', 'bad'] };
  async function loadInsp() {
    const ev = evKey(); if (insp.ev !== ev) { insp.ev = ev; insp.at = 0; insp.v = null; }
    if (cfg.demo || !cfg.nexus || Date.now() - insp.at < 120000) return;
    insp.at = Date.now();
    try {
      const r = await fetch(`https://frc.nexus/api/v1/event/${ev}/inspection`, { headers:{ 'Nexus-Api-Key':cfg.nexus } });
      const j = r.ok ? await r.json() : null; if (insp.ev !== ev) return;
      insp.v = j && typeof j === 'object' ? j[String(curTeam())] || null : null;
    } catch { if (insp.ev === ev) insp.v = null; }
    draw();
  }
  function inspNow() {
    if (!cfg.demo) return insp.ev === evKey() ? insp.v : null;
    const n = demo.pm.length, f = n ? (n + demo.step) / n : 1;   // replay: made-up progress over the morning
    return f < .1 ? { status:'not-started' } : f < .2 ? { status:'queued', queuePosition:Math.max(1, Math.ceil((.2 - f) * 50)) } : f < .3 ? { status:'in-progress' } : { status:'complete', inspected:true };
  }

  // drawing
  const ui = { m:null, draft:{}, res:null };   // m: match picked in the test box (null = our next one), res: match whose result is being typed
  const box = (id, cls) => `<section class="pv-box ${cls || ''}" data-sec="${id}"></section>`;
  const last = {};
  function put(id, html) {
    const el = view.querySelector(`[data-sec="${id}"]`), a = document.activeElement; if (!el) return;
    el.hidden = !html;
    if (last[id] === html || (a && el.contains(a) && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName))) return;
    last[id] = html; el.innerHTML = html;
    el.querySelectorAll('[data-draft]').forEach(i => { if (ui.draft[i.dataset.draft] != null) i.value = ui.draft[i.dataset.draft]; });
  }
  const shortM = m => label(m), nick = n => (teamCache[n] || {}).nick || '';
  const teamLi = k => `<li><b>${escH(num(k))}</b><span>${escH(nick(num(k)))}</span></li>`;
  const nameOf = (id, d) => { if (id === 'any') return 'Any match'; const pm = /^pm(\d+)$/.exec(id); if (pm) return WD('Practice ', 'Practice ') + pm[1]; const x = d.extra.find(e => e.id === id); return x ? 'Extra match, ' + SD.t(x.t / 1000) : 'A removed match'; };
  const dayT = t => t ? (SD.multi() ? SD.day(t) + ', ' : '') + fmtTime(t) : 'Time not posted yet';

  let held = false;   // a finger or mouse button is down: redrawing now would swallow the click
  view.addEventListener('pointerdown', () => { held = true; });
  ['pointerup', 'pointercancel'].forEach(t => addEventListener(t, () => { if (held) setTimeout(() => { held = false; window.pracDraw(); }, 30); }, true));

  function draw() {
    if (held) return;
    const s = state(); on = s.on;
    document.body.classList.toggle('pracon', on); view.hidden = !on;
    $('btnPrac').hidden = !s.can; $('btnPrac').textContent = on ? 'Normal tracker' : 'Practice view'; $('btnPrac').setAttribute('aria-pressed', String(on));
    $('pvPill').hidden = !s.can || on;
    if (!on) return;
    loadInsp();
    if (!view.firstChild) view.innerHTML = `<div class="pv-wrap">${box('head', 'pv-head')}${box('top', 'pv-top')}<div class="pv-mid">${box('insp')}${box('tests', 'pv-tests')}${box('fix')}${box('drive')}${box('bat')}</div>${box('list', 'pv-list')}${box('foot', 'pv-foot')}</div>`;
    const ms = all(), pr = pracs(ms), mine = pr.filter(m => sideOf(m, curTeam())), next = mine.find(m => !done(m)), d = data(), ro = RO(), dis = ro ? ' disabled' : '';
    const nk = next ? 'pm' + next.match_number : null, team = escH(curTeam());

    put('head', `<div><h2>Practice day</h2><span>Team ${team}${cfg.demo ? ' &middot; event replay, nothing here is saved for the team' : ''}${ro ? ' &middot; view only' : ''}</span></div><button type="button" data-a="off">Go to the normal tracker</button>`);

    // next match
    if (next) {
      const me = sideOf(next, curTeam()), opp = me.color === 'red' ? 'blue' : 'red', un = ms.filter(m => !done(m)), away = un.indexOf(next);
      const st = inMatchNow ? 'match' : stat.v, q = $('ourQueue').textContent, due = $('nextCard').classList.contains('alert');
      const partners = next.alliances[me.color].team_keys.filter(k => num(k) != curTeam());
      next.alliances.red.team_keys.concat(next.alliances.blue.team_keys).forEach(k => { if (!nick(num(k))) ensureTeam(num(k)); });
      put('top', `<div class="pv-next"><small>Our next practice match</small><b class="pv-big">${escH(shortM(next))}</b><span>Estimated: ${escH(dayT(when(next)))}</span><strong>${escH($('ourAway').textContent || (away ? away + ' away' : 'UP NOW'))}</strong></div>
        <button type="button" class="pv-q ${st}${due ? ' due' : ''}" data-a="queue"${ro || inMatchNow ? ' disabled' : ''}><b>${{ pit:'At pit', queue:'In the queue', match:'In match' }[st] || 'At pit'}</b><span>${escH(q)}</span>${ro || inMatchNow ? '' : `<small>${st === 'queue' ? 'Tap if we are back at the pit' : 'Tap when we are in the queue'}</small>`}</button>
        <div class="pv-side ${me.color}"><b>${me.color.toUpperCase()}</b><span>Station ${me.pos}</span></div>
        <div class="pv-teams"><small>With us</small><ul>${partners.map(teamLi).join('') || '<li><span>No partners listed</span></li>'}</ul></div>
        <div class="pv-teams opp"><small>Against</small><ul>${next.alliances[opp].team_keys.map(teamLi).join('') || '<li><span>Not listed</span></li>'}</ul></div>`);
    } else {
      const [h, p] = !pr.length ? ['No practice schedule', 'This event has not posted one, or we cannot see it. Everything below still works. Add your matches with "+ Extra match" as you play them.']
        : mine.length ? ['Practice matches done', 'No more scheduled practice matches for us. The qualification schedule is next.'] : ['Not in the practice schedule', `Team ${curTeam()} has no scheduled practice match here. Use "+ Extra match" if you play as a filler.`];
      put('top', `<div class="pv-next"><b class="pv-big">${escH(h)}</b><span>${escH(p)}</span></div>`);
    }

    // inspection
    const iv = inspNow(); let ih = '';
    if (iv && (iv.status || iv.inspected != null)) {
      const [t, c] = INS[iv.status] || (iv.inspected ? INS.complete : INS['not-started']);
      ih = `<h3>Inspection</h3><p class="pv-insp ${c}"><b>${t}</b>${iv.status === 'queued' && iv.queuePosition > 0 ? `<span>Number ${escH(iv.queuePosition)} in line</span>` : ''}</p>${cfg.demo ? '<small>Simulated for the replay</small>' : ''}`;
    }
    put('insp', ih);

    // tests
    const ids = [...mine.map(m => 'pm' + m.match_number), ...d.extra.map(e => e.id), 'any'];
    if (ui.m && !ids.includes(ui.m)) ui.m = null;
    const cur = ui.m || nk || 'any', isDone = id => { const m = mine.find(x => 'pm' + x.match_number === id); return m ? done(m) : id !== 'any'; };
    const left = d.tests.filter(t => !t.ok && t.m !== cur && (t.m === 'any' || isDone(t.m)));
    const names = (() => { try { return (window.staffNames?.() || []).map(x => x.n).filter(Boolean).sort((a, b) => a.localeCompare(b)); } catch { return []; } })();
    const people = w => `<option value="">Anyone</option>` + [...new Set(w ? [w, ...names] : names)].map(n => `<option${n === w ? ' selected' : ''}>${escH(n)}</option>`).join('');
    const row = (t, mv) => `<li class="${t.ok ? 'ok' : ''}" data-t="${escH(t.id)}"><label><input type="checkbox" data-a="tick"${t.ok ? ' checked' : ''}${dis}><span>${escH(t.txt)}${mv ? `<small>${escH(nameOf(t.m, d))}</small>` : ''}</span></label>${mv && !ro ? `<button type="button" data-a="move" title="Move to ${escH(nameOf(cur, d))}">Move here</button>` : ''}${ro ? (t.who ? `<em>${escH(t.who)}</em>` : '') : names.length || t.who ? `<select data-a="who" aria-label="Who does this test">${people(t.who)}</select>` : ''}${ro ? '' : '<button type="button" class="pv-x" data-a="deltest" title="Remove this test" aria-label="Remove this test">&times;</button>'}</li>`;
    const here = d.tests.filter(t => t.m === cur);
    put('tests', `<h3>Things to test</h3><label class="pv-for">For <select data-a="for">${ids.map(i => `<option value="${escH(i)}"${i === cur ? ' selected' : ''}>${escH(nameOf(i, d))}${i === nk ? ' (next)' : ''}</option>`).join('')}</select></label>
      <ul class="pv-ul">${here.map(t => row(t)).join('') || '<li class="none">Nothing to test yet.</li>'}</ul>
      ${ro ? '' : '<div class="pv-add"><input id="pvNew" data-draft="new" maxlength="160" placeholder="e.g. Auto from the left side" aria-label="New test"><button type="button" data-a="addtest">Add</button></div>'}
      ${left.length ? `<h4>Not finished yet</h4><ul class="pv-ul">${left.map(t => row(t, true)).join('')}</ul>` : ''}`);

    // fix list
    const F = window.ckFix, fl = cfg.demo ? d.fix : F ? F.list() : [], canFix = !ro && (cfg.demo || F?.can());
    put('fix', !cfg.demo && !feat('chk') ? '' : `<h3>Fix list</h3><ul class="pv-ul">${fl.map(i => `<li data-f="${escH(i.id)}"><span class="pv-fn">${escH(i.name)}</span><button type="button" class="pv-st ${escH(F?.CL[i.st] || 'red')}" data-a="fix"${canFix ? '' : ' disabled'}>${escH(F?.LAB[i.st] || 'NEEDS FIX')}</button></li>`).join('') || '<li class="none">Nothing to fix.</li>'}</ul>${canFix ? '<div class="pv-add"><input id="pvFix" data-draft="fix" maxlength="160" placeholder="What needs fixing?" aria-label="New fix"><button type="button" data-a="addfix">Add</button></div>' : ''}${cfg.demo ? '<small>Only in this replay. Your real fix list is not changed.</small>' : ''}`);

    // drive team, battery
    let dh = '';
    if (feat('drive') && window.driveApi) { const r = window.driveApi.ROLES.map(([k, n]) => [n, window.driveApi.who(k, next ? next.key : null)]).filter(x => x[1]); if (r.length) dh = `<h3>Drive team${next ? ' for ' + escH(shortM(next)) : ''}</h3><dl>${r.map(([n, w]) => `<dt>${escH(n)}</dt><dd>${escH(w)}</dd>`).join('')}</dl>`; }
    put('drive', dh);
    const b = window.batNow?.(); put('bat', b ? `<h3>Battery in the robot</h3><p class="pv-insp"><b>${escH(b.name)}</b>${b.since ? `<span>Since ${escH(HM.format(new Date(b.since)))}</span>` : ''}</p>` : '');

    // all our practice matches
    const rows = mine.map(m => ({ id:'pm' + m.match_number, t:when(m) || 0, n:shortM(m), m })).concat(d.extra.map(e => ({ id:e.id, t:e.t / 1000, n:'Extra match', x:true }))).sort((a, b) => (a.t || Infinity) - (b.t || Infinity) || 0);
    const li = r => {
      const sd = r.m && sideOf(r.m, curTeam()), res = d.res[r.id], fin = r.x || done(r.m), can = fin || (r.id === nk && inMatchNow) || !!res, typing = ui.res === r.id;
      return `<li data-m="${escH(r.id)}" class="${r.id === nk ? 'next' : ''}${fin ? ' fin' : ''}"><div class="pv-mn"><b>${escH(r.n)}</b><span>${r.t ? escH(SD.t(r.t)) : 'No time yet'}</span>${sd ? `<i class="${sd.color}">${sd.color === 'red' ? 'Red' : 'Blue'} ${sd.pos}</i>` : ''}${r.id === nk ? '<em>Next</em>' : ''}</div>
        ${can ? `<div class="pv-res">${Object.keys(V).map(v => `<button type="button" data-a="res" data-v="${v}" class="${v}${(typing ? 'broke' : res && res.v) === v ? ' on' : ''}" aria-pressed="${!!(res && res.v === v)}"${dis}>${V[v]}</button>`).join('')}</div>` : '<div class="pv-res wait">Not played yet</div>'}
        ${typing && !ro ? `<div class="pv-note"><input data-draft="n${escH(r.id)}" data-a="note" maxlength="200" placeholder="What broke?" aria-label="What broke"><button type="button" data-a="broke">${cfg.demo || F?.can() ? 'Save and add to fix list' : 'Save'}</button><button type="button" data-a="cancel">Cancel</button></div>`
          : res ? (ro ? (res.note ? `<div class="pv-note"><span>${escH(res.note)}</span></div>` : '') : `<div class="pv-note"><input data-a="note" maxlength="200" value="${escH(res.note || '')}" placeholder="Short note (optional)" aria-label="Note"></div>`) : ''}
        ${r.x && !ro ? '<button type="button" class="pv-x" data-a="delx" title="Remove this match" aria-label="Remove this match">&times;</button>' : ''}</li>`;
    };
    put('list', `<div class="pv-lh"><h3>Our practice matches</h3>${ro ? '' : '<button type="button" data-a="addx" title="For a match you played from the filler line">+ Extra match</button>'}</div><ul class="pv-ms">${rows.map(li).join('') || '<li class="none">None listed.</li>'}</ul>`);
    put('foot', pr.some(m => m.src === 'first') ? '<a href="https://frc-events.firstinspires.org/services/API" target="_blank" rel="noopener">Event Data provided by FIRST</a>' : '');
  }
  window.pracDraw = () => { try { draw(); } catch (e) { console.warn('practice view', e); } };

  // actions
  const text = id => { const i = $(id), v = i ? i.value.trim() : ''; if (i) { i.value = ''; delete ui.draft[i.dataset.draft]; } return v; };
  const again = id => { document.activeElement?.blur?.(); draw(); $(id)?.focus(); };
  const pname = id => nameOf(id, data());
  function addTest() { const v = text('pvNew'); if (!v) return; const m = view.querySelector('[data-a="for"]').value; change(b => { b.tests.push({ id:uid('t'), m, txt:v, who:'', ok:false, t:Date.now() }); }); again('pvNew'); }
  function addFix() { const v = text('pvFix'); if (!v) return; if (cfg.demo) change(b => { (b.fix = b.fix || []).push({ id:uid('x'), name:v, st:'fix', t:Date.now() }); }); else if (window.ckFix?.can()) window.ckFix.add(v); again('pvFix'); }
  const fixName = (id, note) => pname(id) + ': ' + (note || 'something broke');
  function saveBroke(id, note) {
    if (RO()) return;
    ui.res = null; delete ui.draft['n' + id];
    const old = data().res[id], real = !cfg.demo && window.ckFix?.can(); let fx = old && old.fx || '';
    if (real) { if (fx && window.ckFix.list().some(i => i.id === fx)) window.ckFix.rename(fx, fixName(id, note)); else if (!old || old.v !== 'broke') fx = window.ckFix.add(fixName(id, note)); }
    change(b => {
      if (cfg.demo) { b.fix = b.fix || []; const it = b.fix.find(i => i.id === fx); if (it) it.name = fixName(id, note); else if (!old || old.v !== 'broke') { fx = uid('x'); b.fix.push({ id:fx, name:fixName(id, note), st:'fix', t:Date.now() }); } }
      b.res[id] = { v:'broke', note, t:Date.now(), ...(fx ? { fx } : {}) };
    });
  }
  view.addEventListener('click', e => {
    const b = e.target.closest('button[data-a]'); if (!b || b.disabled) return;
    const a = b.dataset.a, t = b.closest('[data-t]')?.dataset.t, m = b.closest('[data-m]')?.dataset.m, f = b.closest('[data-f]')?.dataset.f;
    if (a === 'off') return setPref('off');
    if (RO()) return;
    held = false; if (view.contains(document.activeElement)) document.activeElement.blur();
    if (a === 'queue') toggleStatus();
    else if (a === 'addtest') addTest();
    else if (a === 'addfix') addFix();
    else if (a === 'deltest') change(x => { x.tests = x.tests.filter(i => i.id !== t); });
    else if (a === 'move') { const to = view.querySelector('[data-a="for"]').value; change(x => { const i = x.tests.find(i => i.id === t); if (i) i.m = to; }); }
    else if (a === 'fix') { if (cfg.demo) change(x => { const i = (x.fix || []).find(i => i.id === f); if (i) i.st = { fix:'hold', hold:'done', done:'fix' }[i.st] || 'fix'; }); else if (window.ckFix?.can()) { window.ckFix.cycle(f); draw(); } }
    else if (a === 'addx') change(x => { x.extra.push({ id:uid('e'), t:Date.now() }); });
    else if (a === 'delx') change(x => { x.extra = x.extra.filter(i => i.id !== m); delete x.res[m]; x.tests.forEach(i => { if (i.m === m) i.m = 'any'; }); });
    else if (a === 'cancel') { ui.res = null; delete ui.draft['n' + m]; draw(); }
    else if (a === 'broke') saveBroke(m, b.closest('.pv-note').querySelector('input').value.trim());
    else if (a === 'res') {
      const v = b.dataset.v, old = data().res[m];
      if (old && old.v === v) return change(x => { delete x.res[m]; });   // tapping the chosen one again clears it
      if (v === 'broke') { ui.res = m; ui.draft['n' + m] = old && old.note || ''; draw(); view.querySelector(`[data-draft="n${m}"]`)?.focus(); return; }
      ui.res = null; change(x => { x.res[m] = { v, note:old && old.note || '', t:Date.now() }; });
    }
  });
  view.addEventListener('input', e => { const k = e.target.dataset.draft; if (k) ui.draft[k] = e.target.value; });
  view.addEventListener('change', e => {
    const a = e.target.dataset.a, val = e.target.value, li = e.target.closest('[data-t]'), m = e.target.closest('[data-m]')?.dataset.m;
    if (e.target.tagName === 'SELECT' || e.target.type === 'checkbox') e.target.blur();
    if (a === 'for') { ui.m = val; draw(); }
    else if (a === 'tick') { const v = e.target.checked; change(x => { const i = x.tests.find(i => i.id === li.dataset.t); if (i) i.ok = v; }); }
    else if (a === 'who') change(x => { const i = x.tests.find(i => i.id === li.dataset.t); if (i) i.who = val; });
    else if (a === 'note' && ui.res !== m) { const old = data().res[m], n = val.trim(); if (!old || (old.note || '') === n) return; if (old.v === 'broke') saveBroke(m, n); else change(x => { if (x.res[m]) x.res[m].note = n; }); }
  });
  view.addEventListener('focusout', () => setTimeout(window.pracDraw, 60));
  view.addEventListener('keydown', e => {
    if (!/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return; e.stopPropagation();
    if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') return;
    if (e.target.id === 'pvNew') addTest(); else if (e.target.id === 'pvFix') addFix();
    else if (e.target.dataset.a === 'note') { const m = e.target.closest('[data-m]').dataset.m; if (ui.res === m) saveBroke(m, e.target.value.trim()); else e.target.blur(); }
  });
  window.pracDraw();
})();
