// The on/off choice is one shared item { apps:{ tba, sb, tpw, shared, qr, fs, other } }. Imported rows are saved in the same shape as QRScout entries,
// so the same team merge and the same per-team maths work for both. Written without ?. and ?? so older iPads can read this file.
(() => {
  const APPS = 'frcTracker.scoutApps.v1', OTHER = 'frcTracker.otherApp.v1', QR = 'frcTracker.qrscout.v1', SEEN = 'frcTracker.tpwSeen.v1';
  const IDS = ['tba', 'sb', 'tpw', 'shared', 'qr', 'fs', 'other'];
  const DEFAULT_ON = ['tba', 'sb', 'shared'];   // on until someone switches them off ('shared' is other teams' scouts in Purple Warehouse)
  const LIMIT = 850000;   // the server refuses items over 900000

  // plain logic
  // a scouting app nobody has switched yet is on only if the team is already using it
  function isOn(id, apps, have) {
    if (apps && apps.apps && typeof apps.apps[id] === 'boolean') return apps.apps[id];
    if (DEFAULT_ON.indexOf(id) >= 0) return true;
    if (id === 'tpw') return !!(have.tpwKey || have.tpwSeen);
    const d = have[id] || {};
    return !!(d.cfg || Object.keys(d.ev || {}).length);
  }
  // comma, tab or semicolon separated text with quoted cells
  function parseTable(text, literal) {   // literal: the file never quotes cells, so a quote mark is just text
    const t = String(text).replace(/^\uFEFF/, ''), first = t.split(/\r|\n/)[0] || '';
    const d = first.indexOf('\t') >= 0 ? '\t' : first.indexOf(',') >= 0 ? ',' : ';';
    const rows = [];
    let row = [], cur = '', quoted = false;
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (quoted) { if (c !== '"') cur += c; else if (t[i + 1] === '"') { cur += '"'; i++; } else quoted = false; }
      else if (c === '"' && cur === '' && !literal) quoted = true;
      else if (c === d) { row.push(cur); cur = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
      else cur += c;
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    const full = rows.filter(r => r.some(x => x.trim() !== ''));
    // Lovat never quotes, swaps commas in notes for semicolons, and puts notes last. So a line with
    // no comma after a full row is the rest of that row's note.
    if (!literal || !full.length || full[0].length < 3 || full[0][full[0].length - 1].trim().toLowerCase() !== 'notes') return full;
    const n = full[0].length, out = [];
    full.forEach(r => {
      const prev = out[out.length - 1];
      if (r.length === 1 && out.length > 1 && prev.length === n) prev[n - 1] += ' ' + r[0];
      else out.push(r);
    });
    return out;
  }
  function colsFor(head) {
    const seen = {};
    return head.map((h, i) => {
      const l = (h.trim() || 'Column ' + (i + 1)).slice(0, 80), base = l.toLowerCase().replace(/[^a-z0-9]/g, '') || 'col' + (i + 1);
      let c = base, n = 2;
      while (seen['$' + c]) c = base + '#' + n++;
      seen['$' + c] = 1;
      return { c, l, y:'' };
    });
  }
  function hash(s) {
    let a = 0x811c9dc5, b = 0x1000193;
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x5bd1e995); }
    return 'o' + (a >>> 0).toString(36) + '-' + (b >>> 0).toString(36) + '-' + s.length;
  }
  // export layouts checked against each project's own export code (Lovat server, Scoutradioz reports route, Maneuver-2025 data page)
  const PRESETS = {
    lovat:{ name:'Lovat', team:['teamNumber'], match:['match'], skip:[], literal:true,
      help:'In the Lovat dashboard, a scouting lead opens Settings, picks the tournament and taps Export CSV. Exporting by scout report gives one row per match, which works best here. Exporting by team (season averages) also works.' },
    scoutradioz:{ name:'ScoutRadioz', team:['team_key'], match:['match_number'], skip:['year'], literal:false,
      help:'In ScoutRadioz, export the match scouting data for your event as CSV, then choose that file.' },
    maneuver:{ name:'Maneuver', team:['selectTeam'], match:['matchNumber'], skip:[], literal:false,
      help:'For the 2025 version of Maneuver (ShinyShips Maneuver-2025): on the JSON data transfer page, download the scouting data as CSV. Other seasons may name columns differently, so check the columns below.' }
  };
  const plain = h => String(h).toLowerCase().replace(/[^a-z0-9]/g, '');
  // which columns hold the team and match numbers: what was chosen last time for this app, else the preset, else a guess
  function guessCols(head, preset, saved) {
    const p = PRESETS[preset] || {}, low = head.map(plain);
    const named = list => { for (let i = 0; i < list.length; i++) { const k = list[i] ? low.indexOf(plain(list[i])) : -1; if (k >= 0) return k; } return -1; };
    const like = re => { for (let i = 0; i < low.length; i++) if (re.test(low[i])) return i; return -1; };
    let team = named([(saved || {}).team].concat(p.team || []));
    if (team < 0) team = like(/^(team(number|num|no|key)?|selectteam|robot)$/);
    if (team < 0) team = like(/team.*(number|num)|(number|num).*team/);
    let match = named([(saved || {}).match].concat(p.match || []));
    if (match < 0) match = like(/^(match(number|num|no)?|qual(ification)?(match)?(number)?)$/);
    return { team, match };
  }
  // adds the rows of a header + data table to one event. Rows already saved are not counted twice.
  function importTable(data, ev, text, by, at, replace, opt) {
    opt = opt || {};
    const p = PRESETS[opt.preset] || {};
    const out = { added:0, dup:0, full:false, differs:false, error:'' };
    let rows = parseTable(text, p.literal);
    if (rows.length < 2 || rows[0].length < 2) { out.error = 'That needs a header row and at least one row under it, with two or more columns.'; return out; }
    const teamHead = opt.team >= 0 ? rows[0][opt.team] : null, matchHead = opt.match >= 0 ? rows[0][opt.match] : null;
    if (p.skip && p.skip.length) { const keepAt = rows[0].map((h, i) => i).filter(i => p.skip.indexOf(rows[0][i].trim()) < 0); rows = rows.map(r => keepAt.map(i => r[i])); }
    const cols = colsFor(rows[0]);
    const same = data.cfg && data.cfg.cols.length === cols.length && data.cfg.cols.every((c, i) => c.l === cols[i].l);
    const has = Object.keys(data.ev || {}).length > 0;
    if (data.cfg && !same && has && !replace) { out.differs = true; return out; }
    if (!same) { data.ev = {}; data.tc = ''; }
    data.cfg = { title:'Other app', delim:'\t', cols };
    if (teamHead !== null) { const i = rows[0].indexOf(teamHead); if (i >= 0) data.tc = String(i); }
    if (matchHead !== null) { const i = rows[0].indexOf(matchHead); if (i >= 0) data.mc = String(i); } else delete data.mc;
    data.ev = data.ev || {};
    const list = data.ev[ev] = data.ev[ev] || {};
    let size = JSON.stringify(data).length;
    rows.slice(1).forEach(r => {
      if (out.full) return;
      const line = cols.map((c, i) => {
        const x = String(r[i] == null ? '' : r[i]).replace(/[\t\r\n]+/g, ' ').trim();
        return /^yes$/i.test(x) ? 'true' : /^no$/i.test(x) ? 'false' : x;
      }).join('\t');
      const id = hash(line);
      if (list[id]) { out.dup++; return; }
      const e = { at, by:by || '', r:line, d:'\t' }, add = JSON.stringify(e).length + id.length + 4;
      if (size + add > LIMIT) { out.full = true; return; }
      size += add; list[id] = e; out.added++;
    });
    if (!Object.keys(list).length) delete data.ev[ev];
    return out;
  }
  const logic = { isOn, parseTable, colsFor, importTable, guessCols, PRESETS };
  if (typeof module !== 'undefined' && module.exports) { module.exports = logic; return; }

  // shared state
  const read = k => { try { const j = JSON.parse(localStorage.getItem(k)); return j && typeof j === 'object' ? j : {}; } catch (e) { return {}; } };
  const raw = k => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } };
  const me = () => (window.teamMe && window.teamMe()) || null;
  const locked = () => !!(window.pageLocked && window.pageLocked('data')) || !!(me() && me().fam);
  const have = () => ({ tpwKey:!!cfg.tpw, tpwSeen:raw(SEEN) === '1', qr:read(QR), other:read(OTHER) });
  const on = id => isOn(id, read(APPS), have());
  const curEv = () => (cfg.demo ? cfg.demoEvent : cfg.event) || '';
  const otherName = () => String(read(OTHER).name || '').trim().slice(0, 30) || 'Other app';
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { otherSay('This device is out of storage space, so that was not saved.', true); return false; } }
  const appsChanged = () => dispatchEvent(new Event('scoutapps-changed'));
  const dataChanged = () => dispatchEvent(new Event('qr-changed'));
  // writes down the current on/off choices, so removing an app's data or connection does not also hide the app
  function keep(change) {
    if (locked()) return false;
    const d = read(APPS), apps = {};
    IDS.forEach(id => { apps[id] = on(id); });
    if (change) Object.assign(apps, change);
    if (JSON.stringify(d.apps) === JSON.stringify(apps)) return true;
    d.apps = apps;
    return save(APPS, d);
  }

  // the settings menu
  const dlg = $('scAppsDlg');
  const otherSay = (t, bad) => { const m = $('saOtherMsg'); if (m) { m.textContent = t; m.classList.toggle('bad', !!bad); } };
  // wide screens: a list of sources on the left, the chosen one's setup on the right. Phones show every source in one column instead.
  const NAV = [['Public stats'], ['tba', 'The Blue Alliance', 'Rankings, record, OPR'], ['sb', 'Statbotics', 'EPA ratings'], ['Scouting apps'], ['tpw', 'Purple Warehouse', 'Your team\u2019s scouting'], ['qr', 'QRScout', 'Scanned QR codes'], ['fs', 'FieldScout', 'Team averages'], ['other', 'Other app', 'CSV file or pasted rows']];
  const nav = $('saNav'); let cur = 'tba';
  nav.innerHTML = NAV.map(x => x.length === 1 ? '<h3>' + x[0] + '</h3>' : '<div class="sa-item" data-nav="' + x[0] + '"><button type="button" class="sa-pick"><b>' + x[1] + '</b><span>' + x[2] + '</span></button><label class="sw"><input type="checkbox" data-navon="' + x[0] + '" aria-label="Use ' + x[1] + '"><i></i></label></div>').join('');
  NAV.forEach(x => { if (x.length < 2) return; const p = document.createElement('div'); p.className = 'sa-off'; p.innerHTML = '<p>This source is off, so the Data tab does not use it.</p><button type="button" class="pri" data-turnon="' + x[0] + '">Turn on ' + x[1] + '</button>'; dlg.querySelector('[data-app="' + x[0] + '"]').appendChild(p); });
  const flip = id => dlg.querySelector('[data-appon="' + id + '"]').click();
  function show(id) { cur = id; dlg.querySelectorAll('.sa-app').forEach(s => s.classList.toggle('cur', s.dataset.app === id)); nav.querySelectorAll('.sa-item').forEach(i => { const c = i.dataset.nav === id; i.classList.toggle('cur', c); i.querySelector('.sa-pick').setAttribute('aria-current', c ? 'true' : 'false'); }); dlg.querySelector('.sa-panes').scrollTop = 0; }
  function paintNav() {
    NAV.forEach(x => {
      if (x.length < 2) return; const id = x[0], box = dlg.querySelector('[data-appon="' + id + '"]'), it = nav.querySelector('[data-nav="' + id + '"]'), sw = it.querySelector('input'), sub = it.querySelector('.sa-pick span');
      sw.checked = box.checked; sw.disabled = box.disabled; it.classList.toggle('off', !box.checked);
      const off = dlg.querySelector('[data-app="' + id + '"] .sa-off'); off.hidden = box.checked; off.querySelector('button').disabled = box.disabled;
      const st = id === 'tpw' ? $('tpwStat').textContent : id === 'fs' ? $('fsStatus').textContent : '', ok = /^Connected/.test(st), bad = box.checked && !!st && !ok && !/^Checking/.test(st);
      sub.textContent = !box.checked ? 'Off' : ok ? 'Connected' : bad ? 'Not connected' : x[2]; sub.classList.toggle('warn', bad);
    });
  }
  nav.addEventListener('click', e => { const b = e.target.closest('.sa-pick'); if (b) show(b.parentNode.dataset.nav); });
  nav.addEventListener('change', e => { const id = e.target.dataset.navon; if (id) { flip(id); show(id); } });
  dlg.addEventListener('click', e => { const id = e.target.dataset.turnon; if (id) flip(id); });
  [$('tpwStat'), $('fsStatus')].forEach(e => new MutationObserver(paintNav).observe(e, { childList:true, characterData:true, subtree:true }));
  show(cur);
  function paint() {
    const ro = locked(), fam = !!(me() && me().fam);
    $('saRo').hidden = !ro;
    $('saRo').textContent = fam ? 'Read-only: family sign-ins cannot change these.' : 'Read-only: an admin has locked the Data page.';
    IDS.forEach(id => { const box = dlg.querySelector('[data-appon="' + id + '"]'); box.checked = on(id); box.disabled = ro; const body = dlg.querySelector('[data-body="' + id + '"]'); if (body) body.hidden = !box.checked; });
    Array.prototype.forEach.call(dlg.querySelectorAll('.sa-body input, .sa-body button, .sa-body textarea, .sa-body select'), e => { if (e.id !== 'btnTPWSave') e.disabled = ro; });
    $('btnTPWSave').disabled = ro;
    if (document.activeElement !== $('fTPW')) $('fTPW').value = cfg.tpw || '';
    if (window.qrScout) window.qrScout.renderConfig($('saQR'));
    if (window.fieldScout) window.fieldScout.paintMenu();
    const d = read(OTHER), ev = curEv(), n = Object.keys((d.ev && d.ev[ev]) || {}).length;
    if (document.activeElement !== $('saOtherName')) $('saOtherName').value = d.name || '';
    const cols = d.cfg ? d.cfg.cols : [], s = d.cfg && window.qrScout ? window.qrScout.summaryOf(d, ev) : null, tc = s ? s.tc : -1;
    $('saOtherTcWrap').hidden = !d.cfg;
    $('saOtherTc').innerHTML = '<option value="">' + (tc < 0 ? 'Choose one' : 'Automatic') + '</option>' + cols.map((c, i) => '<option value="' + i + '"' + (i === tc ? ' selected' : '') + '>' + window.qrScout.esc(c.l) + '</option>').join('');
    $('saOtherSum').textContent = !ev ? 'Choose an event in Settings before importing.' : n + (n === 1 ? ' row' : ' rows') + ' saved for ' + ev + (n && tc < 0 ? '. Choose the team number column.' : '.');
    $('saOtherDrop').hidden = !n;
    paintNav();
  }
  function open(focus) {
    otherSay('');
    closePreview();
    paint();
    if (!dlg.open) dlg.showModal();
    paint();
    const s = focus && dlg.querySelector('[data-app="' + focus + '"]');
    if (s) { show(focus); const d = s.querySelector('details'); if (d) d.open = true; s.scrollIntoView({ block:'nearest' }); }
  }
  const presetId = () => $('saOtherPreset').value;
  const appKey = () => ($('saOtherName').value.trim() || (PRESETS[presetId()] || {}).name || 'Other app').toLowerCase().slice(0, 30);
  let pending = '';   // the chosen file or pasted text, waiting for the columns to be confirmed
  function preview(text, fresh) {
    const box = $('saOtherPrev'), rows = parseTable(text, (PRESETS[presetId()] || {}).literal);
    if (rows.length < 2 || rows[0].length < 2) { pending = ''; box.hidden = true; otherSay('That needs a header row and at least one row under it, with two or more columns.', true); return; }
    const esc = window.qrScout.esc, head = rows[0], saved = (read(OTHER).maps || {})[appKey()];
    const g = guessCols(head, presetId(), saved);
    const sel = fresh ? g : { team:+$('saMapTeam').value, match:+$('saMapMatch').value };
    const opts = (v, none) => '<option value="-1">' + none + '</option>' + head.map((h, i) => '<option value="' + i + '"' + (i === v ? ' selected' : '') + '>' + esc(h || 'Column ' + (i + 1)) + '</option>').join('');
    pending = text; box.hidden = false; otherSay('');
    box.innerHTML = '<p><b>' + (rows.length - 1) + (rows.length === 2 ? ' row' : ' rows') + '</b> found. Check the columns, then import.</p>' +
      '<label>Team number column <select id="saMapTeam">' + opts(sel.team, 'Choose one') + '</select></label> ' +
      '<label>Match number column <select id="saMapMatch">' + opts(sel.match, 'None') + '</select></label>' +
      '<div class="sa-table"><table><thead><tr>' + head.map(h => '<th>' + esc(h) + '</th>').join('') + '</tr></thead><tbody>' +
      rows.slice(1, 4).map(r => '<tr>' + head.map((h, i) => '<td>' + esc(String(r[i] == null ? '' : r[i]).slice(0, 200)) + '</td>').join('') + '</tr>').join('') +
      '</tbody></table></div><div class="sa-row"><button type="button" id="saMapGo">Import</button><button type="button" id="saMapCancel">Cancel</button></div>';
  }
  const closePreview = () => { pending = ''; $('saOtherPrev').hidden = true; $('saOtherPrev').innerHTML = ''; };
  function doImport(text) {
    if (locked()) return;
    const ev = curEv();
    if (!ev) { otherSay('Choose an event in Settings first.', true); return; }
    const opt = { preset:presetId(), team:+$('saMapTeam').value, match:+$('saMapMatch').value };
    if (opt.team < 0) { otherSay('Choose the team number column first.', true); return; }
    const head = parseTable(text, (PRESETS[opt.preset] || {}).literal)[0];
    let data = read(OTHER), r = importTable(data, ev, text, me() ? me().name : '', Date.now(), false, opt);
    if (r.differs) {
      if (!confirm('This has different columns from what was imported before. Replace all earlier imported rows, for every event?')) return;
      data = read(OTHER); r = importTable(data, ev, text, me() ? me().name : '', Date.now(), true, opt);
    }
    if (r.error) { otherSay(r.error, true); return; }
    data.name = ($('saOtherName').value.trim() || (PRESETS[opt.preset] || {}).name || '').slice(0, 30);
    data.maps = data.maps || {};
    data.maps[appKey()] = { team:head[opt.team] || '', match:opt.match >= 0 ? head[opt.match] : '' };
    if (!save(OTHER, data)) return;
    $('saOtherText').value = '';
    closePreview();
    otherSay('Added ' + r.added + (r.added === 1 ? ' row.' : ' rows.') + (r.dup ? ' ' + r.dup + ' already saved.' : '') + (r.full ? ' Storage is full, so some rows were left out.' : ''), r.full);
    paint(); dataChanged();
  }
  $('btnScoutApps').onclick = () => open();
  $('saClose').onclick = () => dlg.close();
  $('saOtherImport').onclick = () => { if ($('saOtherText').value.trim()) preview($('saOtherText').value, true); else otherSay('Paste the rows first, or choose a file.', true); };
  $('saOtherPrev').onclick = e => { if (e.target.id === 'saMapGo' && pending) doImport(pending); else if (e.target.id === 'saMapCancel') closePreview(); };
  const presetHelp = () => { const p = PRESETS[presetId()]; $('saPresetHelp').textContent = p ? p.help : 'Export a CSV file from your scouting app, or copy the rows. The first row must be the column names, with a team number column and number columns.'; $('saOtherName').placeholder = p ? p.name : 'Other app'; };
  $('saOtherPreset').onchange = () => { presetHelp(); if (pending) preview(pending, true); };
  presetHelp();
  $('saOtherDrop').onclick = () => {
    const d = read(OTHER), ev = curEv();
    if (locked() || !d.ev || !d.ev[ev] || !confirm('Delete the imported rows for ' + ev + ' for the whole team?')) return;
    keep(); delete d.ev[ev];
    if (save(OTHER, d)) { otherSay('Removed.'); paint(); dataChanged(); }
  };
  dlg.addEventListener('change', e => {
    const app = e.target.dataset.appon;
    if (app) { const c = {}; c[app] = e.target.checked; keep(c); paint(); appsChanged(); return; }
    if (locked()) return;
    if (e.target.id === 'saOtherFile') {
      const f = e.target.files[0]; if (!f) return;
      if (f.size > 1500000) { otherSay('That file is too big.', true); return; }
      const rd = new FileReader();
      rd.onload = () => preview(rd.result, true);
      rd.readAsText(f);
      e.target.value = '';
    } else if (e.target.id === 'saOtherName' || e.target.id === 'saOtherTc') {
      const d = read(OTHER);
      if (e.target.id === 'saOtherName') d.name = e.target.value.trim().slice(0, 30); else d.tc = e.target.value;
      if (save(OTHER, d)) { paint(); dataChanged(); }
    } else if (e.target.id === 'fTPW') { cfg.tpw = e.target.value.trim(); persist(); if (window.scoutInvalidate) window.scoutInvalidate(); }
  });

  const repaint = () => { if (dlg.open) paint(); };
  if (typeof syncOn === 'function') {
    syncOn(APPS, () => { repaint(); appsChanged(); }, dlg);
    syncOn(OTHER, () => { repaint(); dataChanged(); }, dlg);
  }
  addEventListener('storage', e => { if (e.key === APPS) { repaint(); appsChanged(); } else if (e.key === OTHER) { repaint(); dataChanged(); } });
  addEventListener('adm-changed', repaint);

  window.scoutApps = {
    on, keep, open, otherName, parseTable,
    stored:id => { const a = read(APPS).apps; return a ? a[id] : undefined; },
    setPurple:v => { try { localStorage.setItem(SEEN, v ? '1' : '0'); } catch (e) {} },
    summary:(id, ev) => window.qrScout ? (id === 'qr' ? window.qrScout.summary(ev) : window.qrScout.summaryOf(read(OTHER), ev || '')) : { count:0, fields:[], teams:{}, tc:-1 },
    raw:() => raw(QR) + raw(OTHER)
  };
})();
