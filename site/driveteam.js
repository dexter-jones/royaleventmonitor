window.SD = (() => {
  let zone, F = null, mc = { ref:null, z:null, v:[] };
  const get = () => {
    let z; try { z = typeof eventInfo !== 'undefined' && eventInfo && eventInfo.timezone || undefined; } catch { z = undefined; }
    if (F && z === zone) return F; zone = z;
    const mk = (l, o) => { try { return new Intl.DateTimeFormat(l, Object.assign({ timeZone:z }, o)); } catch { return new Intl.DateTimeFormat(l, o); } };
    return F = { t:mk([], { hour:'numeric', minute:'2-digit' }), w:mk([], { weekday:'short' }), k:mk('en-US', { year:'numeric', month:'2-digit', day:'2-digit' }), p:mk('en-US', { hour:'numeric', minute:'numeric', hourCycle:'h23' }),
      u:new Intl.DateTimeFormat([], { weekday:'long', month:'short', day:'numeric', timeZone:'UTC' }), uh:new Intl.DateTimeFormat([], { hour:'numeric', minute:'2-digit', timeZone:'UTC' }), us:new Intl.DateTimeFormat([], { weekday:'short', month:'short', day:'numeric', timeZone:'UTC' }) };
  };
  const parts = (f, ts) => { const o = {}; f.formatToParts(new Date(ts * 1000)).forEach(p => { o[p.type] = p.value; }); return o; };
  const key = ts => { const p = parts(get().k, ts); return p.year + '-' + p.month + '-' + p.day; };
  const mins = ts => { const p = parts(get().p, ts); return (+p.hour % 24) * 60 + (+p.minute); };
  const num = k => Math.round(Date.parse(k + 'T00:00:00Z') / 864e5);
  const lin = ts => num(key(ts)) * 1440 + mins(ts), linK = (k, m) => num(k) * 1440 + m;
  const dayK = k => get().u.format(new Date(k + 'T12:00:00Z')), shortK = k => get().us.format(new Date(k + 'T12:00:00Z'));
  const hm = m => get().uh.format(new Date(Date.UTC(2000, 0, 1, Math.floor(m / 60) % 24, m % 60)));
  const days = () => { get(); if (mc.ref !== lastMatches || mc.z !== zone) { const s = new Set(); (lastMatches || []).forEach(m => { const t = whenSched(m) || m.time; if (t) s.add(key(t)); }); mc = { ref:lastMatches, z:zone, v:[...s].sort() }; } return mc.v; };
  const multi = () => days().length > 1;
  const time = ts => ts ? get().t.format(new Date(ts * 1000)) : '';
  const t = ts => ts ? (multi() ? get().w.format(new Date(ts * 1000)) + ' ' : '') + time(ts) : '';
  return { key, mins, lin, linK, num, time, t, day:ts => dayK(key(ts)), dayK, shortK, hm, days, multi, tzName:() => (get(), zone || 'device') };
})();
window.staffDay = SD.day; window.staffTime = SD.t;
(() => {
  const KEY = 'frcTracker.drive.v1', view = $('driveView');
  const ROLES = [['driver', 'Driver'], ['operator', 'Operator'], ['coach', 'Coach'], ['human', 'Human player'], ['tech', 'Technician'], ['media', 'Media']], ROLES2 = ROLES;   // safety moved to the Pit tab (it changes independently of our matches)
  let D = { roster:{}, def:{}, ov:{}, pool:[], safe:'' };
  try { const j = JSON.parse(localStorage.getItem(KEY)); if (j && typeof j === 'object') D = { ...D, ...j }; } catch {}
  if (D.people) { ROLES.forEach(([r]) => { D.roster[r] = Array.from(new Set([...(D.roster[r] || []), ...D.people])); }); delete D.people; }
  ROLES.forEach(([r]) => { D.roster[r] = D.roster[r] || []; });
  const mig = () => { if (!D.def || typeof D.def !== 'object') D.def = {}; if (!D.ov || typeof D.ov !== 'object') D.ov = {}; if (D.safe && D.def.safety === undefined) D.def.safety = D.safe; };   // old single safety person = the default safety for every match
  mig();
  const save = () => { D.safe = D.def.safety || ''; try { localStorage.setItem(KEY, JSON.stringify(D)); } catch {} };
  syncOn(KEY, () => { const j = JSON.parse(localStorage.getItem(KEY)); if (!j || typeof j !== 'object') return; D = { roster:{}, def:{}, ov:{}, pool:[], safe:'', ...j }; ROLES.forEach(([r]) => { D.roster[r] = D.roster[r] || []; }); mig(); paint(); if (open) { if (window.staffSec && window.staffSec() !== 'drive') window.staffTick?.(1); else draw(); } }, view);
  const bx = t => String(t).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  let key = null, open = false, pick = null, edit = false;   // pick = { m:'all'|matchKey, r:role } while the name picker is open
  const mine = () => { try { return sortMatches(lastMatches).filter(m => sideOf(m, curTeam())); } catch { return []; } };
  const isOv = (k, r) => !!(D.ov[k] && D.ov[k][r] !== undefined && D.ov[k][r] !== (D.def[r] || ''));
  const who = (r, k) => (k && D.ov[k] && D.ov[k][r] !== undefined ? D.ov[k][r] : D.def[r]) || '';
  const sn = n => window.shortName ? window.shortName(n, people().map(o => o.n)) : n;   // first name only, plus last initial when two people share a first name

  function paint() {   // the Next Match card and the safety strip
    $('ourDrive').innerHTML = key ? ROLES.map(([r, n]) => who(r, key) ? `<i>${n}</i><b>${bx(sn(who(r, key)))}</b>` : '').join('') : '';
    const pl = key && D.plan && D.plan[key] ? String(D.plan[key]).trim() : ''; $('ourPlan').innerHTML = pl ? '<b>Plan</b> ' + bx(pl) : '';
    const nm = mine().find(m => m.key === key), ps = window.pitSafety ? window.pitSafety() : null, sf = ps ? ps.name : '', st = $('safety'), mt = ps && ps.t && SD.multi() ? ps.t : 0; st.hidden = !sf;
    $('safetyTxt').innerHTML = sf ? '<small>Safety' + (mt ? ' \u00b7 ' + bx(SD.t(mt).split(' ')[0]) : '') + '</small><b>' + bx(sn(sf)) + '</b>' : '';
    st.style.setProperty('--sl', Math.max(.55, Math.min(1, 13 / Math.max(1, sf.length))).toFixed(2));
    if (key && nm && SD.multi() && whenSched(nm)) $('ourDrive').innerHTML = '<i>Day</i><b>' + bx(SD.day(whenSched(nm))) + '</b>' + $('ourDrive').innerHTML;
  }
  window.driveRepaint = () => paint();
  window.driveSync = k => { key = k; paint(); if (open && document.activeElement?.id !== 'dvPlan') { if (window.staffSec && window.staffSec() !== 'drive') window.staffTick?.(); else draw(); } };
  window.driveRedraw = () => { if (open) draw(); };
  window.driveHas = name => { const k = lc(name); return !!k && (ROLES.some(([r]) => (D.roster[r] || []).some(n => lc(n) === k) || lc(D.def[r] || '') === k) || Object.keys(D.ov || {}).some(m => Object.keys(D.ov[m] || {}).some(r => lc(D.ov[m][r] || '') === k))); };
  window.driveForget = name => { const k = lc(name); if (!k) return; ROLES.forEach(([r]) => { D.roster[r] = (D.roster[r] || []).filter(n => lc(n) !== k); if (lc(D.def[r] || '') === k) D.def[r] = ''; }); D.pool = (D.pool || []).filter(n => lc(n) !== k); Object.keys(D.ov || {}).forEach(m => { Object.keys(D.ov[m] || {}).forEach(r => { if (lc(D.ov[m][r] || '') === k) delete D.ov[m][r]; }); if (!Object.keys(D.ov[m]).length) delete D.ov[m]; }); save(); if (open) draw(); };
  window.driveData = () => ({ D, who, key: () => key, ROLES, ROLES2 });   // read-only use by the staffing board
  view.addEventListener('input', e => { if (e.target.id !== 'dvPlan' || !key) return; D.plan = D.plan || {}; D.plan[key] = e.target.value; const keep = new Set(mine().filter(m => !done(m)).map(m => m.key)); Object.keys(D.plan).forEach(k => { if (!keep.has(k) && k !== key) delete D.plan[k]; }); save(); paint(); });

  // Drive grid: one row per OUR match, one column per role (+ Safety), continuous blocks like a calendar
  const lc = t => String(t || '').trim().toLowerCase();
  const F = { sel:'', foc:'', selB:null, q:'', all:false, played:false, n:3, msg:'' };
  let undoS = [], redoS = [], msgT = 0, dr = null, ghost = null, just = 0;
  const ro = () => { const m = window.teamMe && window.teamMe(); return !!(m && (m.fam || m.ro)); };
  const phone = () => matchMedia('(max-width:700px)').matches;
  const flat = () => { const o = {}; Object.keys(D.def).forEach(r => { o['def|' + r] = D.def[r]; }); Object.keys(D.ov).forEach(k => Object.keys(D.ov[k]).forEach(r => { o[k + '|' + r] = D.ov[k][r]; })); return o; };
  const setFlat = (id, v) => { const [k, r] = id.split('|'); if (k === 'def') { if (v === undefined) delete D.def[r]; else D.def[r] = v; } else { const o = D.ov[k] = D.ov[k] || {}; if (v === undefined) delete o[r]; else o[r] = v; if (!Object.keys(o).length) delete D.ov[k]; } };
  const say = (t, ms) => { F.msg = t || ''; clearTimeout(msgT); if (t) msgT = setTimeout(() => { F.msg = ''; const el = view.querySelector('.dg-note'); if (el) { el.textContent = ''; el.hidden = true; } }, ms || 9000); };
  function act(label, fn) {
    if (ro()) return false; const A = flat(); fn(); const B = flat(), ops = [];
    new Set([...Object.keys(A), ...Object.keys(B)]).forEach(i => { if (A[i] !== B[i]) ops.push({ i, o:A[i], n:B[i] }); });
    if (!ops.length) return false; undoS.push({ label, ops }); if (undoS.length > 60) undoS.shift(); redoS.length = 0; say('');
    save(); paint(); draw(); window.staffToast && window.staffToast(label); return true;
  }
  function undo(redo) { const x = (redo ? redoS : undoS).pop(); if (!x) return; x.ops.forEach(p => setFlat(p.i, redo ? p.n : p.o)); (redo ? undoS : redoS).push(x); save(); paint(); draw(); window.staffToast && window.staffToast((redo ? 'Redid: ' : 'Undid: ') + x.label); }
  const holds = (k, name, except) => { const r = ROLES2.find(([x]) => x !== except && lc(who(x, k)) === lc(name)); return r ? r[1] : ''; };
  const mlabel = k => { const m = mine().find(x => x.key === k); return m ? label(m) : 'this match'; };
  const why = (k, r, name) => { const h = name && holds(k, name, r); return h ? name + ' is already ' + h + ' in ' + mlabel(k) + '. One person can only hold one role per match.' : ''; };
  const rowRoles = k => { const o = {}; ROLES2.forEach(([r]) => { o[r] = who(r, k); }); return o; };
  const rng = (a, b) => { const x = label(a), y = label(b), p = /^(\D*)(\d+)$/.exec(x), q = /^(\D*)(\d+)$/.exec(y); return p && q && p[1] === q[1] ? p[1] + p[2] + '\u2013' + q[2] : x + ' \u2013 ' + y; };
  function placeOne(k, r, name) {
    const bad = why(k, r, name); if (bad) { say(bad); draw(); return false; }
    const rn = ROLES2.find(x => x[0] === r)[1]; return act(name ? 'Placed ' + name + ' as ' + rn + ' for ' + mlabel(k) : 'Cleared ' + rn + ' for ' + mlabel(k), () => put(k, r, name));
  }
  function people() {
    const m = new Map(), add = (n, dv) => { n = String(n || '').trim(); if (!n) return; const k = lc(n), o = m.get(k) || { n, drive:false }; if (dv) o.drive = true; m.set(k, o); };
    (window.staffNames ? window.staffNames() : []).forEach(o => add(o.n, o.drive));
    ROLES.forEach(([r]) => { (D.roster[r] || []).forEach(n => add(n, true)); if (D.def[r]) add(D.def[r], true); }); (D.pool || []).forEach(n => add(n, false));
    Object.keys(D.ov).forEach(k => ROLES.forEach(([r]) => D.ov[k][r] && add(D.ov[k][r], true)));
    return [...m.values()].sort((a, b) => a.n.localeCompare(b.n, undefined, { sensitivity:'base', numeric:true }));
  }
  const chipsHTML = () => {
    const q = lc(F.q); let l = people().filter(o => !q || lc(o.n).includes(q)); if (!F.all && !q) { const d = l.filter(o => o.drive); if (d.length) l = d; }
    return l.map(o => `<span class="st-chip dg-chip ${F.sel === o.n ? 'sel' : ''}" data-d="brush" data-pn="${bx(o.n)}" role="button" tabindex="0" aria-pressed="${F.sel === o.n}">${o.drive ? '<em class="st-dt">Drive</em>' : ''}<b>${bx(sn(o.n))}</b><u class="st-sch" data-who="n:${bx(o.n)}" role="button" aria-label="Open ${bx(o.n)}'s schedule" title="Open schedule">\u25A4</u></span>`).join('') || '<p class="st-empty">Nobody matches.</p>';
  };
  const focKey = ms => F.foc && ms.some(m => m.key === F.foc) ? F.foc : key && ms.some(m => m.key === key) ? key : ((ms.find(m => !done(m)) || ms[0] || {}).key || '');
  function toolbar(ms, foc) {
    const dis = ms.length && !ro() ? '' : ' disabled', fl = foc ? label(ms.find(m => m.key === foc)) : 'the selected match';
    const bt = (a, l, t, c) => `<button type="button" class="st-b ${c || ''}" data-d="${a}" title="${bx(t)}"${dis}>${l}</button>`, g = (x, lb) => `<span class="st-g" role="group" aria-label="${lb}">${x}</span>`;
    const nm = people().map(o => o.n), sf = D.def.safety || '';
    return `<div class="st-tb" role="toolbar" aria-label="Drive team tools">${ro() ? '' : g(bt('fill', 'Auto-fill roles \u25B8', 'Fill empty boxes from the match before, starting at ' + fl, 'pri'), 'Auto-fill') + g(bt('copy1', 'Copy to next', 'Copy every role of ' + fl + ' into the next match') + bt('copyN', 'Same for', 'Copy every role of ' + fl + ' forward for N matches') + `<input type="number" class="st-in st-num st-nn" min="1" max="999" id="dgN" value="${F.n}" aria-label="How many matches the tools change" title="How many matches the tools change">` + bt('rotate', 'Rotate', 'Move each person one role over, in each of the next N matches') + bt('shiftE', '\u25C0 Shift', 'Pull everyone one match earlier (a match was dropped)') + bt('shiftL', 'Shift \u25B6', 'Push everyone one match later (a match was added)'), 'Fill tools')
      + g(bt('clearall', 'Clear all', 'Empty every role and the usual lineup (asks first, one undo step)', 'dng'), 'Danger')}</div>`;
  }
  function draw() {
    if (window.staffSec && window.staffSec() !== 'drive') { window.staffDraw(view); return; }   // Pit / Scouting / People sections live in staffing.js
    const ms = mine(), ni = ms.findIndex(m => !done(m)), nx = ni < 0 ? ms.length : ni, foc = focKey(ms), first = F.played ? 0 : Math.max(0, nx - 1), list = ms.slice(first), multi = SD.multi(), ph = phone();
    let pos = 0, tpl = [], pre = '', dk = '';
    const P = list.map((m, x) => { const t = whenSched(m), k = t ? SD.key(t) : ''; if (multi && k !== dk) { dk = k; pos++; tpl.push('var(--dh)'); pre += `<div class="sd-day" style="grid-row:${pos}" data-day="${k}">${bx(t ? SD.day(t) : 'Time not posted yet')}</div>`; } pos++; tpl.push('var(--rh)'); return { m, p:pos, k, pl:done(m), x:first + x }; });
    let body = '';
    if (ph) {
      let d2 = ''; body = P.map(o => { const t = whenSched(o.m); let h = ''; if (multi && o.k !== d2) { d2 = o.k; h = `<div class="sd-day">${bx(t ? SD.day(t) : 'Time not posted yet')}</div>`; }
        return h + `<div class="dg-pm ${o.pl ? 'pl' : ''} ${o.m.key === key ? 'nx' : ''}"><div class="dg-ph"><b>${bx(label(o.m))}${o.m.key === key ? '<em>NEXT</em>' : ''}</b><small>${bx(SD.t(t) || 'time not posted')}</small></div>${ROLES2.map(([r, n]) => { const v = who(r, o.m.key); return `<button type="button" class="dg-pc ${r === 'safety' ? 'sf' : ''}" data-d="cell" data-k="${o.m.key}" data-r="${r}"><i>${n}</i>${v ? `<b>${bx(v)}</b>` : '<b class="e">\u2014</b>'}</button>`; }).join('')}</div>`; }).join('');
    } else {
      let cells = '', blks = '';
      P.forEach(o => { const me = sideOf(o.m, curTeam()), nxt = o.m.key === key;
        cells += `<button type="button" class="dg-rl ${me ? me.color[0] : ''} ${o.pl ? 'pl' : ''} ${o.m.key === foc ? 'foc' : ''} ${nxt ? 'nx' : ''}" style="grid-row:${o.p}" data-d="foc" data-k="${o.m.key}" data-x="${o.x}" title="Start the tools from this match"><b>${bx(label(o.m))}${nxt ? '<em>NEXT</em>' : ''}</b><small>${bx(SD.t(whenSched(o.m)) || 'time not posted')}${me ? ' \u00b7 ' + me.color + ' ' + me.pos : ''}</small></button>`;
        ROLES2.forEach(([r, n], c) => { cells += `<button type="button" class="dg-cell ${o.pl ? 'pl' : ''}" style="grid-row:${o.p};grid-column:${c + 2}" data-d="cell" data-k="${o.m.key}" data-r="${r}" data-x="${o.x}" aria-label="${bx(label(o.m) + ' ' + n)}: empty, click to choose someone"></button>`; }); });
      ROLES2.forEach(([r, rn], c) => { let x = 0; while (x < P.length) { const nm = who(r, P[x].m.key); if (!nm) { x++; continue; } let y = x; while (y + 1 < P.length && lc(who(r, P[y + 1].m.key)) === lc(nm) && P[y + 1].k === P[x].k) y++;
        const a = P[x], b = P[y], n = y - x + 1, dup = P.slice(x, y + 1).some(o => holds(o.m.key, nm, r)), sel = F.selB && F.selB.r === r && F.selB.x0 === a.x;
        blks += `<div class="dg-blk c${c} ${r === 'safety' ? 'sf' : ''} ${sel ? 'sel' : ''} ${a.pl ? 'pl' : ''} ${dup ? 'warn' : ''} ${n > 1 ? 'tall' : ''}" role="button" tabindex="0" aria-pressed="${!!sel}" style="grid-row:${a.p} / span ${n};grid-column:${c + 2}" data-d="blk" data-r="${r}" data-x0="${a.x}" data-x1="${b.x}" data-n="${bx(nm)}" ${dup ? `title="${bx(nm + ' also holds another role in one of these matches')}"` : ''} aria-label="${bx(nm + ', ' + rn + ', ' + (n > 1 ? rng(a.m, b.m) : label(a.m)))}"><b data-who="n:${bx(nm)}" title="Open ${bx(nm)}'s schedule">${bx(sn(nm))}</b><small>${bx(n > 1 ? rng(a.m, b.m) : label(a.m))}</small>${ro() ? '' : '<u class="dg-rs" title="Drag to extend or shorten"></u>'}</div>`;
        x = y + 1; } });
      body = `<div class="dg-grid"><div class="dg-hd"><span id="sdCur" data-multi="${multi ? 1 : 0}">Match</span>${ROLES2.map(([, n]) => `<span>${n}</span>`).join('')}</div><div class="dg-body" style="grid-template-rows:${tpl.join(' ')}">${pre}${cells}${blks}</div></div>`;
    }
    const sel = ms.find(m => m.key === key), dm = ms.find(m => whenSched(m)), dateNote = !multi && dm ? SD.day(whenSched(dm)) : '';
    const coach = F.sel ? `Placing ${F.sel}: click boxes (or drag the name down a column). Click the name again, or press Esc, to stop.` : F.selB ? 'Block selected: press Delete to clear it, or drag its bottom edge to extend or shorten it.' : 'Drag a name down a column to fill many matches. Or click a box and pick someone. Drag a block\u2019s bottom edge to make it longer.';
    view.innerHTML = (window.staffBar ? window.staffBar('drive') : '') + `<div class="dv-wrap">
      <div class="dv-card dg-main"><h2>Drive team${dateNote ? ` <small class="sd-date">${bx(dateNote)}</small>` : ''}</h2>
        ${ro() ? '' : `<div class="dg-people"><div class="dg-pt"><input type="search" id="dgPQ" class="st-in" placeholder="Search people" value="${bx(F.q)}" autocomplete="off" data-lpignore="true" aria-label="Search people"><button type="button" class="st-b ${F.all ? 'on' : ''}" data-d="all" title="Show everyone, not only the drive team">Everyone</button><button type="button" class="st-b" data-d="newp" title="Add somebody who is not on the list">+ New person</button></div><div class="st-chips" id="dgChips">${chipsHTML()}</div></div>`}
        ${toolbar(ms, foc)}
        <p class="st-coach dg-coach" role="status">${bx(ro() ? 'Read only.' : coach)}</p><p class="dg-note" role="alert" ${F.msg ? '' : 'hidden'}>${bx(F.msg)}</p>
        ${first > 0 ? `<button type="button" class="st-more" data-d="played">Show ${first} played match${first === 1 ? '' : 'es'} above</button>` : ''}
        ${P.length ? body : '<p class="dv-help">Your matches show up here once the schedule is loaded.</p>'}
        <div class="dv-legend">Blocks run while the same person keeps a role. Safety is set on the Pit tab.</div></div>
      <div class="dv-side"><div class="dv-card"><h2>${key && sel ? 'Plan for ' + bx(label(sel)) : 'Match plan'}</h2>
        ${key ? `<p class="dv-help">Strategy for our next match. It shows under the next match on the Match Tracker.</p><textarea id="dvPlan" class="dv-plan" placeholder="e.g. Defend 3476 after auto, climb at 20 s">${bx((D.plan || {})[key] || '')}</textarea>` : '<p class="dv-help">Shows up once your next match is known.</p>'}</div></div></div>`
      + (pick ? modal() : '');
    const tb = view.querySelector('.st-tb'); view.style.setProperty('--tbh', (tb ? tb.offsetHeight : 0) + 'px'); curDay();
  }
  function curDay() { const c = $('sdCur'); if (!c || c.dataset.multi !== '1') return; const hd = view.querySelector('.dg-hd'); if (!hd) return; const y = hd.getBoundingClientRect().bottom; let t = ''; view.querySelectorAll('.sd-day').forEach(d => { if (d.getBoundingClientRect().top <= y + 2) t = d.textContent; }); c.textContent = t ? t.replace(/^(\w{3})\w*,/, '$1,') : (view.querySelector('.sd-day') || {}).textContent || 'Match'; }
  view.addEventListener('scroll', () => { if (open) curDay(); }, { passive:true });
  const pickList = () => { const { k, r } = pick, cur = who(r, k), q = lc(pick.q); return people().filter(o => !q || lc(o.n).includes(q)).map(o => { const h = holds(k, o.n, r); return `<button type="button" class="${lc(o.n) === lc(cur) ? 'on' : ''} ${h ? 'busy' : ''}" data-a="name" data-n="${bx(o.n)}">${bx(sn(o.n))}${o.drive ? ' <em class="st-dt">Drive</em>' : ''}${h ? `<small>already ${bx(h)} this match</small>` : ''}</button>`; }).join('') || '<p class="st-empty">Nobody matches.</p>'; };
  function modal() {
    if (pick.clear) return `<div class="dv-modal" data-a="close"><div class="dv-pick" role="dialog" aria-label="Clear all"><h3>Clear the whole drive plan?</h3><p class="sub2">This empties every role for every match, the usual lineup and the safety choices. People stay on the list. You can undo this.</p><div class="foot"><button type="button" data-a="close" id="dgCancel">Cancel</button><button type="button" class="dng2" data-a="doclear">Clear all</button></div></div></div>`;
    if (pick.add) return `<div class="dv-modal" data-a="close"><div class="dv-pick" role="dialog" aria-label="New person"><h3>New person</h3><p class="sub2">Added to the people list with a Drive tag. Then drag their name, or click boxes.</p><div class="dg-new"><input id="dgNew" class="st-in" maxlength="40" placeholder="Name" autocomplete="off" aria-label="Name"><button type="button" data-a="new">Add</button></div><div class="foot"><button type="button" data-a="close">Cancel</button></div></div></div>`;
    const { k, r } = pick, rn = ROLES2.find(x => x[0] === r)[1], cur = who(r, k);
    return `<div class="dv-modal" data-a="close"><div class="dv-pick" role="dialog" aria-label="${bx(rn)}"><h3>${bx(rn)} for ${bx(mlabel(k))}</h3><p class="sub2">${cur ? 'Now: ' + bx(cur) + '.' : 'Nobody yet.'} Only this match changes.</p>
      <input type="search" id="dgPick" class="st-in" placeholder="Search people" value="${bx(pick.q || '')}" autocomplete="off" aria-label="Search people"><div class="dg-pl" id="dgPL">${pickList()}</div>
      <div class="dg-new"><input id="dgNew" class="st-in" maxlength="40" placeholder="New person's name" autocomplete="off" aria-label="New person's name"><button type="button" data-a="new">Add and use</button></div>
      <button type="button" class="add" data-a="none">Nobody for this match</button>${D.def[r] && isOv(k, r) ? `<button type="button" class="add" data-a="usual">Back to the usual: ${bx(D.def[r])}</button>` : ''}
      <div class="foot"><button type="button" data-a="close">Cancel</button></div></div></div>`;
  }
  const put = (m, r, v) => {
    if (m === 'all') D.def[r] = v;
    else { const o = D.ov[m] = D.ov[m] || {}; if (v === (D.def[r] || '')) delete o[r]; else o[r] = v; if (!Object.keys(o).length) delete D.ov[m]; }
  };
  const focI = ms => ms.findIndex(m => m.key === focKey(ms));
  function tool(a) {
    const ms = mine(), i = focI(ms); if (i < 0 || ro()) return; const n = Math.max(1, Math.min(9999, +F.n || 3)), fl = label(ms[i]), nd = x => !done(x);
    if (a === 'fill') { let c = 0; act('Auto-filled roles from the match before, from ' + fl, () => { let prev = i > 0 ? rowRoles(ms[i - 1].key) : null; ms.slice(i, i + n).forEach(m => { if (nd(m) && prev) ROLES2.forEach(([r]) => { if (!who(r, m.key) && prev[r] && !holds(m.key, prev[r], r)) { put(m.key, r, prev[r]); c++; } }); prev = rowRoles(m.key); }); }); if (!c) { say('Nothing to fill: every box already has someone, or the match before is empty.'); draw(); } return; }
    if (a === 'copy1' || a === 'copyN') { const src = rowRoles(ms[i].key), k = a === 'copy1' ? 1 : n, todo = ms.slice(i + 1, i + 1 + k).filter(nd); act('Copied ' + fl + ' roles to the next ' + todo.length + ' match' + (todo.length === 1 ? '' : 'es'), () => todo.forEach(m => ROLES2.forEach(([r]) => put(m.key, r, src[r])))); return; }
    if (a === 'rotate') { const base = rowRoles(ms[i].key), R = ROLES.map(x => x[0]); act('Rotated roles over the next ' + n + ' matches', () => ms.slice(i + 1, i + 1 + n).filter(nd).forEach((m, j) => R.forEach((r, s) => put(m.key, r, base[R[((s - (j + 1)) % R.length + R.length) % R.length]])))); return; }
    if (a === 'shiftE' || a === 'shiftL') { const dir = a === 'shiftL' ? 1 : -1, rows = ms.slice(i).filter(nd), A = rows.map(m => rowRoles(m.key)); act('Moved everyone ' + (dir > 0 ? 'one match later' : 'one match earlier') + ' from ' + fl, () => rows.forEach((m, j) => { const f = A[j - dir]; ROLES2.forEach(([r]) => put(m.key, r, f ? f[r] : '')); })); return; }
  }
  view.addEventListener('click', e => {
    if (Date.now() - just < 80) { e.preventDefault(); e.stopPropagation(); return; }
    if (e.target.closest('[data-who]')) return;
    const b = e.target.closest('[data-d],[data-a]'); if (!b || !view.contains(b)) return;
    if (b.classList.contains('dv-modal') && e.target !== b) return;
    const d = b.dataset.d, a = b.dataset.a, n = b.dataset.n;
    if (d) {
      if (d === 'foc') { F.foc = b.dataset.k; F.selB = null; draw(); }
      else if (d === 'brush') { F.sel = F.sel === b.dataset.pn ? '' : b.dataset.pn; F.selB = null; say(''); draw(); }
      else if (d === 'all') { F.all = !F.all; draw(); }
      else if (d === 'played') { F.played = true; draw(); }
      else if (d === 'newp') { pick = { k:'', r:'', add:true }; draw(); const i = $('dgNew'); if (i) i.focus(); }
      else if (d === 'cell' || d === 'blk') {
        let k = b.dataset.k, r = b.dataset.r;
        if (d === 'blk') { const under = document.elementsFromPoint(e.clientX, e.clientY).find(x => x.classList && x.classList.contains('dg-cell') && x.dataset.r === r); if (F.sel && under) { k = under.dataset.k; } else { const sb = F.selB && F.selB.r === r && F.selB.x0 === +b.dataset.x0; F.selB = sb ? null : { r, x0:+b.dataset.x0, x1:+b.dataset.x1 }; draw(); return; } }
        if (ro()) return; if (F.sel) { say(''); placeOne(k, r, F.sel); } else { pick = { k, r, q:'' }; F.selB = null; draw(); const i = $('dgPick'); if (i && !phone()) i.focus(); }
      } else if (d === 'sfall') { const v = ($('dgSf') || {}).value || ''; act(v ? 'Set ' + v + ' as safety for every match' : 'Cleared safety for every match', () => { if (v) D.def.safety = v; else delete D.def.safety; Object.keys(D.ov).forEach(k => { delete D.ov[k].safety; if (!Object.keys(D.ov[k]).length) delete D.ov[k]; }); }); }
      else if (d === 'clearall') { if (Object.keys(flat()).length) { pick = { clear:true }; draw(); const c = $('dgCancel'); if (c) c.focus(); } }
      else tool(d);
      return;
    }
    const pm = pick && pick.k, pr = pick && pick.r;
    if (a === 'close') { pick = null; edit = false; }
    else if (a === 'name') { const k = pm, r = pr; pick = null; if (placeOne(k, r, n)) return; }
    else if (a === 'usual') { const k = pm, r = pr; pick = null; act('Back to the usual ' + r + ' for ' + mlabel(k), () => { if (D.ov[k]) { delete D.ov[k][r]; if (!Object.keys(D.ov[k]).length) delete D.ov[k]; } }); return; }
    else if (a === 'none') { const k = pm, r = pr; pick = null; placeOne(k, r, ''); return; }
    else if (a === 'new') { const v = (($('dgNew') || {}).value || '').trim().slice(0, 40); if (!v) return; const k = pm, r = pr, add = pick.add; pick = null; if (window.staffAddPerson) window.staffAddPerson(v, 'Drive'); else if (!D.roster.driver.includes(v)) D.roster.driver.push(v); if (!add && k) { placeOne(k, r, v); return; } F.sel = v; save(); }
    else if (a === 'doclear') { pick = null; F.selB = null; act('Cleared the whole drive plan', () => { Object.keys(D.def).forEach(r => delete D.def[r]); Object.keys(D.ov).forEach(k => delete D.ov[k]); }); return; }
    else return;
    save(); paint(); draw();
  });
  view.addEventListener('input', e => {
    const t = e.target;
    if (t.id === 'dgPQ') { F.q = t.value; $('dgChips').innerHTML = chipsHTML(); }
    else if (t.id === 'dgPick' && pick) { pick.q = t.value; $('dgPL').innerHTML = pickList(); }
    else if (t.id === 'dgN') F.n = Math.max(1, Math.min(9999, +t.value || 1));
  });
  view.addEventListener('keydown', e => {
    if (e.target.id === 'dgNew' && e.key === 'Enter') { e.preventDefault(); const b = view.querySelector('[data-a="new"]'); if (b) b.click(); return; }
    if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset && /^(brush|blk)$/.test(e.target.dataset.d || '')) { e.preventDefault(); e.target.click(); }
  });
  document.addEventListener('keydown', e => {
    if (!open || (window.staffSec && window.staffSec() !== 'drive')) return;
    if (e.key === 'Escape') { if (pick) { pick = null; edit = false; draw(); } else if (F.sel || F.selB) { F.sel = ''; F.selB = null; draw(); } return; }
    const a = document.activeElement; if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && F.selB && !pick && !ro()) { e.preventDefault(); const s = F.selB, ms = mine(); F.selB = null; act('Cleared ' + who(s.r, ms[s.x0].key) + ' from ' + (s.x1 - s.x0 + 1) + ' match' + (s.x1 > s.x0 ? 'es' : ''), () => { for (let x = s.x0; x <= s.x1; x++) put(ms[x].key, s.r, ''); }); }
  });
  // drag: paint a person down a column from a name chip, or resize a block by its bottom edge
  const cellAtPt = (x, y) => { const c = document.elementsFromPoint(x, y).find(q => q.classList && q.classList.contains('dg-cell')) || null; return c && view.contains(c) ? c : null; };
  const clearPv = () => view.querySelectorAll('.st-pv,.st-pvx').forEach(x => x.classList.remove('st-pv', 'st-pvx'));
  const gridMs = () => { const ms = mine(), ni = ms.findIndex(m => !done(m)), nx = ni < 0 ? ms.length : ni; return ms.slice(F.played ? 0 : Math.max(0, nx - 1)); };   // the same rows the grid draws (data-x is an index into this list)
  const cellEl = (x, r) => view.querySelector(`.dg-cell[data-x="${x}"][data-r="${r}"]`);
  const startDr = () => { if (!dr || dr.on) return; dr.on = true; document.body.classList.add('st-dragging'); ghost = document.createElement('div'); ghost.className = 'st-ghost'; document.body.appendChild(ghost); if (dr.el) { dr.el.classList.add('moving'); try { dr.el.setPointerCapture(dr.id); } catch {} } };
  const endDrag = () => { if (dr && dr.timer) clearTimeout(dr.timer); if (ghost) ghost.remove(); ghost = null; clearPv(); document.body.classList.remove('st-dragging'); view.querySelectorAll('.moving').forEach(x => x.classList.remove('moving')); };
  view.addEventListener('pointerdown', e => {
    if (ro() || (e.button != null && e.button > 0) || e.target.closest('input,textarea,select') || (window.staffSec && window.staffSec() !== 'drive')) return;
    const rs = e.target.closest('.dg-rs'), chip = !rs && !e.target.closest('.st-sch') && e.target.closest('[data-pn]'), blk = !rs && !chip && e.target.closest('.dg-blk'), touch = e.pointerType === 'touch';
    if (rs) { const b = rs.parentElement; dr = { kind:'rs', r:b.dataset.r, x0:+b.dataset.x0, x1:+b.dataset.x1, end:+b.dataset.x1, name:b.dataset.n, id:e.pointerId, el:b, sx:e.clientX, sy:e.clientY, on:false, stop:'' }; }
    else if (blk) { dr = { kind:'mv', r:blk.dataset.r, x0:+blk.dataset.x0, x1:+blk.dataset.x1, ts:+blk.dataset.x0, g:-1, name:blk.dataset.n, id:e.pointerId, el:blk, sx:e.clientX, sy:e.clientY, on:false, stop:'', touch, timer:0 }; }
    else if (chip) dr = { kind:'paint', name:chip.dataset.pn, r:'', a:-1, path:[], id:e.pointerId, sx:e.clientX, sy:e.clientY, on:false, stop:'', touch, timer:0 };
    if (dr && dr.touch) { const d = dr; d.timer = setTimeout(() => { if (dr === d && !d.on) { startDr(); if (navigator.vibrate) try { navigator.vibrate(15); } catch {} } }, 320); }
  });
  document.addEventListener('touchmove', e => { if (dr && dr.on && e.cancelable) e.preventDefault(); }, { passive:false });
  document.addEventListener('pointermove', e => {
    if (!dr || e.pointerId !== dr.id) return;
    if (!dr.on) { if (Math.hypot(e.clientX - dr.sx, e.clientY - dr.sy) < (dr.touch ? 10 : 5)) return; if (dr.touch) { clearTimeout(dr.timer); dr = null; return; } startDr(); }
    ghost.style.transform = `translate(${e.clientX + 12}px,${e.clientY + 12}px)`;
    const vr = view.getBoundingClientRect(); if (e.clientY < vr.top + 90) view.scrollTop -= 18; else if (e.clientY > vr.bottom - 60) view.scrollTop += 18;
    const c = cellAtPt(e.clientX, e.clientY); if (!c) return; const x = +c.dataset.x, ms = gridMs(); clearPv(); dr.stop = '';
    if (dr.kind === 'paint') {
      dr.r = c.dataset.r; dr.a = x; const s = 1; dr.path = [];   // no trail: only the cell under the pointer
      for (let i = dr.a; i !== x + s; i += s) { const m = ms[i]; if (!m) break; const w = why(m.key, dr.r, dr.name); if (w) { dr.stop = w; const el = cellEl(i, dr.r); if (el) el.classList.add('st-pvx'); break; } dr.path.push(i); const el = cellEl(i, dr.r); if (el) el.classList.add('st-pv'); }
      ghost.textContent = dr.name + (dr.path.length ? ' \u2022 ' + dr.path.length + ' match' + (dr.path.length === 1 ? '' : 'es') : '') + (dr.stop ? ' \u2022 stopped' : ''); ghost.classList.toggle('stop', !!dr.stop);
    } else if (dr.kind === 'mv') {
      const n = dr.x1 - dr.x0 + 1; if (dr.g < 0) dr.g = Math.max(0, Math.min(n - 1, x - dr.x0));
      const ts = Math.max(0, Math.min(ms.length - n, x - dr.g)); dr.ts = dr.x0; let bad = '';
      for (let i = ts; i < ts + n && !bad; i++) { const cur = who(dr.r, ms[i].key), own = i >= dr.x0 && i <= dr.x1; bad = why(ms[i].key, dr.r, dr.name) || (!own && cur && lc(cur) !== lc(dr.name) ? cur + ' is already ' + ROLES2.find(q => q[0] === dr.r)[1] + ' in ' + label(ms[i]) + '. Clear or move that block first.' : ''); }
      if (bad) dr.stop = bad; else { dr.ts = ts; for (let i = ts; i < ts + n; i++) { const el = cellEl(i, dr.r); if (el) el.classList.add('st-pv'); } }
      ghost.textContent = dr.name + ' \u2022 ' + (n > 1 ? rng(ms[dr.ts], ms[dr.ts + n - 1]) : label(ms[dr.ts])) + (dr.stop ? ' \u2022 stopped' : ''); ghost.classList.toggle('stop', !!dr.stop);
    } else {
      const t = Math.max(dr.x0, Math.min(ms.length - 1, x)); let end = dr.x1;
      if (t > dr.x1) { for (let i = dr.x1 + 1; i <= t; i++) { const cur = who(dr.r, ms[i].key), w = why(ms[i].key, dr.r, dr.name) || (cur && lc(cur) !== lc(dr.name) ? cur + ' is already ' + ROLES2.find(q => q[0] === dr.r)[1] + ' in ' + label(ms[i]) + '. Clear or move that block first.' : ''); if (w) { dr.stop = w; break; } end = i; } } else end = t;
      dr.end = end; for (let i = dr.x1 + 1; i <= end; i++) { const el = cellEl(i, dr.r); if (el) el.classList.add('st-pv'); } dr.el.style.opacity = end < dr.x1 ? '.6' : '';
      ghost.textContent = dr.name + ' \u2022 ' + label(ms[end]) + (dr.stop ? ' \u2022 stopped' : ''); ghost.classList.toggle('stop', !!dr.stop);
    }
  });
  const fin = (e, ok) => {
    if (!dr || e.pointerId !== dr.id) return; const d = dr; dr = null; if (!d.on) return; if (d.el) d.el.style.opacity = ''; endDrag(); just = Date.now(); window.sdJust = just; const ms = gridMs();
    if (!ok) return; if (d.stop) say(d.stop, 12000);
    if (d.kind === 'mv') { if (d.ts !== d.x0) { const n = d.x1 - d.x0 + 1; act('Moved ' + d.name + ' to ' + label(ms[d.ts]), () => { for (let i = 0; i < n; i++) put(ms[d.x0 + i].key, d.r, ''); for (let i = 0; i < n; i++) put(ms[d.ts + i].key, d.r, d.name); }); } else draw(); }
    else if (d.kind === 'paint') { if (d.path.length) act('Placed ' + d.name + ' as ' + ROLES2.find(q => q[0] === d.r)[1] + ' for ' + d.path.length + ' match' + (d.path.length === 1 ? '' : 'es'), () => d.path.forEach(i => put(ms[i].key, d.r, d.name))); else draw(); }
    else if (d.end > d.x1) act('Extended ' + d.name + ' to ' + label(ms[d.end]), () => { for (let i = d.x1 + 1; i <= d.end; i++) put(ms[i].key, d.r, d.name); });
    else if (d.end < d.x1) act('Shortened ' + d.name + ' to end at ' + label(ms[d.end]), () => { for (let i = d.end + 1; i <= d.x1; i++) put(ms[i].key, d.r, ''); });
    else draw();
  };
  document.addEventListener('pointerup', e => fin(e, true)); document.addEventListener('pointercancel', e => fin(e, false));
  window.driveApi = { who, ROLES:ROLES2, list:() => mine(), set:(k, r, v) => { put(k, r, v); save(); paint(); }, hist:() => ({ u:undoS.length, r:redoS.length }), undo:() => undo(false), redo:() => undo(true), isOv };
  window.driveIsOpen = () => open;
  window.driveSet = v => { open = !!v; view.hidden = !open; syncViewTabs(); if (open) { window.staffOpened?.(); pick = null; edit = false; draw(); } };
  paint();
})();
