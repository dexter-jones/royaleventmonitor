// A QR code holds the field values in config order, joined by the config's delimiter (tab unless changed).
// Saved as one shared item: { cfg, tc, ev: { eventKey: { entryId: { at, by, r, d } } } }. Entries are keyed by a hash of their text,
// so the normal team merge (m3 in extras.js) keeps both sides when two devices scan at once, and the same code is never counted twice.
// Written without ?. and ?? so older iPads can read this file.
(() => {
  const KEY = 'frcTracker.qrscout.v1';
  const LIMIT = 850000;   // the server refuses items over 900000
  const NUMERIC = ['number', 'counter', 'multi-counter', 'range', 'timer', 'count'];
  const JSQR = 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js';
  const JSQR_SRI = 'sha256-vEDIoVGWI2sjFNsIVvcsoLSZgM1UE7jIUqc0n1/uCFk=';

  // plain logic
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  function parseConfig(text) {
    let j;
    try { j = JSON.parse(String(text).replace(/^\uFEFF/, '')); } catch (e) { throw new Error('That is not valid JSON.'); }
    if (!j || !Array.isArray(j.sections)) throw new Error('No sections found. Load the config.json that QRScout uses.');
    const cols = [], seen = {};
    const add = (code, label, type, sec) => {
      let c = String(code || label || 'field'), n = 2;
      while (seen['$' + c]) c = String(code) + '#' + n++;
      seen['$' + c] = 1;
      cols.push({ c:c.slice(0, 60), l:String(label || c).slice(0, 80), y:String(type || ''), s:String(sec || '').slice(0, 40) });
    };
    j.sections.forEach(sec => ((sec && sec.fields) || []).forEach(f => {
      if (!f) return;
      if (f.type === 'action-tracker') (f.actions || []).forEach(a => {
        add(f.code + '_' + a.code + '_count', a.label + ' (count)', 'count', sec.name);
        add(f.code + '_' + a.code + '_times', a.label + ' (times)', 'text', sec.name);
      });
      else add(f.code, f.title, f.type, sec.name);
    }));
    if (!cols.length) throw new Error('That config has no fields.');
    const times = {};
    cols.forEach(c => { times['$' + c.l] = (times['$' + c.l] || 0) + 1; });
    cols.forEach(c => { if (times['$' + c.l] > 1 && c.s) c.l = c.s + ': ' + c.l; delete c.s; });
    return { title:String(j.page_title || j.title || 'QRScout').slice(0, 60), delim:typeof j.delimiter === 'string' && j.delimiter ? j.delimiter : '\t', cols };
  }
  const delimFor = (line, cfg) => cfg && cfg.delim ? cfg.delim : line.indexOf('\t') >= 0 ? '\t' : ',';
  function hash(s) {
    let a = 0x811c9dc5, b = 0x1000193;
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x5bd1e995); }
    return 'q' + (a >>> 0).toString(36) + '-' + (b >>> 0).toString(36) + '-' + s.length;
  }
  // adds every non-blank line of text to the event; returns what happened
  function addText(data, ev, text, by, at) {
    const out = { added:0, dup:0, bad:0, mismatch:0, full:false };
    const next = data || {};
    next.ev = next.ev || {};
    const list = next.ev[ev] = next.ev[ev] || {};
    let size = JSON.stringify(next).length;
    String(text).split(/\r\n|\r|\n/).forEach(line => {
      if (!line.trim() || out.full) return;
      const d = delimFor(line, next.cfg), n = line.split(d).length;
      if (n < 2) { out.bad++; return; }
      const id = hash(line);
      if (list[id]) { out.dup++; return; }
      const e = { at, by:by || '', r:line, d };
      const add = JSON.stringify(e).length + id.length + 4;
      if (size + add > LIMIT) { out.full = true; return; }
      size += add; list[id] = e; out.added++;
      if (next.cfg && n !== next.cfg.cols.length) out.mismatch++;
    });
    if (!Object.keys(list).length) delete next.ev[ev];
    return out;
  }
  function rowsOf(data, ev) {
    const list = (data && data.ev && data.ev[ev]) || {};
    return Object.keys(list).map(id => ({ id, at:list[id].at || 0, by:list[id].by || '', v:String(list[id].r || '').split(list[id].d || '\t') }))
      .sort((a, b) => b.at - a.at || (a.id < b.id ? -1 : 1));
  }
  function colsOf(data, rows) {
    if (data && data.cfg && data.cfg.cols) return data.cfg.cols;
    const n = rows.reduce((m, r) => Math.max(m, r.v.length), 0), cols = [];
    for (let i = 0; i < n; i++) cols.push({ c:'', l:'Field ' + (i + 1), y:'' });
    return cols;
  }
  function findCol(cols, type, code, label) {
    let i = -1;
    const by = fn => { if (i < 0) cols.some((c, k) => fn(c) ? (i = k, true) : false); };
    by(c => c.y === type); by(c => code.test(c.c)); by(c => label.test(c.l));
    return i;
  }
  const teamCol = (data, cols) => data && data.tc !== undefined && data.tc !== '' && +data.tc < cols.length ? +data.tc
    : findCol(cols, 'TBA-team-and-robot', /^(team(number|num|no)?|robot)$/i, /team ?(number|num|#)|^team$/i);
  const matchCol = (cols, data) => data && data.mc !== undefined && data.mc !== '' && +data.mc < cols.length ? +data.mc : findCol(cols, 'TBA-match-number', /^match(number|num|no)?$/i, /^match ?(number|num|#)?$/i);
  const teamOf = v => (String(v == null ? '' : v).match(/\d{1,5}/) || [''])[0];
  const isNum = v => /^-?\d+(\.\d+)?$/.test(String(v).trim());
  // per team: match count and the average of each number column (yes/no columns become the share of yes)
  function averages(rows, cols, tc, data) {
    if (tc < 0) return { fields:[], teams:[] };
    const mc = matchCol(cols, data), fields = [];
    cols.forEach((c, i) => {
      if (i === tc || i === mc) return;
      const vals = rows.map(r => String(r.v[i] == null ? '' : r.v[i]).trim()).filter(v => v !== '');
      if (!vals.length) return;
      if (c.y === 'boolean') fields.push({ i, l:c.l, bool:true });
      else if (NUMERIC.indexOf(c.y) >= 0 ? vals.some(isNum) : !c.y && vals.every(isNum)) fields.push({ i, l:c.l, bool:false });
      else if (!c.y && vals.every(v => /^(true|false)$/i.test(v))) fields.push({ i, l:c.l, bool:true });
    });
    const by = {};
    rows.forEach(r => { const t = teamOf(r.v[tc]); if (t) (by[t] = by[t] || []).push(r); });
    const teams = Object.keys(by).sort((a, b) => a - b).map(n => ({
      n, count:by[n].length,
      avg:fields.map(f => {
        const vals = by[n].map(r => String(r.v[f.i] == null ? '' : r.v[f.i]).trim()).filter(v => f.bool ? /^(true|false)$/i.test(v) : isNum(v));
        if (!vals.length) return null;
        return vals.reduce((s, v) => s + (f.bool ? (v.toLowerCase() === 'true' ? 100 : 0) : +v), 0) / vals.length;
      })
    }));
    return { fields, teams };
  }
  // the same entries shaped for the Data page: per team, one { match number, field values } per entry (yes/no is 1 or 0)
  function summary(data, ev) {
    const rows = rowsOf(data, ev), cols = colsOf(data, rows), tc = teamCol(data, cols), av = averages(rows, cols, tc, data), mc = matchCol(cols, data);
    const fields = av.fields.map(f => ({ k:(cols[f.i] && cols[f.i].c) || 'f' + f.i, i:f.i, l:f.l, bool:f.bool, timer:!!cols[f.i] && cols[f.i].y === 'timer' }));
    const teams = Object.create(null);
    if (tc >= 0) rows.forEach(r => {
      const t = teamOf(r.v[tc]); if (!t) return;
      const v = {};
      fields.forEach(f => {
        const x = String(r.v[f.i] == null ? '' : r.v[f.i]).trim();
        if (f.bool) { if (/^(true|false)$/i.test(x)) v['$' + f.k] = x.toLowerCase() === 'true' ? 1 : 0; }
        else if (isNum(x)) v['$' + f.k] = +x;
      });
      (teams[t] = teams[t] || []).push({ mn:mc < 0 ? 0 : +teamOf(r.v[mc]) || 0, v });
    });
    return { hasCfg:!!(data && data.cfg), count:rows.length, tc, fields, teams };
  }
  const csvCell = v => {
    let s = String(v == null ? '' : v);
    if (/^[\s]*[=+\-@]|^[\t\r]/.test(s) && !isNum(s)) s = "'" + s;   // spreadsheets must not run scanned text as a formula
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  function toCsv(cols, rows) {
    const width = rows.reduce((m, r) => Math.max(m, r.v.length), cols.length), head = [];
    for (let i = 0; i < width; i++) head.push(cols[i] ? cols[i].l : 'Extra ' + (i + 1 - cols.length));
    const line = a => a.map(csvCell).join(',');
    return [line(head.concat(['Scanned by', 'Scanned at']))].concat(rows.slice().reverse().map(r => {
      const a = [];
      for (let i = 0; i < width; i++) a.push(r.v[i]);
      return line(a.concat([r.by, r.at ? new Date(r.at).toISOString() : '']));
    })).join('\r\n') + '\r\n';
  }
  const logic = { parseConfig, addText, rowsOf, colsOf, teamCol, averages, summary, toCsv, csvCell, hash, esc };
  if (typeof module !== 'undefined' && module.exports) { module.exports = logic; return; }

  // page
  const load = () => { try { const j = JSON.parse(localStorage.getItem(KEY)); return j && typeof j === 'object' ? j : {}; } catch (e) { return {}; } };
  const changed = () => dispatchEvent(new Event('qr-changed'));   // the Data page re-rates teams
  const keepOn = () => { if (window.scoutApps) window.scoutApps.keep(); };   // removing data must not also hide QRScout
  const save = d => { try { localStorage.setItem(KEY, JSON.stringify(d)); setTimeout(changed, 0); return true; } catch (e) { say('This device is out of storage space, so that was not saved.', true); return false; } };
  const me = () => (window.teamMe && window.teamMe()) || null;
  const locked = () => !!(window.pageLocked && window.pageLocked('data')) || !!(me() && me().fam);
  let root = null, event = '', viewEv = null, sig = '', cam = null, lastScan = '';
  const q = n => root && root.querySelector('[data-q="' + n + '"]');
  const say = (t, bad) => { const m = q('msg'); if (m) { m.textContent = t; m.classList.toggle('bad', !!bad); } };
  const shownEv = () => viewEv === null ? event : viewEv;
  const evName = k => k || 'No event set';
  const canCam = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

  const SHELL = `<div class="sc-head"><h2>QRScout</h2></div>
    <div class="qs-note" data-q="ro" hidden>Read-only: you can view and export entries, but not add or delete them.</div>
    <div class="qs-row"><span class="sc-mute" data-q="cfgsum"></span><button type="button" data-q="gocfg">Set up config</button></div>
    <div data-qed>
      <label class="qs-lab" for="qsIn">Add entries: scan with a handheld scanner or paste here, then press Enter</label>
      <textarea id="qsIn" data-q="in" rows="2" spellcheck="false" autocomplete="off" autocorrect="off" autocapitalize="off"></textarea>
      <div class="qs-row"><button type="button" data-q="add">Add</button><button type="button" data-q="cam">Scan with camera</button></div>
      <div class="qs-cam" data-q="camwrap" hidden><video data-q="video" playsinline muted></video></div>
    </div>
    <div class="qs-msg" data-q="msg" role="status"></div>
    <div data-q="list"></div>`;

  function paint(force) {
    if (!root || !root.isConnected) return;
    const ro = locked();
    q('ro').hidden = !ro;
    root.querySelector('[data-qed]').hidden = ro;
    if (ro && cam) stopCam();
    q('cam').hidden = !canCam();
    const data = load(), ev = shownEv();
    const s = [localStorage.getItem(KEY), ev, event, ro, !!(window.isAdminEff && window.isAdminEff())].join('|');
    if (!force && s === sig) return;
    sig = s;
    q('cfgsum').textContent = cfgLine(data);
    const rows = rowsOf(data, ev), cols = colsOf(data, rows), tc = teamCol(data, cols), av = averages(rows, cols, tc);
    const evs = Object.keys(data.ev || {});
    if (evs.indexOf(event) < 0) evs.push(event);
    if (evs.indexOf(ev) < 0) evs.push(ev);
    const off = data.cfg ? rows.filter(r => r.v.length !== cols.length).length : 0;
    const list = q('list'), scroll = Array.prototype.map.call(list.querySelectorAll('.qs-scroll'), e => [e.scrollLeft, e.scrollTop]);
    const num1 = (v, b) => v == null ? '--' : b ? Math.round(v) + '%' : String(Math.round(v * 10) / 10);
    list.innerHTML = `<div class="qs-row">
        <label>Event <select data-q="ev">${evs.sort().map(k => `<option value="${esc(k)}" ${k === ev ? 'selected' : ''}>${esc(evName(k))}${k === event ? ' (current)' : ''}</option>`).join('')}</select></label>
        ${cols.length ? `<label>Team number column <select data-q="tc" ${ro ? 'disabled' : ''}><option value="">${tc < 0 ? 'Choose one' : 'Automatic'}</option>${cols.map((c, i) => `<option value="${i}" ${i === tc ? 'selected' : ''}>${esc(c.l)}</option>`).join('')}</select></label>` : ''}
        ${rows.length ? '<button type="button" data-q="csv">Export CSV</button>' : ''}
        ${rows.length && !ro && (!me() || (window.isAdminEff && window.isAdminEff())) ? '<button type="button" data-q="wipe" data-qed>Delete all for this event</button>' : ''}
      </div>
      ${off ? `<div class="qs-msg bad">${off} ${off === 1 ? 'entry does' : 'entries do'} not have ${cols.length} values like the config. Check that the config matches the one your scouts use.</div>` : ''}
      ${!rows.length ? '<div class="sc-empty">No entries for this event yet.</div>' : ''}
      ${av.teams.length ? `<div class="sc-sub">Team averages</div><div class="qs-scroll"><table class="sc-tbl qs-tbl"><thead><tr><th class="l">Team</th><th>Entries</th>${av.fields.map(f => `<th>${esc(f.l)}</th>`).join('')}</tr></thead><tbody>${av.teams.map(t => `<tr data-team="${esc(t.n)}"><td class="l"><b>${esc(t.n)}</b></td><td>${t.count}</td>${t.avg.map((v, i) => `<td>${num1(v, av.fields[i].bool)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : ''}
      ${rows.length && tc < 0 ? '<div class="sc-empty">Choose the team number column to see team averages.</div>' : ''}
      ${rows.length ? `<div class="sc-sub">Entries (${rows.length})</div><div class="qs-scroll"><table class="sc-tbl qs-tbl"><thead><tr>${ro ? '' : '<th></th>'}${cols.map(c => `<th>${esc(c.l)}</th>`).join('')}<th>Scanned by</th></tr></thead><tbody>${rows.slice(0, 300).map(r => `<tr class="${data.cfg && r.v.length !== cols.length ? 'qs-off' : ''}">${ro ? '' : `<td><button type="button" class="sc-x" data-qdel="${esc(r.id)}" aria-label="Delete entry">&times;</button></td>`}${cols.map((c, i) => `<td>${esc(r.v[i])}</td>`).join('')}<td>${esc(r.by)}</td></tr>`).join('')}</tbody></table></div>${rows.length > 300 ? '<div class="sc-legend">Showing the newest 300. Export CSV has all of them.</div>' : ''}` : ''}`;
    Array.prototype.forEach.call(list.querySelectorAll('.qs-scroll'), (e, i) => { if (scroll[i]) { e.scrollLeft = scroll[i][0]; e.scrollTop = scroll[i][1]; } });
  }

  function submit(text) {
    if (locked()) return false;
    const data = load(), r = addText(data, event, text, me() ? me().name : '', Date.now());
    if (r.added && !save(data)) return false;
    const parts = [];
    if (r.added) parts.push('Added ' + r.added + (r.added === 1 ? ' entry.' : ' entries.'));
    if (r.dup) parts.push(r.dup === 1 ? 'Already saved, not added again.' : r.dup + ' were already saved.');
    if (r.bad) parts.push('That does not look like QRScout data (only one value).');
    if (r.mismatch) parts.push('Warning: the number of values does not match the config.');
    if (r.full) parts.push('QRScout storage is full. Export CSV, then have an admin delete an old event.');
    if (parts.length) say(parts.join(' '), !!(r.bad || r.mismatch || r.full));
    viewEv = null;
    paint();
    return !r.bad && !r.full;
  }
  const submitBox = () => { const box = q('in'); if (box.value.trim() && submit(box.value)) box.value = ''; box.focus(); };

  // config, shown in Choose data sources
  let cfgRoot = null;
  const cfgLine = d => d.cfg ? 'Column names: ' + d.cfg.title + ' (' + d.cfg.cols.length + ' fields)' : 'Column names (config.json): none loaded';
  const c$ = n => cfgRoot && cfgRoot.querySelector('[data-c="' + n + '"]');
  const cfgSay = (t, bad) => { const m = c$('msg'); if (m) { m.textContent = t; m.classList.toggle('bad', !!bad); } };
  const CFG_SHELL = `<details class="qs-cfg"><summary data-c="sum">Column names (config.json)</summary>
      <p>Load the config.json your QRScout uses so each column gets its name. Without it, columns show as Field 1, Field 2 and so on.</p>
      <p><input type="file" accept=".json,application/json" data-c="file" aria-label="Choose config.json"></p>
      <textarea data-c="text" rows="3" spellcheck="false" placeholder="Or paste the config.json text here" aria-label="Paste config.json"></textarea>
      <div class="sa-row"><button type="button" data-c="load">Load pasted config</button><button type="button" data-c="drop">Remove config</button></div>
      <div class="sa-msg" data-c="msg" role="status"></div>
    </details>`;
  function paintCfg() {
    if (!cfgRoot || !cfgRoot.isConnected) return;
    const data = load(), ro = locked();
    c$('sum').textContent = cfgLine(data);
    ['file', 'text', 'load', 'drop'].forEach(n => { c$(n).disabled = ro; });
    c$('drop').hidden = !data.cfg;
  }
  function useConfig(text) {
    if (locked()) return;
    try {
      const cfg = parseConfig(text), data = load();
      data.cfg = cfg; data.tc = '';
      if (JSON.stringify(data).length > LIMIT) throw new Error('No room left to save that config.');
      if (save(data)) { c$('text').value = ''; cfgSay('Loaded ' + cfg.cols.length + ' columns.'); paintCfg(); paint(); }
    } catch (e) { cfgSay(e.message, true); }
  }
  function wireCfg() {
    cfgRoot.addEventListener('click', e => {
      const b = e.target.closest('button[data-c]');
      if (!b) return;
      if (b.dataset.c === 'load') useConfig(c$('text').value);
      else if (b.dataset.c === 'drop') { const data = load(); if (!locked() && confirm('Remove the config for the whole team?')) { keepOn(); delete data.cfg; data.tc = ''; if (save(data)) { cfgSay(''); paintCfg(); paint(); } } }
    });
    cfgRoot.addEventListener('change', e => {
      if (e.target.dataset.c !== 'file') return;
      const f = e.target.files[0]; if (!f) return;
      if (f.size > 200000) { cfgSay('That file is too big to be a QRScout config.', true); return; }
      const rd = new FileReader();
      rd.onload = () => useConfig(rd.result);
      rd.readAsText(f);
      e.target.value = '';
    });
  }

  // camera
  const decoder = () => window.jsQR ? Promise.resolve() : new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = JSQR; s.integrity = JSQR_SRI; s.crossOrigin = 'anonymous';
    s.onload = () => ok();
    s.onerror = () => { s.remove(); no(new Error('the QR reader could not load. Check your connection')); };
    document.head.appendChild(s);
  });
  function stopCam() {
    const c = cam; cam = null;
    if (!c) return;
    clearTimeout(c.t);
    if (c.stream) c.stream.getTracks().forEach(t => t.stop());
    if (q('camwrap')) { q('camwrap').hidden = true; q('video').srcObject = null; q('cam').textContent = 'Scan with camera'; }
  }
  function startCam() {
    const c = cam = { t:0, stream:null };
    lastScan = '';
    q('cam').textContent = 'Stop camera';
    say('Starting the camera...');
    decoder().then(() => navigator.mediaDevices.getUserMedia({ video:{ facingMode:'environment' }, audio:false })).then(stream => {
      if (cam !== c) { stream.getTracks().forEach(t => t.stop()); return; }
      c.stream = stream;
      const v = q('video'), canvas = document.createElement('canvas');
      q('camwrap').hidden = false;
      v.muted = true; v.setAttribute('playsinline', ''); v.srcObject = stream;
      const p = v.play(); if (p && p.catch) p.catch(() => {});
      say('Point the camera at a QRScout code.');
      const tick = () => {
        if (cam !== c) return;
        if (!v.isConnected || !v.offsetParent || document.hidden) { stopCam(); return; }
        if (v.videoWidth) {
          const k = Math.min(1, 800 / v.videoWidth);
          canvas.width = Math.round(v.videoWidth * k); canvas.height = Math.round(v.videoHeight * k);
          const x = canvas.getContext('2d');
          x.drawImage(v, 0, 0, canvas.width, canvas.height);
          const hit = window.jsQR(x.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
          if (hit && hit.data && hit.data !== lastScan) { lastScan = hit.data; submit(hit.data); if (navigator.vibrate) navigator.vibrate(80); }
        }
        c.t = setTimeout(tick, 200);
      };
      tick();
    }).catch(e => { if (cam !== c) return; stopCam(); say('Could not use the camera: ' + (e.name === 'NotAllowedError' ? 'permission was not given' : e.message) + '.', true); });
  }

  function exportCsv() {
    const data = load(), rows = rowsOf(data, shownEv());
    const url = URL.createObjectURL(new Blob(['\uFEFF' + toCsv(colsOf(data, rows), rows)], { type:'text/csv' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'qrscout-' + (shownEv() || 'entries').replace(/[^\w-]/g, '') + '.csv';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  function wire() {
    root.addEventListener('click', e => {
      const del = e.target.closest('[data-qdel]');
      if (del) {
        e.stopPropagation();
        const data = load(), list = data.ev && data.ev[shownEv()];
        if (locked() || !list || !confirm('Delete this entry for the whole team?')) return;
        keepOn(); delete list[del.dataset.qdel];
        if (!Object.keys(list).length) delete data.ev[shownEv()];
        if (save(data)) paint();
        return;
      }
      const b = e.target.closest('button[data-q]');
      if (!b) return;
      const n = b.dataset.q;
      if (n === 'add') submitBox();
      else if (n === 'cam') { if (cam) { stopCam(); say(''); } else startCam(); }
      else if (n === 'gocfg') { if (window.scoutApps) window.scoutApps.open('qr'); }
      else if (n === 'csv') exportCsv();
      else if (n === 'wipe') {
        const data = load(), ev = shownEv();
        if (locked() || !data.ev || !data.ev[ev] || !confirm('Delete all ' + Object.keys(data.ev[ev]).length + ' QRScout entries for ' + evName(ev) + ' for the whole team? Export CSV first if you want a copy.')) return;
        keepOn(); delete data.ev[ev];
        viewEv = null;
        if (save(data)) paint();
      }
    });
    root.addEventListener('change', e => {
      const n = e.target.dataset.q;
      if (n === 'ev') { viewEv = e.target.value === event ? null : e.target.value; paint(); }
      else if (n === 'tc' && !locked()) { const data = load(); data.tc = e.target.value; if (save(data)) paint(); }
    });
    root.addEventListener('keydown', e => {
      if (e.target.dataset.q !== 'in') return;
      const box = e.target;
      if (e.key === 'Tab' && !e.shiftKey && box.value) {   // scanners type the tabs as key presses: keep them in the box
        e.preventDefault();
        box.setRangeText('\t', box.selectionStart, box.selectionEnd, 'end');
      } else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submitBox(); }
    });
  }

  window.qrScout = {
    render(el, ev) {
      if (event !== ev) { event = ev || ''; viewEv = null; }
      if (el !== root || !el.firstElementChild) { stopCam(); root = el; el.innerHTML = SHELL; sig = ''; if (!el.dataset.qs) { el.dataset.qs = '1'; wire(); } }
      paint();
    },
    renderConfig(el) {
      if (el !== cfgRoot || !el.firstElementChild) { cfgRoot = el; el.innerHTML = CFG_SHELL; if (!el.dataset.qs) { el.dataset.qs = '1'; wireCfg(); } }
      paintCfg();
    },
    summary(ev) { return summary(load(), ev || ''); },
    summaryOf:summary,
    esc
  };
  const repaint = () => { paint(); paintCfg(); };
  if (typeof syncOn === 'function') syncOn(KEY, () => { repaint(); changed(); }, document.createElement('div'));
  addEventListener('storage', e => { if (e.key === KEY) { repaint(); changed(); } });
  addEventListener('adm-changed', repaint);
})();
