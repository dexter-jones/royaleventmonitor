// PIT MAP view
(() => {
  const host = document.getElementById('pitHost'), root = host.attachShadow({ mode:'open' });
  root.appendChild(document.getElementById('pitTpl').content.cloneNode(true));
  const P = id => root.getElementById(id) || document.getElementById(id);   // map parts live in the shadow root, toolbar controls in the page
  const pesc = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const trunc = (s, n) => s.length > n ? s.slice(0, n - 1) + '\u2026' : s;
  const MKEY = 'frcPit.media.v3', NS = 'http://www.w3.org/2000/svg';
  const jget = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch { return d; } };
  const jset = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

  const look = () => 'detailed';   // the white sheet look was removed; the map always uses the theme
  const icon = () => cfg.pitIcon === 'photo' ? 'photo' : 'logo';
  const tile = () => cfg.pitTile === 'big' || cfg.pitTile === 'text' || cfg.pitTile === 'corner' ? cfg.pitTile : 'stack';
  // wrap a team name onto up to 3 centred lines (never cut off mid-word unless one word is longer than a line)
  function wrapName(nm, per, max) {
    const w = String(nm || '').trim().split(/\s+/).filter(Boolean), L = []; let cur = '';
    w.forEach(x => { while (x.length > per) { if (cur) { L.push(cur); cur = ''; } L.push(x.slice(0, per)); x = x.slice(per); } if (!cur) cur = x; else if ((cur + ' ' + x).length <= per) cur += ' ' + x; else { L.push(cur); cur = x; } });
    if (cur) L.push(cur);
    if (L.length > max) { L.length = max; L[max - 1] = L[max - 1].slice(0, per - 1).replace(/\s+$/, '') + '\u2026'; }
    return L;
  }
  const ev = () => String((cfg.demo ? cfg.demoEvent : cfg.event) || '').trim().toLowerCase();
  const ctxKey = () => ev() + '|' + curTeam();

  const S = { map:null, real:false, addr:{}, addrOf:{}, teams:{}, insp:{}, next:null, nextNote:'', role:{}, sel:null, ctx:'', loaded:false, moved:false, photoIdx:{}, evName:'', mapAt:0 };
  let media = jget(MKEY, {}), open = false;
  const saveMedia = () => jset(MKEY, media);
  const T = n => S.teams[n] || (teamCache[n] ? { nick:teamCache[n].nick } : {});
  const addrOf = n => S.addrOf[n] || S.addr[n] || '';
  const status = t => { const e = P('pitStatus'); e.textContent = t; e.title = t; };

  // Part requests mode (data comes from window.Parts, built in parts.js)
  document.querySelectorAll('.pitctl, .titlebox.ctx-pit').forEach(e => e.remove());   // these controls now live on the Pit Map's own bar
  const MODEK = 'rem_pitmode';
  let pmode = 'scout'; try { if (localStorage.getItem(MODEK) === 'parts') pmode = 'parts'; } catch {}
  const isParts = () => pmode === 'parts';
  const tkey = t => String(t == null ? '' : t).replace(/^frc/i, '').trim();
  const tsMs = r => { let t = +r.ts || 0; return t && t < 1e12 ? t * 1000 : t; };
  const rqList = () => { try { const l = window.Parts && window.Parts.list && window.Parts.list(); return Array.isArray(l) ? l.filter(r => r && r.team != null).sort((a, b) => tsMs(b) - tsMs(a)) : []; } catch { return []; } };
  const rqMap = () => { const m = {}; rqList().forEach(r => { (m[tkey(r.team)] = m[tkey(r.team)] || []).push(r); }); return m; };
  const rqId = r => String(r.id == null ? r.team + ':' + r.ts : r.id);
  function ago(r) {
    const t = tsMs(r); if (!t) return ''; const m = Math.floor(Math.max(0, Date.now() - t) / 60000);
    if (m < 1) return 'just now'; if (m < 60) return m + ' min ago'; const h = Math.floor(m / 60); return h < 24 ? h + ' h ago' : Math.floor(h / 24) + ' d ago';
  }
  let unsubParts = null, rqSigLast = '';
  const rqSig = () => rqList().map(r => rqId(r) + '|' + (r.text || '') + '|' + (r.pit || '')).join('~') + '@' + Math.floor(Date.now() / 60000);
  function bindParts() {
    const Pt = window.Parts; if (!Pt) return;
    try { Pt.pitOf = n => addrOf(tkey(n)) || null; } catch {}
    if (unsubParts || typeof Pt.onChange !== 'function') return;
    try { const u = Pt.onChange(() => refreshParts()); unsubParts = typeof u === 'function' ? u : () => {}; } catch {}
  }
  function refreshParts() {
    rqSigLast = rqSig(); const n = rqList().length, b = P('mBadge');
    if (b) { b.textContent = n; b.hidden = !n; P('mParts').setAttribute('aria-label', 'Part requests' + (n ? ', ' + n + ' open' : '')); }
    if (S.pOpen && !rqList().some(r => rqId(r) === S.pOpen)) S.pOpen = null;
    paintRq(); renderParts(); sheetTxt();
  }
  function paintRq() {
    const m = isParts() ? rqMap() : {};
    root.querySelectorAll('.pitg').forEach(el => el.classList.toggle('rq', (el.dataset.ts || el.dataset.t || '').split(',').filter(Boolean).some(n => m[n])));
  }
  function renderParts() {
    const c = P('partsCard'); if (!c || !isParts()) return;
    const list = rqList(), act = root.activeElement, keep = act && act.dataset ? act.dataset.rq : '';
    let h = `<h3>Part requests (${list.length})</h3>`;
    if (S.sel && !list.some(r => tkey(r.team) === S.sel)) h += `<div class="pnote" role="status"><b>${pesc(S.sel)} ${pesc(T(S.sel).nick || '')}</b>${addrOf(S.sel) ? ' \u00b7 Pit ' + pesc(addrOf(S.sel)) : ''}<div>No part request</div></div>`;
    if (!list.length) h += '<div class="sub">No open part requests</div>';
    h += list.map((r, i) => {
      const t = tkey(r.team), id = rqId(r), op = S.pOpen === id, pit = r.pit || addrOf(t), when = tsMs(r);
      // the row already shows the request text, so the open part adds what helps you find them: when it was posted and their next match
      const nm = op && sortMatches(lastMatches || []).find(m => !done(m) && sideOf(m, t)), nt = nm && whenSched(nm);
      const nxt = !op ? '' : `<div class="ptxt">${nm ? 'Next match: ' + pesc(label(nm)) + (nt ? ' at ' + pesc(clock(nt)) : '') : 'No upcoming match'}</div>`;
      return `<div class="prq${op ? ' open' : ''}${S.sel === t ? ' sel' : ''}"><button type="button" class="prh" id="prh${i}" data-rq="${pesc(id)}" data-rt="${pesc(t)}" aria-expanded="${op}" aria-controls="prp${i}"><span class="tn">${pesc(t)}</span><span class="nm">${pesc(T(t).nick || '')}</span><span class="ad">${pesc(pit ? 'Pit ' + pit : '--')}</span><span class="pt">${pesc(r.text || '')}</span><span class="pg">${pesc(ago(r))}</span></button>` +
        `<div class="prp" id="prp${i}" role="region" aria-labelledby="prh${i}"${op ? '' : ' hidden'}>${nxt}<div class="sub">${when ? 'Posted ' + pesc(new Date(when).toLocaleString([], { month:'short', day:'numeric', hour:'numeric', minute:'2-digit' })) : ''}</div></div></div>`;
    }).join('');
    c.innerHTML = h;
    if (keep) { const b = [...c.querySelectorAll('[data-rq]')].find(x => x.dataset.rq === keep); if (b) b.focus({ preventScroll:true }); }
  }
  function setMode(m, quiet) {
    pmode = m === 'parts' ? 'parts' : 'scout';
    if (!quiet) { try { localStorage.setItem(MODEK, pmode); } catch {} }
    host.setAttribute('data-mode', pmode);
    P('mScout').setAttribute('aria-checked', String(pmode === 'scout')); P('mParts').setAttribute('aria-checked', String(pmode === 'parts'));
    if (pmode === 'parts') { const m2 = S.sel && rqMap()[S.sel]; S.pOpen = m2 ? rqId(m2[0]) : null; }
    if (S.loaded) { renderAll(); refreshParts(); } else sheetTxt();
  }
  window.pitToggleMode = () => setMode(isParts() ? 'scout' : 'parts');

  async function nexus(path) {
    const r = await fetch('https://frc.nexus/api/v1/event/' + ev() + path, { headers: { 'Nexus-Api-Key': cfg.nexus } });
    if (!r.ok) { const e = new Error(r.status === 401 || r.status === 403 ? 'bad Nexus key' : r.status === 404 ? 'no published pit map' : 'Nexus ' + r.status); e.status = r.status; throw e; }
    return r.json();
  }
  async function loadTeams() {
    const list = await tba(`/event/${ev()}/teams`);
    S.teams = {};
    list.forEach(t => { S.teams[String(t.team_number)] = { nick:t.nickname, name:t.name, city:t.city, state:t.state_prov, country:t.country, rookie:t.rookie_year, site:t.website }; });
  }
  // Hardcoded pit data (optional)
  // Paste verified assignments here if Nexus has none for an event:
  //   PIT_OVERRIDES['2025flta'] = { '5842': 'A12', '233': 'A13' };
  // Nexus data always wins over these; these win over the generated fallback.
  const PIT_OVERRIDES = {
    // 2026 Orlando Regional, official pit map (last updated March 12, 2026)
    '2026flor': { '10981':'A1', '11097':'A2', '11103':'A3', '11222':'A4', '11251':'A5', '11282':'A6', '11363':'A7', '21':'A8', '744':'B1', '431':'B2', '386':'B3', '233':'B4', '180':'B5', '179':'B6', '86':'B7', '79':'B8', '801':'C1', '1523':'C2', '1557':'C3', '1592':'C4', '1744':'C5', '1902':'C6', '2152':'C7', '5145':'D1', '4622':'D2', '4024':'D3', '3932':'D4', '3627':'D5', '3164':'D6', '2797':'D7', '5410':'E1', '5816':'E2', '5842':'E3', '5993':'E4', '6322':'E5', '6473':'E6', '6527':'E7', '8159':'F1', '8057':'F2', '7717':'F3', '7500':'F4', '7431':'F5', '7072':'F6', '6722':'F7', '8324':'G1', '8817':'G2', '8841':'G3', '9160':'G4', '9300':'G5', '9404':'G6', '9670':'G7', '10650':'H1', '10323':'H2', '10228':'H3', '10219':'H4', '10211':'H5', '10017':'H6', '9750':'H7', '9728':'H8' }
  };
  const PIT_UPDATED = { '2026flor':'March 12, 2026' };

  // Hardcoded layouts (optional), keyed by event code then year, same shape as Nexus /map:
  //   BUNDLED_LAYOUTS.flta = { 2025: { size, pits, areas, labels, arrows, walls } };
  // Any real Nexus map we load is also cached in localStorage and reused for later years.
  const BUNDLED_LAYOUTS = {
    // Orlando Regional venue (UCF Addition Financial Arena): pit IDs A1..H8, rebuilt from the Nexus map
    flor: { 2026: {
    size:{ x:1347, y:1173 },
    pits:{
      A1: { position:{ x:87.3, y:283.3 }, size:{ x:100, y:100 } },
      A2: { position:{ x:87.3, y:384.0 }, size:{ x:100, y:100 } },
      A3: { position:{ x:87.3, y:484.7 }, size:{ x:100, y:100 } },
      A4: { position:{ x:87.3, y:585.3 }, size:{ x:100, y:100 } },
      A5: { position:{ x:87.3, y:686.0 }, size:{ x:100, y:100 } },
      A6: { position:{ x:87.3, y:786.7 }, size:{ x:100, y:100 } },
      A7: { position:{ x:87.3, y:887.3 }, size:{ x:100, y:100 } },
      A8: { position:{ x:87.3, y:988.0 }, size:{ x:100, y:100 } },
      B1: { position:{ x:287.7, y:233.3 }, size:{ x:100, y:100 } },
      B2: { position:{ x:287.7, y:334.0 }, size:{ x:100, y:100 } },
      B3: { position:{ x:287.7, y:434.7 }, size:{ x:100, y:100 } },
      B4: { position:{ x:287.7, y:535.3 }, size:{ x:100, y:100 } },
      B5: { position:{ x:287.7, y:636.0 }, size:{ x:100, y:100 } },
      B6: { position:{ x:287.7, y:736.7 }, size:{ x:100, y:100 } },
      B7: { position:{ x:287.7, y:837.3 }, size:{ x:100, y:100 } },
      B8: { position:{ x:287.7, y:938.0 }, size:{ x:100, y:100 } },
      C1: { position:{ x:388.3, y:334.0 }, size:{ x:100, y:100 } },
      C2: { position:{ x:388.3, y:434.7 }, size:{ x:100, y:100 } },
      C3: { position:{ x:388.3, y:535.3 }, size:{ x:100, y:100 } },
      C4: { position:{ x:388.3, y:636.0 }, size:{ x:100, y:100 } },
      C5: { position:{ x:388.3, y:736.7 }, size:{ x:100, y:100 } },
      C6: { position:{ x:388.3, y:837.3 }, size:{ x:100, y:100 } },
      C7: { position:{ x:388.3, y:938.0 }, size:{ x:100, y:100 } },
      D1: { position:{ x:590.0, y:334.0 }, size:{ x:100, y:100 } },
      D2: { position:{ x:590.0, y:434.7 }, size:{ x:100, y:100 } },
      D3: { position:{ x:590.0, y:535.3 }, size:{ x:100, y:100 } },
      D4: { position:{ x:590.0, y:636.0 }, size:{ x:100, y:100 } },
      D5: { position:{ x:590.0, y:736.7 }, size:{ x:100, y:100 } },
      D6: { position:{ x:590.0, y:837.3 }, size:{ x:100, y:100 } },
      D7: { position:{ x:590.0, y:938.0 }, size:{ x:100, y:100 } },
      E1: { position:{ x:690.7, y:334.0 }, size:{ x:100, y:100 } },
      E2: { position:{ x:690.7, y:434.7 }, size:{ x:100, y:100 } },
      E3: { position:{ x:690.7, y:535.3 }, size:{ x:100, y:100 } },
      E4: { position:{ x:690.7, y:636.0 }, size:{ x:100, y:100 } },
      E5: { position:{ x:690.7, y:736.7 }, size:{ x:100, y:100 } },
      E6: { position:{ x:690.7, y:837.3 }, size:{ x:100, y:100 } },
      E7: { position:{ x:690.7, y:938.0 }, size:{ x:100, y:100 } },
      F1: { position:{ x:892.0, y:334.0 }, size:{ x:100, y:100 } },
      F2: { position:{ x:892.0, y:434.7 }, size:{ x:100, y:100 } },
      F3: { position:{ x:892.0, y:535.3 }, size:{ x:100, y:100 } },
      F4: { position:{ x:892.0, y:636.0 }, size:{ x:100, y:100 } },
      F5: { position:{ x:892.0, y:736.7 }, size:{ x:100, y:100 } },
      F6: { position:{ x:892.0, y:837.3 }, size:{ x:100, y:100 } },
      F7: { position:{ x:892.0, y:938.0 }, size:{ x:100, y:100 } },
      G1: { position:{ x:992.7, y:334.0 }, size:{ x:100, y:100 } },
      G2: { position:{ x:992.7, y:434.7 }, size:{ x:100, y:100 } },
      G3: { position:{ x:992.7, y:535.3 }, size:{ x:100, y:100 } },
      G4: { position:{ x:992.7, y:636.0 }, size:{ x:100, y:100 } },
      G5: { position:{ x:992.7, y:736.7 }, size:{ x:100, y:100 } },
      G6: { position:{ x:992.7, y:837.3 }, size:{ x:100, y:100 } },
      G7: { position:{ x:992.7, y:938.0 }, size:{ x:100, y:100 } },
      H1: { position:{ x:1243.3, y:334.0 }, size:{ x:100, y:100 } },
      H2: { position:{ x:1243.3, y:434.7 }, size:{ x:100, y:100 } },
      H3: { position:{ x:1243.3, y:535.3 }, size:{ x:100, y:100 } },
      H4: { position:{ x:1243.3, y:636.0 }, size:{ x:100, y:100 } },
      H5: { position:{ x:1243.3, y:736.7 }, size:{ x:100, y:100 } },
      H6: { position:{ x:1243.3, y:837.3 }, size:{ x:100, y:100 } },
      H7: { position:{ x:1243.3, y:938.0 }, size:{ x:100, y:100 } },
      H8: { position:{ x:1243.3, y:1038.7 }, size:{ x:100, y:100 } }
    },
    zones:{
      mentor: { position:{ x:120.0, y:111.3 }, size:{ x:165.3, y:158.7 }, label:'Mentor Area' },
      admin: { position:{ x:656.7, y:104.0 }, size:{ x:380.0, y:144.0 } },
      test: { position:{ x:1167.3, y:106.0 }, size:{ x:225.3, y:148.0 }, label:'Test Area' },
      bumper: { position:{ x:123.3, y:1092.0 }, size:{ x:172.0, y:98.7 }, label:'Bumper Station' },
      inspect: { position:{ x:1024.7, y:1088.0 }, size:{ x:182.7, y:106.7 }, label:'Robot Inspection' }
    },
    labels:{
      pitadmin: { position:{ x:554.7, y:104.0 }, size:{ x:93.3, y:77.3 }, label:'Pit Admin' },
      spare: { position:{ x:661.3, y:104.0 }, size:{ x:93.3, y:77.3 }, label:'Spare Parts' },
      emt: { position:{ x:765.3, y:104.0 }, size:{ x:74.7, y:77.3 }, label:'EMT' }
    },
    arrows:{
      up1: { position:{ x:362.7, y:97.3 }, size:{ x:46, y:86 }, angle:0, type:'double' },
      up2: { position:{ x:945.3, y:96.0 }, size:{ x:46, y:86 }, angle:0, type:'double' },
      dn1: { position:{ x:1120.0, y:492.0 }, size:{ x:46, y:78 }, angle:180 },
      dn2: { position:{ x:1120.0, y:702.0 }, size:{ x:46, y:78 }, angle:180 },
      dn3: { position:{ x:1120.0, y:896.7 }, size:{ x:46, y:78 }, angle:180 },
      lf1: { position:{ x:513.3, y:1088.0 }, size:{ x:40, y:86 }, angle:-90 },
      lf2: { position:{ x:802.7, y:1088.0 }, size:{ x:40, y:86 }, angle:-90 }
    },
    areas:{}, walls:{}
  } }
  };
  const LKEY = 'frcPit.layouts.v1';

  const evCode = () => ev().replace(/^\d{4}/, '');
  const evYear = () => { const y = parseInt(ev(), 10); return y > 1990 ? y : seasonYear(); };

  async function loadMap() {
    S.real = false; S.map = null; S.addr = {}; S.mapErr = ''; S.hasOfficialAddr = false;
    S.hardcoded = false;
    const hard = (BUNDLED_LAYOUTS[evCode()] || {})[evYear()];
    if (PIT_OVERRIDES[ev()] && hard) {   // exact event hardcoded: use it as-is, no Nexus map/pit calls
      S.map = layoutOnly(hard); S.addr = Object.assign({}, PIT_OVERRIDES[ev()]);
      S.hasOfficialAddr = true; S.hardcoded = true;
      return;
    }
    if (cfg.nexus) {
      try { S.addr = await nexus('/pits') || {}; } catch { S.addr = {}; }
      try {
        const m = await nexus('/map');
        if (m && m.pits && Object.keys(m.pits).length) { S.map = m; S.real = true; }
      } catch (e) { S.mapErr = e.message; }
    } else {
      S.mapErr = 'No Nexus key set';
    }
    // Fill gaps from hardcoded data (Nexus wins on conflict).
    const ov = PIT_OVERRIDES[ev()];
    if (ov && typeof ov === 'object') {
      const merged = Object.assign({}, ov, Array.isArray(S.addr) ? {} : S.addr);
      S.addr = merged;
    }
    S.hasOfficialAddr = Object.keys(normalizePitAssignments(S.addr).teamToPit).length > 0;
    if (S.real) cacheLayout(S.map);
  }

  function normalizePitAssignments(rawAddr) {
    const teamToPit = {};
    const pitToTeams = {};
    const add = (team, pitId) => {
      const t = String(team || '').replace(/^frc/i, '').trim();
      const p = String(pitId || '').trim();
      if (!t || !p) return;
      if (!teamToPit[t]) teamToPit[t] = p;
      const pk = p.toUpperCase();
      if (!pitToTeams[pk]) pitToTeams[pk] = [];
      if (!pitToTeams[pk].includes(t)) pitToTeams[pk].push(t);
    };
    if (Array.isArray(rawAddr)) {
      rawAddr.forEach(item => {
        if (!item) return;
        add(item.team ?? item.teamNumber ?? item.team_number, item.pit ?? item.pitId ?? item.address);
      });
    } else if (rawAddr && typeof rawAddr === 'object') {
      Object.entries(rawAddr).forEach(([k, v]) => {
        if (v && typeof v === 'object') {
          add(v.team ?? v.teamNumber ?? k, v.pit ?? v.pitId ?? v.address);
        } else {
          // Nexus /pits is { [team]: pitId }, or occasionally { [pitId]: team }
          const kNum = /^\d+$/.test(String(k).trim());
          const vNum = /^\d+$/.test(String(v || '').trim());
          if (kNum && !vNum) add(k, v);
          else if (vNum && !kNum) add(v, k);
          else add(k, v);
        }
      });
    }
    return { teamToPit, pitToTeams };
  }
  async function loadInsp() { S.insp = {}; if (!cfg.nexus) return; try { S.insp = await nexus('/inspection'); } catch {} }

  function applyPitAssignments() {
    if (!S.map || !S.map.pits) return false;
    const { teamToPit, pitToTeams } = normalizePitAssignments(S.addr);
    S.addr = teamToPit;
    let assigned = 0;
    Object.entries(S.map.pits).forEach(([id, pit]) => {
      if (pit.team) {
        pit.team = String(pit.team).replace(/^frc/i, '').trim();
        pit.teams = pit.teams || [pit.team];
        assigned++;
        return;
      }
      const key = String(id).trim().toUpperCase();
      const labelKey = String(pit.label || '').trim().toUpperCase();
      const matches = pitToTeams[key] || (labelKey ? pitToTeams[labelKey] : null) || [];
      if (matches.length) {
        pit.teams = matches;
        pit.team = matches[0];
        assigned += matches.length;
      }
    });
    return assigned > 0;
  }

  function genMap() {
    const nums = Object.keys(S.teams).sort((a, b) => a - b), per = 6, cols = 3, bw = per * 100, gx = 160, gy = 150;
    const rows = []; for (let i = 0; i < nums.length; i += per) rows.push(nums.slice(i, i + per));
    const pits = {}, letter = i => i < 26 ? String.fromCharCode(65 + i) : String.fromCharCode(65 + Math.floor(i / 26) - 1) + String.fromCharCode(65 + i % 26);
    let maxX = 0, maxY = 0;
    rows.forEach((r, ri) => {
      const block = Math.floor(ri / 2), side = ri % 2, bc = block % cols, br = Math.floor(block / cols);
      const x0 = 80 + bc * (bw + gx), y0 = 80 + br * (200 + gy) + side * 100;
      r.forEach((t, k) => { const id = letter(ri) + (k + 1); pits[id] = { position:{ x:x0 + k * 100 + 50, y:y0 + 50 }, size:{ x:100, y:100 }, team:t }; maxX = Math.max(maxX, x0 + k * 100 + 100); maxY = Math.max(maxY, y0 + 100); });
    });
    return { size:{ x:maxX + 80, y:maxY + 80 }, pits, areas:{}, labels:{}, arrows:{}, walls:{} };
  }

  // Layout reuse
  const layoutOnly = m => {
    const c = JSON.parse(JSON.stringify(m));
    Object.values(c.pits || {}).forEach(p => { delete p.team; delete p.teams; });
    return c;
  };
  function cacheLayout(m) {
    if (!m || !m.pits || !Object.keys(m.pits).length) return;
    const all = jget(LKEY, {}), code = evCode();
    (all[code] = all[code] || {})[evYear()] = layoutOnly(m);
    jset(LKEY, all);
  }
  // Same event code, same year if we have it, otherwise the nearest year (earlier wins a tie).
  function resolveLayout() {
    const code = evCode(), yr = evYear();
    const pool = Object.assign({}, jget(LKEY, {})[code] || {}, BUNDLED_LAYOUTS[code] || {});
    const years = Object.keys(pool).map(Number);
    if (!years.length) return null;
    const best = years.reduce((b, y) => {
      const d = Math.abs(y - yr), bd = Math.abs(b - yr);
      return d < bd || (d === bd && y < b) ? y : b;
    });
    return { year: best, exact: best === yr, layout: layoutOnly(pool[best]) };
  }

  // FRC numbering: A1 gets the lowest team number, A2 the next lowest, and so on (pit ID order, not map position).
  function assignTeamsLowestToHighest(mapObj) {
    if (!mapObj || !mapObj.pits) return;
    const pits = mapObj.pits;
    const ids = Object.keys(pits).sort((a, b) => a.localeCompare(b, undefined, { numeric:true, sensitivity:'base' }));
    const teams = Object.keys(S.teams).sort((a, b) => a - b);
    S.addr = {};
    ids.forEach((id, i) => {
      const p = pits[id], t = teams[i];
      if (t) { p.team = t; p.teams = [t]; S.addr[t] = id; } else { delete p.team; delete p.teams; }
    });
  }

  async function load() {
    const ctx = S.ctx = ctxKey(); S.guessed = false; S.note = ''; S.hardcoded = false;
    if (!cfg.key || !ev()) { hideStuff(); showMsg('<h2 style="margin:0 0 8px">Set up the pit map</h2><div class="sub">Add your TBA key and event (or a demo event) in Settings.</div><div class="row"><button id="mSet">Open settings</button></div>'); P('mSet').onclick = () => $('btnSettings').click(); status('Not configured'); return; }
    status('Loading...'); P('mapWrap').style.visibility = '';
    const res = await Promise.allSettled([
      tba(`/event/${ev()}/simple`).then(e => { S.evName = e.name; }),
      loadTeams(),
      loadMap(),
      loadInsp()
    ]);
    if (S.ctx !== ctx) return;
    const haveTeams = Object.keys(S.teams).length > 0;
    let source;
    if (S.hardcoded) {
      applyPitAssignments();
      source = 'Hardcoded pit map (updated ' + (PIT_UPDATED[ev()] || 'unknown') + ')';
    } else if (S.real && S.hasOfficialAddr && applyPitAssignments()) {
      source = 'Official map from Nexus';
    } else if (!S.real && S.hasOfficialAddr && haveTeams) {
      // Hardcoded assignments but no Nexus map: lay out on a saved/generated layout, then pin known teams.
      const r = resolveLayout();
      S.map = r ? r.layout : genMap();
      applyPitAssignments();
      source = 'Hardcoded pit assignments';
    } else if (haveTeams) {
      // No assignments anywhere: lowest-to-highest team number on the best layout we have.
      if (S.real) {
        source = 'Nexus layout, teams in number order';
      } else {
        const r = resolveLayout();
        if (r) { S.map = r.layout; source = r.exact ? `${r.year} layout, teams in number order` : `${r.year} layout (nearest year), teams in number order`; }
        else { S.map = genMap(); source = 'Generated layout, teams in number order'; }
      }
      assignTeamsLowestToHighest(S.map);
      S.guessed = true;
    }
    S.note = source || '';
    S.mapAt = Date.now(); S.loaded = true; S.moved = false;
    P('pitTitle').textContent = (S.evName || ev()) + ' | Team ' + curTeam();
    pickNext(); buildView();
    const bad = res.filter(r => r.status === 'rejected').map(r => r.reason.message);
    const assignedCount = S.map && S.map.pits ? Object.values(S.map.pits).filter(p => p && p.team).length : 0;
    const mapLabel = `${S.note || 'No pit map'} (${assignedCount} teams${S.guessed ? ', pit positions estimated' : ''})`;
    status((cfg.demo ? 'Demo ' + ev() + ' | ' : '') + mapLabel + (bad.length && !S.map ? ' | ' + bad[0] : ''));
  }

  const hideStuff = () => { P('svg').style.display = 'none'; };
  function showMsg(html) { P('msgBox').innerHTML = html; P('msg').style.display = 'grid'; }
  const hideMsg = () => { P('msg').style.display = 'none'; };

  function pickNext() {
    const t = curTeam(), ms = sortMatches(lastMatches || []); S.next = null; S.nextNote = '';
    if (!ms.length) { S.nextNote = 'The match schedule has not been posted yet.'; return; }
    const mine = ms.filter(m => sideOf(m, t)), n = mine.find(m => !done(m));
    if (!n) { S.nextNote = mine.length ? 'All of our scheduled matches are played.' : 'We are not in any posted match yet.'; return; }
    const us = sideOf(n, t).color, them = us === 'red' ? 'blue' : 'red';
    S.next = { key:n.key, label:label(n), time:(whenSched(n) || 0) * 1000, us, ours:n.alliances[us].team_keys.map(num), opps:n.alliances[them].team_keys.map(num) };
  }

  // lazy media queue: only fetch on demand (selected/match teams or photo mode)
  const mq = []; let mActive = 0;
  const fresh = m => m && m.done && Date.now() - (m.ts || 0) < 12 * 3600e3;
  function wantMedia(n, front, needPhotos) {
    if (!n || !cfg.key) return;
    const m = media[n];
    if (fresh(m) && (!needPhotos || m.photosDone)) return;
    const i = mq.findIndex(x => x.n === n);
    const entry = { n, needPhotos: !!needPhotos };
    if (i >= 0) {
      mq[i].needPhotos = mq[i].needPhotos || entry.needPhotos;
      if (front) { const [item] = mq.splice(i, 1); mq.unshift(item); }
      pump(); return;
    }
    front ? mq.unshift(entry) : mq.push(entry);
    pump();
  }
  function pump() {
    while (mActive < 8 && mq.length) {
      const item = mq.shift();
      mActive++;
      getMedia(item.n, item.needPhotos).finally(() => { mActive--; pump(); });
    }
  }
  async function getMedia(n, needPhotos) {
    const old = media[n] || {};
    let av = (teamCache[n] && teamCache[n].av) || old.av || '';
    let photos = old.photos || [];
    let gotResponse = false;
    const y = seasonYear();

    if (!av || needPhotos) {
      for (const yr of [y, y - 1, y - 2]) {
        try {
          const r = await tba(`/team/frc${n}/media/${yr}`);
          if (!Array.isArray(r)) continue;
          gotResponse = true;
          if (!av) {
            const a = r.find(x => x.type === 'avatar' && x.details && x.details.base64Image);
            if (a) av = 'data:image/png;base64,' + a.details.base64Image;
          }
          if (needPhotos && !photos.length) {
            photos = r
              .filter(x => x.type !== 'avatar' && typeof x.direct_url === 'string' && /^https?:\/\//i.test(x.direct_url))
              .map(x => x.direct_url);
          }
        } catch {}
        if (av && (!needPhotos || photos.length)) break;
      }
    }

    if (av && teamCache[n] && !teamCache[n].av) {
      teamCache[n].av = av;
      saveTeams();
    }
    media[n] = {
      av,
      photos,
      done: gotResponse || !!av || !!old.done,
      photosDone: needPhotos ? (gotResponse || !!old.photosDone) : !!old.photosDone,
      ts: Date.now()
    };
    saveMedia();
    paintIcon(n);
    if (S.sel === n) renderSel();
  }

  const rot = a => a ? ` rotate(${a})` : '';
  function textBlock(label, w, h, cls, maxF) {
    const words = String(label).split(/\s+/), lines = words.length > 1 && label.length > 8 ? words : [label];
    const longest = Math.max(...lines.map(l => l.length), 1);
    const f = Math.max(7, Math.min(maxF || 22, h / (lines.length + .6), w * .92 / (longest * .6)));
    const y0 = -(lines.length - 1) * f * .55 + f * .35;
    return `<text class="${cls}" text-anchor="middle" font-size="${f.toFixed(1)}">` + lines.map((l, i) => `<tspan x="0" y="${(y0 + i * f * 1.1).toFixed(1)}">${pesc(l)}</tspan>`).join('') + '</text>';
  }
  function drawMap() {
    const m = S.map, parts = [], cl = look() === 'classic';
    const g = (o, inner) => `<g transform="translate(${o.position.x} ${o.position.y})${rot(o.angle)}">${inner}</g>`;
    const tall = o => cl && o.size.y > o.size.x * 1.4;
    const lab = (o, cls, mx, pad) => tall(o) ? `<g transform="rotate(-90)">${textBlock(String(o.label || '').toUpperCase(), o.size.y - pad, o.size.x - pad, cls, mx)}</g>` : textBlock(cl ? String(o.label || '').toUpperCase() : (o.label || ''), o.size.x - pad, o.size.y - pad, cls, mx);
    Object.values(m.zones || {}).forEach(o => parts.push(g(o, `<rect class="zone" x="${-o.size.x / 2}" y="${-o.size.y / 2}" width="${o.size.x}" height="${o.size.y}"/>` + (o.label ? lab(o, 'zlabel', 22, 24) : ''))));
    Object.values(m.walls || {}).forEach(o => parts.push(g(o, `<rect class="wall" x="${-o.size.x / 2}" y="${-o.size.y / 2}" width="${o.size.x}" height="${o.size.y}"/>`)));
    Object.values(m.areas || {}).forEach(o => parts.push(g(o, `<rect class="area" x="${-o.size.x / 2}" y="${-o.size.y / 2}" width="${o.size.x}" height="${o.size.y}"/>` + lab(o, 'alabel', 20, 8))));
    Object.values(m.labels || {}).forEach(o => parts.push(g(o, `<rect class="lbox" x="${-o.size.x / 2}" y="${-o.size.y / 2}" width="${o.size.x}" height="${o.size.y}"/>` + lab(o, 'llabel', 22, 6))));
    Object.values(m.arrows || {}).forEach(o => {
      const sx = (o.size.x || 46) / 46, sy = (o.size.y || 86) / 86, dbl = o.type === 'double';
      const pts = dbl ? '0,-43 23,-14 9,-14 9,14 23,14 0,43 -23,14 -9,14 -9,-14 -23,-14' : '0,-43 23,-8 9,-8 9,43 -9,43 -9,-8 -23,-8';
      const fill = typeof o.color === 'string' && /^#?[0-9a-z]+$/i.test(o.color) ? ` style="fill:${o.color.startsWith('#') || /^[a-z]+$/i.test(o.color) ? o.color : '#' + o.color}"` : '';
      parts.push(g(o, `<polygon class="arrow"${fill} transform="scale(${sx.toFixed(3)} ${sy.toFixed(3)})" points="${pts}"/>`));
    });
    Object.keys(m.pits).forEach(id => {
      const p = m.pits[id], w = p.size.x, h = p.size.y, s = Math.min(w, h) / 100;
      const tList = Array.isArray(p.teams) && p.teams.length ? p.teams : (p.team ? [String(p.team)] : []);
      const t = tList[0] || '', sc = `transform="scale(${s.toFixed(3)})"`;
      const labelNums = tList.length > 1 ? tList.join(' / ') : t;
      const one = tList.length === 1, tm = tile(), nick = one ? String(T(t).nick || '') : '';
      let corner = false, numX = 0, numY, numSz, nameLines = [], nameSz = 9, nameY = 0, lg = null;
      if (!one) { numSz = 15; numY = 4; }
      else if (tm === 'corner') { corner = true; lg = { x:-46, y:-46, s:38 }; numSz = labelNums.length > 4 ? 14 : 18; numX = -2; numY = -14; nameSz = 10; nameLines = wrapName(nick, 16, 4); nameY = 12; }
      else if (tm === 'big') { lg = { x:-27, y:-44, s:54 }; numSz = 26; numY = 40; }
      else if (tm === 'text') { numSz = 28; numY = -6; nameSz = 12; nameLines = wrapName(nick, 14, 3); nameY = 12; }
      else { lg = { x:-19, y:-45, s:38 }; numSz = 22; numY = 19; const l2 = wrapName(nick, 17, 2); if (wrapName(nick, 17, 9).length > 2) { nameSz = 8; nameLines = wrapName(nick, 19, 3); nameY = 32; } else { nameLines = l2; nameY = 31; } }
      const nameSvg = nameLines.length ? `<text class="pm" text-anchor="${corner ? 'start' : 'middle'}" style="font-size:${nameSz}px">${nameLines.map((ln, i) => `<tspan x="${corner ? -46 : 0}" y="${nameY + i * (nameSz + 1.5)}">${pesc(ln)}</tspan>`).join('')}</text>` : '';
      const logoSvg = lg ? `<rect class="ibg" x="${lg.x - 2}" y="${lg.y - 2}" width="${lg.s + 4}" height="${lg.s + 4}" rx="2" style="display:none"/><image class="plogo" x="${lg.x}" y="${lg.y}" width="${lg.s}" height="${lg.s}" preserveAspectRatio="xMidYMid meet" decoding="async" style="display:none"/>` : '';
      const body = t
        ? `<g class="pc" ${sc}><title>${pesc(tList.map(n => n + ' ' + (T(n).nick || '')).join(' / ') + ' (pit ' + id + ')')}</title><image class="pimg" x="-50" y="-50" width="100" height="100" clip-path="url(#pc)" preserveAspectRatio="xMidYMid slice" loading="lazy" decoding="async" style="display:none"/><rect class="pov" x="-50" y="-50" width="100" height="100" rx="7" style="display:none"/>${logoSvg}<text class="pa" x="${corner ? -2 : -46}" y="${corner ? -38 : -37}" style="font-size:11px">${pesc(id)}</text><text class="pn" x="${numX}" y="${numY}" text-anchor="${corner ? 'start' : 'middle'}" style="font-size:${numSz}px">${pesc(trunc(labelNums, 14))}</text>${nameSvg}</g>`
        : `<g class="pc" ${sc}><text class="pa" y="5" text-anchor="middle">${pesc(id)}</text></g>`;
      parts.push(`<g class="pitg" data-a="${pesc(id)}" data-t="${pesc(t)}" data-ts="${pesc(tList.join(','))}" transform="translate(${p.position.x} ${p.position.y})"><g transform="${rot(p.angle).trim()}"><rect class="pit ${t ? '' : 'free'}" x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}"/>${t ? `<rect class="rqr" x="${-w / 2 + 4}" y="${-h / 2 + 4}" width="${w - 8}" height="${h - 8}" rx="5"/>` : ''}</g>${body}</g>`);
    });
    parts.push('<rect class="selring" id="selring" style="display:none"/>');
    P('layer').innerHTML = parts.join('');
  }
  function applyLookClass() {
    const cl = look() === 'classic'; P('mapWrap').classList.toggle('classic', cl);
    P('capT').textContent = (S.evName || 'Event') + ' Team Pit Map';
    P('capU').textContent = S.hardcoded ? 'Last Updated: ' + (PIT_UPDATED[ev()] || '') : S.real && !S.guessed ? 'Last Updated: ' + new Date(S.mapAt || Date.now()).toLocaleDateString([], { month:'long', day:'numeric', year:'numeric' }) : (S.guessed ? 'Pit positions estimated (' + (S.note || 'no published assignments') + ')' : 'Layout generated from the team list (no published pit map)');
  }
  function buildView() {
    hideMsg(); S.addrOf = {}; applyLookClass();
    if (!S.map) { hideStuff(); showMsg('<h2 style="margin:0 0 8px">No pit map</h2><div class="sub">' + pesc(S.mapErr || 'No teams found for this event.') + '</div>'); renderAll(); return; }
    Object.keys(S.map.pits).forEach(id => { const t = S.map.pits[id].team; if (t) S.addrOf[String(t)] = id; });
    P('svg').style.display = ''; drawMap();
    renderAll(); if (open) requestAnimationFrame(fit);
    const front = Object.keys(S.role);
    front.slice().reverse().forEach(n => wantMedia(n, true, icon() === 'photo'));
    Object.keys(S.addrOf).forEach(n => wantMedia(n, false, icon() === 'photo'));
    if (S.sel) wantMedia(S.sel, true, true);
  }

  function computeRoles() {
    const r = {}, n = S.next;
    if (n) { n.ours.forEach(t => { r[t] = n.us; }); n.opps.forEach(t => { r[t] = 'opp' + (n.us === 'red' ? 'blue' : 'red'); }); }
    r[curTeam()] = 'us'; S.role = r;
  }
  function paintRoles() {
    const layer = P('layer'), ring = P('selring'); paintRq();
    const opps = [], partners = [], ours = [];
    root.querySelectorAll('.pitg').forEach(el => {
      const list = (el.dataset.ts || el.dataset.t || '').split(',').filter(Boolean);
      const prio = { us:3, red:2, blue:2, oppred:1, oppblue:1 };
      let r = '';
      for (const n of list) {
        const cand = S.role[n] || '';
        if (!cand || (cand.startsWith('opp') && !cfg.pitOpp) || (isParts() && cand !== 'us')) continue;
        if (!r || (prio[cand] || 0) > (prio[r] || 0)) r = cand;
      }
      const t = el.dataset.t, show = !!r;
      ['us', 'red', 'blue', 'oppred', 'oppblue', 'c'].forEach(c => el.classList.remove(c));
      if (show) {
        el.classList.add(r);
        if (!r.startsWith('opp')) el.classList.add('c');
        if (r === 'us') ours.push(el);
        else if (r === 'red' || r === 'blue') partners.push(el);
        else opps.push(el);
      }
      const pit = el.querySelector('.pit'); if (pit) pit.setAttribute('class', 'pit ' + (t ? '' : 'free') + (show ? ' ' + r : ''));
    });
    // Bring highlighted pits to the top in SVG DOM order: opponents, then red/blue partners, then our pit, then selring.
    if (layer) {
      const before = ring && ring.parentNode === layer ? ring : null;
      [...opps, ...partners, ...root.querySelectorAll('.pitg.rq'), ...ours].forEach(el => layer.insertBefore(el, before));
    }
  }
  // TBA team avatars are only 40x40. Blowing them up directly gives blocky edges, so enlarge them once (in 2x steps, high quality) and keep the result.
  const hi = {};
  function hires(n, src) {
    if (!/^data:image\//.test(src)) return src;
    if (hi[n] && hi[n].src === src) return hi[n].out || src;
    hi[n] = { src, out:null };
    const im = new Image();
    im.onload = () => {
      try {
        let w = im.naturalWidth, h = im.naturalHeight, cur = im;
        if (!w || w >= 160) { hi[n].out = src; return; }
        while (w < 160) {
          w *= 2; h *= 2;
          const c = document.createElement('canvas'); c.width = w; c.height = h;
          const g = c.getContext('2d'); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(cur, 0, 0, w, h); cur = c;
        }
        hi[n].out = cur.toDataURL('image/png'); paintIcon(n);
      } catch { hi[n].out = src; }
    };
    im.src = src;
    return src;
  }
  function paintIcon(n) {
    const m = media[n] || {}, cachedAv = (teamCache[n] && teamCache[n].av) || '';
    const ph = icon() === 'photo' && m.photos && m.photos[0], av = m.av || cachedAv || '';
    root.querySelectorAll('.pitg[data-t="' + CSS.escape(n) + '"]').forEach(g => {
      const q = c => g.querySelector(c), show = (el, on) => { if (el) el.style.display = on ? '' : 'none'; };
      const pimg = q('.pimg'), plogo = q('.plogo'), ibg = q('.ibg'), pov = q('.pov');
      if (ph) { pimg.setAttribute('href', ph); show(pimg, true); show(pov, true); show(ibg, false); show(plogo, false); }
      else if (av && plogo) { plogo.setAttribute('href', hires(n, av)); show(plogo, true); show(ibg, true); show(pimg, false); show(pov, false); }
      else { [pimg, pov, ibg, plogo].forEach(e => show(e, false)); }
      g.classList.toggle('ph', !!ph);
    });
  }
  const paintIcons = () => root.querySelectorAll('.pitg').forEach(el => el.dataset.t && paintIcon(el.dataset.t));

  const rowHtml = (t, cls) => `<button class="trow ${cls}" data-t="${pesc(t)}"><span class="tn">${pesc(t)}</span><span class="nm">${pesc(T(t).nick || '')}</span><span class="ad">${pesc(addrOf(t) || '--')}</span></button>`;
  function renderNext() {
    if (isParts()) return;
    const n = S.next, c = P('nextCard'), us = curTeam();
    if (!n) { c.innerHTML = `<h3>Team ${pesc(us)} \u00b7 Next match</h3><div class="big">No upcoming match</div><div class="sub">${pesc(S.nextNote)}</div>` + (us ? '<div class="grp">Our pit</div>' + rowHtml(us, 'us') : ''); return; }
    const tm = n.time ? HM.format(new Date(n.time)) : 'time not posted', them = n.us === 'red' ? 'blue' : 'red';
    c.innerHTML = `<h3>Team ${pesc(us)} \u00b7 Next match</h3><div class="big">${pesc(n.label)}<span class="chip ${n.us}">${n.us.toUpperCase()} ALLIANCE</span></div><div class="sub">${pesc(tm)}</div>` +
      '<div class="grp">Our alliance</div>' + n.ours.map(t => rowHtml(t, t === us ? 'us' : n.us)).join('') +
      '<div class="grp">Opponents</div>' + n.opps.map(t => rowHtml(t, 'opp' + them)).join('');
  }
  function renderSel() {
    if (isParts()) return;
    const n = S.sel, c = P('selCard');
    if (!n) { c.innerHTML = '<h3>Team details</h3><div class="sub">Click a pit or a team to see its logo, photo, name, and location.</div>'; return; }
    const t = T(n), m = media[n] || {}, r = S.role[n], a = addrOf(n), rk = ranks[n], ins = S.insp && S.insp[n];
    const ph = m.photos || [], pi = (S.photoIdx[n] || 0) % (ph.length || 1);
    const chip = r === 'us' ? '<span class="chip us">OUR TEAM</span>' : r ? `<span class="chip ${r.replace('opp', '')}">${r.startsWith('opp') ? 'OPPONENT' : 'PARTNER'}</span>` : '';
    const kv = (k, v) => v ? `<div class="kv"><span>${k}</span><span>${v}</span></div>` : '';
    const from = [t.city, t.state, t.country].filter(Boolean).join(', ');
    const site = t.site && /^https?:\/\//i.test(t.site) ? `<a href="${pesc(t.site)}" target="_blank" rel="noopener">${pesc(t.site.replace(/^https?:\/\/(www\.)?/i, '').slice(0, 40))}</a>` : '';
    const insTxt = ins ? (ins.inspected ? 'Inspected' : ({ queued:'Queued' + (ins.queuePosition ? ' #' + ins.queuePosition : ''), reinspection:'Re-inspection', hold:'On hold', 'not-started':'Not started' }[ins.status] || ins.status)) : '';
    const avSrc = m.av || (teamCache[n] && teamCache[n].av) || '';
    c.innerHTML = '<h3>Team details</h3>' +
      (ph.length ? `<img class="photo" id="selPhoto" src="${pesc(ph[pi])}" referrerpolicy="no-referrer" alt="Robot photo" onerror="this.style.display='none'"><div class="pcap">Photo ${pi + 1} of ${ph.length}${ph.length > 1 ? ' \u00b7 click the photo for the next one' : ''}</div>` : (m.photosDone ? '' : '<div class="pcap">Loading photos...</div>')) +
      `<div class="hd">${avSrc ? `<img class="logo" src="${pesc(hires(n, avSrc))}" alt="">` : ''}<div><div class="big">${pesc(n)} ${chip}</div><div class="sub" style="margin-top:0">${pesc(t.nick || '')}</div></div></div>` +
      kv('Pit', a ? pesc(a) : 'Not assigned') + kv('From', pesc(from)) + kv('Organization', pesc(trunc(t.name || '', 90))) + kv('Rookie year', pesc(t.rookie || '')) +
      kv('Rank', rk ? `#${pesc(rk.rank)}${rk.rec ? ` (${pesc(rk.rec)})` : ''}` : '') + kv('Inspection', pesc(insTxt)) + kv('Website', site);
    const im = P('selPhoto'); if (im) im.onclick = () => { S.photoIdx[n] = (pi + 1) % ph.length; renderSel(); };
  }
  function renderAll() { computeRoles(); paintRoles(); paintIcons(); renderNext(); renderSel(); renderParts(); applyFind(); moveSel(); }

  const pitBox = n => S.map && Object.values(S.map.pits).find(q => String(q.team) === n) || null;
  function moveSel() {
    const ring = P('selring'); if (!ring) return;
    const p = S.sel && pitBox(S.sel);
    if (!p) { ring.style.display = 'none'; return; }
    ring.style.display = ''; ring.setAttribute('x', p.position.x - p.size.x / 2 - 4); ring.setAttribute('y', p.position.y - p.size.y / 2 - 4);
    ring.setAttribute('width', p.size.x + 8); ring.setAttribute('height', p.size.y + 8);
  }
  const sheetTxt = () => { const b = P('sheetBtn'); if (b) b.innerHTML = isParts() ? 'Part requests (' + rqList().length + ') &#9662;' : S.sel ? 'Team ' + S.sel + ' details &#9662;' : 'Details and legend &#9662;'; };
  function select(n, focus) {
    S.sel = n || null; if (!isParts()) wantMedia(n, true, true); renderSel(); moveSel();
    if (isParts()) { const m = n && rqMap()[n]; S.pOpen = m ? rqId(m[0]) : null; renderParts(); const o = !isPhone() && root.querySelector('.prq.open'); if (o) o.scrollIntoView({ block:'nearest' }); }
    sheetTxt(); if (n && focus) focusTeam(n);
  }
  const matches = (n, q) => n.startsWith(q) || (T(n).nick || '').toLowerCase().includes(q) || addrOf(n).toLowerCase() === q;
  function applyFind() {
    const q = P('find').value.trim().toLowerCase();
    root.querySelectorAll('.pitg').forEach(el => el.classList.toggle('dim', !!q && !(el.dataset.t ? matches(el.dataset.t, q) : (el.dataset.a || '').toLowerCase() === q)));
  }
  P('find').oninput = applyFind;
  P('find').onkeydown = e => {
    if (e.key !== 'Enter') return; const q = e.target.value.trim().toLowerCase(); if (!q || !S.map) return;
    const nums = Object.values(S.map.pits).map(p => p.team && String(p.team)).filter(Boolean);
    const hit = nums.find(n => n === q) || nums.find(n => matches(n, q)); if (hit) select(hit, true);
  };

  const view = { x:0, y:0, s:1 }; let fitS = 1;
  const wrapSize = () => { const r = P('svg').getBoundingClientRect(); return { w:r.width, h:r.height, l:r.left, t:r.top }; };
  const applyView = () => P('layer').setAttribute('transform', `translate(${view.x} ${view.y}) scale(${view.s})`);
  function fit() {
    if (!S.map || !open) return; const { w, h } = wrapSize(), mw = S.map.size.x, mh = S.map.size.y; if (!w || !h) return;
    fitS = Math.min(w / mw, h / mh) * .96; view.s = fitS; view.x = (w - mw * fitS) / 2; view.y = (h - mh * fitS) / 2; S.moved = false; applyView();
  }
  function zoomAt(px, py, f) {
    const ns = Math.max(fitS * .6, Math.min(fitS * 16, view.s * f)); if (ns === view.s) return;
    view.x = px - (px - view.x) * ns / view.s; view.y = py - (py - view.y) * ns / view.s; view.s = ns; S.moved = true; applyView();
  }
  let anim = 0;
  function animateTo(t) {
    const from = { x:view.x, y:view.y, s:view.s }, t0 = performance.now(), id = ++anim; S.moved = true;
    (function step(now) {
      if (id !== anim) return; const k = Math.min(1, (now - t0) / 260), e = 1 - Math.pow(1 - k, 3);
      view.x = from.x + (t.x - from.x) * e; view.y = from.y + (t.y - from.y) * e; view.s = from.s + (t.s - from.s) * e; applyView();
      if (k < 1) requestAnimationFrame(step);
    })(t0);
  }
  function focusTeam(n) { const p = pitBox(n); if (!p) return; const { w, h } = wrapSize(), s = Math.max(fitS, Math.min(w, h) / 380); animateTo({ s, x:w / 2 - p.position.x * s, y:h / 2 - p.position.y * s }); }
  const svg = P('svg'), ptrs = new Map(); let drag = null, pinch = null;
  svg.addEventListener('pointerdown', e => {
    svg.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x:e.clientX, y:e.clientY }); anim++;
    if (ptrs.size === 1) drag = { x:e.clientX, y:e.clientY, vx:view.x, vy:view.y, moved:false, target:e.target };
    else if (ptrs.size === 2) { drag = null; const [a, b] = [...ptrs.values()], r = wrapSize(); pinch = { d:Math.hypot(a.x - b.x, a.y - b.y) || 1, s:view.s, vx:view.x, vy:view.y, mx:(a.x + b.x) / 2 - r.l, my:(a.y + b.y) / 2 - r.t }; }
  });
  svg.addEventListener('pointermove', e => {
    if (!ptrs.has(e.pointerId)) return; ptrs.set(e.pointerId, { x:e.clientX, y:e.clientY });
    if (pinch && ptrs.size >= 2) {
      const [a, b] = [...ptrs.values()], r = wrapSize(), d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const ns = Math.max(fitS * .6, Math.min(fitS * 16, pinch.s * d / pinch.d)), mx = (a.x + b.x) / 2 - r.l, my = (a.y + b.y) / 2 - r.t;
      const px = (pinch.mx - pinch.vx) / pinch.s, py = (pinch.my - pinch.vy) / pinch.s;
      view.s = ns; view.x = mx - px * ns; view.y = my - py * ns; S.moved = true; applyView();
    } else if (drag) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) > 5) { drag.moved = true; svg.classList.add('drag'); }
      if (drag.moved) { view.x = drag.vx + dx; view.y = drag.vy + dy; S.moved = true; applyView(); }
    }
  });
  const endPtr = e => {
    if (!ptrs.has(e.pointerId)) return;
    if (drag && !drag.moved && e.type === 'pointerup') { const g = drag.target.closest && drag.target.closest('.pitg'); if (g && g.dataset.t) select(g.dataset.t, false); }
    ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch = null; if (!ptrs.size) { drag = null; svg.classList.remove('drag'); }
  };
  svg.addEventListener('pointerup', endPtr); svg.addEventListener('pointercancel', endPtr);
  svg.addEventListener('wheel', e => { e.preventDefault(); const r = wrapSize(); zoomAt(e.clientX - r.l, e.clientY - r.t, Math.exp(-e.deltaY * .0015)); }, { passive:false });
  window.addEventListener('resize', () => { if (open && S.map && !S.moved) fit(); });

  P('sLook').onchange = e => { cfg.pitLook = e.target.value; persist(); applyLookClass(); if (S.map) { drawMap(); renderAll(); if (!S.moved) fit(); } e.target.blur(); };
  P('sTile').onchange = e => { cfg.pitTile = e.target.value; persist(); if (S.map) { drawMap(); renderAll(); paintIcons(); } e.target.blur(); };
  P('sIcon').onchange = e => {
    cfg.pitIcon = e.target.value; persist(); paintIcons();
    if (icon() === 'photo') { Object.keys(S.role).forEach(n => wantMedia(n, true, true)); Object.keys(S.addrOf).forEach(n => wantMedia(n, false, true)); }
    e.target.blur();
  };
  P('cOpp').onchange = e => { cfg.pitOpp = e.target.checked; persist(); paintRoles(); };
  P('bUs').onclick = () => select(curTeam(), true);
  P('bIn').onclick = () => { const r = wrapSize(); zoomAt(r.w / 2, r.h / 2, 1.4); };
  P('bOut').onclick = () => { const r = wrapSize(); zoomAt(r.w / 2, r.h / 2, 1 / 1.4); };
  P('bFit').onclick = fit;
  P('bOpt').onclick = e => { const b = e.currentTarget; b.setAttribute('aria-expanded', String(b.getAttribute('aria-expanded') !== 'true')); };   // phones only: the options stay folded so the map keeps the room
  window.pitReload = () => load();
  P('side').addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (b && b.dataset.t) { select(b.dataset.t, true); if (isPhone()) host.scrollTo({ top:0, behavior:'smooth' }); } });   // phones: the map sits above the details, so show it
  P('sheetBtn').onclick = () => { const t = isParts() ? P('partsCard') : S.sel ? P('selCard') : P('nextCard'); host.scrollTo({ top:Math.max(0, t.getBoundingClientRect().top - host.getBoundingClientRect().top + host.scrollTop - 8), behavior:'smooth' }); };
  P('mScout').onclick = () => setMode('scout'); P('mParts').onclick = () => setMode('parts');
  P('partsCard').addEventListener('click', e => {
    const b = e.target.closest('[data-rq]'); if (!b) return; const id = b.dataset.rq;
    if (S.pOpen === id) { S.pOpen = null; renderParts(); return; }
    select(b.dataset.rt, true); S.pOpen = id; renderParts(); if (isPhone()) host.scrollTo({ top:0, behavior:'smooth' });
  });
  P('partsCard').addEventListener('keydown', e => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return; const bs = [...P('partsCard').querySelectorAll('.prh')], i = bs.indexOf(root.activeElement); if (i < 0) return;
    e.preventDefault(); (bs[i + (e.key === 'ArrowDown' ? 1 : -1)] || bs[i]).focus();
  });
  P('toMap').onclick = () => host.scrollTo({ top:0, behavior:'smooth' }); sheetTxt();
  root.addEventListener('keydown', e => { if (/INPUT|SELECT|TEXTAREA/.test(e.composedPath()[0].tagName)) e.stopPropagation(); });

  // Some themes paint the page in a dark backdrop (RI3D's floor, Wood Shop's wall) and put their dark text only on light panels.
  // The side boxes here sit on the backdrop, so check the colours and move them onto the panel colour when the text wouldn't be readable.
  const rgbOf = c => { const x = document.createElement('i'); x.style.cssText = 'position:absolute;visibility:hidden'; x.style.color = c; document.body.appendChild(x); const v = (getComputedStyle(x).color.match(/[\d.]+/g) || [0, 0, 0]).slice(0, 3).map(Number); x.remove(); return v; };
  const lumOf = m => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }; return .2126 * f(m[0]) + .7152 * f(m[1]) + .0722 * f(m[2]); };
  const ratio = (a, b) => { const x = lumOf(rgbOf(a)), y = lumOf(rgbOf(b)); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
  function readable() {
    const cs = getComputedStyle(document.body), v = k => cs.getPropertyValue(k).trim();
    const text = v('--text'), bg = v('--bg'), panel = v('--panel'), mute = v('--mute');
    if (!text || !bg) return;
    const onPanel = ratio(text, bg) < 4.5 && panel && ratio(text, panel) > ratio(text, bg);
    host.toggleAttribute('data-onpanel', !!onPanel);
    const under = onPanel ? panel : bg;   // faint grey text that is too faint on the box gets the main text colour
    host.toggleAttribute('data-plainmute', !!mute && ratio(mute, under) < 3.2);
  }
  function sync() {
    readable();
    host.setAttribute('data-style', document.body.dataset.style || cfg.style);
    P('sLook').value = look(); P('sIcon').value = icon(); P('sTile').value = tile(); P('cOpp').checked = !!cfg.pitOpp;
  }
  function show() {
    open = true; host.classList.add('open'); sync(); bindParts(); refreshParts(); syncViewTabs(); syncHH();
    if (!S.loaded || S.ctx !== ctxKey()) load(); else { pickNext(); renderAll(); requestAnimationFrame(() => { if (!S.moved) fit(); }); }
  }
  function hide() { open = false; host.classList.remove('open'); syncViewTabs(); syncHH(); }
  window.togglePit = () => open ? hide() : show();
  window.pitOpen = () => { if (!open) show(); };
  window.pitClose = () => { if (open) hide(); };
  window.pitSync = sync;
  window.pitIsOpen = () => open;
  if (window.ResizeObserver) new ResizeObserver(() => host.style.setProperty('--pbar-h', P('pbar').offsetHeight + 'px')).observe(P('pbar'));
  bindParts(); setMode(pmode, true);
  syncViewTabs(); syncHH(); showHdr(); hideHdrSoon(3500);
  setInterval(() => {
    if (!open) return;
    if (S.ctx !== ctxKey()) { load(); return; }
    bindParts(); if (rqSig() !== rqSigLast) refreshParts();
    const before = S.next && S.next.key + S.next.time; pickNext();
    if ((S.next && S.next.key + S.next.time) !== before) renderAll();
  }, 1500);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && open && !$('dlg').open) hide(); });
})();

