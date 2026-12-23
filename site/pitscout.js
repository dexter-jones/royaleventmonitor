// One shared item: { form, entry, sheet, tc, ev: { eventKey: { teamNumber: { at, f:[[question, answer]] } } } }.
// One record per team per event; the response with the latest timestamp wins. Written without ?. and ?? so older iPads can read this file.
(() => {
  const KEY = 'frcTracker.pitScout.v1';
  const LIMIT = 850000;   // the server refuses items over 900000
  const MARKER = '9999';  // typed into the team number question when making a pre-filled link

  // plain logic
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const teamOf = v => { const m = String(v == null ? '' : v).match(/\d{1,5}/); return m ? String(+m[0]) : ''; };
  // the team's form link: { form, entry } or { error }. entry is the "entry.123" question that takes the team number.
  function parseFormLink(text) {
    let u;
    try { u = new URL(String(text).trim()); } catch (e) { return { error:'That is not a link.' }; }
    const short = u.hostname === 'forms.gle', long = u.hostname === 'docs.google.com' && /^\/forms\/(u\/\d+\/)?d\/(e\/)?[\w-]+\/(viewform|formResponse)\/?$/.test(u.pathname);
    if (u.protocol !== 'https:' || u.username || u.password || u.port || (!short && !long)) {
      return { error: u.hostname === 'docs.google.com' && /\/edit\/?$/.test(u.pathname) ? 'That is the editing link. Use the link people fill in (it ends in viewform), or a pre-filled link.' : 'Paste a Google Forms link (docs.google.com/forms/... ending in viewform, or forms.gle).' };
    }
    const entries = [];
    u.searchParams.forEach((v, k) => { if (/^entry\.\d+$/.test(k)) entries.push([k, v.trim()]); });
    let hit = entries.filter(e => e[1] === MARKER);
    if (!hit.length && entries.length === 1) hit = entries;
    const entry = hit.length === 1 ? hit[0][0] : '';
    entries.forEach(e => u.searchParams.delete(e[0]));
    u.searchParams.delete('usp');
    u.pathname = u.pathname.replace(/formResponse\/?$/, 'viewform').replace(/\/forms\/u\/\d+\//, '/forms/');
    return { form:u.toString(), entry, note: entries.length && !entry ? 'Type ' + MARKER + ' in the team number question (and only there) when making the pre-filled link.' : '' };
  }
  function formFor(cfg, team) {
    if (!cfg || !cfg.form) return '';
    const u = new URL(cfg.form);
    if (cfg.entry && team) { u.searchParams.set('usp', 'pp_url'); u.searchParams.set(cfg.entry, team); }
    return u.toString();
  }
  // a "published to web" sheet link, always turned into its CSV form
  function parseSheetLink(text) {
    let u;
    try { u = new URL(String(text).trim()); } catch (e) { return ''; }
    const m = /^\/spreadsheets\/d\/e\/([\w-]+)\/pub(html)?$/.exec(u.pathname);
    if (u.protocol !== 'https:' || u.hostname !== 'docs.google.com' || u.port || u.username || !m) return '';
    let out = 'https://docs.google.com/spreadsheets/d/e/' + m[1] + '/pub?output=csv';
    const gid = u.searchParams.get('gid');
    if (/^\d+$/.test(gid || '')) out += '&gid=' + gid + '&single=true';
    return out;
  }
  const find = (head, tests) => { for (let t = 0; t < tests.length; t++) for (let i = 0; i < head.length; i++) if (tests[t](String(head[i]).toLowerCase().trim())) return i; return -1; };
  function detect(head, saved) {
    const time = find(head, [h => /^(timestamp|time stamp|time|marca temporal|horodateur|submitted at)$/.test(h)]);
    let team = saved ? head.indexOf(saved) : -1;
    if (team < 0) team = find(head, [
      h => /number.*team|team.*number/.test(h) && !/phone|member|how many/.test(h),
      h => /^team ?(#|num|no\.?|key|_key|number)?$/.test(h) || /team ?#/.test(h),
      h => /team/.test(h) && !/name|scout/.test(h)
    ]);
    const scout = find(head, [h => /scouter|scouted by|your name/.test(h)]);
    const name = find(head, [h => /name of (the )?team|team('s)? ?name|nickname/.test(h)]);
    return { time, team, scout, name };
  }
  // "12/23/2026 14:05:33", "23.12.2026 14.05.33", ISO. dayFirst is decided once per file.
  const DATE = /^(\d{1,4})[\/.-](\d{1,2})[\/.-](\d{1,4})(?:[ T,]+(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?)?\s*([ap])?/i;
  function stamp(v, dayFirst) {
    const s = String(v == null ? '' : v).trim(), m = DATE.exec(s);
    if (!m) return Date.parse(s) || 0;
    let y, mo, d;
    if (m[1].length === 4) { y = +m[1]; mo = +m[2]; d = +m[3]; }
    else { y = +m[3]; if (y < 100) y += 2000; mo = +m[dayFirst ? 2 : 1]; d = +m[dayFirst ? 1 : 2]; }
    let h = +(m[4] || 0);
    if (m[7]) h = h % 12 + (/p/i.test(m[7]) ? 12 : 0);
    return Date.UTC(y, mo - 1, d, h, +(m[5] || 0), +(m[6] || 0)) || 0;
  }
  // rows[0] is the header. Adds into data.ev[ev]; returns what happened.
  function importRows(data, ev, rows, teamCol) {
    const out = { added:0, updated:0, older:0, noTeam:0, full:false };
    const head = rows[0].map((h, i) => (String(h).trim() || 'Column ' + (i + 1)).slice(0, 200)), col = detect(head);
    if (teamCol === undefined) teamCol = col.team;
    const body = rows.slice(1);
    const dayFirst = col.time >= 0 && body.some(r => { const m = DATE.exec(String(r[col.time] || '').trim()); return !!m && m[1].length < 3 && +m[1] > 12; });
    data.ev = data.ev || {};
    const list = data.ev[ev] = data.ev[ev] || {};
    const best = {};
    body.forEach(r => {
      const n = teamOf(r[teamCol]);
      if (!n || n === '0') { out.noTeam++; return; }
      const at = col.time < 0 ? 0 : stamp(r[col.time], dayFirst), f = [];
      head.forEach((h, i) => { const v = String(r[i] == null ? '' : r[i]).trim().slice(0, 2000); if (v && i !== teamCol) f.push([h, v]); });
      if (!best[n] || at >= best[n].at) best[n] = { at, f };
    });
    let size = JSON.stringify(data).length;
    Object.keys(best).forEach(n => {
      const old = list[n], rec = best[n];
      if (old && (old.at > rec.at || JSON.stringify(old) === JSON.stringify(rec))) { out.older++; return; }
      const add = JSON.stringify(rec).length + n.length + 4 - (old ? JSON.stringify(old).length : 0);
      if (size + add > LIMIT) { out.full = true; return; }
      size += add; list[n] = rec;
      if (old) out.updated++; else out.added++;
    });
    if (!Object.keys(list).length) delete data.ev[ev];
    return out;
  }
  // first match wins, so "auto align" is a robot feature and not part of the auto routine
  const GROUPS = [['', /^(timestamp|time stamp)$|scouter|scouted by|your name|name of (the )?team|team ?name/],
    ['Photos', /picture|photo|image/], ['Robot', /auto.?align|swerve|tank|drive ?(train|base|type)|^type|length|width|height|weight|dimension|frame/],
    ['Climb', /hang|climb|tower|rung/], ['Auto', /auto/], ['Fuel', /fuel|intake|capacity|dump|bump|trench|collect|hub|cycle|shoot|scor|feed|outpost|depot/]];
  const SECTIONS = ['Robot', 'Fuel', 'Climb', 'Auto', 'Other', 'Photos'];
  function sectionsOf(rec) {
    const by = {};
    ((rec && rec.f) || []).forEach(p => {
      const h = String(p[0]).toLowerCase(), g = GROUPS.filter(x => x[1].test(h))[0], s = g ? g[0] : 'Other';
      if (s) (by[s] = by[s] || []).push(p);
    });
    return SECTIONS.filter(s => by[s]).map(s => ({ name:s, items:by[s] }));
  }
  // text is escaped; only whole https links become links (Drive upload answers are a comma separated list of them)
  function answerHTML(v) {
    const parts = String(v).split(/[\s,]+/).filter(Boolean);
    if (parts.length && parts.every(p => /^https:\/\/[^\s"'<>\\]+$/i.test(p))) return parts.map((p, i) => `<a href="${esc(p)}" target="_blank" rel="noopener noreferrer">Open ${parts.length > 1 ? 'link ' + (i + 1) : 'link'}</a>`).join(' ');
    return esc(v);
  }
  const logic = { esc, teamOf, parseFormLink, formFor, parseSheetLink, detect, stamp, importRows, sectionsOf, answerHTML };
  if (typeof module !== 'undefined' && module.exports) { module.exports = logic; return; }

  // page
  const changed = () => dispatchEvent(new Event('pit-changed'));   // the Data page redraws the side panel
  const read = () => { try { const j = JSON.parse(localStorage.getItem(KEY)); return j && typeof j === 'object' ? j : {}; } catch (e) { return {}; } };
  const me = () => (window.teamMe && window.teamMe()) || null;
  const fam = () => !!(me() && me().fam);
  const locked = () => !!(window.pageLocked && window.pageLocked('data')) || fam();
  let root = null, event = '', teams = [], nick = () => '', sig = '', query = '', filter = 'all', pending = null, note = { t:'', bad:false }, busy = false, setupOpen = null;
  const openTeams = new Set();
  const q = n => root && root.querySelector('[data-q="' + n + '"]');
  function say(t, bad) { note = { t, bad:!!bad }; const m = q('msg'); if (m) { m.textContent = t; m.classList.toggle('bad', !!bad); } }
  function save(d) {
    try { localStorage.setItem(KEY, JSON.stringify(d)); } catch (e) { say('This device is out of storage space, so that was not saved.', true); return false; }
    setTimeout(changed, 0);
    return true;
  }

  const recHTML = rec => sectionsOf(rec).map(s => `<div class="ps-sec"><h4>${esc(s.name)}</h4><dl>${s.items.map(p => `<div><dt>${esc(p[0])}</dt><dd>${answerHTML(p[1])}</dd></div>`).join('')}</dl></div>`).join('')
    + (() => { const by = ((rec.f || []).filter(p => /scouter|scouted by|your name/i.test(p[0]))[0] || [])[1], when = ((rec.f || []).filter(p => /^time ?stamp$/i.test(p[0]))[0] || [])[1];
      return by || when ? `<p class="sc-mute">Scouted${by ? ' by ' + esc(by) : ''}${when ? ', ' + esc(when) : ''}</p>` : ''; })();

  function listHTML(data) {
    const recs = (data.ev && data.ev[event]) || {}, here = {};
    teams.forEach(n => { here[n] = 1; });
    const all = teams.concat(Object.keys(recs).filter(n => !here[n])).sort((a, b) => a - b);
    if (!all.length) return '<p class="sc-mute">No teams yet. The team list comes from The Blue Alliance once the event is set in Settings. Imported responses show here too.</p>';
    const want = query.trim().toLowerCase();
    const rows = all.filter(n => {
      const r = recs[n];
      if (filter === 'todo' && r) return false;
      if (filter === 'done' && !r) return false;
      return !want || (n + ' ' + nick(n) + ' ' + (r ? r.f.map(p => p[1]).join(' ') : '')).toLowerCase().indexOf(want) >= 0;
    });
    if (!rows.length) return '<p class="sc-mute">No teams match.</p>';
    return rows.map(n => {
      const r = recs[n], link = formFor(data, n);
      const name = `<b>${esc(n)}</b> <span>${esc(nick(n))}</span> <em class="${r ? 'ok' : ''}">${r ? 'Pit scouted' : 'Still to visit'}</em>${teams.length && !here[n] ? ' <em>Not on this event list</em>' : ''}`;
      const open = link ? `<a class="ps-open" href="${esc(link)}" target="_blank" rel="noopener noreferrer">${r ? 'Scout again' : 'Open form'}</a>` : '';
      return `<div class="ps-team">${r ? `<details data-ps="${esc(n)}"${openTeams.has(n) ? ' open' : ''}><summary>${name}</summary>${recHTML(r)}</details>` : `<div class="ps-row">${name}</div>`}${open}</div>`;
    }).join('');
  }
  function previewHTML() {
    if (!pending) return '';
    const head = pending.rows[0], c = detect(head, read().tc), tc = pending.tc === undefined ? c.team : pending.tc;
    const sample = tc < 0 ? [] : pending.rows.slice(1, 4).map(r => teamOf(r[tc]) || 'none');
    return `<div class="ps-prev"><p><b>${pending.rows.length - 1}</b> ${pending.rows.length === 2 ? 'response' : 'responses'} found. They will be added to <b>${esc(event)}</b>.</p>
      <label>Team number question <select data-q="tc"><option value="-1">Choose one</option>${head.map((h, i) => `<option value="${i}"${i === tc ? ' selected' : ''}>${esc(h || 'Column ' + (i + 1))}</option>`).join('')}</select></label>
      ${sample.length ? `<p class="sc-mute">First team numbers: ${esc(sample.join(', '))}</p>` : ''}
      <div class="qs-row"><button type="button" data-q="go">Import</button><button type="button" data-q="cancel">Cancel</button></div></div>`;
  }

  function paint(force) {
    if (!root || !root.isConnected) return;
    const data = read(), ro = locked();
    const s = [localStorage.getItem(KEY), event, ro, teams.join(), teams.map(nick).join()].join('|');
    if (!force && s === sig) return;
    sig = s;
    const recs = (data.ev && data.ev[event]) || {}, done = teams.filter(n => recs[n]).length, count = Object.keys(recs).length;
    if (setupOpen === null) setupOpen = !data.form && !count;
    const keepText = q('paste') ? q('paste').value : '';
    root.innerHTML = `<div class="sc-head"><h2>Pit scouting</h2></div>
      ${!event ? '<p class="qs-note">Choose an event in Settings first.</p>' : ''}
      ${ro ? '<p class="qs-note">Read-only: an admin has locked the Data page.</p>' : ''}
      <div class="qs-row"><span>${teams.length ? done + ' of ' + teams.length + ' teams pit scouted' : count + ' teams pit scouted'}</span>${data.form ? `<a class="ps-open" href="${esc(formFor(data, ''))}" target="_blank" rel="noopener noreferrer">Open blank form</a>` : ''}</div>
      <details class="ps-setup" data-q="setup"${setupOpen || pending ? ' open' : ''}><summary>Google Form setup and import</summary>
        ${ro ? '<p class="sc-mute">Only people who can edit the Data page can change this.</p>' : `<div data-qed>
        <h4>1. Your form</h4>
        <p class="sc-mute">So that Open form fills in the team number: open your form in Google Forms, choose the three dot menu, then Pre-fill form (Get pre-filled link). Type ${MARKER} in the team number question only, press Get link, copy it and paste it here. A normal form link works too, without the fill-in.</p>
        <div class="ps-line"><input type="url" data-q="form" aria-label="Google Form link" placeholder="https://docs.google.com/forms/..." value="${esc(data.form ? formFor(data, data.entry ? MARKER : '') : '')}"><button type="button" data-q="saveform">Save</button></div>
        <p class="sc-mute">${data.form ? (data.entry ? 'Saved. The team number is filled in for you.' : 'Saved. The team number is not filled in.') : 'No form saved yet.'}</p>
        <h4>2. Bring in the responses</h4>
        <p class="sc-mute">In the form, open Responses and view the linked sheet. Then use File, Download, Comma separated values, and choose that file here, or copy the rows and paste them.</p>
        <p><input type="file" data-q="file" accept=".csv,.tsv,.txt,text/csv,text/plain" aria-label="Choose the responses CSV file"></p>
        <textarea data-q="paste" rows="2" spellcheck="false" placeholder="Or paste the rows here, header row first" aria-label="Paste responses"></textarea>
        <div class="qs-row"><button type="button" data-q="loadpaste">Load pasted rows</button></div>
        <p class="sc-mute">Or read the sheet by link: in the sheet choose File, Share, Publish to web, pick the responses tab and Comma separated values, then paste the link. <b>Publishing makes every response, including names and notes, readable by anyone who has that link.</b></p>
        <div class="ps-line"><input type="url" data-q="sheet" aria-label="Published CSV link" placeholder="https://docs.google.com/spreadsheets/d/e/.../pub?output=csv" value="${esc(data.sheet || '')}"><button type="button" data-q="fetch">${busy ? 'Getting...' : 'Get responses'}</button></div>
        <p class="sc-mute">Importing again is safe: each team keeps its newest response. Photos stay in Google Drive, so people need access to the form's upload folder to open them.</p>
        ${count && (!me() || (window.isAdminEff && window.isAdminEff())) ? '<div class="qs-row"><button type="button" data-q="wipe">Delete pit data for this event</button></div>' : ''}
        </div>`}
        ${ro ? '' : previewHTML()}
      </details>
      <div class="qs-msg${note.bad ? ' bad' : ''}" data-q="msg" role="status">${esc(note.t)}</div>
      <div class="ps-line"><input type="search" data-q="search" placeholder="Search team, name or answer" aria-label="Search pit scouting" value="${esc(query)}">
        <select data-q="filter" aria-label="Show"><option value="all">All teams</option><option value="todo"${filter === 'todo' ? ' selected' : ''}>Still to visit</option><option value="done"${filter === 'done' ? ' selected' : ''}>Pit scouted</option></select></div>
      <div data-q="list">${listHTML(data)}</div>`;
    if (keepText && q('paste')) q('paste').value = keepText;
  }

  function load(text) {
    const rows = window.scoutApps.parseTable(text);
    if (rows.length < 2 || rows[0].length < 2) { say('That needs a header row and at least one response under it.', true); return; }
    pending = { rows }; say(''); setupOpen = true; paint(true);
  }
  function commit(rows, tc) {
    if (locked()) return;
    if (!event) { say('Choose an event in Settings first.', true); return; }
    if (tc < 0) { say('Choose the team number question.', true); return; }
    const data = read(), r = importRows(data, event, rows, tc);
    data.tc = rows[0][tc];
    if (!save(data)) return;
    pending = null;
    if (q('paste')) q('paste').value = '';
    say(r.added + ' added, ' + r.updated + ' updated, ' + r.older + ' already up to date.' + (r.noTeam ? ' ' + r.noTeam + ' without a team number.' : '') + (r.full ? ' Storage is full, so some teams were left out.' : ''), r.full);
    paint(true);
  }
  async function fetchSheet() {
    if (locked() || busy) return;
    const url = parseSheetLink(q('sheet').value);
    if (!url) { say('Paste the link from Publish to web (it has /spreadsheets/d/e/ and /pub in it).', true); return; }
    const data = read();
    if (data.sheet !== url) { data.sheet = url; if (!save(data)) return; }
    if (!window.teamCall || !me()) { say('Sign in to your team to read the sheet by link, or choose the CSV file instead.', true); return; }
    busy = true; say('Reading the sheet...'); paint(true);
    try {
      const r = await window.teamCall('/api/pitsheet', { method:'POST', body:JSON.stringify({ url }) });
      busy = false; load(r.csv);
    } catch (e) { busy = false; say(e.message || 'Could not read the sheet.', true); paint(true); }
  }

  function onClick(e) {
    const b = e.target.closest('button[data-q]');
    if (!b) return;
    const a = b.dataset.q;
    if (a === 'cancel') { pending = null; paint(true); return; }
    if (locked()) return;
    if (a === 'saveform') {
      const v = q('form').value.trim(), data = read();
      if (!v) { delete data.form; delete data.entry; if (save(data)) { say('Form link removed.'); paint(true); } return; }
      const r = parseFormLink(v);
      if (r.error) { say(r.error, true); return; }
      data.form = r.form; data.entry = r.entry;
      if (save(data)) { say(r.note || 'Form saved.', !!r.note); paint(true); }
    } else if (a === 'loadpaste') { if (q('paste').value.trim()) load(q('paste').value); else say('Paste the rows first, or choose a file.', true); }
    else if (a === 'fetch') fetchSheet();
    else if (a === 'go' && pending) { const sel = q('tc'); commit(pending.rows, +sel.value); }
    else if (a === 'wipe') {
      const data = read();
      if (!data.ev || !data.ev[event] || !confirm('Delete the pit scouting for ' + event + ' for the whole team?')) return;
      delete data.ev[event];
      if (save(data)) { say('Removed.'); paint(true); }
    }
  }
  function onChange(e) {
    const a = e.target.dataset.q;
    if (a === 'filter') { filter = e.target.value; q('list').innerHTML = listHTML(read()); }
    else if (a === 'tc' && pending) { pending.tc = +e.target.value; paint(true); }
    else if (a === 'file') {
      const f = e.target.files[0]; if (!f || locked()) return;
      if (f.size > 1500000) { say('That file is too big.', true); return; }
      const rd = new FileReader();
      rd.onload = () => load(rd.result);
      rd.readAsText(f);
      e.target.value = '';
    }
  }
  function attach(el) {
    el.addEventListener('click', e => {
      const sum = e.target.closest('summary');
      if (sum && sum.parentNode.dataset.q === 'setup') setupOpen = !sum.parentNode.open;
      else if (sum && sum.parentNode.dataset.ps) { const n = sum.parentNode.dataset.ps; if (sum.parentNode.open) openTeams.delete(n); else openTeams.add(n); }
      onClick(e);
    });
    el.addEventListener('change', onChange);
    el.addEventListener('input', e => { if (e.target.dataset.q === 'search') { query = e.target.value; q('list').innerHTML = listHTML(read()); } });
  }

  if (typeof syncOn === 'function') syncOn(KEY, () => { paint(); changed(); }, null);
  addEventListener('storage', e => { if (e.key === KEY) { paint(); changed(); } });
  addEventListener('adm-changed', () => paint());

  window.pitScout = {
    // el is a fresh box the first time; list is the event's team numbers
    render(el, ev, list, nickFn) {
      const fresh = el !== root;
      if (fresh) { root = el; attach(el); }
      if (ev !== event) { pending = null; note = { t:'', bad:false }; setupOpen = null; openTeams.clear(); }
      event = ev; teams = list; nick = nickFn;
      paint(fresh);
    },
    // for the match briefing, compare and pick list
    sections(n, ev) {
      const r = !fam() && ((read().ev || {})[ev] || {})[n];
      return r ? sectionsOf(r).filter(s => s.name !== 'Photos') : [];
    },
    answerHTML,
    // for the team side panel
    panelHTML(n, ev) {
      const r = !fam() && ((read().ev || {})[ev] || {})[n];
      return r ? `<div class="ps-panel"><h3>Pit scouting</h3>${recHTML(r)}</div>` : '';
    }
  };
})();
