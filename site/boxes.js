// EXTRA BOXES: small live lists made from data the site already has. Used by the layout editor (added boxes)
// and by the video box, which can show one of them instead of the stream while our team is not playing. No requests of their own.
(() => {
  const D = document, el = id => D.getElementById(id), ex = escH, SW = 12000;
  const all = () => sortMatches(lastMatches || []), ours = () => all().filter(m => sideOf(m, curTeam())), nextUp = () => ours().find(m => !done(m));
  const other = c => c === 'red' ? 'blue' : 'red', keyn = k => ex(num(k));
  const at = w => { if (!w) return 'Time not posted'; const d = new Date(w * 1000), far = d.toDateString() !== new Date(NOWMS()).toDateString(); return (far ? d.toLocaleDateString([], { weekday:'short' }) + ' ' : '') + clock(w); };
  const note = t => `<div class="xb-none">${t}</div>`;
  const KINDS = {
    ours:{ name:'Our matches', info:'Our schedule with results', html() {
      const L = ours(), nx1 = nextUp(); if (!L.length) return '';
      return '<div class="xb-l">' + L.map(m => {
        const s = sideOf(m, curTeam()), a = m.alliances, u = a[s.color].score, t = a[other(s.color)].score, res = done(m) && u >= 0 && t >= 0;
        const w = !res ? '' : m.winning_alliance ? (m.winning_alliance === s.color ? 'w' : 'l') : u === t ? 't' : u > t ? 'w' : 'l';
        const mates = a[s.color].team_keys.filter(k => num(k) != curTeam()).map(keyn).join(', '), opp = a[other(s.color)].team_keys.map(keyn).join(', ');
        return `<div class="xb-r ${s.color}${m === nx1 ? ' me' : ''}${done(m) ? ' past' : ''}"><b>${ex(label(m))}</b><span class="xb-v ${w}">${res ? { w:'Won', l:'Lost', t:'Tied' }[w] + ' ' + u + '&ndash;' + t : done(m) ? 'Played' : ex(at(when(m)))}</span><small>${mates ? 'with ' + mates : ''}${mates && opp ? ' &middot; ' : ''}${opp ? 'against ' + opp : ''}</small></div>`;
      }).join('') + '</div>'; }, none:'Our matches show up here when the schedule is posted.' },
    rank:{ name:'Rankings', info:'Every team in order, with ours marked', html() {
      const L = Object.keys(ranks).sort((a, b) => ranks[a].rank - ranks[b].rank); if (!L.length) return '';
      return '<div class="xb-l">' + L.map(t => `<div class="xb-r${t == curTeam() ? ' me' : ''}"><i>${ex(ranks[t].rank)}</i><b>${ex(t)}</b><span class="xb-n">${ex((teamCache[t] || {}).nick || '')}</span><span class="xb-v">${ex(ranks[t].rec || '')}</span></div>`).join('') + '</div>'; }, none:'Rankings show up here after the first qualification matches.' },
    opp:{ name:'Next opponents', info:'Who we play against next, with rank and record', title() { const m = nextUp(); return m ? 'Against us in ' + label(m) : 'Next opponents'; }, html() {
      const m = nextUp(), s = m && sideOf(m, curTeam()), T = m ? m.alliances[other(s.color)].team_keys.map(num) : []; if (!T.length) return '';
      return '<div class="xb-l">' + T.map(t => { const r = ranks[t]; return `<div class="xb-r ${other(s.color)}">${r ? `<i>${ex(r.rank)}</i>` : ''}<b>${ex(t)}</b><span class="xb-n">${ex((teamCache[t] || {}).nick || '')}</span><span class="xb-v">${r && r.rec ? ex(r.rec) : ''}</span></div>`; }).join('') + '</div>'; }, none:'Our next opponents show up here when our next match is posted.' },
    clock:{ name:'Clock', info:'The time and how long until our next match', html() {
      const m = nextUp(), w = m && when(m), left = w ? Math.round((w * 1000 - NOWMS()) / 60000) : null, play = m && onField(m);
      const t = !m ? 'No match coming up' : label(m) + (play ? ' is up now' : left == null ? ', time not posted' : left > 0 ? ' in ' + fmtDur(left) : ' any minute now');
      return `<div class="xb-ck"><div class="xb-time">${ex(clock(NOWMS() / 1000))}</div><div class="xb-until"><b>${ex(t)}</b>${m && !play && el('ourQueue').textContent ? `<span>${ex(el('ourQueue').textContent)}</span>` : ''}</div></div>`; }, none:'' },
    fix:{ name:'Fix list', info:'What still needs fixing', can:() => feat('chk') && !famSession(), html() {
      const F = window.ckFix ? window.ckFix.list() : []; if (!F.length) return '';
      const W = { fix:'Needs fix', hold:'On hold', done:'Fixed' };
      return '<div class="xb-l">' + F.map(f => `<div class="xb-r st-${W[f.st] ? f.st : 'fix'}"><b class="xb-n">${ex(f.name)}</b><span class="xb-v">${W[f.st] || W.fix}</span></div>`).join('') + '</div>'; }, none:'Nothing on the fix list.' },
    bat:{ name:'Battery', info:'Which battery is in the robot and for how long', can:() => feat('bat') && !famSession(), html() {
      const b = window.batNow && window.batNow(); if (!b) return '';
      const lv = el('batStat').dataset.lv, min = Math.max(0, Math.round((Date.now() - b.since) / 60000)), tip = lv === 'check' || lv === 'replace';
      return `<div class="xb-ck"><div class="xb-time">${ex(b.name)}</div><div class="xb-until"><b>In the robot for ${ex(fmtDur(min))}</b>${tip ? `<span class="xb-${lv}">${ex(el('bsWord').textContent)}. ${ex(el('bsInfo').textContent)}</span>` : ''}</div></div>`; }, none:'No battery is logged in the robot.' }
  };
  const can = k => !!KINDS[k] && (!KINDS[k].can || KINDS[k].can());
  const titleOf = k => KINDS[k].title ? KINDS[k].title() : KINDS[k].name;

  // drawing: the page is only touched when the words change
  function fill(box, k, html, title) {
    const h = box.querySelector('.label'), b = box.querySelector('.xb-b'), new1 = box._k !== k;
    if (h.textContent !== title) h.textContent = title;
    if (box._h !== html || new1) { box._h = html; box._k = k; b.innerHTML = html; b.setAttribute('aria-label', title); if (new1) { b.scrollTop = 0; box._u = 0; } box._s = ''; }
    const s = b.clientWidth + 'x' + b.clientHeight; if (s === box._s) return; box._s = s;   // our row stays in view, unless somebody is scrolling the list
    if (Date.now() - (box._u || 0) < 30000) return;
    const me = b.querySelector('.me'), past = b.querySelectorAll('.past'), row = me || (k === 'ours' && past[past.length - 1]); if (!row) return;
    const r = row.getBoundingClientRect(), c = b.getBoundingClientRect(); b.scrollTop += r.top - c.top - (b.clientHeight - r.height) / 2;
  }
  const inner = '<div class="label"></div><div class="xb-b" tabindex="0" role="region"></div>';
  const touch = box => ['wheel', 'touchstart', 'pointerdown', 'keydown'].forEach(t => box.addEventListener(t, () => { box._u = Date.now(); }, { passive:true }));
  const made = [];
  function make(k) { const e = D.createElement('section'); e.className = 'card xb xb-' + k; e.dataset.k = k; e.innerHTML = inner; touch(e); made.push(e); return e; }
  const draw = e => fill(e, e.dataset.k, KINDS[e.dataset.k].html() || note(KINDS[e.dataset.k].none), titleOf(e.dataset.k));

  // in place of the stream while we are not playing
  const nxSt = m => { const n = nxOf(m); return nx && nx.live && n && NXS.includes(n.status) ? n.status : null; };
  const onField = m => { const s = nxSt(m); return s ? s === 'On field' : all().find(x => !done(x)) === m; };
  function playing() {   // on the field, or about to walk on: on deck, or queued with one match to go
    const m = nextUp(); if (!m) return false;
    return onField(m) || nxSt(m) === 'On deck' || (stat.v === 'queue' && stat.key === m.key && all().filter(x => !done(x)).indexOf(m) <= 1);
  }
  let away = null;
  function idle() {
    const box = el('stream'), v = cfg.idle || 'field';
    let k = '';
    if (v !== 'field' && !D.body.classList.contains('ob-tour') && !D.body.classList.contains('fanon') && !playing()) {
      const L = (v === 'rotate' ? ['field', 'ours', 'rank', 'opp'] : [v]).filter(x => x === 'field' || (KINDS[x] && KINDS[x].html()));
      k = L.length ? L[Math.floor(Date.now() / SW) % L.length] : ''; if (k === 'field') k = '';   // the wall clock decides, so all screens turn over together
    }
    if (!k && !away) return;
    if (!away) { away = D.createElement('div'); away.id = 'streamAway'; away.innerHTML = inner; touch(away); }
    if (k && away.parentNode !== box) { box.appendChild(away); away._s = ''; }   // a new video empties the box
    else if (!k && away.parentNode) away.remove();
    if (window.sbCover) sbCover(!!k);
    if (k) fill(away, k, KINDS[k].html(), titleOf(k));
  }
  let cans = '';
  function tick() { if (D.hidden) return; try { if (made.length) { const c = Object.keys(KINDS).filter(can).join(); if (c !== cans) { cans = c; window.leRedraw?.(); } } made.forEach(e => { if (!e.hidden && e.isConnected) draw(e); }); idle(); } catch (e) { console.warn('boxes', e); } }
  window.boxTick = tick;
  window.xBoxes = { KINDS, can, make, draw };
  setInterval(tick, 1000); D.addEventListener('visibilitychange', tick);
})();
