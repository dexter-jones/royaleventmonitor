(() => {
  const KEY = 'frcChecklist', view = $('ckView'), el = $('chk');
  let C = { on:true, lead:2, key:'', items:['Battery', 'Bumpers', 'Radio', 'Code', 'Hardware', 'Pneumatics', 'Drive train'].map((n, i) => ({ id:'i' + i, name:n, ok:false })), issues:[] };
  try { const j = JSON.parse(localStorage.getItem(KEY)); if (j && Array.isArray(j.items) && Array.isArray(j.issues)) C = { ...C, ...j }; } catch {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(C)); } catch {} };
  // A new next match starts the checklist over on every device by itself. That is never saved on its own: only what somebody ticks or edits is.
  let curKey = null;
  const fresh = () => { if (curKey == null || C.key === curKey) return; if (C.key) C.items.forEach(i => { i.ok = false; }); C.key = curKey; };
  syncOn(KEY, () => { const j = JSON.parse(localStorage.getItem(KEY)); if (j && Array.isArray(j.items) && Array.isArray(j.issues)) { C = { ...C, ...j }; fresh(); draw(); } }, view);
  const bx = t => String(t).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const NEXT = { fix:'hold', hold:'done', done:'fix' }, LAB = { fix:'NEEDS FIX', hold:'ON HOLD', done:'FIXED' }, CL = { fix:'red', hold:'yel', done:'grn' };
  const cycle = it => { it.st = NEXT[it.st] || 'fix'; it.t = Date.now(); };
  let away = null, inM = false, alertN = 0, last = '', ph = 0, open = false;
  window.chkSync = (key, a, inMatch, al) => {
    curKey = key == null ? null : key;
    if (key == null) { away = null; inM = false; }
    else { away = a; inM = !!inMatch; alertN = al || 0; fresh(); }
    draw();
  };
  const blinking = () => C.on && away != null && !inM && away <= alertN + C.lead;   // starts blinking this many matches before our queue time
  function draw() {
    if ($('sCkOn')) { $('sCkOn').checked = !!C.on; $('sCk').disabled = !C.on; }
    if ($('ckOn') && $('ckOn').checked !== !!C.on) $('ckOn').checked = !!C.on;
    const on = !!C.on && feat('chk');
    if (document.body.classList.contains('hasck') !== on) { document.body.classList.toggle('hasck', on); window.fitStage?.(); }
    if (!on) { el.innerHTML = ''; last = ''; return; }
    const K = n => Math.min(.2, 1.4 / Math.max(1, ...String(n).split(/\s+/).map(w => w.length))).toFixed(3);   // longer words get a smaller font so they fit the box
    const items = C.items.map(i => `<button class="ckb ${i.ok ? 'grn' : 'red'}" style="--k:${K(i.name)}" data-k="item" data-id="${bx(i.id)}" type="button"><b>${bx(i.name)}</b></button>`).join('') || '<div class="cke">No items. Add some on the Checklist tab.</div>';
    const iss = C.issues.map(i => `<button class="ckb w ${CL[i.st]}" style="--k:${K(i.name)}" data-k="iss" data-id="${bx(i.id)}" type="button"><b>${bx(i.name)}</b><small>${LAB[i.st]}</small></button>`).join('') + '<button class="ckb w add" data-k="new" type="button"><b>+ Issue</b></button>';
    const h = `<div class="cksec"><div class="cklab">Checklist</div><div class="ckgrid" >${items}</div></div><div class="cksec ckfix"><div class="cklab">Fix list</div><div class="ckgrid" >${iss}</div></div>`;
    if (h !== last) { el.innerHTML = h; last = h; window.ckScale?.(); }
    el.classList.toggle('blinking', blinking());
  }
  el.addEventListener('click', e => {
    const b = e.target.closest('.ckb'); if (!b || window.pageLocked?.('tasks')) return;
    if (b.dataset.k === 'item') { const it = C.items.find(i => i.id === b.dataset.id); if (it) it.ok = !it.ok; }
    else if (b.dataset.k === 'iss') { const it = C.issues.find(i => i.id === b.dataset.id); if (it) cycle(it); }
    else { const n = (prompt('What needs fixing?') || '').trim(); if (!n) return; C.issues.push({ id:'x' + Date.now(), name:n, st:'fix', t:Date.now() }); }
    save(); draw();
  });
  { const tick = () => { const p = Math.floor(Date.now() / 500) & 1; if (p !== ph) { ph = p; el.dataset.ph = ph; el.classList.toggle('blinking', blinking()); } setTimeout(tick, 500 - Date.now() % 500 + 5); }; tick(); }   // one shared timer on the half-second, so every red box blinks together
  setInterval(() => {   // fixed items stay 3 minutes, then go away
    const n = C.issues.length; C.issues = C.issues.filter(i => !(i.st === 'done' && Date.now() - i.t > 180000));
    if (C.issues.length !== n) { save(); draw(); if (open) edit(); }
  }, 1000);

  function edit() {
    view.innerHTML = `<div class="ck-wrap"><div class="sc-card"><div class="sc-head"><h2>Pit checklist</h2></div>
      <label class="ck-row"><input type="checkbox" id="ckOn"${C.on ? ' checked' : ''}> Show the checklist column on the Match Tracker</label>
      <label class="ck-row">Start blinking <input type="number" id="ckLead" min="0" max="20" value="${bx(C.lead)}"> matches before queue time</label>
      ${C.items.map((it, i) => `<div class="ck-r" data-i="${i}"><input data-f="name" value="${bx(it.name)}"><button data-x="up" type="button">&uarr;</button><button data-x="dn" type="button">&darr;</button><button data-x="del" type="button">&times;</button></div>`).join('')}
      <div class="ck-row"><input id="ckNew" placeholder="New checklist item"><button id="ckAdd" type="button">Add item</button><button id="ckReset" type="button">Reset all to red</button></div>
      <div class="ck-row" style="color:var(--mute);font-size:.85em">Items turn red again by themselves when our next match changes.</div></div>
      <div class="sc-card"><div class="sc-head"><h2>Fix list</h2></div>
      ${C.issues.map((it, j) => `<div class="ck-r" data-j="${j}"><input data-f="name" value="${bx(it.name)}"><button class="ck-st ${CL[it.st]}" data-x="st" type="button">${LAB[it.st]}</button><button data-x="del" type="button">&times;</button></div>`).join('') || '<div class="ck-row" style="color:var(--mute)">Nothing on the fix list. Tap + Issue on the Match Tracker, or add one here.</div>'}
      <div class="ck-row"><input id="ckNewI" placeholder="New issue"><button id="ckAddI" type="button">Add issue</button></div>
      <div class="ck-row helptx" style="color:var(--mute);font-size:.85em">Tap an issue to cycle: needs fix, on hold, fixed. Fixed ones disappear after 3 minutes.</div></div>
      <div class="sc-card"><div class="sc-head"><h2>Team reminders</h2></div>
      ${remList().map(it => `<div class="ck-r ck-rem${it.at < Date.now() ? ' past' : ''}" data-r="${bx(it.id)}"><b class="ck-time">${bx(clock(it.at / 1000))}</b><input data-f="rtxt" value="${bx(it.txt)}"><button data-x="del" type="button">&times;</button></div>`).join('') || '<div class="ck-row" style="color:var(--mute)">No reminders yet.</div>'}
      <div class="ck-row"><input type="time" id="ckRT" style="width:auto"><input id="ckRX" placeholder="e.g. Judges visit our pit"><button id="ckAddR" type="button">Add</button></div>
      <div class="ck-row" style="color:var(--mute);font-size:.85em">Shows on the Match Tracker from 20 minutes before until 10 minutes after. Good for judging, inspection, photos and team meetings.</div></div></div>`;
  }
  const remList = () => (C.rem || []).filter(r => r.at > Date.now() - 3 * 3600000).sort((a, b) => a.at - b.at);
  window.ckReminders = () => feat('chk') ? remList() : [];
  window.ckOpenFixes = () => feat('chk') ? C.issues.filter(i => i.st === 'fix').map(i => i.name) : [];
  // the practice view reads the fix list and adds to it through here
  window.ckFix = {
    can:() => feat('chk') && !window.pageLocked?.('tasks'), list:() => feat('chk') ? C.issues.slice() : [],
    add:n => { const id = 'x' + Date.now() + Math.floor(Math.random() * 1000); C.issues.push({ id, name:n, st:'fix', t:Date.now() }); save(); draw(); if (open) edit(); return id; },
    rename:(id, n) => { const it = C.issues.find(i => i.id === id); if (it && it.name !== n) { it.name = n; save(); draw(); if (open) edit(); } },
    cycle:id => { const it = C.issues.find(i => i.id === id); if (it) { cycle(it); save(); draw(); if (open) edit(); } }, LAB, CL
  };
  $('sCkOn').onchange = e => { C.on = e.target.checked; save(); draw(); };   // same switch as the one on the Checklist tab
  view.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter' && (e.target.id === 'ckNew' || e.target.id === 'ckNewI' || e.target.id === 'ckRX')) $({ ckNew:'ckAdd', ckNewI:'ckAddI', ckRX:'ckAddR' }[e.target.id]).click(); });
  view.addEventListener('change', e => {
    const t = e.target;
    if (t.id === 'ckOn') C.on = t.checked; else if (t.id === 'ckLead') C.lead = Math.max(0, Math.min(20, +t.value || 0));
    else if (t.dataset.f === 'rtxt') { const q = (C.rem || []).find(q => q.id === t.closest('[data-r]').dataset.r); if (q) q.txt = t.value.trim() || q.txt; }
    else if (t.dataset.f === 'name') { const r = t.closest('[data-i],[data-j]'), o = r.dataset.i != null ? C.items[+r.dataset.i] : C.issues[+r.dataset.j]; o.name = t.value.trim() || o.name; }
    else return;
    save(); draw();
  });
  view.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const r = b.closest('[data-i],[data-j]'), x = b.dataset.x, sw = (a, i, j) => { [a[i], a[j]] = [a[j], a[i]]; };
    if (b.id === 'ckAdd') { const v = $('ckNew').value.trim(); if (v) C.items.push({ id:'i' + Date.now(), name:v, ok:false }); }
    else if (b.id === 'ckReset') C.items.forEach(i => { i.ok = false; });
    else if (b.id === 'ckAddR') { const tv = $('ckRT').value, v = $('ckRX').value.trim(); if (!tv || !v) return; const [h, m] = tv.split(':').map(Number), d = new Date(); d.setHours(h, m, 0, 0); if (d.getTime() < Date.now() - 600000) d.setDate(d.getDate() + 1); C.rem = remList().concat({ id:'r' + Date.now(), at:d.getTime(), txt:v }); }
    else if (b.closest('[data-r]') && x === 'del') { const id = b.closest('[data-r]').dataset.r; C.rem = (C.rem || []).filter(q => q.id !== id); }
    else if (b.id === 'ckAddI') { const v = $('ckNewI').value.trim(); if (v) C.issues.push({ id:'x' + Date.now(), name:v, st:'fix', t:Date.now() }); }
    else if (r && r.dataset.i != null) { const i = +r.dataset.i; if (x === 'del') C.items.splice(i, 1); else if (x === 'up' && i > 0) sw(C.items, i, i - 1); else if (x === 'dn' && i < C.items.length - 1) sw(C.items, i, i + 1); else return; }
    else if (r && r.dataset.j != null) { const j = +r.dataset.j; if (x === 'del') C.issues.splice(j, 1); else if (x === 'st') cycle(C.issues[j]); else return; }
    else return;
    save(); edit(); draw(); try { if (lastMatches.length) render(); } catch {}
  });
  window.ckIsOpen = () => open;
  window.ckRedraw = () => { try { draw(); } catch {} };
  window.ckSet = v => { open = !!v; view.hidden = !open; syncViewTabs(); if (open) edit(); };
  draw();
})();

