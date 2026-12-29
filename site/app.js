const LOCALCOPY = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) || location.protocol === 'file:';   // the .bat copy on a computer: no server behind /api

const HM = new Intl.DateTimeFormat([], { hour:'numeric', minute:'2-digit' });   // one shared time formatter (building one per call is slow)

const $ = id => document.getElementById(id);
const LS = 'frcTracker.v1', TKEY = 'frcTracker.teams.v1';
// Team invite link: #setup=<code> saves the keys in this browser, then clears the address bar.
try { const m = /[#&]setup=([A-Za-z0-9_-]+)/.exec(location.hash); if (m) { const d = JSON.parse(decodeURIComponent(escape(atob(m[1].replace(/-/g,'+').replace(/_/g,'/'))))); const o = Object.assign(JSON.parse(localStorage.getItem(LS) || '{}'), d); localStorage.setItem(LS, JSON.stringify(o)); history.replaceState(null, '', location.pathname + location.search); } } catch (e) {}
let cfg = Object.assign({ key:'', event:'', team:'', stream:'', greenlight:'', nexus:'', frcUser:'', frcTok:'', poll:30, alert:2, demo:false, demoEvent:'', demoReal:true, speed:10, start:1, theme:'pblack', style:'classic', layout:'side', size:'large', text:'M' }, JSON.parse(localStorage.getItem(LS) || '{}'));
// family links are never given the team's API keys: drop any this browser still holds, and read TBA and Nexus through our server
const famSession = () => { try { const s = JSON.parse(localStorage.getItem('frcTeam.session.v1')); return s && s.kind === 'family' ? s : null; } catch { return null; } };
(() => {
  if (!famSession() || localStorage.getItem('remSbx.v1') != null) return;   // the guided demo puts the real settings back by itself
  const real = v => !!v && v !== 'via-server';
  const holds = o => !!o && (real(o.key) || real(o.nexus) || !!o.tpw || !!o.frcTok);
  let changed = false;
  for (const f of ['key', 'nexus']) if (real(cfg[f])) { cfg[f] = 'via-server'; changed = true; }
  if (cfg.tpw) { cfg.tpw = ''; changed = true; }
  if (cfg.frcTok || cfg.frcUser) { cfg.frcTok = cfg.frcUser = ''; changed = true; }
  try {
    if (changed) localStorage.setItem(LS, JSON.stringify(cfg));
    // older copies of the shared settings: the sync state, its backup and the undo list
    const parse = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
    const inner = v => { try { return JSON.parse(v); } catch { return null; } };
    const st = parse('frcTeam.st.v1'), bak = parse('frcTeam.bak.v1');
    if (changed || holds(inner((((st || {}).k || {}).__shared || {}).base))) localStorage.removeItem('frcTeam.st.v1');   // the next sync then reads everything again
    if (changed || holds(inner(((bak || {}).__shared || {}).v))) localStorage.removeItem('frcTeam.bak.v1');
    if (changed) localStorage.removeItem('frcTeam.undo.v1');
  } catch {}
})();
const netFetch = window.fetch;
window.fetch = function (u, o) {
  const m = typeof u === 'string' && /^https:\/\/(www\.thebluealliance\.com\/api\/v3|frc\.nexus\/api\/v1)(\/.*)$/.exec(u), s = m && famSession();
  return s ? netFetch.call(window, '/api/proxy/' + (m[1].startsWith('frc') ? 'nexus' : 'tba') + m[2], { headers:{ authorization:'Bearer ' + s.sid } }) : netFetch.apply(window, arguments);
};
let timer = null, lastMatches = [], eventInfo = null;
const demo = { matches:null, step:0, team:null, to:null, webcasts:[], vidKey:null, api:null, ytUrl:'', pm:[], want:null };
// Schedule clock for the staffing/drive/pit boards. In demo mode the match countdowns use a fake 7-minute pace, but these boards use the replayed event's REAL schedule times, with "now" = the real time of the match the demo is on.
const realDemo = () => cfg.demo && cfg.demoReal !== false;
const whenSched = m => (realDemo() && m.time) ? m.time : when(m);
// The site's clock. In demo mode with real times it is the replayed event's own clock: the time of the match the demo is on, ticking forward in real time.
const NOWMS = () => (realDemo() && demo.vT) ? demo.vT * 1000 + (Date.now() - demo.vAt) : Date.now();
const schedNow = () => NOWMS() / 1000;
const curTeam = () => (cfg.demo && demo.team) || cfg.team;
// multi-monitor: each window can be told which monitor it is. Layout, stream size, text size and checklist size are then kept per screen.
const PER = ['layout', 'size', 'text', 'ck', 'idle'], SCRKEY = 'frcTracker.screen.v1', SCRSZ = 'frcTracker.screens.v1';
const MAXSCR = 6;   // most monitors one computer can be set up for
let SCR = 0;
try { const q = new URLSearchParams(location.search).get('screen'); if (q !== null) sessionStorage.setItem(SCRKEY, String(Math.max(0, Math.min(MAXSCR, +q || 0)))); SCR = +sessionStorage.getItem(SCRKEY) || 0; } catch {}
const scrOverlay = () => { const o = SCR && cfg.scr && cfg.scr[SCR]; if (o) PER.forEach(k => { if (o[k] != null) cfg[k] = o[k]; }); };
const persist = () => { try {
  let out = cfg;
  if (SCR) {
    const prev = JSON.parse(localStorage.getItem(LS) || '{}');
    cfg.scr = Object.assign({}, prev.scr, cfg.scr, { [SCR]: Object.assign({}, (cfg.scr || {})[SCR], Object.fromEntries(PER.map(k => [k, cfg[k]]))) });
    out = Object.assign({}, cfg); PER.forEach(k => { if (prev[k] != null) out[k] = prev[k]; else delete out[k]; });   // the shared (single-screen) values stay as they were
  }
  localStorage.setItem(LS, JSON.stringify(out)); } catch {} };
scrOverlay();
// live sync between windows: the browser fires a 'storage' event in every OTHER window when one saves
const syncReg = {};
const syncOn = (key, fn, view) => { syncReg[key] = () => {
  const run = () => { try { fn(); } catch (e) { console.warn('sync', key, e); } }, a = document.activeElement;
  if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && (!view || view.contains(a))) a.addEventListener('blur', () => setTimeout(run, 50), { once:true });   // don't wipe what you're typing
  else run(); }; };
addEventListener('storage', e => { const f = e.key && syncReg[e.key]; if (f) f(); });

// [id, name, coloured pieces of the name, palette swatches]. The picker draws each name as a sample of that theme (background, font and colors come from the .thsw CSS). The first group only swaps colours; the second group also changes the layout and shapes (SKINS below).
const THEME_GROUPS = [
  ['Color schemes|Same layout, only the colors change', [
    ['pblack','Royal Purple', [['Royal','#f3ecff'], [' Purple','#a35cff']], ['#2d1559','#a35cff']],
    ['ocean','Ocean', [['Ocean','#2ee6d0']], ['#0d3c52','#2ee6d0']],
    ['sunset','Sunset', [['Sun','#ff9966'], ['set','#ff5e62']], ['#4a1d33','#ff8a3d']],
    ['slate','Slate', [['Slate','#e9edf2']], ['#262d35','#9fb3c8']],
    ['carbon','Carbon', [['Carbon','#f2f2f2']], ['#202024','#ff7a1a']],
    ['forest','Forest', [['Forest','#7bd88f']], ['#173726','#7bd88f']],
    ['team','Team Colors', [['Team Colors','#ffffff']], ['var(--tc1,#6234b8)','var(--tc2,#ffc72c)']],
    ['contrast','High Contrast', [['High Contrast','#ffd60a']], ['#ffffff','#ffd60a']]]],
  ['Full redesigns|New layout, shapes and fonts', [
    ['first','FIRST', [['FIRST','#ffffff']], ['#ffffff']],
    ['minimal','Minimalist', [['Minimalist','#f2f2f2']], ['#ffffff']],
    ['amber','Amber CRT', [['> ','#c98a12'], ['Amber CRT','#ffb000'], ['_','#ffb000','cur']], ['#ffb000']],
    ['term','Terminal Green', [['> ','#22b83f'], ['Terminal Green','#38ff5a'], ['_','#38ff5a','cur']], ['#062b0a','#38ff5a']],
    ['vapor','Vaporwave', [['Vaporwave','','gr']], ['#ff4fd8','#00f0ff']],
    ['blueprint','Blueprint', [['Blueprint','#ffffff']], ['#8cc8ff','#ffffff']],
    ['paper','Old Newspaper', [['The ','#5a4a33'], ['Old Newspaper','#1d140a']], ['#8c1d18','#1d140a']],
    ['gameboy','GameBoy', [['GameBoy','#0f380f']], ['#306230','#0f380f']],
    ['hazard','Hazard Tape', [['Hazard Tape','','hz']], ['#f5c400']],
    ['win95','Windows 95', [['Windows 95','#ffffff']], ['#ffffff']],
    ['winter','Winter', [['\u2744 ','#bfe6ff'], ['Winter','#eef7ff']], ['#bfe6ff']],
    ['candy','Bubblegum', [['Bubble','#ff3d9a'], ['gum','#2b6fff']], ['#ff3d9a']],
    ['wood','Wood Shop', [['Wood Shop','#3a2310']], ['#7a4b22']],
    ['ri3d','RI3D', [['RI3D','#1f56b8'], [' (held together with tape)','#3a2a14']], ['#9a9a96']]]],
  ['Champion teams|Tributes to famous FRC teams, with their own look', [
    ['hightide','High Tide (4414)', [['High ','#e8fbff'], ['Tide','#2ee3c7'], ['  4414','#8fcadb']], ['#0a6b7a','#2ee3c7']],
    ['orbit','Orbit (1690)', [['ORBIT','#4cc3ff'], ['  1690','#94a4d8']], ['#3350d6','#4cc3ff']],
    ['poofs','Cheesy Poofs (254)', [['Cheesy ','#ffffff'], ['Poofs','#f5b700'], ['  254','#c6d0ea']], ['#0b1f4f','#f5b700']],
    ['citrus','Citrus Circuits (1678)', [['Citrus ','#ff9a1f'], ['Circuits','#7dc242'], ['  1678','#b5d39a']], ['#7dc242','#ff9a1f']]]]
];
const CUST_G = ['Your themes|Custom colors, saved on this device only', []]; THEME_GROUPS.push(CUST_G);   // filled by custSync() from localStorage
const THEMES = THEME_GROUPS.flatMap(g => g[1]);
const LIGHT_NATIVE = ['first', 'paper', 'win95', 'candy', 'wood', 'ri3d'];
const hexOk = v => /^#[0-9a-f]{6}$/i.test(v || '');
const escH = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));   // HTML + attribute-safe
const inkOn = hex => { const n = parseInt(hex.slice(1), 16), c = [n >> 16, n >> 8 & 255, n & 255].map(v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2] > .42 ? '#111111' : '#ffffff'; };
function applyTeamColors() {
  const c1 = hexOk(cfg.tc1) ? cfg.tc1 : '#6234b8', c2 = hexOk(cfg.tc2) ? cfg.tc2 : '#ffc72c', st = document.body.style;
  st.setProperty('--tc1', c1); st.setProperty('--tc2', c2); st.setProperty('--tc1t', inkOn(c1)); st.setProperty('--tc2t', inkOn(c2));
  if ($('sTc1')) { $('sTc1').value = c1; $('sTc2').value = c2; }
}
// Custom themes: made in the Appearance menu, kept in this browser only. They reuse the normal theme variables (body[data-theme="custom"] + inline --vars)
const CUST_MAX = 12, CUST_LS = 'rem_custom_themes', CUST_VARS = ['--bg','--panel','--line','--text','--mute','--red','--blue','--accent','--accent-text','--head-bg','--head-text','--btn-bg','--btn-text','--field'];
const CUST_DEF = { dark:{ bg:'#121212', panel:'#1e1e1e', text:'#f2f2f2', accent:'#3ea6ff', red:'#e5484d', blue:'#3f7df0' }, light:{ bg:'#f4f4f5', panel:'#ffffff', text:'#1a1a1d', accent:'#2563eb', red:'#d92d2d', blue:'#1f5fd1' } };
const cRgb = h => { const n = parseInt(h.slice(1), 16); return [n >> 16, n >> 8 & 255, n & 255]; };
const cMix = (a, b, t) => { const x = cRgb(a), y = cRgb(b); return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join(''); };
const cLum = h => { const c = cRgb(h).map(v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; };
const cContrast = (a, b) => { const x = cLum(a), y = cLum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
const cReadable = (fg, bg, min = 4.5) => { if (cContrast(fg, bg) >= min) return fg; const t = cContrast('#000000', bg) >= cContrast('#ffffff', bg) ? '#000000' : '#ffffff'; for (let i = 1; i <= 10; i++) { const c = cMix(fg, t, i / 10); if (cContrast(c, bg) >= min) return c; } return t; };
function custClean(c) {   // anything read from storage is checked again: unknown fields dropped, bad colours replaced
  if (!c || typeof c !== 'object' || !/^c_[a-z0-9]{4,12}$/.test(c.id)) return null;
  const base = c.base === 'light' ? 'light' : 'dark', d = CUST_DEF[base], o = { id:c.id, base, name:String(c.name || '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24) || 'My theme' };
  ['bg', 'panel', 'text', 'accent', 'red', 'blue'].forEach(k => { o[k] = hexOk(c[k]) ? c[k].toLowerCase() : d[k]; });
  o.line = cMix(o.panel, readable0(o), .22); return o;
}
const readable0 = o => cReadable(o.text, o.bg);
let custList = []; try { custList = (JSON.parse(localStorage.getItem(CUST_LS) || '[]') || []).map(custClean).filter(Boolean).slice(0, CUST_MAX); } catch {}
let custDraft = null;   // the theme being edited in the editor, applied live but not saved yet
const custGet = id => typeof id === 'string' && id.startsWith('c_') ? (custDraft && custDraft.id === id ? custClean(custDraft) : custList.find(c => c.id === id)) || null : null;
function custSync() {   // push the saved list into the theme list the picker, T key and validation use
  CUST_G[1].length = 0; custList.forEach(c => CUST_G[1].push([c.id, c.name, [[c.name, c.text]], [c.panel, c.accent], c]));
  THEMES.length = 0; THEME_GROUPS.forEach(g => THEMES.push(...g[1]));
}
custSync();
function custVars(c) {   // every variable a built-in theme sets, worked out from the six picked colours
  const dark = c.base !== 'light', bg = c.bg, panel = c.panel;
  const text = cReadable(cReadable(c.text, bg), panel), accent = cReadable(c.accent, bg, 3), mute = cReadable(cReadable(cMix(text, bg, .4), bg), panel);
  const head = dark ? cMix(bg, '#000000', .4) : cMix(panel, accent, .09), btn = cMix(panel, accent, dark ? .2 : .12);
  return { '--bg':bg, '--panel':panel, '--line':cMix(panel, text, dark ? .22 : .2), '--text':text, '--mute':mute, '--red':c.red, '--blue':c.blue, '--accent':accent, '--accent-text':cReadable(inkOn(accent), accent), '--head-bg':head, '--head-text':cReadable(text, head), '--btn-bg':btn, '--btn-text':cReadable(text, btn), '--field':dark ? cMix(bg, '#000000', .35) : cMix(bg, '#ffffff', .6) };
}
function custApply() {
  const st = document.body.style, c = custGet(cfg.theme);
  CUST_VARS.forEach(v => st.removeProperty(v));
  if (c) { const v = custVars(c); for (const k in v) st.setProperty(k, v[k]); }
}
// themes that are light unless you pick Dark
const themeMode = () => custGet(cfg.theme) ? custGet(cfg.theme).base : cfg.mode === 'light' || cfg.mode === 'dark' ? cfg.mode : (LIGHT_NATIVE.includes(cfg.theme) ? 'light' : 'dark');
const STYLES  = [['classic','Standard'], ['blocks','Flat Blocks'], ['outline','Outline'], ['scoreboard','Scoreboard'], ['broadcast','Broadcast Cut'], ['crate','Pit Crate'], ['tape','Gaffer Tape']];
// these themes come with their own box style, which replaces the Style choice while they're on
const FORCED_STYLE = { win95:['bevel','Beveled 95'], paper:['newsprint','Newsprint'], minimal:['plain','Minimal'] };
// full redesigns and team tributes come with their own look, so the Style choice goes away while they're on
['first', 'amber', 'term', 'vapor', 'blueprint', 'gameboy', 'hazard', 'winter', 'candy', 'wood', 'ri3d', 'hightide', 'orbit', 'poofs', 'citrus'].forEach(t => { FORCED_STYLE[t] = ['own', 'Built into the theme']; });
const LAYOUTS = [['side','Sidebar right'], ['sideleft','Sidebar left'], ['bottom','Bottom bar'], ['top','Top bar'], ['lshape','L-shape'], ['lshaperev','L-shape reversed'], ['lshapeflip','L-shape, stream at bottom']];
const PLAYOUTS = [['tall','Stream on top'], ['tallrev','Stream on bottom']];   // for portrait monitors
// Per-tab layouts (desktop only; phones keep their own layout). The first option of each tab is how it always looked. Saved per device in cfg.layouts.
const TABLAY = {
  scout:[['panelright','Team panel on right'], ['panelleft','Team panel on left'], ['panelbelow','Team panel below'], ['toolsfirst','Tools above the team list']],
  pit:[['sideright','Details on right'], ['sideleft','Details on left'], ['sidebelow','Details below'], ['float','Floating details']],
  drive:[['planright','Plan beside the grid (right)'], ['planleft','Plan beside the grid (left)'], ['plantop','Plan on top'], ['planbelow','Plan below']],
  chk:[['auto','Automatic columns'], ['stack','Single column'], ['fixfirst','Fix list first'], ['beside','Checklist beside the lists']],
  bat:[['cols','Three columns'], ['chargerfirst','Charger first'], ['biggraph','Big graph'], ['stack','Single column']],
  bot:[['standard','Standard'], ['narrow','Narrow, easy to read'], ['full','Full width'], ['sidenav','Side navigation']],
  fan:[['left','Stream left'], ['right','Stream right'], ['top','Stream on top']],
  // Schedule tab sections other than Drive (key follows the open section, see layKey)
  sdPit:[['poolleft','Name pool on left'], ['poolright','Name pool on right'], ['poolbelow','Name pool below']],
  sdScout:[['poolleft','Name pool on left'], ['poolright','Name pool on right'], ['poolbelow','Name pool below']],
  sdPeople:[['one','One column'], ['two','Two columns'], ['grid','Compact grid']]
};
const SDLAB = { drive:'Drive', sdPit:'Pit', sdScout:'Scouting', sdPeople:'People' };
const layKey = t => t === 'drive' ? ({ pit:'sdPit', scout:'sdScout', people:'sdPeople' })[window.staffSec?.()] || 'drive' : t;
let layTab = 'match';
const layList = t => t === 'match' ? (isPort() ? PLAYOUTS : LAYOUTS) : TABLAY[t];
const layGet = t => { if (t === 'match') return cfg.layout; const v = cfg.layouts && cfg.layouts[t], l = TABLAY[t]; return l && l.some(o => o[0] === v) ? v : l ? l[0][0] : ''; };
const layOff = t => t === 'match' ? false : !TABLAY[t] || (t === 'fan' ? matchMedia('(max-width:820px), (orientation:portrait)').matches : t === 'pit' ? innerWidth <= 820 : innerWidth <= 700);   // phones ignore these
function layPut(t, v) { if (window.leSaved?.(t)) { if (v === 'custom') return leUse(t, true); if (leSaved(t) === 'on') leUse(t, false); if (v === 'theme') return; } if (t === 'match') cfg.layout = v; else { cfg.layouts = Object.assign({}, cfg.layouts, { [t]: v }); } persist(); applyLook(); }
function layStep(t) { t = layKey(t); const l = layList(t); if (!l || layOff(t)) return; if (window.leSaved?.(t) === 'on') return layPut(t, layGet(t)); const i = l.findIndex(o => o[0] === layGet(t)); layPut(t, l[(i + 1) % l.length][0]); }
function layUI() {
  const t = layKey(layTab), l = layList(t), g = $('layGrp'), s = $('sLayout'), off = !l || layOff(t);
  g.hidden = off; $('layLab').textContent = SDLAB[t] ? 'Layout: ' + SDLAB[t] + ' section' : 'Layout';
  if (!off) {
    const sk = t === 'match' && !!SKINS[cfg.theme], cu = window.leSaved?.(t) || '';   // a saved custom layout is one more choice in the list
    const k = t + (t === 'match' ? isPort() : '') + (cu ? sk ? 'cs' : 'c' : ''); if (s.dataset.k !== k) { fillSel('sLayout', cu ? [['custom', 'My custom layout']].concat(sk ? [['theme', "The theme's own layout"]] : l) : l); s.dataset.k = k; }   // skinned themes pick the Match Tracker layout themselves
    s.value = t === 'match' ? (document.body.dataset.layout || cfg.layout) : layGet(t); if (cu === 'on') s.value = 'custom'; else if (cu && sk) s.value = 'theme'; const no = sk && !cu; s.disabled = no; s.hidden = no; s.previousElementSibling.hidden = no;
  }
  const f = $('sFan'); if (f) { const fo = layOff('fan') || !(window.fanIsOpen && window.fanIsOpen()); $('fanLayRow').hidden = fo; if (!fo) { if (!f.options.length) fillSel('sFan', TABLAY.fan); f.value = layGet('fan'); } }
  window.leUI?.();
}
const isPort = () => { const o = SCR && cfg.scr && cfg.scr[SCR] && cfg.scr[SCR].orient; return o === 'port' ? true : o === 'land' ? false : innerHeight > innerWidth * 1.05; };
const SIZES   = [['full','Full video', 14, .89], ['max','Max', 22, .84], ['large','Large', 28, .78], ['medium','Medium', 34, .72], ['small','Small', 42, .64]];
const IDLES   = [['field','The stream'], ['ours','Our matches'], ['rank','Rankings'], ['opp','Our next opponents'], ['rotate','All of them, in turns']];   // what the video box shows while our team is not up
const CKS     = [['fit','Auto width', 0], ['S','Small', 4.2], ['M','Medium', 5.4], ['L','Large', 6.8], ['XL','X-Large', 8.4]];
const TEXTS   = [['S','Small', .78], ['M','Medium', .9], ['L','Large', 1], ['XL','X-Large', 1.12]];
const fillSel = (id, list) => { $(id).innerHTML = list.map(o => `<option value="${o[0]}">${o[1]}</option>`).join(''); };
$('sTheme').innerHTML = THEMES.map(t => `<option value="${escH(t[0])}">${escH(t[1])}</option>`).join('');   // holds the value; the visible picker is the coloured list below
const themeName = (t, grp) => {
  if (grp === undefined) grp = THEME_GROUPS.findIndex(g => g[1].includes(t));
  const esc = escH;
  const parts = t[2].map(p => p[2] === 'hz'   // hazard tape: every other letter swaps black and yellow
    ? (n => '<span class="hz">' + [...p[0]].map(c => c === ' ' ? '<b class="sp">&nbsp;</b>' : '<b' + (n++ % 2 ? ' class="y"' : '') + '>' + esc(c) + '</b>').join('') + '</span>')(0)
    : `<span${p[2] ? ` class="${p[2]}"` : ''}${p[1] ? ` style="color:${p[1]}"` : ''}>${esc(p[0])}</span>`).join('');
  const pal = grp === 1 ? `<span class="lay" style="color:${(t[3] || [])[t[3].length - 1] || '#fff'}" title="Changes the layout"></span>`
    : (t[3] || []).length ? '<span class="pal">' + t[3].map(c => `<u style="background:${c}"></u>`).join('') + '</span>' : '';
  const cs = t[4] ? ` style="--sb:${t[4].bg};box-shadow:inset 0 0 0 1px ${t[4].line}"` : '';
  return `<span class="thsw" data-t="${t[0]}"${cs}><span style="white-space:pre-wrap">${parts}</span>${pal}</span>`;
};
const buildThList = () => { $('thList').innerHTML = THEME_GROUPS.map((g, i) => { const [h, sub] = g[0].split('|'); return `<div class="thsec" data-g="${i}"><div class="thgrp"><b>${h}</b><span>${sub}</span></div>` + g[1].map(t => i === 3 ? `<div class="thcust"><button type="button" role="option" class="thopt" data-t="${t[0]}">${themeName(t, i)}</button><button type="button" class="thedit" data-e="${t[0]}" aria-label="Edit ${t[1].replace(/[^\w ]/g, '')}">Edit</button></div>` : `<button type="button" role="option" class="thopt" data-t="${t[0]}">${themeName(t, i)}</button>`).join('') + (i === 3 ? `<button type="button" class="thnew">${CUST_G[1].length >= CUST_MAX ? 'Limit of ' + CUST_MAX + ' reached' : '+ Create your own'}</button>` : '') + '</div>'; }).join(''); };
buildThList();
$('thBtn').onclick = e => { e.stopPropagation(); $('stList').hidden = true; $('thList').hidden = !$('thList').hidden; if (!$('thList').hidden) { const on = $('thList').querySelector('.on'); if (on) on.scrollIntoView({ block:'nearest' }); } };
// hover a theme to preview it on the whole screen; it only sticks when clicked
let thPrev = null, thHov = 0;
const thPreview = t => { clearTimeout(thHov); thHov = setTimeout(() => { if (thPrev == null) thPrev = cfg.theme; if (cfg.theme !== t) { cfg.theme = t; applyLook(); } }, 140); };
const thRestore = () => { clearTimeout(thHov); if (thPrev != null && cfg.theme !== thPrev) { cfg.theme = thPrev; applyLook(); } thPrev = null; };
$('thList').addEventListener('mouseover', e => { const b = e.target.closest('.thopt'); if (b && matchMedia('(hover:hover)').matches) thPreview(b.dataset.t); });
$('thList').addEventListener('mouseleave', thRestore);
new MutationObserver(() => { if ($('thList').hidden) thRestore(); }).observe($('thList'), { attributes:true, attributeFilter:['hidden'] });
$('thList').onclick = e => { const ne = e.target.closest('.thnew'), ed = e.target.closest('.thedit'); if (ne || ed) { e.stopPropagation(); clearTimeout(thHov); const back = thPrev; thPrev = null; $('thList').hidden = true; if (back != null) cfg.theme = back; if (ne) { if (CUST_G[1].length < CUST_MAX) custOpen(null); } else custOpen(ed.dataset.e); return; } const b = e.target.closest('.thopt'); if (!b) return; e.stopPropagation(); clearTimeout(thHov); thPrev = null; $('thList').hidden = true; $('sTheme').value = b.dataset.t; $('sTheme').dispatchEvent(new Event('change')); };
document.addEventListener('click', e => { if (!e.target.closest('#thPick')) $('thList').hidden = true; if (!e.target.closest('#stPick')) $('stList').hidden = true; });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !($('thList').hidden && $('stList').hidden)) { $('thList').hidden = $('stList').hidden = true; e.stopImmediatePropagation(); } }, true);
// Custom theme editor (opens from "+ Create your own" / "Edit" in the theme list). Changes preview live on the whole screen; Cancel puts everything back
let custEd = null, custBack = null;   // custEd = editor element, custBack = the theme that was on before editing
const custField = [['bg', 'Background'], ['panel', 'Panels and cards'], ['text', 'Text'], ['accent', 'Accent and buttons'], ['red', 'Red alliance'], ['blue', 'Blue alliance']];
function custRefresh() { custSync(); $('sTheme').innerHTML = THEMES.map(t => `<option value="${t[0]}">${t[1].replace(/[&<>"]/g, '')}</option>`).join(''); buildThList(); }
function custClose(keep) {
  if (!custEd) return;
  custEd.remove(); custEd = null; custDraft = null;
  if (!keep) { cfg.theme = custBack; }
  custBack = null; persist(); applyLook(); $('thList').querySelectorAll('.thopt').forEach(b => b.classList.toggle('on', b.dataset.t === cfg.theme));
}
function custOpen(id) {
  if (custEd) custClose(false);
  const old = id ? custList.find(c => c.id === id) : null;
  custBack = cfg.theme;
  const base = old ? old.base : (themeMode() === 'light' ? 'light' : 'dark');
  custDraft = old ? Object.assign({}, old) : Object.assign({ id:'c_' + Math.random().toString(36).slice(2, 9).padEnd(7, 'x'), base, name:'My theme ' + (custList.length + 1), touched:false }, CUST_DEF[base]);
  const d = custDraft, el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const ed = custEd = el('div', 'custed'); ed.setAttribute('role', 'dialog'); ed.setAttribute('aria-label', 'Custom theme editor');
  ed.appendChild(el('h3', null, old ? 'Edit theme' : 'New theme'));
  const nl = el('label', null, 'Name'); const ni = el('input'); ni.type = 'text'; ni.maxLength = 24; ni.value = d.name; ni.id = 'custName'; nl.htmlFor = 'custName';
  ni.oninput = () => { d.name = ni.value; err.textContent = ''; };
  ed.append(nl, ni);
  ed.appendChild(el('label', null, 'Base (dark or light)'));
  const seg = el('div', 'custseg'); seg.setAttribute('role', 'radiogroup');
  const live = () => { cfg.theme = d.id; applyLook(); };
  ['dark', 'light'].forEach(m => { const b = el('button', null, m === 'dark' ? 'Dark' : 'Light'); b.type = 'button'; b.dataset.m = m; b.onclick = () => {
    d.base = m; if (!d.touched) { Object.assign(d, CUST_DEF[m]); sync(); } seg.querySelectorAll('button').forEach(x => x.classList.toggle('on', x.dataset.m === m)); live(); }; seg.appendChild(b); });
  seg.querySelectorAll('button').forEach(x => x.classList.toggle('on', x.dataset.m === d.base)); ed.appendChild(seg);
  const grid = el('div', 'custgrid'), ins = {};
  custField.forEach(([k, label]) => {
    const row = el('div', 'custrow'), lb = el('label', null, label), col = el('input'), hex = el('input', 'custhex');
    col.type = 'color'; col.id = 'custc_' + k; lb.htmlFor = col.id; hex.type = 'text'; hex.maxLength = 7; hex.spellcheck = false; hex.setAttribute('aria-label', label + ' hex code');
    const set = v => { d[k] = v.toLowerCase(); d.touched = true; live(); };
    col.oninput = () => { hex.value = col.value; hex.classList.remove('bad'); set(col.value); };
    hex.oninput = () => { let v = hex.value.trim(); if (v && v[0] !== '#') v = '#' + v; if (hexOk(v)) { hex.classList.remove('bad'); col.value = v; set(v); } else hex.classList.add('bad'); };
    hex.onblur = () => { hex.value = d[k]; hex.classList.remove('bad'); };
    ins[k] = [col, hex]; row.append(lb, col, hex); grid.appendChild(row);
  });
  ed.appendChild(grid);
  function sync() { custField.forEach(([k]) => { ins[k][0].value = d[k]; ins[k][1].value = d[k]; }); }
  sync();
  ed.appendChild(el('p', 'custhint', 'Borders, muted text, buttons and the header are worked out from these and kept readable. The page behind this box shows your theme as you change it.'));
  const err = el('p', 'custerr'); err.setAttribute('role', 'alert'); ed.appendChild(err);
  const bar = el('div', 'custbar'), btn = (t, cls, fn) => { const b = el('button', cls, t); b.type = 'button'; b.onclick = fn; bar.appendChild(b); return b; };
  btn('Save', 'primary', () => {
    const c = custClean(Object.assign({}, d, { name:ni.value }));
    if (!ni.value.trim()) { err.textContent = 'Give your theme a name.'; ni.focus(); return; }
    if (custList.some(x => x.id !== c.id && x.name.toLowerCase() === c.name.toLowerCase())) { err.textContent = 'You already have a theme with that name.'; ni.focus(); return; }
    const i = custList.findIndex(x => x.id === c.id); if (i >= 0) custList[i] = c; else custList.push(c);
    try { localStorage.setItem(CUST_LS, JSON.stringify(custList)); } catch { err.textContent = 'Could not save on this device (storage is full or blocked).'; if (i < 0) custList.pop(); return; }
    custDraft = null; cfg.theme = c.id; custRefresh(); custClose(true);
  });
  btn('Cancel', null, () => custClose(false));
  if (old) {
    btn('Duplicate', null, () => {
      if (custList.length >= CUST_MAX) { err.textContent = 'You can keep up to ' + CUST_MAX + ' themes. Delete one first.'; return; }
      const c = custClean(Object.assign({}, old, { id:'c_' + Math.random().toString(36).slice(2, 9).padEnd(7, 'x'), name:(old.name.slice(0, 19) + ' copy') }));
      custList.push(c); try { localStorage.setItem(CUST_LS, JSON.stringify(custList)); } catch {} custRefresh(); custClose(false); custOpen(c.id);
    });
    btn('Delete', 'danger', () => {
      if (!confirm('Delete the theme "' + old.name + '"? This cannot be undone.')) return;
      custList = custList.filter(x => x.id !== old.id); try { localStorage.setItem(CUST_LS, JSON.stringify(custList)); } catch {}
      if (custBack === old.id) custBack = 'pblack'; custRefresh(); custClose(false);
    });
  }
  ed.appendChild(bar); document.body.appendChild(ed); live(); ni.focus(); ni.select();
}
document.addEventListener('keydown', e => { if (e.key === 'Escape' && custEd) { custClose(false); e.stopImmediatePropagation(); } }, true);
// Style picker: same idea as the theme picker, each style drawn as a little box in that style
const styleName = id => { const o = STYLES.find(x => x[0] === id) || Object.values(FORCED_STYLE).find(x => x[0] === id); return `<span class="thsw stsw" data-s="${id}"><span>${o ? o[1] : id}</span></span>`; };
$('stList').innerHTML = STYLES.map(o => `<button type="button" role="option" class="thopt" data-s="${o[0]}">${styleName(o[0])}</button>`).join('');
$('stBtn').onclick = e => { e.stopPropagation(); $('thList').hidden = true; $('stList').hidden = !$('stList').hidden; if (!$('stList').hidden) { const on = $('stList').querySelector('.on'); if (on) on.scrollIntoView({ block:'nearest' }); } };
let stPrev = null, stHov = 0;
const stRestore = () => { clearTimeout(stHov); if (stPrev != null && cfg.style !== stPrev) { cfg.style = stPrev; applyLook(); } stPrev = null; };
$('stList').addEventListener('mouseover', e => { const b = e.target.closest('.thopt'); if (!b || !matchMedia('(hover:hover)').matches) return; clearTimeout(stHov); stHov = setTimeout(() => { if (stPrev == null) stPrev = cfg.style; if (cfg.style !== b.dataset.s) { cfg.style = b.dataset.s; applyLook(); } }, 140); });
$('stList').addEventListener('mouseleave', stRestore);
new MutationObserver(() => { if ($('stList').hidden) stRestore(); }).observe($('stList'), { attributes:true, attributeFilter:['hidden'] });
$('stList').onclick = e => { const b = e.target.closest('.thopt'); if (!b) return; e.stopPropagation(); clearTimeout(stHov); stPrev = null; $('stList').hidden = true; $('sStyle').value = b.dataset.s; $('sStyle').dispatchEvent(new Event('change')); };
fillSel('sStyle', STYLES); fillSel('sLayout', LAYOUTS); fillSel('sSize', SIZES); fillSel('sText', TEXTS); fillSel('sCk', CKS); fillSel('sIdle', IDLES);

// fit the next-match / on-the-field cards: choose the largest font size whose content still fits the card
const FITCARDS = ['nextCard', 'curCard'];
function fitCard(card) {
  const inner = card && card.querySelector('.fitin'); if (!inner || !card.clientWidth) return;
  const cs = getComputedStyle(card);
  const aw = card.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const ah = card.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  if (aw <= 0 || ah <= 0 || !inner.clientWidth) return;
  const shape = card.dataset.les || '', kids = /^w/.test(shape) ? [...inner.children] : [];   // side by side columns (custom layouts): every piece has to fit its own column
  // the Text size option still applies: X-Large fills the card, smaller sizes leave some breathing room
  const ts = parseFloat(document.body.style.getPropertyValue('--ts')) || .9, sc = Math.min(1, ts / 1.12);
  const key = aw + 'x' + ah + '|' + ts + (window.leOn?.('match') ? 'c' : '') + '|' + document.body.dataset.theme + document.body.dataset.style + shape + '|' + inner.innerHTML;
  if (card._fk === key) return;                       // nothing changed since the last fit: skip all the measuring
  const fits = v => { card.style.setProperty('--fs', v + 'px'); return inner.scrollHeight <= ah + .5 && inner.scrollWidth <= inner.clientWidth + .5 && kids.every(c => c.scrollWidth <= c.clientWidth + 1); };
  let lo = 8, hi = 140, raw = card._fr;
  // fast path (countdowns ticking, small text changes): the last size still fits and a slightly bigger one doesn't, so keep it
  if (raw && card._fs === aw + 'x' + ah && fits(raw) && !fits(Math.min(140, raw * 1.01))) lo = raw;
  else for (let i = 0; i < 10; i++) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; }
  card._fr = lo; card._fs = aw + 'x' + ah;
  let fs = lo * sc; const small = !!window.leOn?.('match') && lo < 11;   // a small box in a custom layout: readable text that scrolls instead of tiny text
  if (window.leOn?.('match')) fs = small ? 11 : Math.max(fs, Math.min(lo, 14));
  card.toggleAttribute('data-lescr', small);
  card.style.setProperty('--fs', fs.toFixed(2) + 'px');
  card._fk = key;
}
// team rows: shrink the whole teams card a little if any number/name would run past its cell (long numbers, the star, narrow layouts)
function fitTeams() {
  const c = $('teamsCard'), cells = [...c.querySelectorAll('.team')];
  c.style.removeProperty('--tfs');
  if (!cells.length || !c.clientWidth) return;
  const ok = () => cells.every(t => { const i = t.querySelector('.tinfo'); return i.scrollWidth <= i.clientWidth + 1 && t.scrollWidth <= t.clientWidth + 1; });
  if (ok()) return;
  let lo = .4, hi = 1;
  for (let i = 0; i < 8; i++) { const m = (lo + hi) / 2; c.style.setProperty('--tfs', m); if (ok()) lo = m; else hi = m; }
  c.style.setProperty('--tfs', lo.toFixed(3));
}
let fitQueued = false;
// Keep the video box at 16:9 (no black bars, nothing on top of it). When that leaves a useful strip next to it, the teams bar moves there.
function fitStage() {
  const b = document.body, m = $('main'), lay = b.dataset.layout, tc = $('teamsCard');
  if (window.leOn?.('match')) { b.classList.toggle('fitband', leWide()); b.classList.remove('fitcol'); fitAll(); return; }   // a custom layout places the boxes itself
  let band = false, col = false;
  if (['side', 'sideleft', 'bottom', 'top'].includes(lay) && innerWidth > 820) {
    const cs = getComputedStyle(m), gap = parseFloat(cs.columnGap) || 0;
    let W = m.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const H = m.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    if (b.classList.contains('hasck')) W -= $('chk').getBoundingClientRect().width + gap;
    const ss = getComputedStyle(m.querySelector('.stream'));
    const bx = parseFloat(ss.borderLeftWidth) + parseFloat(ss.borderRightWidth), by = parseFloat(ss.borderTopWidth) + parseFloat(ss.borderBottomWidth);
    const split = parseFloat(b.style.getPropertyValue('--split')) || 28;
    let sw, sh;
    if (lay === 'side' || lay === 'sideleft') {
      sw = Math.min(W - Math.max(260, innerWidth * split / 100) - gap, (H - by) * 16 / 9 + bx);
      sh = (sw - bx) * 9 / 16 + by;
      band = H - sh - gap >= Math.max(150, H * .18);
    } else {
      sh = Math.min(H - Math.max(150, innerHeight * split / 100) - gap, (W - bx) * 9 / 16 + by);
      sw = (sh - by) * 16 / 9 + bx;
      band = W - sw - gap >= Math.max(240, W * .16);
    }
    if (!band) {   // no useful strip: give the video an exact 16:9 box across the full height (or width) and the info boxes the rest
      col = true;
      if (lay === 'side' || lay === 'sideleft') sw = Math.min(W - 260 - gap, (H - by) * 16 / 9 + bx);
      else sh = Math.min(H - 150 - gap, (W - bx) * 9 / 16 + by);
    }
    m.style.setProperty('--sw', Math.floor(sw) + 'px'); m.style.setProperty('--sh', Math.floor(sh) + 'px');
  } else { m.style.removeProperty('--sw'); m.style.removeProperty('--sh'); }   // the L-shapes size themselves in CSS; a leftover value from the layout before would win
  b.classList.toggle('fitband', band); b.classList.toggle('fitcol', col);
  const home = (band || /^lshape/.test(lay)) ? m : document.querySelector('.side');
  if (tc.parentNode !== home) home.appendChild(tc);
  fitAll();
}
new ResizeObserver(() => fitStage()).observe(document.getElementById('main'));
function fitAll() { if (fitQueued) return; fitQueued = true; requestAnimationFrame(() => { fitQueued = false; FITCARDS.forEach(id => fitCard($(id))); fitTeams(); }); }
{ const ro = new ResizeObserver(fitAll);
  FITCARDS.forEach(id => { const c = $(id); ro.observe(c); new MutationObserver(fitAll).observe(c, { childList:true, characterData:true, subtree:true, attributes:true, attributeFilter:['class', 'hidden'] }); });
  ro.observe($('teamsCard')); new MutationObserver(fitAll).observe($('teams'), { childList:true, characterData:true, subtree:true, attributes:true, attributeFilter:['hidden', 'class', 'src'] });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitAll); }

// checklist boxes: Auto uses the default width, the other options are fixed widths (vw); height always fits the column
function ckScale() {
  const b = document.body, o = CKS.find(x => x[0] === cfg.ck) || CKS[0];
  // width: Auto keeps the CSS default; the other options are fixed widths. Width never depends on how many boxes there are.
  if (o[2]) b.style.setProperty('--bs', Math.max(56, Math.min(innerWidth * o[2] / 100, innerWidth * .12)).toFixed(1) + 'px'); else b.style.removeProperty('--bs');
  const own = !!window.leOn?.('match');   // in a custom layout the box can be wide: start from full-size boxes
  // height: boxes use the free column height, within limits (never shorter than half their width, never taller than square)
  const bs = parseFloat(getComputedStyle(b).getPropertyValue('--bs')) || 90;
  const n = Math.max(1, document.querySelectorAll('#chk [data-k="item"]').length), fixN = document.querySelectorAll('#chk [data-k="iss"]').length;
  const H = innerHeight - (b.classList.contains('autohide') ? 0 : parseFloat(getComputedStyle(b).getPropertyValue('--hh')) || 46) - 16;
  const FR = .6;                                  // fix-list rows are this fraction of a checklist box
  let h = (H - 140) / (n + (Math.max(2, fixN) + 1) * FR);
  if (own) h = bs;
  h = Math.max(bs * .5, Math.min(h, bs));
  b.style.setProperty('--bh', h.toFixed(1) + 'px'); b.style.setProperty('--fh', (h * FR).toFixed(1) + 'px');
  // the estimate above can be off (fix list length, labels): if the boxes still don't fit, shrink them until they do, so none is hidden
  // both grids count: the fix list used to be squeezed to nothing (or clipped) when the checklist took the column
  requestAnimationFrame(() => {   // binary search for the biggest box height where the checklist and the fix list both fit (same result every time)
    const set = v => { b.style.setProperty('--bh', v.toFixed(1) + 'px'); b.style.setProperty('--fh', (v * FR).toFixed(1) + 'px'); };
    const fit = () => [...document.querySelectorAll('#chk .ckgrid')].every(g => !g.clientHeight || g.scrollHeight <= g.clientHeight + 2);
    let hi = own ? bs : Math.max(bs * .5, Math.min((H - 140) / (n + (Math.max(2, fixN) + 1) * FR), bs)), lo = bs * .25;
    set(hi); if (fit()) return;
    for (let i = 0; i < 8; i++) { const m = (lo + hi) / 2; set(m); if (fit()) lo = m; else hi = m; }
    set(lo);
  });
  // each checklist box shrinks its own text until the whole label fits inside it
  // (one shared size, set by the longest word, so the boxes look consistent)
  // one shared size, so search it once for all boxes together (writes first, then reads: one layout per step, not one per box)
  const labels = [...document.querySelectorAll('#chk .ckb:not(.w):not(.add)')].map(box => [box, box.querySelector('b')]).filter(x => x[1]);
  if (!labels.length || !$('chk').offsetParent) return;
  const ahs = labels.map(([box]) => box.clientHeight - 6);
  const fits = m => { labels.forEach(([, t]) => t.style.setProperty('--fz', m + 'px')); return labels.every(([, t], i) => t.scrollWidth <= t.clientWidth + .5 && t.offsetHeight <= ahs[i]); };
  let lo = 7, hi = Math.min(bs * .26, 40);
  if (fits(hi)) lo = hi; else for (let i = 0; i < 8; i++) { const m = (lo + hi) / 2; if (fits(m)) lo = m; else hi = m; }
  labels.forEach(([, t]) => t.style.setProperty('--fz', lo.toFixed(1) + 'px'));
}
window.ckScale = ckScale; addEventListener('resize', ckScale);
// Some themes also change how the screen is built, not just its colours. [skin, layout it forces]
const SKINS = { first:['firstbc','bottom'], minimal:['min','side'], amber:['hud','side'], term:['hud','side'], vapor:['hud','side'], win95:['win','side'], paper:['news','bottom'], hazard:['strip','bottom'], gameboy:['handheld','sideleft'], blueprint:['plan','lshape'], candy:['wob','sideleft'] };
function palSync() {   // Showcase and Robot Stats follow the theme; light themes use a dark version of their own colors
  const m = (getComputedStyle(document.body).color.match(/\d+/g) || [255, 255, 255]).map(Number), dark = (m[0] * .3 + m[1] * .59 + m[2] * .11) < 140, own = ['first', 'paper', 'win95', 'candy'].includes(cfg.theme);
  ['showView', 'botView'].forEach(id => { const v = $(id); if (!v) return; v.dataset.pt = own ? cfg.theme : ''; v.classList.toggle('pal', dark && !own && id === 'showView'); });   // Robot Stats follows light mode; the Showcase trophy wall stays dark
}
window.palSync = palSync;
function applyLook() {
  const ok = (list, v, d) => list.some(o => o[0] === v) ? v : d;
  if (cfg.theme === 'firstdark') { cfg.theme = 'first'; if (!cfg.mode) cfg.mode = 'dark'; }
  if (['purple', 'pblackgold', 'dark'].includes(cfg.theme)) cfg.theme = 'pblack';   // removed themes
  cfg.theme = custGet(cfg.theme) ? cfg.theme : ok(THEMES, cfg.theme, 'pblack'); cfg.style = ok(STYLES, ({ rule:'blocks', neon:'outline', soft:'classic' })[cfg.style] || cfg.style, 'classic');
  cfg.layout = ok(LAYOUTS.concat(PLAYOUTS), cfg.layout, 'side'); cfg.size = ok(SIZES, cfg.size, 'large'); cfg.text = ok(TEXTS, cfg.text, 'M'); cfg.ck = ok(CKS, cfg.ck, 'fit'); cfg.idle = ok(IDLES, cfg.idle, 'field'); $('sIdle').value = cfg.idle; if (cfg.words !== 'long') cfg.words = 'short'; $('sWords').value = cfg.words; if (cfg.barHide !== 'all' && cfg.barHide !== 'none') cfg.barHide = 'match'; $('sBar').value = cfg.barHide; if (cfg.help !== 'off') cfg.help = 'on'; $('sHelp').value = cfg.help; document.body.classList.toggle('nohelp', cfg.help === 'off');
  const b = document.body;
  const sk = SKINS[cfg.theme], port = isPort(); let lay = sk ? sk[1] : cfg.layout;
  if (port && !/^tall/.test(lay)) lay = (lay === 'top' || lay === 'sideleft') ? 'tallrev' : 'tall';
  else if (!port && /^tall/.test(lay)) lay = 'side';
  if (window.leOn?.('match')) lay = 'side';
  b.dataset.orient = port ? 'port' : 'land';
  Object.keys(TABLAY).forEach(t => { const v = layGet(t); if (t === 'pit') { const h = document.getElementById('pitHost'); if (h && h.dataset.lay !== v) { h.dataset.lay = v; requestAnimationFrame(() => dispatchEvent(new Event('resize'))); } } else b.setAttribute('data-lay-' + t, v); });
  layUI();
  b.dataset.theme = custGet(cfg.theme) ? 'custom' : cfg.theme; b.dataset.mode = themeMode(); custApply(); applyTeamColors(); $('sMode').querySelectorAll('button').forEach(x => x.classList.toggle('on', x.dataset.m === themeMode())); b.dataset.style = FORCED_STYLE[cfg.theme] ? FORCED_STYLE[cfg.theme][0] : cfg.style; b.dataset.layout = lay; b.dataset.skin = sk ? sk[0] : '';
  const sz = SIZES.find(o => o[0] === cfg.size);
  b.style.setProperty('--split', sz[2]); b.style.setProperty('--f', sz[3]);
  b.style.setProperty('--ts', TEXTS.find(o => o[0] === cfg.text)[2]);
  fitStage();
  $('sTheme').value = cfg.theme; { const t = THEMES.find(o => o[0] === cfg.theme); if (t) { $('thBtn').innerHTML = themeName(t) + '<i>&#9662;</i>'; $('thList').querySelectorAll('.thopt').forEach(b => b.classList.toggle('on', b.dataset.t === cfg.theme)); } } $('sStyle').value = cfg.style; { const fs = FORCED_STYLE[cfg.theme]; $('stBtn').innerHTML = styleName(fs ? fs[0] : cfg.style) + '<i>&#9662;</i>'; $('stBtn').disabled = !!fs; $('stPick').hidden = !!fs; $('stPick').previousElementSibling.hidden = !!fs; if (fs) $('stList').hidden = true; } $('stList').querySelectorAll('.thopt').forEach(b => b.classList.toggle('on', b.dataset.s === cfg.style)); if (layTab === 'match') layUI(); $('sSize').value = cfg.size; $('sText').value = cfg.text; $('sCk').value = cfg.ck;
  palSync(); scrUI(); ckScale(); applyFeatures(); fitAll();
  if (typeof render === 'function' && lastMatches && lastMatches.length) try { render(); } catch {}
  if (window.pitSync) pitSync();
}
for (const [id, key] of [['sTheme','theme'], ['sStyle','style'], ['sSize','size'], ['sText','text'], ['sCk','ck'], ['sWords','words'], ['sIdle','idle']])
  $(id).onchange = e => { cfg[key] = e.target.value; persist(); applyLook(); e.target.blur(); };
['sTc1', 'sTc2'].forEach(id => { $(id).oninput = e => { cfg[id === 'sTc1' ? 'tc1' : 'tc2'] = e.target.value; applyTeamColors(); }; $(id).onchange = () => { persist(); applyLook(); }; });
$('sHelp').onchange = e => { cfg.help = e.target.value; persist(); document.body.classList.toggle('nohelp', cfg.help === 'off'); e.target.blur(); };
$('sBar').onchange = e => { cfg.barHide = e.target.value; persist(); barFS(); barAuto(document.body.dataset.view || 'match'); syncHH(); showHdr(); hideHdrSoon(1500); e.target.blur(); };
$('sMode').onclick = e => { const b = e.target.closest('[data-m]'); if (!b) return; cfg.mode = b.dataset.m; persist(); applyLook(); };
$('sLayout').onchange = e => { layPut(layKey(layTab), e.target.value); e.target.blur(); };
$('sFan').onchange = e => { layPut('fan', e.target.value); e.target.blur(); };
addEventListener('resize', () => layUI());
function step(list, key, d) { const i = list.findIndex(o => o[0] === cfg[key]); cfg[key] = list[(i + d + list.length) % list.length][0]; persist(); applyLook(); }
function toggleFS() {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen().catch(() => {});
}
$('btnFS').onclick = toggleFS;
const hdr = document.getElementById('toolbar');
function syncHH() {
  const b = document.body, h = hdr.offsetHeight, hid = b.classList.contains('fs') || b.classList.contains('autohide');
  b.style.setProperty('--hh', hid ? '0px' : h + 'px');
  b.style.setProperty('--toolbar-h', hid && !b.classList.contains('showhdr') ? '0px' : h + 'px');
}
// Hide top bar (Appearance menu, saved on this computer): 'match' = Match Tracker and Showcase, 'all' = every tab, 'none' = never, not even in fullscreen.
const barMain = v => v === 'match' || v === 'show';
function barFS() { document.body.classList.toggle('fs', !!document.fullscreenElement && cfg.barHide !== 'none'); }
function barAuto(v) { document.body.classList.toggle('autohide', cfg.barHide !== 'none' && (cfg.barHide === 'all' || barMain(v)) && !isPhone()); }   // phones keep the bar: there's no mouse to bring it back
document.addEventListener('fullscreenchange', () => { barFS(); syncHH(); });
new ResizeObserver(syncHH).observe(hdr);

// Auto-hide (fullscreen and Match Tracker tab): touch the top edge or the little handle to bring the bar back.
let hdrTimer;
// (a button that was only clicked keeps focus; only keyboard focus should hold the bar open)
const hdrHeld = () => hdr.matches(':hover') || (hdr.contains(document.activeElement) && document.activeElement.matches(':focus-visible')) || !$('lookMenu').hidden || !$('acctMenu').hidden || !$('helpMenu').hidden || !$('demoMenu').hidden || ($('dlg') && $('dlg').open);
function showHdr() { clearTimeout(hdrTimer); if (!document.body.classList.contains('showhdr')) { document.body.classList.add('showhdr'); syncHH(); } }
function hideHdrSoon(ms = 150) {
  clearTimeout(hdrTimer);
  hdrTimer = setTimeout(() => { if (hdrHeld()) return hideHdrSoon(800); document.body.classList.remove('showhdr'); syncHH(); }, ms);
}
// Anywhere in the (tall) top strip counts. Moving around inside it keeps the bar up; leaving it lets it slide away.
// The top strip reveals the bar. Once the pointer moves a little way below the bar it slides away at once, and stays away until the pointer has left the strip and come back.
let hdrDismissed = false;
const zoneOn = () => getComputedStyle($('hdrZone')).display !== 'none';
$('hdrZone').addEventListener('mouseenter', () => { if (!hdrDismissed) showHdr(); });
$('hdrZone').addEventListener('mouseleave', () => { hdrDismissed = false; hideHdrSoon(); });
$('hdrHandle').addEventListener('click', () => { showHdr(); hideHdrSoon(4000); });
hdr.addEventListener('mouseenter', showHdr);
hdr.addEventListener('mouseleave', () => hideHdrSoon(250));
hdr.addEventListener('focusin', showHdr);
hdr.addEventListener('focusout', () => hideHdrSoon());
document.addEventListener('mousemove', e => {
  if (!zoneOn()) return;
  const y = e.clientY, shown = document.body.classList.contains('showhdr'), hh = hdr.offsetHeight || 46, zh = barMain(document.body.dataset.view || 'match') ? $('hdrZone').offsetHeight || 100 : 6;   // other tabs have their own controls near the top, so only the very edge brings the bar back
  if (y <= 4) { hdrDismissed = false; showHdr(); }
  else if (!shown) { if (y <= zh && !hdrDismissed && !hdrHeld()) showHdr(); }
  else if (y > hh + 24 && !hdrHeld()) { hdrDismissed = true; hideHdrSoon(60); }
  else if (y <= hh + 24) clearTimeout(hdrTimer);
});

// Appearance menu
function closeLook() { $('thList').hidden = true; $('stList').hidden = true; $('lookMenu').hidden = true; $('btnLook').setAttribute('aria-expanded', 'false'); }
$('btnLook').onclick = e => { e.stopPropagation(); const open = $('lookMenu').hidden; $('lookMenu').hidden = !open; $('btnLook').setAttribute('aria-expanded', String(open)); if (open) showHdr(); else hideHdrSoon(); };
document.addEventListener('click', e => { if (!$('lookMenu').hidden && !e.target.closest('.menuwrap')) { closeLook(); hideHdrSoon(); } });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('lookMenu').hidden) closeLook(); });

function updateGL() { $('btnGL').hidden = !cfg.greenlight; }
function openGL() { if (cfg.greenlight) window.open(cfg.greenlight, '_blank', 'noopener'); }
$('btnGL').onclick = openGL;
let scoutOpen = false, batOpen = false;   // the Scouting tab (built further down)
function syncViewTabs() {
  const pit = !!window.pitIsOpen?.(), cur = window.adminIsOpen?.() ? 'admin' : window.teamIsOpen?.() ? 'team' : window.botIsOpen?.() ? 'bot' : window.showIsOpen?.() ? 'show' : window.driveIsOpen?.() ? 'drive' : window.ckIsOpen?.() ? 'chk' : batOpen ? 'bat' : scoutOpen ? 'scout' : pit ? 'pit' : 'match';
  document.querySelectorAll('#viewTabs [data-view]').forEach(t => { const on = t.dataset.view === cur; t.classList.toggle('active', on); t.setAttribute('aria-selected', String(on)); if (on && t.offsetWidth) { const p = t.parentElement; p.scrollLeft = t.offsetLeft - (p.clientWidth - t.offsetWidth) / 2; } });   // phones: keep the open tab visible in the scrolling row
  document.querySelectorAll('.ctx-pit').forEach(e => { e.hidden = cur !== 'pit'; });
  document.querySelectorAll('.ctx-match').forEach(e => { e.hidden = cur !== 'match'; });
  document.querySelectorAll('.ctx-bat').forEach(e => { e.hidden = cur !== 'bat'; });
  document.querySelectorAll('.ctx-scout').forEach(e => { e.hidden = cur !== 'scout'; });
  barAuto(cur);
  if (document.body.dataset.view !== cur) document.body.dataset.view = cur;   // lets the covered match screen stop drawing (see CSS)
  layTab = cur; layUI(); closeLook(); syncHH();
}
// Features: whole parts of the app a team can switch off (Settings > Features). Saved with the team's shared settings.
const FEATURES = [
  ['pit', 'Pit Map', 'Map of the pits with every team, from Nexus or a layout you draw.'],
  ['scout', 'Data', 'Team stats, picks and alliance summaries.'],
  ['bat', 'Batteries', 'Battery log, charge tracking and the battery line on the Match Tracker.'],
  ['chk', 'Checklists', 'Checklists tab (checklist, fix list, reminders) and the checklist column on the Match Tracker.'],
  ['drive', 'Schedule', 'Who drives each match, pit crew, scouting, and the drive team lines on the Match Tracker.'],
  ['bot', 'Robot Stats', 'Your robot\'s spec sheet for scouts, judges and visitors. Fill it in once and it\'s shared with your team.'],
  ['show', 'Showcase', 'Full-screen slideshow about your team for visitors and judges.'],
  ['prac', 'Practice view', 'On practice day the Match Tracker shows your practice matches, inspection status and things to test. It goes back to normal when qualification matches start.'],
  ['alerts', 'Queue alerts', 'Flashing edge lights and "head to queue" warnings.'],
  ['cheer', 'Celebrations', 'A burst of confetti on the Match Tracker when your team wins a match.'],
  ['bump', 'Bumper swap notice', 'Shows "Swap bumpers to RED/BLUE" on the Match Tracker when your alliance color changes from your last match.'],
  ['attract', 'Showcase between matches', 'When your next match is more than 40 minutes away (or none is posted) and nobody has touched the screen for 3 minutes, the Match Tracker switches to the Showcase for visitors, then comes back 30 minutes before your match. Off unless you turn it on.'],
  ['sound', 'Queue chime', 'Plays a short chime when it is time to head to queue. Off unless you turn it on. Click the page once so the browser allows sound.']
];
const OFF_BY_DEFAULT = ['sound', 'attract'];
const feat = k => !window.featBlocked?.(k) && (OFF_BY_DEFAULT.includes(k) ? !!(cfg.features && cfg.features[k] === true) : !(cfg.features && cfg.features[k] === false)) && true;   // the robot sheet is 5842's own robot
function applyFeatures() {
  document.querySelectorAll('#viewTabs [data-view]').forEach(t => { const k = t.dataset.view; if (k !== 'match') t.hidden = !feat(k) || (k === 'team' && !window.teamTabOn?.()) || (k === 'admin' && !window.admTabOn?.()); });
  const b = document.body;
  FEATURES.forEach(([k]) => b.classList.toggle('no-' + k, !feat(k)));
  const cur = window.adminIsOpen?.() ? 'admin' : window.teamIsOpen?.() ? 'team' : window.botIsOpen?.() ? 'bot' : window.showIsOpen?.() ? 'show' : window.driveIsOpen?.() ? 'drive' : window.ckIsOpen?.() ? 'chk' : (typeof batOpen !== 'undefined' && batOpen) ? 'bat' : (typeof scoutOpen !== 'undefined' && scoutOpen) ? 'scout' : window.pitIsOpen?.() ? 'pit' : 'match';
  if (cur !== 'match' && !feat(cur) && typeof VIEWS !== 'undefined') VIEWS.match();
  window.ckRedraw?.();
  const L = $('featList');
  if (L && !L.dataset.built) { L.dataset.built = '1';
    L.innerHTML = FEATURES.map(([k, n, d]) => `<label class="feat"><div><b>${n}</b><span>${d}</span></div><span class="sw"><input type="checkbox" data-f="${k}"><i></i></span></label>`).join('');
    L.addEventListener('change', e => { const k = e.target.dataset.f; if (!k) return; cfg.features = Object.assign({}, cfg.features, { [k]:e.target.checked }); persist(); applyLook(); });
  }
  if (L) L.querySelectorAll('input[data-f]').forEach(i => { const off = !!window.featBlocked?.(i.dataset.f), r = i.closest('.feat'); i.checked = feat(i.dataset.f); i.disabled = off; r.classList.toggle('dis', off); r.querySelector('div span').textContent = off ? 'Turned off for the whole team by an admin.' : FEATURES.find(f => f[0] === i.dataset.f)[2]; });
}
// To add a tab: put a <button data-view="name"> in #viewTabs and register what it does here.
const VIEWS = {
  match: () => { window.scoutSet?.(false); window.pitClose?.(); window.batSet?.(false); window.ckSet?.(false); window.driveSet?.(false); window.showSet?.(false); },
  pit:   () => { window.scoutSet?.(false); window.batSet?.(false); window.ckSet?.(false); window.driveSet?.(false); window.showSet?.(false); window.pitOpen?.(); },
  scout: () => { window.pitClose?.(); window.batSet?.(false); window.ckSet?.(false); window.driveSet?.(false); window.showSet?.(false); window.scoutSet?.(true); },
  bat:   () => { window.scoutSet?.(false); window.pitClose?.(); window.ckSet?.(false); window.driveSet?.(false); window.showSet?.(false); window.batSet?.(true); },
  chk:   () => { window.scoutSet?.(false); window.pitClose?.(); window.batSet?.(false); window.driveSet?.(false); window.showSet?.(false); window.ckSet?.(true); },
  drive: () => { window.scoutSet?.(false); window.pitClose?.(); window.batSet?.(false); window.ckSet?.(false); window.showSet?.(false); window.driveSet?.(true); },
  show:  () => { window.scoutSet?.(false); window.pitClose?.(); window.batSet?.(false); window.ckSet?.(false); window.driveSet?.(false); window.showSet?.(true); }
};
VIEWS.team = () => { window.adminSet?.(false); window.scoutSet?.(false); window.pitClose?.(); window.batSet?.(false); window.ckSet?.(false); window.driveSet?.(false); window.showSet?.(false); window.botSet?.(false); window.teamSet?.(true); };
VIEWS.bot = () => { window.adminSet?.(false); window.teamSet?.(false); window.scoutSet?.(false); window.pitClose?.(); window.batSet?.(false); window.ckSet?.(false); window.driveSet?.(false); window.showSet?.(false); window.botSet?.(true); };
VIEWS.admin = () => { window.scoutSet?.(false); window.pitClose?.(); window.batSet?.(false); window.ckSet?.(false); window.driveSet?.(false); window.showSet?.(false); window.botSet?.(false); window.teamSet?.(false); window.adminSet?.(true); };
Object.keys(VIEWS).forEach(k => { if (k !== 'bot' && k !== 'team' && k !== 'admin') { const f = VIEWS[k]; VIEWS[k] = () => { window.adminSet?.(false); window.teamSet?.(false); window.botSet?.(false); f(); }; } });
Object.keys(VIEWS).forEach(k => { if (k !== 'match') { const f = VIEWS[k]; VIEWS[k] = () => { if (feat(k)) f(); }; } });   // switched-off features can't be opened by shortcut either
$('viewTabs').addEventListener('click', e => { const t = e.target.closest('[data-view]'); if (t && VIEWS[t.dataset.view]) VIEWS[t.dataset.view](); });
['status', 'pitStatus', 'title'].forEach(id => { const el = $(id); new MutationObserver(() => { el.title = el.textContent; }).observe(el, { childList:true, characterData:true, subtree:true }); });

// Connection status: shown as a dot on the Refresh button (hover for the text), in Settings, and as a toast on errors.
let toastTimer;
function showToast(t, good) { const el = $('toast'); el.textContent = t; el.classList.toggle('good', !!good); el.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, 9000); }
$('toast').onclick = () => { $('toast').hidden = true; };
// If a script error ever stops buttons from working, show it on screen so it can be reported.
window.addEventListener('error', e => { if (e && e.message && !/ResizeObserver/.test(e.message)) showToast('Script error: ' + e.message + (e.lineno ? ' (line ' + e.lineno + ')' : '')); });
let lastStatusTxt = '';
function syncStatus() {
  const t = $('status').textContent, s = /^Error/i.test(t) ? 'err' : /^(Updating|Loading)/i.test(t) ? 'busy' : /^(Updated|DEMO)/i.test(t) ? 'ok' : '';
  $('btnRefresh').dataset.s = s;
  $('btnRefresh').title = 'Refresh' + (t ? ' - ' + t : '');
  if (s === 'err' && t !== lastStatusTxt) showToast(t);
  if (s !== 'err' && !$('toast').classList.contains('good')) $('toast').hidden = true;   // clear old error toasts, but keep the "connected" confirmation
  lastStatusTxt = t;
}
new MutationObserver(syncStatus).observe($('status'), { childList:true, characterData:true, subtree:true });
syncStatus();

document.addEventListener('keydown', e => {
  if ($('dlg').open || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === 'f') toggleFS();
  else if (k === 'g') openGL();
  else if (k === 'm') { if (!feat('pit')) return; if (scoutOpen || batOpen || window.teamIsOpen?.() || window.showIsOpen?.() || window.driveIsOpen?.() || window.botIsOpen?.()) VIEWS.pit(); else togglePit(); }
  else if (k === 'c') { if (scoutOpen) VIEWS.match(); else VIEWS.scout(); }
  else if (k === 'w') { if (window.showIsOpen?.()) VIEWS.match(); else VIEWS.show(); }
  else if (k === 'd') { if (window.driveIsOpen?.()) VIEWS.match(); else VIEWS.drive(); }
  else if (k === 'r') { if (window.botIsOpen?.()) VIEWS.match(); else VIEWS.bot(); }
  else if (k === 't') step(THEMES, 'theme', 1);
  else if (k === 's') step(STYLES, 'style', 1);
  else if (k === 'l') layStep(window.fanIsOpen?.() ? 'fan' : layTab);
  else if (k === 'n') demoSkip(1);
  else if (k === 'p') demoSkip(-1);
  else if (k === 'q') toggleStatus();
  else if (k === 'e') { if (window.pitIsOpen?.()) window.pitToggleMode?.(); }
  else if (k === '[') { const i = SIZES.findIndex(o => o[0] === cfg.size); if (i > 0) { cfg.size = SIZES[i-1][0]; persist(); applyLook(); } }
  else if (k === ']') { const i = SIZES.findIndex(o => o[0] === cfg.size); if (i < SIZES.length-1) { cfg.size = SIZES[i+1][0]; persist(); applyLook(); } }
  else if (k === '-') { const i = TEXTS.findIndex(o => o[0] === cfg.text); if (i > 0) { cfg.text = TEXTS[i-1][0]; persist(); applyLook(); } }
  else if (k === '=' || k === '+') { const i = TEXTS.findIndex(o => o[0] === cfg.text); if (i < TEXTS.length-1) { cfg.text = TEXTS[i+1][0]; persist(); applyLook(); } }
  else if (k === 'k') { cfg.mode = themeMode() === 'dark' ? 'light' : 'dark'; persist(); applyLook(); }
  else if (k === '?' || k === 'h') showKeys();
  else if (k === 'v') window.fanToggle?.();
  else if (k === 'u') { if (!window.teamTabOn?.()) return; if (window.teamIsOpen?.()) VIEWS.match(); else VIEWS.team(); }
});
// Tiny QR code maker (byte mode, error level M, versions 1-9). Returns a square array of booleans.
function qrMatrix(text) {
  const data = Array.from(new TextEncoder().encode(text));
  const CAP = [0, 14, 26, 42, 62, 84, 106, 122, 152, 180];
  const EC = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22];            // EC codewords per block
  const BL = [0, [[1, 16]], [[1, 28]], [[1, 44]], [[2, 32]], [[2, 43]], [[4, 27]], [[4, 31]], [[2, 38], [2, 39]], [[3, 36], [2, 37]]];
  const AL = [0, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46]];
  let v = 1; while (v <= 9 && CAP[v] < data.length) v++; if (v > 9) return null;
  // bit stream
  const bits = [], put = (val, n) => { for (let i = n - 1; i >= 0; i--) bits.push((val >> i) & 1); };
  put(4, 4); put(data.length, 8); data.forEach(b => put(b, 8));
  const nData = BL[v].reduce((a, [c, n]) => a + c * n, 0);
  for (let i = 0; i < 4 && bits.length < nData * 8; i++) bits.push(0);
  while (bits.length % 8) bits.push(0);
  const cw = []; for (let i = 0; i < bits.length; i += 8) cw.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let p = 0; cw.length < nData; p++) cw.push(p % 2 ? 0x11 : 0xEC);
  // Reed-Solomon
  const EXP = new Array(512), LOG = new Array(256); for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11D; } for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  const mul = (a, b) => a && b ? EXP[LOG[a] + LOG[b]] : 0;
  const ne = EC[v]; let gen = [1]; for (let i = 0; i < ne; i++) { const g = new Array(gen.length + 1).fill(0); gen.forEach((c, j) => { g[j] ^= c; g[j + 1] ^= mul(c, EXP[i]); }); gen = g; }
  const rs = d => { const r = d.concat(new Array(ne).fill(0)); for (let i = 0; i < d.length; i++) { const f = r[i]; if (f) gen.forEach((g, j) => { r[i + j] ^= mul(g, f); }); } return r.slice(d.length); };
  const blocks = []; let k = 0; BL[v].forEach(([c, n]) => { for (let i = 0; i < c; i++) { const d = cw.slice(k, k + n); k += n; blocks.push({ d, e:rs(d) }); } });
  const out = []; const mx = Math.max(...blocks.map(b => b.d.length));
  for (let i = 0; i < mx; i++) blocks.forEach(b => { if (i < b.d.length) out.push(b.d[i]); });
  for (let i = 0; i < ne; i++) blocks.forEach(b => out.push(b.e[i]));
  // matrix
  const N = 17 + 4 * v, M = Array.from({ length:N }, () => new Array(N).fill(null)), F = Array.from({ length:N }, () => new Array(N).fill(false));
  const set = (r, c, val) => { M[r][c] = !!val; F[r][c] = true; };
  const finder = (r0, c0) => { for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) { const rr = r0 + r, cc = c0 + c; if (rr < 0 || cc < 0 || rr >= N || cc >= N) continue;
    set(rr, cc, r >= 0 && r <= 6 && c >= 0 && c <= 6 && (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4))); } };
  finder(0, 0); finder(0, N - 7); finder(N - 7, 0);
  for (let i = 8; i < N - 8; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  const al = AL[v]; al.forEach(r => al.forEach(c => { if ((r < 9 && c < 9) || (r < 9 && c > N - 10) || (r > N - 10 && c < 9)) return; for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) set(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1); }));
  set(N - 8, 8, true);   // dark module
  for (let i = 0; i < 9; i++) { if (!F[8][i]) F[8][i] = true; if (!F[i][8]) F[i][8] = true; } for (let i = 0; i < 8; i++) { F[8][N - 1 - i] = true; F[N - 1 - i][8] = true; }
  if (v >= 7) { let vb = v << 12; for (let i = 17; i >= 12; i--) if (vb >> i & 1) vb ^= 0x1F25 << (i - 12); const vi = (v << 12) | vb;
    for (let i = 0; i < 18; i++) { const b = vi >> i & 1, a = Math.floor(i / 3), c = N - 11 + i % 3; set(a, c, b); set(c, a, b); } }
  // data placement
  const dbits = []; out.forEach(b => { for (let i = 7; i >= 0; i--) dbits.push(b >> i & 1); });
  let bi = 0, up = true;
  for (let c = N - 1; c > 0; c -= 2) { if (c === 6) c--; for (let i = 0; i < N; i++) { const r = up ? N - 1 - i : i; for (let j = 0; j < 2; j++) { const cc = c - j; if (F[r][cc]) continue; M[r][cc] = !!dbits[bi++]; } } up = !up; }
  const MASKS = [(r, c) => (r + c) % 2 === 0, (r) => r % 2 === 0, (r, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0, (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
    (r, c) => r * c % 2 + r * c % 3 === 0, (r, c) => (r * c % 2 + r * c % 3) % 2 === 0, (r, c) => ((r + c) % 2 + r * c % 3) % 2 === 0];
  const fmt = (m, mask) => { let f = (0 << 3 | mask) << 10, d = f; for (let i = 14; i >= 10; i--) if (d >> i & 1) d ^= 0x537 << (i - 10); const bitsF = (f | d) ^ 0x5412;
    for (let i = 0; i < 15; i++) { const b = !!(bitsF >> i & 1);
      if (i < 6) m[i][8] = b; else if (i < 8) m[i + 1][8] = b; else m[N - 15 + i][8] = b;
      if (i < 8) m[8][N - 1 - i] = b; else if (i < 9) m[8][15 - i - 1 + 1] = b; else m[8][15 - i - 1] = b; } };
  const penalty = m => { let p = 0;
    for (let pass = 0; pass < 2; pass++) for (let r = 0; r < N; r++) { let run = 1; for (let c = 1; c < N; c++) { const a = pass ? m[c][r] : m[r][c], b = pass ? m[c - 1][r] : m[r][c - 1]; if (a === b) { run++; if (run === 5) p += 3; else if (run > 5) p++; } else run = 1; } }
    for (let r = 0; r < N - 1; r++) for (let c = 0; c < N - 1; c++) if (m[r][c] === m[r + 1][c] && m[r][c] === m[r][c + 1] && m[r][c] === m[r + 1][c + 1]) p += 3;
    let dark = 0; m.forEach(row => row.forEach(x => { if (x) dark++; })); p += Math.floor(Math.abs(dark * 20 - N * N * 10) / (N * N)) * 10;
    return p; };
  let best = null, bp = Infinity;
  for (let mask = 0; mask < 8; mask++) { const m = M.map((row, r) => row.map((x, c) => F[r][c] ? x : x !== MASKS[mask](r, c))); fmt(m, mask); const p = penalty(m); if (p < bp) { bp = p; best = m; } }
  return best;
}
const qrSVG = text => { const m = qrMatrix(text); if (!m) return ''; const n = m.length, q = 4; let d = '';
  m.forEach((row, r) => row.forEach((x, c) => { if (x) d += `M${c + q} ${r + q}h1v1h-1z`; }));
  return `<svg class="qr" viewBox="0 0 ${n + 2 * q} ${n + 2 * q}" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/></svg>`; };
// clock in the top bar (pits rarely have one in view)
{ const tickClock = () => { const el = $('hClock'); if (el) el.textContent = HM.format(new Date(NOWMS())); }; tickClock(); setInterval(tickClock, 5000); }
// keyboard shortcuts card (press ? or H)
function showKeys() {
  const K = [['Q', 'Mark us as queued (or back at the pit)'], ['N / P', 'Next / previous match (demo mode)'], ['F', 'Fullscreen'], ['G', 'Open Green Light'],
    ['M', 'Pit Map', 'pit'], ['C', 'Data', 'scout'], ['D', 'Schedule', 'drive'], ['R', 'Robot Stats', 'bot'], ['W', 'Showcase', 'show'], ['V', 'Family view (TVs and phones)'], ['U', 'Team Hub (who is online, members, history)', 'team'],
    ['T', 'Next theme'], ['K', 'Dark / light mode'], ['S', 'Next style'], ['L', 'Next layout'], ['[ ]', 'Smaller / bigger stream'], ['- +', 'Smaller / bigger text'], ['? or H', 'This list']]
    .filter(x => !x[2] || (feat(x[2]) && (x[2] !== 'team' || window.teamTabOn?.())));
  $('keysList').innerHTML = K.map(([k, t]) => `<kbd>${k}</kbd><span>${t}</span>`).join('');
  $('keysDlg').showModal();
}

// Keybinds tab in Settings: one table describing every key the app handles (keep in step with the keydown handlers)
const KEYMAP = {
  f:{ d:'Fullscreen on or off.' },
  g:{ d:'Open Green Light in a new tab (only if a Green Light link is set in Settings).' },
  m:{ d:'Open or close the Pit Map. From another tab it goes back to the pit view.', ft:'pit' },
  c:{ d:'Open or close Data.', ft:'scout' },
  w:{ d:'Open or close the Showcase.', ft:'show' },
  d:{ d:'Open or close Schedule.', ft:'drive' },
  r:{ d:'Open or close Robot Stats.', ft:'bot' },
  u:{ d:'Open or close the Team Hub. Hosted site, signed in as a team member only.', ft:'team' },
  v:{ d:'Show or hide Family view (for TVs and phones).' },
  t:{ d:'Next theme.' }, s:{ d:'Next style.' }, l:{ d:'Next layout for the tab you are on (Match Tracker, Data, Pit Map, Schedule, Checklists, Batteries, Robot Stats), or for Family view while it is open. Not on phones.' }, k:{ d:'Switch between dark and light mode.' },
  n:{ d:'Next demo match. Demo mode only, and only on the pit screen (a screen following the pit cannot move it).' },
  p:{ d:'Previous demo match. Demo mode only, and only on the pit screen.' },
  e:{ d:'Pit Map only: switch between Scouting and Part requests.', ft:'pit' },
  q:{ d:'Mark us as queued, or back at the pit. Does nothing during a match.' },
  '[':{ d:'Smaller stream.' }, ']':{ d:'Bigger stream.' },
  '-':{ d:'Smaller text.' }, '=':{ d:'Bigger text (the + key).' },
  h:{ d:'Show the shortcut list.' },
  z:{ d:'With Ctrl: undo the last change on the Schedule board (Pit, Scouting, People). Add Shift to redo.', v:1 }, y:{ d:'With Ctrl: redo on the Schedule board.', v:1 },
  '/':{ d:'Show the shortcut list when pressed with Shift (the ? key).' },
  Escape:{ d:'Close the open menu or editor: theme lists, custom theme editor, Appearance menu, Schedule pick, scouting brush on the staffing board, Pit Map, Data team panel, Family view.', v:1 },
  ArrowLeft:{ d:'Previous slide. Showcase only.', v:1 }, ArrowRight:{ d:'Next slide. Showcase only.', v:1 },
  ' ':{ d:'Pause or play the slideshow (Showcase). In Data, also opens the focused row.', v:1 },
  Enter:{ d:'Confirm in forms: add checklist items, jump to the next battery field and save, Pit Map find, sign-in, invite links, and open the focused Data row.', v:1 }
};
const KB_ROWS = [
  [['Escape','Esc',1],...[1,2,3,4,5,6,7,8,9,10,11,12].map(i => ['F'+i,'F'+i,1]),[null,'',2]],
  [['`','`',1],...'1234567890'.split('').map(c => [c,c,1]),['-','-',1],['=','=',1],['Backspace','Bksp',2]],
  [['Tab','Tab',1.5],...'qwertyuiop'.split('').map(c => [c,c.toUpperCase(),1]),['[','[',1],[']',']',1],['\\','\\',1.5]],
  [['Caps','Caps',1.75],...'asdfghjkl'.split('').map(c => [c,c.toUpperCase(),1]),[';',';',1],["'","'",1],['Enter','Enter',2.25]],
  [['Shift','Shift',2.25],...'zxcvbnm'.split('').map(c => [c,c.toUpperCase(),1]),[',',',',1],['.','.',1],['/','/',1],['Shift','Shift',2.75]],
  [['Ctrl','Ctrl',1.25],['Alt','Alt',1.25],[' ','Space',6],['Alt','Alt',1.25],['Ctrl','Ctrl',1.25],['ArrowLeft','\u2190',1],['ArrowRight','\u2192',1],[null,'',1.75]]
];
function kbBuild() {
  const w = $('kbWrap'); if (!w || w.dataset.on) return; w.dataset.on = '1';
  const info = $('kbInfo');
  const say = (k, lbl) => {
    const m = KEYMAP[k]; let t;
    if (!m) t = lbl + ': Not used.'; else { t = lbl + ': ' + m.d; if (m.ft && !feat(m.ft)) t += ' (Currently turned off in Features.)'; }
    info.textContent = t; info.classList.toggle('on', !!m); return t;
  };
  w.innerHTML = KB_ROWS.map(r => '<div class="kbrow">' + r.map(([k, l, u]) => {
    if (k === null) return `<span class="kbgap" style="flex:${u} 1 0"></span>`;
    const m = KEYMAP[k], cls = m ? (m.v ? 'v' : 'g') : 'x';
    return `<button type="button" class="kbk ${cls}" data-k="${k === ' ' ? 'space' : k}" style="flex:${u} 1 0">${l}</button>`;
  }).join('') + '</div>').join('');
  w.querySelectorAll('.kbk').forEach(b => {
    const k = b.dataset.k === 'space' ? ' ' : b.dataset.k, lbl = b.textContent;
    const go = () => say(k, lbl);
    b.title = go(); b.addEventListener('mouseenter', go); b.addEventListener('focus', go); b.addEventListener('click', go);
  });
  info.textContent = 'Point at a key.'; info.classList.remove('on');
  $('kbNotes').innerHTML = 'Shortcuts are ignored while you type in a box, while Settings or another dialog is open, and while Ctrl, Alt or Cmd is held, so there are no Ctrl combos. Shift only matters for ? (Shift + /). Demo keys (N, P) do nothing in live mode. Keys for Features that are switched off do nothing.';
}

async function tba(path) {
  const r = await fetch('https://www.thebluealliance.com/api/v3' + path, { headers: { 'X-TBA-Auth-Key': cfg.key } });
  if (!r.ok) throw new Error(`TBA ${r.status} on ${path}` + (r.status === 401 ? ' (bad API key)' : r.status === 404 ? ' (check event key)' : ''));
  return r.json();
}

let ranks = {};
const RKK = 'frcTracker.rankmove.v1';
function rankLine() {
  const t = String(curTeam()), r = ranks[t], n = Object.keys(ranks).length; if (!r) return '';
  let mv = null; try { const o = JSON.parse(localStorage.getItem(RKK) || '{}'); if (o.t === t && o.ev === (cfg.demo ? cfg.demoEvent : cfg.event)) { if (o.cur !== r.rank) { o.prev = o.cur; o.cur = r.rank; localStorage.setItem(RKK, JSON.stringify(o)); } mv = o.prev != null ? o.prev - r.rank : null; } else localStorage.setItem(RKK, JSON.stringify({ t, ev:(cfg.demo ? cfg.demoEvent : cfg.event), cur:r.rank })); } catch {}
  const arrow = mv > 0 ? ` <b class="up">&#9650;${mv}</b>` : mv < 0 ? ` <b class="dn">&#9660;${-mv}</b>` : '';
  return `Rank ${r.rank}${n >= r.rank ? ' of ' + n : ''}${arrow}${r.rec ? ' &middot; ' + esc(r.rec) : ''}`;
}
function setRanks(d) {
  const out = {};
  ((d && d.rankings) || []).forEach(r => {
    const rec = r.record ? `${r.record.wins}-${r.record.losses}-${r.record.ties}` : '';
    out[String(r.team_key).replace('frc', '')] = { rank:r.rank, rec };
  });
  ranks = out;
}
async function loadRanks(ev) {
  try { setRanks(await tba(`/event/${ev}/rankings`)); } catch {}
}

let teamCache = {}; try { teamCache = JSON.parse(localStorage.getItem(TKEY) || '{}'); } catch {}
const pend = new Set(), failed = {};
const saveTeams = () => { try { localStorage.setItem(TKEY, JSON.stringify(teamCache)); } catch {} };
const seasonYear = () => { const y = parseInt(cfg.demo ? cfg.demoEvent : cfg.event); return y > 1990 ? y : new Date().getFullYear(); };
async function loadEventTeams(ev) {
  try {
    const list = await tba(`/event/${ev}/teams/simple`);
    list.forEach(t => { const n = String(t.team_number); teamCache[n] = Object.assign(teamCache[n] || {}, { nick:t.nickname }); });
    saveTeams(); paintTeams();
  } catch {}
}
async function ensureTeam(n) {
  const c = teamCache[n] = teamCache[n] || {};
  if ((c.nick && c.av !== undefined) || pend.has(n) || (failed[n] && Date.now() - failed[n] < 60000)) return;
  pend.add(n);
  try {
    if (!c.nick) c.nick = (await tba(`/team/frc${n}/simple`)).nickname || '';
    if (c.av === undefined) {
      let av = '';
      const y = seasonYear();
      for (const yr of [y, y - 1, y - 2]) {
        try {
          const m = await tba(`/team/frc${n}/media/${yr}`);
          const a = m.find(x => x.type === 'avatar' && x.details && x.details.base64Image);
          if (a) { av = 'data:image/png;base64,' + a.details.base64Image; break; }
        } catch {}
      }
      c.av = av;
    }
    saveTeams();
  } catch { failed[n] = Date.now(); }
  pend.delete(n); paintTeams();
}
function paintTeams() {
  document.querySelectorAll('.team[data-t]').forEach(el => {
    const t = el.dataset.t, c = teamCache[t] || {};
    const nm = el.querySelector('.nm'), img = el.querySelector('.logo'), rk = el.querySelector('.rk');
    if (nm && nm.textContent !== (c.nick || '')) nm.textContent = c.nick || '';
    if (nm) nm.style.setProperty('--nl', Math.max(.62, Math.min(1, 18 / Math.max(1, (c.nick || '').length))).toFixed(2));   // long names get smaller instead of cut off
    if (c.av) { if (img.getAttribute('src') !== c.av) img.src = c.av; img.hidden = false; } else img.hidden = true;
    if (rk) {
      const fb = document.body.dataset.skin === 'firstbc', r = ranks[t], txt = r ? (fb ? '' : '#') + r.rank : (fb ? '' : '--');
      if (rk.textContent !== txt) rk.textContent = txt;
      rk.classList.toggle('none', !r);
      rk.title = r ? `Rank ${r.rank}` + (r.rec ? ` (${r.rec})` : '') : 'Ranking not available yet';
    }
  });
}

function embedUrl(u) {
  if (!u) return null;
  try {
    const url = new URL(u.trim());
    const h = url.hostname.replace('www.', '');
    if (h === 'youtu.be') return `https://www.youtube.com/embed/${encodeURIComponent(url.pathname.slice(1))}?autoplay=1&mute=1&controls=0&modestbranding=1&iv_load_policy=3&rel=0&disablekb=1&fs=0&playsinline=1&enablejsapi=1&cc_load_policy=0`;
    if (h.endsWith('youtube.com')) {
      const id = url.searchParams.get('v') || (url.pathname.match(/\/(?:live|embed)\/([^/?]+)/) || [])[1];
      if (id) return `https://www.youtube.com/embed/${encodeURIComponent(id)}?autoplay=1&mute=1&controls=0&modestbranding=1&iv_load_policy=3&rel=0&disablekb=1&fs=0&playsinline=1&enablejsapi=1&cc_load_policy=0`;
    }
    if (h.endsWith('twitch.tv')) {
      const ch = url.pathname.split('/').filter(Boolean)[0];
      return `https://player.twitch.tv/?channel=${encodeURIComponent(ch || '')}&parent=${encodeURIComponent(location.hostname || 'localhost')}&muted=true&autoplay=true`;
    }
    return /^https?:$/.test(url.protocol) ? url.href : null;
  } catch { return null; }
}
// Captions off by default: YouTube can still turn them on from the viewer's own account settings, so switch the module off once it plays
const noCC = p => { try { p.unloadModule('captions'); p.unloadModule('cc'); } catch {} };
let ccSince = Date.now(), ccLast = 0;
function noCCFrames() {
  // captions can pop back on while the player starts up, so keep at it for the first minute, then only check now and then
  const now = Date.now(); if (document.hidden || (now - ccSince > 60000 && now - ccLast < 30000)) return; ccLast = now;
  document.querySelectorAll('iframe.yt, iframe[src*="youtube.com/embed"]').forEach(f => { try { ['captions', 'cc'].forEach(m => f.contentWindow.postMessage(JSON.stringify({ event:'command', func:'unloadModule', args:[m] }), '*')); } catch {} });
}
setInterval(noCCFrames, 4000);
// Sound button for YouTube streams (the player's own controls are switched off)
{ const sb = $('sbtn'); let muted = true, quiet = false, cover = false;   // sits in the top bar beside the replay controls; shown whenever a YouTube video is on
  const SPK = () => '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5L6 9H3v6h3l5 4z"/>' + (muted ? '<path d="M22 9l-6 6M16 9l6 6"/>' : '<path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>') + '</svg>';
  const send = fn => { const f = $('stream').querySelector('iframe.yt'); if (f && f.contentWindow) f.contentWindow.postMessage(JSON.stringify({ event:'command', func:fn, args:[] }), '*'); };
  const paintSb = () => { const has = !quiet && !cover && !!$('stream').querySelector('iframe.yt'); sb.hidden = !has; sb.innerHTML = SPK(); sb.title = muted ? 'Sound is off. Click to unmute the video.' : 'Sound is on. Click to mute the video.'; sb.setAttribute('aria-label', muted ? 'Unmute video' : 'Mute video'); sb.setAttribute('aria-pressed', String(!muted)); };
  sb.onclick = () => { muted = !muted; send(muted ? 'mute' : 'unMute'); paintSb(); };
  window.sbPaint = paintSb;
  // the video box is hidden: YouTube keeps running without sound (nothing reloads); other players can't be muted from here, so they are switched off until the box is back
  const hush = () => { send(quiet || cover || muted ? 'mute' : 'unMute'); const f = $('stream').querySelector('iframe:not([src*="youtube"])'); if (!f) return; if (quiet && !f.dataset.src) { f.dataset.src = f.src; f.src = 'about:blank'; } else if (!quiet && f.dataset.src) { f.src = f.dataset.src; delete f.dataset.src; } };
  window.sbQuiet = v => { if (quiet === !!v) return; quiet = !!v; hush(); paintSb(); };
  window.sbCover = v => { if (cover === !!v) return; cover = !!v; hush(); paintSb(); };   // a list is in front of the video: it keeps running without sound, so it is back at once
  new MutationObserver(R => { if (R.every(r => [...r.addedNodes, ...r.removedNodes].every(n => n.id === 'streamAway'))) return; muted = true; if (quiet || cover) hush(); paintSb(); if (cover && window.boxTick) window.boxTick(); }).observe($('stream'), { childList:true });
  paintSb(); }
const isPhone = () => matchMedia('(max-width:820px) and (pointer:coarse)').matches;
function watchLink() {   // phones: the YouTube or Twitch app for whatever is playing (the event stream, or the demo's match video)
  const u = (cfg.demo && demo.ytUrl) || cfg.stream;
  try {
    const url = new URL(String(u || '').trim()), h = url.hostname.replace(/^(www|m)\./, '');
    if (h === 'youtu.be' || h.endsWith('youtube.com')) return { href:url.href, app:'YouTube' };
    if (h.endsWith('twitch.tv')) return { href:url.href, app:'Twitch' };
  } catch {}
  return null;
}
function paintWatch() {
  const w = isPhone() ? watchLink() : null, k = w ? w.href + w.app : '';
  if (k === paintWatch.k && document.querySelectorAll('.ph-watch').length === paintWatch.n) return;   // nothing changed: leave the buttons alone
  paintWatch.k = k; paintWatch.n = document.querySelectorAll('.ph-watch').length;
  document.querySelectorAll('.ph-watch').forEach(a => { a.hidden = !w; if (w) { a.href = w.href; a.classList.toggle('tw', w.app === 'Twitch'); a.querySelector('b').textContent = 'Watch in the ' + w.app + ' app'; } });
}
setInterval(() => { if (!document.hidden) paintWatch(); }, 3000);
function renderStream() {
  ytp = null; demo.vidKey = null; ccSince = Date.now(); paintWatch.k = null; setTimeout(paintWatch, 0);
  const src = embedUrl(cfg.stream);
  $('stream').innerHTML = src
    ? `<iframe ${/youtube\.com\/embed/.test(src) ? 'class="yt" ' : ''}src="${escH(src)}" allow="autoplay; fullscreen; picture-in-picture" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>`
    : window.__remSandbox ? '<div class="empty rem-fakevid"><div><i class="fv-play"></i><span class="fv-live">LIVE</span><b class="em-t">Event livestream</b><span class="em-s">Your event\u2019s webcast plays right here, next to your match info.</span></div></div>'
    : '<div class="empty"><div><b class="em-t">No livestream yet</b><span class="em-s">Pick the event webcast or paste a YouTube or Twitch link.</span><button type="button" class="em-b" onclick="btnSettings.click(); setSTab(\'event\')">Choose a livestream</button></div></div>';
}

const LEVEL = { pm:-1, qm:0, ef:1, qf:2, sf:3, f:4 };
const sortMatches = ms => ms.slice().sort((a,b) =>
  LEVEL[a.comp_level]-LEVEL[b.comp_level] || a.set_number-b.set_number || a.match_number-b.match_number);
const done = m => !!m.actual_time || !!m.nxDone || (m.alliances.red.score >= 0 && m.alliances.blue.score >= 0);
let legacyPO = false;
// "Words" setting: short (Qual 12) or spelled out (Qualification 12)
const LONGW = () => cfg.words === 'long';
const WD = (short, long) => LONGW() ? long : short;
// how FIRST's own screens name a match ("Qualification 24 of 72")
function firstLabel(m) {
  if (m.comp_level === 'qm') { const n = (lastMatches || []).filter(x => x.comp_level === 'qm').length; return `Qualification ${m.match_number}` + (n ? ` of ${n}` : ''); }
  if (m.comp_level === 'f') return `Final ${m.match_number}`;
  if (m.comp_level === 'pm') return `Practice ${m.match_number}`;
  return `Match ${m.set_number}`;
}
function label(m) {
  switch (m.comp_level) {
    case 'pm': return `Practice ${m.match_number}`;
    case 'qm': return `${WD('Qual', 'Qualification')} ${m.match_number}`;
    case 'f':  return `Final ${m.match_number}`;
    default:   return legacyPO ? `${(LONGW() ? { ef:'Eighthfinal', qf:'Quarterfinal', sf:'Semifinal' } : { ef:'Eighths', qf:'Quarters', sf:'Semis' })[m.comp_level] || 'Playoff'} ${m.set_number}-${m.match_number}` : `Playoff ${m.set_number}`;
  }
}
let nx = null, nxMsg = '', nxAlliances = null, nxCtl = false;
const NXS = ['Queuing soon', 'Now queuing', 'On deck', 'On field'];
function nexusKey(label) {
  let m;
  if ((m = /^Practice (\d+)$/.exec(label || ''))) return 'pm' + m[1];
  if ((m = /^Qualification (\d+)$/.exec(label || ''))) return 'qm' + m[1];
  if ((m = /^Playoff (\d+)$/.exec(label || ''))) return 'po' + m[1];
  if ((m = /^Final (\d+)$/.exec(label || ''))) return 'f' + m[1];
  return null;
}
const tbaNexusKey = m => m.comp_level === 'pm' ? 'pm' + m.match_number : m.comp_level === 'qm' ? 'qm' + m.match_number : m.comp_level === 'f' ? 'f' + m.match_number : (legacyPO ? null : 'po' + m.set_number);
const nxOf = m => (nx && nx.by) ? nx.by[tbaNexusKey(m)] || null : null;
function nexusIndex(d) {
  const by = {};
  (d.matches || []).forEach(m => { if (m.replayOf) return; const k = nexusKey(m.label); if (k) by[k] = m; });
  const live = !!d.nowQueuing || Object.values(by).some(m => m.status && m.status !== 'Queuing soon');
  const practice = (d.matches || []).filter(m => !m.replayOf && /^Practice \d+$/.test(m.label || ''));
  const txt = v => String(v == null ? '' : v).trim();
  const news = (d.announcements || []).map(a => ({ k:'a', t:txt(a.announcement || a.text || a.message), at:+a.postedTime || 0 })).filter(x => x.t)
    .concat((d.partsRequests || []).map(r => ({ k:'p', t:txt(r.parts || r.text || r.message), team:txt(r.requestedByTeam || r.team), at:+r.postedTime || 0 })).filter(x => x.t))
    .sort((a, b) => b.at - a.at);
  return { by, live, nowQueuing: d.nowQueuing || '', practice, news };
}
// TBA does not publish practice matches, Nexus does. Turn them into the same shape as TBA matches so everything else just works.
// They have no scores: one is finished once a later one is on the field (queuing alone does not mean that), and all of them are once quals get going.
const PM_LAST = 45 * 60;   // seconds after its start that the last practice match counts as finished when nothing else says so
const qualsBegun = ms => cfg.demo ? demo.step >= 0 : (ms || []).some(m => m.comp_level !== 'pm' && done(m)) || !!(nx && nx.by) && Object.keys(nx.by).some(k => !k.startsWith('pm') && nx.by[k].status && nx.by[k].status !== 'Queuing soon');
function nexusPractice(ev, ms) {
  const list = nx && nx.practice || [], over = qualsBegun(ms), now = Date.now(), live = list.some(m => m.status && m.status !== 'Queuing soon'), startOf = m => { const t = m && m.times || {}; return t.estimatedStartTime || t.scheduledStartTime || 0; };
  return list.map((m, i) => {
    const n = +m.label.replace(/\D/g, ''), t = m.times || {}, ts = t.estimatedStartTime || t.scheduledStartTime || null;
    const keys = a => (a || []).map(x => 'frc' + String(x).replace(/\D/g, '')).filter(x => x.length > 3);
    const after = list[i + 1], stale = ts && now > ts + PM_LAST * 1000;
    const later = over || list.slice(i + 1).some(x => x.status === 'On field') || (live ? !after && m.status === 'On field' && stale : !!(after ? startOf(after) && now > startOf(after) : stale));
    return { key:`${ev}_pm${n}`, comp_level:'pm', set_number:1, match_number:n, alliances:{ red:{ team_keys:keys(m.redTeams), score:-1 }, blue:{ team_keys:keys(m.blueTeams), score:-1 } },
             winning_alliance:'', predicted_time: ts ? ts / 1000 : null, time: ts ? ts / 1000 : null, actual_time:null, videos:[], nxDone: later };
  });
}
// Backup practice schedule from FIRST, through our own server. Only used when Nexus has none; any failure just means there is no backup.
const firstLogin = () => cfg.frcUser && cfg.frcTok ? cfg.frcUser + ':' + cfg.frcTok : '';
const firstP = { ev:'', login:'', at:0, list:[], tz:'', code:'', busy:false };
function zonedUnix(local, tz) {   // "2026-03-19T13:45:00" at the event -> seconds. Without a timezone it is read in this device's own.
  if (!local) return null;
  const want = Date.parse(local + 'Z'); if (!want) return null;
  if (!tz) return Math.round(new Date(local).getTime() / 1000);
  try {
    const f = new Intl.DateTimeFormat('en-US', { timeZone:tz, hourCycle:'h23', year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', second:'2-digit' });
    const wall = t => { const p = {}; f.formatToParts(new Date(t)).forEach(x => { p[x.type] = +x.value; }); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second); };
    let t = want; for (let i = 0; i < 3; i++) t += want - wall(t);
    return Math.round(t / 1000);
  } catch { return Math.round(new Date(local).getTime() / 1000); }
}
async function getFirstPractice(ev, tz, code) {   // null = could not ask
  if (window.__remSandbox || !window.teamMe?.() || (!famSession() && !firstLogin())) return null;
  const j = await window.teamCall('/api/practice?event=' + encodeURIComponent(ev) + (code ? '&code=' + encodeURIComponent(code) : '')), side = a => ({ team_keys:(a || []).map(n => 'frc' + n), score:-1 });
  if (j.off) return null;   // a login that was just typed in has not reached the server yet
  return (j.matches || []).map(m => { const t = zonedUnix(m.time, tz); return { key:`${ev}_pm${m.n}`, comp_level:'pm', set_number:1, match_number:m.n, alliances:{ red:side(m.red), blue:side(m.blue) }, winning_alliance:'', predicted_time:t, time:t, actual_time:null, videos:[], src:'first' }; });
}
async function loadFirstPractice(ev) {
  if (firstP.ev !== ev || firstP.login !== firstLogin()) Object.assign(firstP, { ev, login:firstLogin(), at:0, list:[], tz:'', code:'', busy:false });
  if (firstP.busy || Date.now() - firstP.at < (firstP.list.length && qualsBegun(lastMatches) ? 3600000 : 300000)) return;
  firstP.busy = true; firstP.at = Date.now();
  try {
    if (!firstP.tz) { const e = await tba(`/event/${ev}`); firstP.tz = e.timezone || ''; firstP.code = e.first_event_code || ''; }
    const l = await getFirstPractice(ev, firstP.tz, firstP.code);
    if (firstP.ev !== ev) return;
    if (!l && firstLogin()) firstP.at = Date.now() - 285000;   // ask again in 15 seconds
    if (l && l.length) firstP.list = l;
    if (firstP.list.length && !cfg.demo && cfg.event === ev) { lastMatches = lastMatches.filter(m => m.comp_level !== 'pm').concat(practiceNow(ev, lastMatches)); render(); }
  } catch {} finally { if (firstP.ev === ev) firstP.busy = false; }
}
function practiceNow(ev, ms) {
  const n = nexusPractice(ev, ms); if (n.length) return n;
  if (firstP.ev !== ev) return [];
  const over = qualsBegun(ms), now = Date.now() / 1000, L = firstP.list;
  return L.map((m, i) => ({ ...m, nxDone: over || (L[i + 1] ? !!L[i + 1].time && now > L[i + 1].time : !!m.time && now > m.time + PM_LAST) }));
}
async function loadNexus(ev) {
  window.Parts?.clearDemo();
  if (!cfg.nexus) { nx = null; nxMsg = ''; window.Parts?.feed(null); return; }
  try {
    const r = await fetch(`https://frc.nexus/api/v1/event/${ev}`, { headers: { 'Nexus-Api-Key': cfg.nexus } });
    if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? 'bad API key' : r.status === 404 ? 'event not on Nexus' : 'HTTP ' + r.status);
    const nj = await r.json();
    nx = nexusIndex(nj);
    window.Parts?.feed(nj.partsRequests);
    nxMsg = nx.live ? 'Nexus live' : 'Nexus: not queuing yet';
  } catch (e) {
    nx = null; window.Parts?.feed(null);
    nxMsg = 'Nexus off (' + (e instanceof TypeError ? 'blocked or offline' : e.message) + ')';
  }
}
async function loadNexusAlliances(ev) {
  nxAlliances = null;
  if (!cfg.nexus || !nx) return;
  try { const r = await fetch(`https://frc.nexus/api/v1/event/${ev}/alliances`, { headers: { 'Nexus-Api-Key': cfg.nexus } }); if (r.ok) nxAlliances = await r.json(); } catch {}
}
const when = m => {
  const n = nxOf(m), t = n && nx.live && n.times && n.times.estimatedStartTime;
  return t ? t / 1000 : (m.predicted_time || m.time || null);
};
function fmtTime(sec) {
  if (!sec) return 'Time not posted yet';
  const d = new Date(sec * 1000);
  const diff = Math.round((sec * 1000 - NOWMS()) / 60000);
  const t = HM.format(d);
  if (diff > 0) return LONGW() ? `${t} (in about ${diff} minute${diff === 1 ? '' : 's'})` : `${t} (in ~${diff} min)`;
  if (diff < 0) return LONGW() ? `${t} (${-diff} minute${diff === -1 ? '' : 's'} behind)` : `${t} (${-diff} min behind)`;
  return `${t} (now)`;
}
function sideOf(m, num) {
  const k = 'frc' + num;
  const ri = m.alliances.red.team_keys.indexOf(k), bi = m.alliances.blue.team_keys.indexOf(k);
  if (ri >= 0) return { color:'red', pos:ri+1 };
  if (bi >= 0) return { color:'blue', pos:bi+1 };
  return null;
}
const num = k => k.replace('frc','');

const SKEY = 'frcTracker.status.v1';
let stat = { key:'', v:'pit' }; try { stat = JSON.parse(localStorage.getItem(SKEY)) || stat; } catch {}
const saveStat = () => { try { localStorage.setItem(SKEY, JSON.stringify(stat)); } catch {} };
syncOn(SKEY, () => { stat = JSON.parse(localStorage.getItem(SKEY)) || stat; render(); });
// Click the next-match box (or press Q) to say "we're in the queue line". The reminder stays up until you do.
// Nexus (live or simulated) only tells us when queuing is due; it never marks us queued for you.
let inMatchNow = false;
function toggleStatus() {
  if (inMatchNow || window.pageLocked?.('tracker')) return;
  stat.v = stat.v === 'queue' ? 'pit' : 'queue'; stat.at = stat.v === 'queue' ? Date.now() : 0; if (!(cfg.demo && window.pracIsOn?.())) saveStat(); render();   // practice day of a replay: only on this screen
}
const fmtDur = min => LONGW() ? (min < 60 ? `${min} minute${min === 1 ? '' : 's'}` : `${Math.floor(min / 60)} hour${min < 120 ? '' : 's'} ${min % 60} minute${min % 60 === 1 ? '' : 's'}`)
  : min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`;
const clock = sec => HM.format(new Date(sec * 1000));
// When we should be in line: Nexus' own estimate if it has one, otherwise when the match `alert` slots ahead of ours goes up.
function queueTime(next, ms, nm) {
  const t = nm && nx && nx.live && nm.times && nm.times.estimatedQueueTime;
  if (t) return t / 1000;
  const lead = Math.max(0, Number(cfg.alert) || 0), p = ms[ms.indexOf(next) - lead], w = when(next);
  return p && when(p) ? when(p) : (w ? w - lead * 420 : null);
}
$('nextCard').onclick = toggleStatus;

let teamStatus = null;
function analyze(ms) {
  const q = ms.filter(m => m.comp_level === 'qm'), po = ms.filter(m => m.comp_level !== 'qm' && m.comp_level !== 'pm'), pr = ms.filter(m => m.comp_level === 'pm');
  const wins = {};
  ms.filter(m => m.comp_level === 'f' && done(m)).forEach(m => {
    const w = m.winning_alliance;
    if (w === 'red' || w === 'blue') { const k = m.alliances[w].team_keys.slice().sort().join(','); wins[k] = (wins[k] || 0) + 1; }
  });
  const champKey = Object.keys(wins).find(k => wins[k] >= 2) || null;
  let phase;
  if (!ms.length) phase = 'pre';
  else if (!q.length && !po.length) phase = pr.some(m => !done(m)) ? 'practice' : 'pre';
  else if (q.some(m => !done(m))) phase = 'quals';
  else if (!po.length) phase = 'selection';
  else if (po.some(m => !done(m)) && !champKey) phase = 'playoffs';
  else phase = 'over';
  if (phase !== 'over' && !cfg.demo && eventInfo && eventInfo.end_date && Date.now() > new Date(eventInfo.end_date + 'T23:59:59').getTime()) phase = 'over';
  return { phase, po, champs: champKey ? champKey.split(',') : [] };
}
function rankText() {
  const r = ranks[curTeam()];
  return r ? `${WD('Qual', 'Qualification')} rank #${r.rank}` + (r.rec ? ` (${r.rec})` : '') : '';
}
function idleInfo(A, mine) {
  const t = curTeam(), rk = rankText();
  const poMine = mine.filter(m => m.comp_level !== 'qm' && m.comp_level !== 'pm');
  const ps = teamStatus && teamStatus.playoff ? teamStatus.playoff.status : null;
  switch (A.phase) {
    case 'pre': {
      const sd = eventInfo && eventInfo.start_date ? new Date(eventInfo.start_date + 'T00:00:00').toLocaleDateString([], { weekday:'short', month:'short', day:'numeric' }) : '';
      if (A.phase === 'pre' && lastMatches.some(m => m.comp_level === 'pm')) return { big:'Practice done', sub:'The qualification schedule is not posted yet.', sub2:'', banner:'Standing by' };
      const st = eventInfo && eventInfo.start_date ? new Date(eventInfo.start_date + 'T08:00:00').getTime() : 0, left = st - NOWMS();
      if (left > 3600000) {   // the event hasn't started: count down to it
        const dd = Math.floor(left / 86400000), hh = Math.floor(left % 86400000 / 3600000);
        return { big: dd >= 1 ? `${dd} day${dd > 1 ? 's' : ''}` + (dd < 3 && hh ? ` ${hh} h` : '') : `${hh} hour${hh === 1 ? '' : 's'}`, sub:`until ${eventInfo.short_name || eventInfo.name || 'the event'} starts (${sd}).`, sub2:'Matches post closer to the event.', banner:'Counting down' };
      }
      return { big:'No schedule', sub: sd ? `Event starts ${sd}. Matches aren't posted yet.` : 'Not posted yet. Check back soon.', sub2:'', banner:'Standing by' };
    }
    case 'practice':
      return { big:'Not in practice', sub:`Team ${t} isn't in the practice schedule.`, sub2:'', banner:'Standing by' };
    case 'quals':
      return mine.length
        ? { big:WD('Quals done', 'Qualifications done'), sub:'Your qualification matches are finished.', sub2: rk || 'Waiting on the rest of quals.', banner:'Standing by' }
        : { big:'Not scheduled', sub:`Team ${t} isn't in this event's qualification schedule.`, sub2:'', banner:'Standing by' };
    case 'selection':
      const al = nxAlliances || [], ai = al.findIndex(a => (a || []).includes(String(t)));
      const alText = ai >= 0 ? `You're on Alliance ${ai + 1}` : (al.some(a => a && a.some(Boolean)) ? 'Not on an alliance (yet)' : '');
      return { big:'Alliance selection', sub:'Quals are over. The playoff schedule posts after selection.', sub2: [alText, rk].filter(Boolean).join(' | '), banner:'Selection' };
    case 'playoffs': {
      const seeded = A.po.some(m => m.alliances.red.team_keys.length || m.alliances.blue.team_keys.length);
      if (ps === 'eliminated' || (cfg.demo && poMine.length))
        return { big:'Eliminated', sub:'Your alliance is out of the playoffs.', sub2: rk, banner:'Eliminated', teams:'Out of the playoffs. No match to preview.' };
      if (poMine.length || ps === 'playing')
        return { big:'Waiting', sub:'Your alliance is still alive. The next playoff match posts when the bracket advances.', sub2: rk, banner:'Standing by' };
      if (seeded || (teamStatus && !teamStatus.alliance))
        return { big:'Not in playoffs', sub:`Team ${t} isn't on a playoff alliance.`, sub2: rk, banner:'Not in playoffs', teams:'Not in the playoffs. No match to preview.' };
      return { big:'Waiting', sub:'The playoff bracket is not filled in yet.', sub2: rk, banner:'Standing by' };
    }
    default: {
      const won = A.champs.includes('frc' + t) || ps === 'won';
      return won
        ? { big:'Winners!', sub:'Your alliance won the event.', sub2: rk, banner:'Event winners', teams:'Event complete.' }
        : { big:'Event over', sub:'That is a wrap for this event.', sub2: rk, banner:'Event over', teams:'Event complete.' };
    }
  }
}
function setIdle(i) { $('nextCard').style.setProperty('--qp', 0); window.chkSync?.(null); window.driveSync?.(null); document.title = 'Royal Event Monitor';
  $('nextLabel').textContent = `Team ${curTeam()} \u00b7 Status`;
  $('ourMatch').textContent = i.big; $('ourTime').textContent = i.sub; $('ourAway').textContent = i.sub2 || '';
  $('ourAway').classList.remove('hot', 'warn'); $('lamps').innerHTML = '';
  $('ourQueue').textContent = ''; $('ourQueue').classList.remove('warn'); inMatchNow = true;
  const banner = $('banner'); banner.className = 'banner none'; banner.innerHTML = '<span class="bn"></span>'; banner.firstChild.textContent = i.banner;
  $('teams').innerHTML = `<div class="sub">${escH(i.teams || 'No match to preview right now.')}</div>`;
  $('teamsHead').hidden = true; $('teamsCard').classList.remove('red', 'blue');
  document.title = 'Royal Event Monitor';
}

// last finished match for our team, as "Qual 14 · Won 112-98"
function lastResultHTML(mine) {
  const last = mine.filter(m => done(m) && m.alliances.red.score >= 0).pop(); if (!last) return '';
  const sd = sideOf(last, curTeam()); if (!sd) return '';
  const us = last.alliances[sd.color].score, them = last.alliances[sd.color === 'red' ? 'blue' : 'red'].score;
  const r = last.winning_alliance ? (last.winning_alliance === sd.color ? 'w' : 'l') : (us === them ? 't' : us > them ? 'w' : 'l');
  return `Last: ${esc(label(last))} &middot; <b class="${r}">${{ w:'Won', l:'Lost', t:'Tied' }[r]} ${us}&ndash;${them}</b>`;
}
// "Showcase between matches": a pit screen that entertains visitors while the team has nothing coming up
let lastTouch = Date.now(), attracting = false;
['pointerdown', 'keydown', 'wheel'].forEach(t => addEventListener(t, () => { lastTouch = Date.now(); }, { capture:true, passive:true }));
setInterval(() => {
  if (!feat('attract') || !feat('show') || isPhone()) { attracting = false; return; }
  const ms = sortMatches(lastMatches || []), next = ms.filter(m => sideOf(m, curTeam())).find(m => !done(m)), w = next && when(next);
  const mins = w ? (w * 1000 - NOWMS()) / 60000 : Infinity, onMatch = !document.querySelector('#viewTabs .active') || document.querySelector('#viewTabs .active').dataset.view === 'match';
  if (!attracting && onMatch && mins > 40 && Date.now() - lastTouch > 180000) { attracting = true; VIEWS.show(); }
  else if (attracting && (mins <= 30 || !window.showIsOpen?.())) { attracting = false; if (window.showIsOpen?.()) VIEWS.match(); }
}, 20000);
// three rising tones; browsers only allow sound after the page has been clicked once
let audioCtx = null;
addEventListener('pointerdown', () => { try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); audioCtx.resume(); } catch {} }, { once:true, capture:true });
function chime() {
  try { const a = audioCtx; if (!a) return; const t = a.currentTime;
    [660, 880, 1175].forEach((f, i) => { const o = a.createOscillator(), g = a.createGain(); o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0, t + i * .18); g.gain.linearRampToValueAtTime(.25, t + i * .18 + .02); g.gain.exponentialRampToValueAtTime(.001, t + i * .18 + .5); o.connect(g).connect(a.destination); o.start(t + i * .18); o.stop(t + i * .18 + .55); });
  } catch {}
}
// confetti when we win: only for a match that just finished (or the one demo mode just played), once per match.
// The celebration waits until the Match Tracker is actually on screen (tab visible, Match Tracker view showing, no dialog open), so it lands together with the result being revealed
const CHEERK = 'frcTracker.cheer.v1';
let cheerWait = null;
function cheerCheck(mine) {
  if (!feat('cheer') || window.__remSandbox) return;   // no celebrations during the practice demo
  const last = mine.filter(m => done(m) && m.alliances.red.score >= 0).pop(); if (!last) return;
  const sd = sideOf(last, curTeam()); if (!sd) return;
  let seen = ''; try { seen = localStorage.getItem(CHEERK) || ''; } catch {}
  if (seen === last.key) return;
  try { localStorage.setItem(CHEERK, last.key); } catch {}
  if (!seen) return;   // first look at this event: don't celebrate old matches
  const fresh = cfg.demo || !last.actual_time || Date.now() / 1000 - last.actual_time < 1200;
  const us = last.alliances[sd.color].score, them = last.alliances[sd.color === 'red' ? 'blue' : 'red'].score;
  const won = last.winning_alliance ? last.winning_alliance === sd.color : us > them;
  if (won && fresh) { cheerWait = { sub:label(last), color:sd.color, us, them, at:Date.now() }; cheerTry(); }
}
function cheerReady() {
  if (document.hidden || document.querySelector('dialog[open]')) return false;
  const a = document.querySelector('#viewTabs .active'); return !a || a.dataset.view === 'match';
}
function cheerTry() {
  if (window.__remSandbox) { cheerWait = null; return; }
  const w = cheerWait; if (!w) return;
  if (Date.now() - w.at > 1200000) { cheerWait = null; return; }   // gave up: nobody was looking for 20 minutes
  if (!cheerReady()) return;
  cheerWait = null; cheer(w.sub, w.color, w.us, w.them);
}
setInterval(cheerTry, 500); document.addEventListener('visibilitychange', cheerTry);
function cheer(sub, color, us, them) {
  document.querySelectorAll('.cheer').forEach(x => x.remove());   // one banner at a time: a new win replaces the old one instead of stacking on it
  const box = document.createElement('div'); box.className = 'cheer ' + (color || '');
  const letters = [...'WE WON!'].map((c, i) => c === ' ' ? '<s></s>' : `<em style="--i:${i}">${c}</em>`).join('');
  box.innerHTML = `<div class="cheer-bg"></div><div class="cheer-ring"></div><div class="cheer-ring r2"></div><div class="cheer-c"><b>${letters}</b><div class="cheer-sc"><i>0</i><u>&ndash;</u><i>0</i></div><span></span></div><canvas></canvas>`;
  box.querySelector('span').textContent = sub;
  document.body.appendChild(box); setTimeout(() => box.remove(), 6200);
  const sc = box.querySelectorAll('.cheer-sc i'), ol = $('ourLast'); if (ol) { ol.classList.remove('flash'); void ol.offsetWidth; ol.classList.add('flash'); setTimeout(() => ol.classList.remove('flash'), 2500); }
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { sc[0].textContent = us; sc[1].textContent = them; return; }
  const tc = performance.now();   // scores count up while the letters drop in
  (function n(t) { const k = Math.max(0, Math.min(1, (t - tc - 500) / 1100)), e = 1 - Math.pow(1 - k, 3); sc[0].textContent = Math.round(us * e); sc[1].textContent = Math.round(them * e); if (k < 1 && box.isConnected) requestAnimationFrame(n); })(tc);
  const cv = box.querySelector('canvas'), x = cv.getContext('2d'), W = cv.width = innerWidth, H = cv.height = innerHeight, cs = getComputedStyle(document.body);
  const mine = (cs.getPropertyValue(color === 'blue' ? '--blue' : '--red') || '').trim() || '#fff';
  const cols = [mine, mine, cs.getPropertyValue('--accent').trim() || '#fff', '#ffffff', '#ffd400', '#ffd400'];
  const P = [], R = Math.random;
  const burst = (at, n, px, py, ang, spread, sp) => { for (let i = 0; i < n; i++) { const a = ang + (R() - .5) * spread, v = sp * (.55 + R() * .6);
    P.push({ at:at + R() * 160, x:px, y:py, vx:Math.cos(a) * v, vy:Math.sin(a) * v, r:5 + R() * 8, a:R() * 6, va:(R() - .5) * .45, s:R() * 3 | 0, c:cols[i % cols.length], f:R() * 6 }); } };
  burst(150, 70, 0, H * .95, -Math.PI * .33, .6, 38 * H / 800); burst(150, 70, W, H * .95, -Math.PI * .67, .6, 38 * H / 800);   // cannons from both bottom corners
  burst(900, 120, W / 2, H * .6, -Math.PI / 2, Math.PI * 1.6, 30 * H / 800);                                                   // big burst from behind the banner
  for (let i = 0; i < 110; i++) P.push({ at:1500 + R() * 1800, x:R() * W, y:-20, vx:(R() - .5) * 3, vy:2 + R() * 4, r:5 + R() * 7, a:R() * 6, va:(R() - .5) * .3, s:R() * 3 | 0, c:cols[i % cols.length], f:R() * 6 });   // shower
  burst(2300, 60, 0, H * .95, -Math.PI * .3, .5, 34 * H / 800); burst(2300, 60, W, H * .95, -Math.PI * .7, .5, 34 * H / 800);  // second volley
  const T = 5600, t0 = performance.now();
  (function f(t) { const el = t - t0, dt = Math.min(2, (t - (f.l || t)) / 16.7); f.l = t; x.clearRect(0, 0, W, H);
    x.globalAlpha = Math.min(1, (T - el) / 700);
    P.forEach(p => { if (el < p.at) return; p.vy += .5 * dt; p.vx *= .988; p.vy *= .995; p.x += p.vx * dt; p.y += p.vy * dt; p.a += p.va * dt; p.f += .18 * dt;
      x.save(); x.translate(p.x, p.y); x.rotate(p.a); x.fillStyle = p.c;
      if (p.s === 0) x.fillRect(-p.r / 2, -p.r / 4 * Math.abs(Math.cos(p.f)) - .5, p.r, p.r / 2 * Math.abs(Math.cos(p.f)) + 1);   // paper flutters as it spins
      else if (p.s === 1) { x.beginPath(); x.arc(0, 0, p.r / 2.4, 0, 7); x.fill(); }
      else { x.beginPath(); for (let k = 0; k < 10; k++) { const rr = k % 2 ? p.r * .22 : p.r * .6, aa = k * Math.PI / 5; x.lineTo(Math.cos(aa) * rr, Math.sin(aa) * rr); } x.fill(); }   // stars
      x.restore(); });
    if (el < T && box.isConnected) requestAnimationFrame(f); })(t0);
}
// how far the field is from the posted schedule, from the most recent match that has both times
function fieldDelayText(ms) {
  const m = ms.filter(x => x.actual_time && x.time).pop(); if (!m) return '';
  const d = Math.round((m.actual_time - m.time) / 60); if (Math.abs(d) < 3) return 'Field on schedule';
  return d > 0 ? `Field running ${fmtDur(d)} behind` : `Field running ${fmtDur(-d)} ahead`;
}
let newsI = 0, newsKey = '';
function paintNews() {
  const el = $('nxNews'), now = Date.now();
  const rem = (window.ckReminders?.() || []).filter(r => r.at - now < 20 * 60000 && now - r.at < 10 * 60000)
    .map(r => { const m = Math.round((r.at - now) / 60000); return { k:'r', t:r.txt, when:m > 0 ? 'in ' + fmtDur(m) : m === 0 ? 'now' : fmtDur(-m) + ' ago' }; });
  const list = rem.concat(cfg.nexus && nx && nx.news ? nx.news : []);
  if (!list.length) { el.hidden = true; return; }
  const key = list.map(x => x.t).join('|'); if (key !== newsKey) { newsKey = key; newsI = 0; }
  const it = list[newsI % list.length];
  el.hidden = false; el.classList.toggle('parts', it.k === 'p');
  $('nxNewsK').textContent = it.k === 'r' ? 'Reminder \u00b7 ' + it.when : it.k === 'p' ? (it.team ? 'Team ' + it.team + ' needs' : 'Parts request') : 'Announcement';
  el.classList.toggle('rem', it.k === 'r');
  if ($('nxNewsT').textContent !== it.t) { $('nxNewsT').textContent = it.t; const sp = $('nxNewsT'); sp.style.animation = 'none'; void sp.offsetWidth; sp.style.animation = ''; }
  $('nxNewsN').textContent = list.length > 1 ? (newsI % list.length + 1) + ' / ' + list.length : '';
}
setInterval(() => { newsI++; paintNews(); }, 9000);
function render() {
  window.fanDraw?.(); if (window.pracDraw) queueMicrotask(window.pracDraw); if (window.boxTick) queueMicrotask(window.boxTick);   // drawn after everything below has run
  paintNews();
  const ms = sortMatches(lastMatches);
  legacyPO = ms.some(m => m.comp_level === 'ef' || m.comp_level === 'qf');
  const A = analyze(ms);
  const unplayed = ms.filter(m => !done(m));
  const cur = unplayed[0];
  if (cfg.demo && demo.matches) demoVideo(cur);

  const live = A.phase === 'quals' || A.phase === 'playoffs' || A.phase === 'practice';
  nxCtl = false; $('nxLink').hidden = !(nx && nx.live && !nx.simulated);
  if (live && cur) {
    $('curMatch').textContent = label(cur);
    $('curTime').textContent = fmtTime(when(cur)) + (nx && nx.live && nx.nowQueuing ? ` | Queuing: ${(LONGW() ? nx.nowQueuing : nx.nowQueuing.replace('Qualification', 'Qual'))}` : '');
  }
  else {
    $('curMatch').textContent = { pre:'None posted', selection:'Alliance selection', over:'Event over' }[A.phase] || '--';
    $('curTime').textContent = { selection:'Playoff schedule not posted yet' }[A.phase] || '--';
  }

  const mine = ms.filter(m => sideOf(m, curTeam()));
  const next = mine.find(m => !done(m));
  $('ourLast').innerHTML = lastResultHTML(mine); cheerCheck(mine);
  { const fx = window.ckOpenFixes?.() || []; $('ourFix').textContent = fx.length ? (fx.length === 1 ? 'Open fix: ' + fx[0] : fx.length + ' open fixes: ' + fx.slice(0, 2).join(', ') + (fx.length > 2 ? ' and ' + (fx.length - 2) + ' more' : '')) : ''; }
  $('ourRank').innerHTML = A.phase === 'quals' || A.phase === 'practice' ? rankLine() : ''; $('ourBump').textContent = ''; $('ourBump').className = 'sub bump';
  $('curDelay').textContent = live && !cfg.demo ? fieldDelayText(ms) : '';
  const nextCard = $('nextCard'), banner = $('banner');
  nextCard.classList.remove('alert'); document.body.classList.remove('nq');
  $('nextLabel').textContent = curTeam() ? `Team ${curTeam()} \u00b7 Next match` : 'Next match';

  if (!next) { setIdle(idleInfo(A, mine)); return; }

  const away = unplayed.indexOf(next);
  const me = sideOf(next, curTeam());
  $('ourMatch').textContent = label(next);
  { const w = when(next), far = w && new Date(w * 1000).toDateString() !== new Date(NOWMS()).toDateString();   // the day only matters when it is not today
    $('ourTime').textContent = (far ? new Date(w * 1000).toLocaleDateString([], { weekday:'short' }) + ' ' : '') + fmtTime(w); }
  if (stat.key !== next.key) stat = { key:next.key, v:'pit' };   // a new next match starts at the pit on every device by itself, so it is not saved
  const nm = nxOf(next), ns = nx && nx.live && nm && NXS.includes(nm.status) ? nm.status : null;
  nxCtl = false;
  // in match = Nexus says On field (or, without Nexus, our match is the one on the field); everything else is our own click
  const inMatch = ns ? ns === 'On field' : away === 0;
  inMatchNow = inMatch;
  window.chkSync?.(next.key, away, inMatch, Number(cfg.alert));
  window.driveSync?.(next.key, label(next));
  const mode = inMatch ? 'match' : stat.v;
  const due = ns ? (ns === 'Now queuing' || ns === 'On deck' || away <= Number(cfg.alert)) : away <= Number(cfg.alert);
  const needQ = !inMatch && stat.v === 'pit' && due;   // stays true until we click "queued"
  if (needQ && !render.lastNeedQ && feat('sound') && feat('alerts')) chime();
  render.lastNeedQ = needQ;
  const base = away === 0 ? 'UP NOW' : `${away} match${away === 1 ? '' : 'es'} away`;
  { const prev = mine.filter(m => done(m)).pop(), ps = prev && sideOf(prev, curTeam());   // bumpers have to change colour since our last match
    if (feat('bump') && ps && ps.color !== me.color && !inMatch) { $('ourBump').textContent = `Swap bumpers to ${me.color.toUpperCase()}`; $('ourBump').classList.add(me.color); } }
  $('ourAway').textContent = ns && ns !== 'Queuing soon' ? `${base} - ${ns.toUpperCase()}` : base;
  $('ourAway').classList.add('hot'); $('ourAway').classList.remove('warn');
  $('nextLabel').textContent = `Team ${curTeam()} \u00b7 Next match` + (needQ ? ' \u00b7 TAP WHEN QUEUED' : '');
  // queue timing: time until we should queue, or how long ago we should have
  const qEl = $('ourQueue'), qt = queueTime(next, ms, nm), dMin = qt ? Math.round((qt * 1000 - NOWMS()) / 60000) : null;
  let qTxt = '';
  if (inMatch) qTxt = '';
  else if (stat.v === 'queue') { const s = stat.at ? Math.round((Date.now() - stat.at) / 60000) : 0; qTxt = s >= 1 ? `IN QUEUE - queued ${fmtDur(s)} ago` : 'IN QUEUE - queued just now'; }
  else if (dMin === null) qTxt = needQ ? 'QUEUE NOW' : '';
  else if (dMin > 0) qTxt = needQ ? `QUEUE NOW (${WD('est.', 'about')} ${fmtDur(dMin)})` : `Queue in ~${fmtDur(dMin)} (${clock(qt)})`;
  else if (dMin === 0) qTxt = 'QUEUE NOW';
  else qTxt = `SHOULD HAVE QUEUED ${fmtDur(-dMin)} AGO`;
  { const qp = inMatch || stat.v === 'queue' ? 0 : needQ || (dMin != null && dMin <= 0) ? 1 : dMin != null ? Math.max(0, Math.min(1, 1 - dMin / 30)) : 0;   // fills over the last 30 minutes before queue time
    nextCard.style.setProperty('--qp', qp.toFixed(3)); nextCard.classList.toggle('qdue', qp >= 1); }
  qEl.textContent = qTxt; qEl.classList.toggle('warn', needQ);
  if (needQ) nextCard.classList.add('alert');
  document.body.classList.toggle('nq', needQ);
  const lamp = (id, txt, c, cls) => `<span class="lamp ${mode === id ? 'on ' + cls : ''}" style="--c:${c}"><i></i>${txt}</span>`;
  $('lamps').innerHTML = lamp('pit', 'AT PIT', '#ff453a', needQ ? 'fast' : '') + lamp('queue', 'QUEUING', '#ffb020', '') + lamp('match', 'IN MATCH', '#30d158', 'slow');

  banner.className = 'banner ' + me.color;
  banner.innerHTML = `<span class="color">${me.color.toUpperCase()}</span><small>ALLIANCE &middot; STATION ${me.pos}</small>`;

  const col = (c, title) => `<div class="alliance ${c}${c === me.color ? ' ours' : ''}"><h3>${title}</h3><div class="tms">` +
    next.alliances[c].team_keys.map(k => {
      const n = num(k), us = n == curTeam();
      return `<div class="team ${us ? 'us' : ''}" data-t="${n}"><span class="rk none">--</span><img class="logo" alt="" hidden><div class="tinfo"><span class="tn">${n}</span><span class="nm"></span></div></div>`;
    }).join('') + '</div></div>';
  const ourSide = me.color, oppSide = ourSide === 'red' ? 'blue' : 'red';
  $('teams').innerHTML = col(ourSide, 'With us') + col(oppSide, 'Against us');
  if (window.fieldScout) window.fieldScout.paintCard();
  { const th = $('teamsHead'); th.hidden = false; th.className = 'thead ' + ourSide;
    th.innerHTML = `<b>${ourSide} alliance</b><span class="st">Station ${me.pos}</span><span class="mt">${escH(label(next))}</span>` +
      `<em class="fx">${ourSide === 'red' ? 'Red' : 'Blue'} alliance, station ${me.pos}</em><strong class="fx">${esc(firstLabel(next))}</strong><i class="fx">${clock(when(next))}</i>`;
    { const nm = (eventInfo && eventInfo.name) || '', yr = (eventInfo && eventInfo.year) || parseInt(cfg.demo ? cfg.demoEvent : cfg.event) || '';
      $('teamsFoot').textContent = nm ? (yr && !String(nm).includes(String(yr)) ? yr + ' ' : '') + nm : ''; }
    $('teamsCard').classList.remove('red', 'blue'); $('teamsCard').classList.add(ourSide); }
  paintTeams();
  next.alliances.red.team_keys.concat(next.alliances.blue.team_keys).forEach(k => ensureTeam(num(k)));
  document.title = `${label(next)} ${away === 0 ? 'UP NOW' : '- ' + away + ' away'} | ${me.color} | FRC Tracker`;
}

let ytp = null, ytPromise = null;
function loadYT() {
  if (window.YT && YT.Player) return Promise.resolve(true);
  if (!ytPromise) ytPromise = new Promise(res => {
    const t = setTimeout(() => res(false), 8000);
    window.onYouTubeIframeAPIReady = () => { clearTimeout(t); res(true); };
    const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; s.onerror = () => res(false);
    document.head.appendChild(s);
  });
  return ytPromise;
}
async function playKey(key, tag) {
  const st = $('stream');
  if (!st.querySelector('#ytp')) {
    ytp = null;
    st.innerHTML = '<div id="ytp"></div>';
  }
  $('demoTag').textContent = tag.replace(/ replay$/, ''); $('demoBtn').title = 'Demo mode: ' + tag + '. Click for replay options.';
  demo.ytUrl = 'https://www.youtube.com/watch?v=' + key; ccSince = Date.now(); setTimeout(paintWatch, 0);
  const ok = await loadYT();
  if (demo.vidKey !== key) return;
  if (!ok) {
    demo.api = false;
    $('ytp').outerHTML = `<iframe id="ytp" class="yt" src="https://www.youtube.com/embed/${encodeURIComponent(key)}?autoplay=1&mute=1&controls=0&modestbranding=1&iv_load_policy=3&rel=0&disablekb=1&fs=0&playsinline=1&enablejsapi=1&cc_load_policy=0" allow="autoplay; fullscreen" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>`;
    demoSchedule(); return;
  }
  demo.api = true;
  if (ytp && ytp.loadVideoById) { ytp.loadVideoById(key); return; }
  ytp = new YT.Player('ytp', {
    videoId:key, playerVars:{ autoplay:1, mute:1, rel:0, playsinline:1, controls:0, modestbranding:1, iv_load_policy:3, disablekb:1, fs:0, cc_load_policy:0 },
    events:{
      onReady:e => { e.target.mute(); e.target.playVideo(); noCC(e.target); try { e.target.getIframe().classList.add('yt'); } catch {} window.sbPaint?.(); },
      onStateChange:e => { if (e.data === YT.PlayerState.PLAYING) noCC(e.target); if (e.data === YT.PlayerState.ENDED) demoAdvance(); },
      onError:e => { $('demoTag').textContent = 'Video unavailable (error ' + e.data + '), skipping'; setTimeout(demoAdvance, 3000); }
    }
  });
}
function demoVideo(cur) {
  if (window.__remSandbox) { if (!$('stream').querySelector('.rem-fakevid')) renderStream(); demo.ytUrl = ''; $('demoTag').textContent = 'Practice event'; return; }   // practice demo: no real video lookups
  const v = cur && (cur.videos || []).find(x => x.type === 'youtube');
  let key = v ? v.key : null, tag = cur ? label(cur) + ' replay' : '';
  if (!key && !demo.vidKey) {
    const w = (demo.webcasts || []).find(x => x.type === 'youtube');
    if (w) { key = w.channel; tag = 'Event webcast (archive)'; }
  }
  if (key && key !== demo.vidKey) { demo.vidKey = key; playKey(key, tag); }
  else if (!key && !demo.vidKey && !$('stream').querySelector('.nov')) {
    $('stream').innerHTML = '<div class="empty nov">No replay video is posted on TBA for this event yet. Try another past event.</div>'; demo.ytUrl = ''; $('demoTag').textContent = 'No replay video';
  }
}
// A screen that copies the pit (demo.follow, or the "follow the pit" switch / family screen) never moves the demo, changes the event or publishes: only the pit does.
const demoLocked = () => !!(demo.follow || window.followOn?.());
function paintDemoHdr() { $('demoHdr').hidden = !cfg.demo || demoLocked(); if ($('demoHdr').hidden) closeDemoMenu(); }
function closeDemoMenu() { $('demoMenu').hidden = true; $('demoBtn').setAttribute('aria-expanded', 'false'); }
// however many matches are skipped in a row, the team's activity gets one line, a few seconds after the last press
let skipFrom = null, skipT = 0;
function skipNote(was) {
  if (skipFrom == null) skipFrom = was;
  const ms = sortMatches(demo.matches), nm = i => { const m = i < 0 ? demo.pm[demo.pm.length + i] : ms[i]; return m ? label(m) : 'the end'; }, to = demo.step, from = skipFrom;
  clearTimeout(skipT); skipT = setTimeout(() => { skipFrom = null; if (to !== from) window.pubLive?.('Event replay: skipped from ' + nm(from) + ' to ' + nm(to)); }, 4000);
}
// demo.step counts from Qual 1: 0 is Qual 1, and practice day (when we have its schedule) is below zero, so screens copying each other agree even if one has no practice schedule.
const demoClamp = n => { demo.step = Math.min(demo.matches.length, Math.max(-demo.pm.length, n)); };
function paintDemoPrac() { $('demoPrac').hidden = !demo.pm.length || !feat('prac'); $('demoPrac').textContent = demo.step < 0 ? 'Go to quals' : 'Go to practice day'; }
$('demoPrac').onclick = () => demoSkip(demo.step < 0 ? -demo.step : -demo.pm.length - demo.step);
async function loadDemoPractice(ev, tries = 0) {
  try {
    const l = await getFirstPractice(ev, eventInfo && eventInfo.timezone, eventInfo && eventInfo.first_event_code);
    if (!l && firstLogin() && tries < 4) { setTimeout(() => { if (cfg.demo && !demo.pm.length && (cfg.demoEvent || '').trim().toLowerCase() === ev) loadDemoPractice(ev, tries + 1); }, 4000); return; }
    if (!l || !l.length || !cfg.demo || (cfg.demoEvent || '').trim().toLowerCase() !== ev || !demo.matches) return;
    demo.pm = l;
    if (demo.follow && demo.want < 0) { demoClamp(demo.want); demoBuild(); render(); demoStatus(); }
  } catch {}
}
function demoSkip(d) {
  if (!cfg.demo || !demo.matches || demoLocked()) return;   // a screen that copies the pit does not move the demo itself
  if (d === 0) { refresh(); return; }
  const was = demo.step; demoClamp(demo.step + d);
  demoBuild(); render(); demoStatus(); demoSchedule(); window.pubLive?.(); if (demo.step !== was) skipNote(was);
}
$('demoHdr').addEventListener('click', e => { const b = e.target.closest('[data-demo]'); if (b) { demoSkip(Number(b.dataset.demo)); b.blur(); } });
$('btnYT').onclick = () => { if (demo.ytUrl) window.open(demo.ytUrl, '_blank', 'noopener'); };
$('demoBtn').onclick = () => { if (!$('demoMenu').hidden) return closeDemoMenu(); window.closeLook?.(); $('btnYT').disabled = !demo.ytUrl; paintDemoPrac(); $('demoMenu').hidden = false; $('demoBtn').setAttribute('aria-expanded', 'true'); };
$('demoMenu').addEventListener('click', closeDemoMenu);
document.addEventListener('click', e => { if (!e.target.closest('.demopick')) closeDemoMenu(); }, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('demoMenu').hidden) { closeDemoMenu(); $('demoBtn').focus(); } });
function demoBuild() {
  const all = sortMatches(demo.matches), now = Date.now() / 1000;
  const qCount = all.filter(m => m.comp_level === 'qm').length;
  const prac = demo.step < 0 ? demo.pm : [], at = demo.step + prac.length;   // at: where we are in the list built here
  const ms = prac.concat(demo.step < qCount ? all.slice(0, qCount) : all);
  const real = realDemo(); let last = 0;
  { const cur = ms[Math.min(at, ms.length - 1)]; demo.vT = real && cur && cur.time ? cur.time : 0; demo.vAt = Date.now(); }
  lastMatches = ms.map((m, i) => {
    const c = JSON.parse(JSON.stringify(m)), played = i < at;
    if (real && m.time) { c.predicted_time = m.time; last = m.time; c.actual_time = played ? (m.actual_time || m.time) : null; }
    else { c.predicted_time = real && last ? last + 420 : now + (i - at) * 420; last = c.predicted_time; c.actual_time = played ? c.predicted_time : null; }
    if (!played) { c.alliances.red.score = -1; c.alliances.blue.score = -1; c.winning_alliance = ''; }
    return c;
  });
  legacyPO = lastMatches.some(m => m.comp_level === 'ef' || m.comp_level === 'qf');
  const by = {};
  lastMatches.forEach((m, i) => {
    const k = tbaNexusKey(m), d = i - at;
    if (k) by[k] = { status: prac.length && m.comp_level !== 'pm' ? 'Queuing soon' : d <= 0 ? 'On field' : d === 1 ? 'On deck' : d === 2 ? 'Now queuing' : 'Queuing soon' };
  });
  let q = lastMatches[at + 2]; if (prac.length && q && q.comp_level !== 'pm') q = null;
  nx = { by, live:true, simulated:true, nowQueuing: q ? label(q) : '' };
  try { window.__remDemoNx && window.__remDemoNx(nx); } catch {}   // onboarding.js practice mode adds fake announcements
  try { window.Parts?.feedDemo(demo.matches, cfg.team); } catch {}
}
function demoStatus() {
  $('status').textContent = demo.step < 0 ? `DEMO ${cfg.demoEvent}: practice day, ${demo.pm.length + demo.step}/${demo.pm.length} played | simulated Nexus status` : `DEMO ${cfg.demoEvent}: ${Math.min(demo.step, demo.matches.length)}/${demo.matches.length} played` + (demo.team ? ` (following team ${demo.team})` : '') + ' | final ranks | simulated Nexus status';
}
function demoAdvance() {
  if (!cfg.demo || !demo.matches || demo.step >= demo.matches.length || demoLocked()) return;
  demo.step++; demoBuild(); render(); demoStatus(); demoSchedule(); window.pubLive?.();
}
function demoSchedule() {
  clearTimeout(demo.to);
  if (demoLocked()) return;   // a family screen copies the pit's demo instead of running its own
  if (!demo.matches || demo.step >= demo.matches.length) return;
  const cur = sortMatches(demo.matches)[demo.step];
  const hasVid = demo.api !== false && cur && (cur.videos || []).some(x => x.type === 'youtube');
  demo.to = setTimeout(demoAdvance, (hasVid ? 20 * 60 : Math.max(2, Number(cfg.speed) || 10)) * 1000);
}
async function demoStart() {
  clearTimeout(demo.to);
  const ev = (cfg.demoEvent || '').trim().toLowerCase();
  if (!ev) throw new Error('Pick a past event for demo mode');
  $('status').textContent = 'Loading demo...';
  teamStatus = null; if (demo.pmEv !== ev) { demo.pm = []; demo.pmEv = ev; }
  demo.matches = await tba(`/event/${ev}/matches`);
  if (!demo.matches.length) throw new Error('That event has no matches');
  const sorted = sortMatches(demo.matches);
  demo.team = sorted.some(m => sideOf(m, cfg.team)) ? null : num(sorted[0].alliances.red.team_keys[0]);
  demo.step = Math.max(0, (Number(cfg.start) || 1) - 1);
  eventInfo = await tba(`/event/${ev}`);
  demo.webcasts = eventInfo.webcasts || []; demo.vidKey = null;
  loadEventTeams(ev);
  await loadRanks(ev);
  $('title').textContent = '';   // the replay control already says it is a demo
  demoBuild(); render(); demoStatus(); demoSchedule(); window.pubLive?.();
  if (!demo.pm.length) loadDemoPractice(ev);
}

async function refresh() {
  if (cfg.demo) { try { await demoStart(); } catch (e) { $('status').textContent = 'Error: ' + e.message; } return; }
  if (!cfg.key || !cfg.event || !cfg.team) { $('status').textContent = 'Not configured'; return; }
  try {
    $('status').textContent = 'Updating...';
    if (!eventInfo) { eventInfo = await tba(`/event/${cfg.event}/simple`); $('title').textContent = eventInfo.name + ' | Team ' + cfg.team; loadEventTeams(cfg.event); }
    const [m] = await Promise.all([tba(`/event/${cfg.event}/matches`), loadRanks(cfg.event), loadNexus(cfg.event)]);
    // practice matches come from Nexus (needs the Nexus key). Once the qualification schedule is up and underway they are history anyway.
    lastMatches = m.concat(practiceNow(cfg.event, m));
    if (!(nx && nx.practice.length)) loadFirstPractice(cfg.event);   // not waited for
    if (!m.some(x => !done(x) && sideOf(x, cfg.team))) {
      try { teamStatus = await tba(`/team/frc${cfg.team}/event/${cfg.event}/status`); } catch { teamStatus = null; }
      await loadNexusAlliances(cfg.event);
    } else { teamStatus = null; nxAlliances = null; }
    render(); window.pubLive?.();
    $('status').textContent = 'Updated ' + new Date().toLocaleTimeString() + (nxMsg ? ' | ' + nxMsg : '');
  } catch (e) { $('status').textContent = 'Error: ' + e.message; }
}
function start() {
  clearInterval(timer); clearTimeout(demo.to);
  paintDemoHdr(); if (!cfg.demo) $('demoTag').textContent = '';
  refresh();
  if (!cfg.demo) timer = setInterval(refresh, Math.max(10, Number(cfg.poll) || 30) * 1000);
}
setInterval(() => { if (cfg.demo && demo.matches) demoBuild(); render(); }, 15000);

async function loadWebcasts() {
  const sel = $('fWebcasts');
  try {
    const key = $('fKey').value.trim(), ev = $('fEvent').value.trim();
    if (!key || !ev) return;
    const r = await fetch(`https://www.thebluealliance.com/api/v3/event/${ev}`, { headers: { 'X-TBA-Auth-Key': key } });
    const e = await r.json();
    const urls = (e.webcasts || []).map(w => w.type === 'youtube' ? `https://www.youtube.com/watch?v=${w.channel}` : w.type === 'twitch' ? `https://www.twitch.tv/${w.channel}` : null).filter(Boolean);
    sel.innerHTML = '<option value="">' + (urls.length ? 'Pick an event webcast...' : 'No webcasts listed on TBA') + '</option>' + urls.map(u => `<option>${escH(u)}</option>`).join('');
  } catch {}
}
const esc = escH;
async function loadPast() {
  const sel = $('fPast'), key = $('fKey').value.trim(), t = $('fTeam').value.replace(/\D/g, '');
  if (!key || !t) { sel.innerHTML = '<option value="">Enter key and team first</option>'; return; }
  try {
    const r = await fetch(`https://www.thebluealliance.com/api/v3/team/frc${t}/events/simple`, { headers: { 'X-TBA-Auth-Key': key } });
    if (r.status === 401) { sel.innerHTML = '<option value="">Bad API key (401)</option>'; return; }
    if (!r.ok) throw new Error('TBA ' + r.status);
    const evs = (await r.json())
      .filter(e => e.end_date && new Date(e.end_date + 'T23:59:59').getTime() < Date.now())
      .sort((a, b) => (b.start_date || '').localeCompare(a.start_date || ''));
    const years = [...new Set(evs.map(e => e.year))];
    sel.innerHTML = '<option value="">' + (evs.length ? `Pick a past event (${evs.length} found)...` : 'None found, type an event key') + '</option>' +
      years.map(y => `<optgroup label="${y}">` + evs.filter(e => e.year === y).map(e => `<option value="${esc(e.key)}">${esc(e.name)}</option>`).join('') + '</optgroup>').join('');
    const have = $('fDemoEvent').value.trim().toLowerCase();
    if (have && evs.some(e => e.key === have)) sel.value = have;
  } catch (e) {
    sel.innerHTML = '<option value="">Could not reach TBA, type an event key</option>';
    $('err').textContent = 'Network request to thebluealliance.com was blocked or failed (' + e.message + '). Open this page from a web address (see notes) rather than a preview pane, and check the device is online and no ad blocker or school filter is blocking it.';
  }
}
function setMode(m) {
  const sec = document.querySelector('#dlg [data-p="event"]');
  sec.dataset.mode = m; $('fDemo').checked = m === 'demo';
  sec.querySelectorAll('.modesw button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.mode === m)));
}
document.querySelectorAll('#dlg .modesw button').forEach(b => { b.onclick = () => { if (demoLocked()) return; setMode(b.dataset.mode); $('err').textContent = ''; if (b.dataset.mode === 'demo') loadPast(); }; });
// live mode: list the team's events this season so nobody has to look up an event key
async function loadMyEvents() {
  const sel = $('fMyEv'), key = $('fKey').value.trim(), t = $('fTeam').value.replace(/\D/g, ''); if (!sel) return;
  if (!key || !t) { sel.innerHTML = '<option value="">Enter your team number (and API key) to list your events</option>'; return; }
  const y = new Date().getMonth() >= 7 ? new Date().getFullYear() + 1 : new Date().getFullYear();   // the FRC season is named for the year it ends in
  try {
    let evs = [];
    for (const yr of [y, y - 1]) { const r = await fetch(`https://www.thebluealliance.com/api/v3/team/frc${t}/events/${yr}/simple`, { headers:{ 'X-TBA-Auth-Key':key } }); if (r.ok) evs = await r.json(); if (evs.length) break; }
    evs.sort((a, b) => (a.start_date || '').localeCompare(b.start_date || ''));
    const now = Date.now(), cur = $('fEvent').value.trim().toLowerCase();
    sel.innerHTML = '<option value="">' + (evs.length ? `Your team's events (${evs.length})...` : 'No events found for this team yet') + '</option>' +
      evs.map(e => { const end = e.end_date ? new Date(e.end_date + 'T23:59:59').getTime() : 0, tag = end && end < now ? ' (done)' : e.start_date && new Date(e.start_date).getTime() <= now ? ' (now)' : '';
        return `<option value="${esc(e.key)}"${e.key === cur ? ' selected' : ''}>${esc(e.name)}${tag}</option>`; }).join('');
  } catch { sel.innerHTML = '<option value="">Could not reach The Blue Alliance</option>'; }
}
$('fMyEv').onchange = e => { if (e.target.value) { $('fEvent').value = e.target.value; loadWebcasts(); } };
$('fTeam').addEventListener('change', () => { loadMyEvents(); loadPast(); });
$('fPast').onchange = e => { if (e.target.value) $('fDemoEvent').value = e.target.value; };
// a screen that copies the pit cannot change the event or demo from Settings (the pit does that)
function lockEventFields() {
  const lk = demoLocked();
  document.querySelectorAll('#dlg [data-p="event"] :is(.modesw button, #fEvent, #fMyEv, #fPast, #fDemoEvent, #fSpeed, #fStart)').forEach(e => { e.disabled = lk; });
  $('fLockNote').hidden = !lk;
}
async function firstStat() {   // is the saved FIRST login any good?
  const el = $('fFStat'); el.textContent = ''; if (!firstLogin()) return;
  if (!window.teamMe?.()) { el.textContent = 'Sign in to your team to use the FIRST login.'; return; }
  el.textContent = 'Checking the saved login...';
  try { const r = await window.teamCall('/api/practice?check=1'); el.textContent = r.ok ? 'Connected to FIRST.' : r.bad ? 'FIRST did not accept this username and token. Check both for typos.' : 'Could not reach FIRST right now.'; } catch { el.textContent = 'Could not check the login right now.'; }
}
$('btnSettings').onclick = () => {
  $('fKey').value = cfg.key; $('fEvent').value = cfg.event; $('fTeam').value = cfg.team;
  $('fStream').value = cfg.stream; $('fNexus').value = cfg.nexus || ''; $('fFU').value = cfg.frcUser || ''; $('fFT').value = cfg.frcTok || ''; firstStat(); $('fGL').value = cfg.greenlight || ''; $('fPoll').value = cfg.poll; $('fAlert').value = cfg.alert;
  setMode(cfg.demo ? 'demo' : 'live'); $('fDemoEvent').value = cfg.demoEvent; $('fSpeed').value = cfg.speed; $('fDemoReal').checked = cfg.demoReal !== false; $('fStart').value = cfg.start;
  lockEventFields();
  $('err').textContent = ''; $('dlg').showModal(); setSTab(!cfg.key ? 'keys' : 'event'); loadWebcasts(); loadPast(); loadMyEvents();
};
$('fWebcasts').onchange = e => { if (e.target.value) $('fStream').value = e.target.value; };
$('fEvent').onchange = $('fKey').onchange = loadWebcasts;
const setSTab = t => { if (t === 'keybinds') kbBuild(); document.querySelectorAll('#dlg .stabs button').forEach(b => b.classList.toggle('on', b.dataset.t === t)); document.querySelectorAll('#dlg [data-p]').forEach(p => { p.hidden = p.dataset.p !== t; }); if (window.scTab) { if (t === 'screens') scTab.start(); else scTab.stop(); } };
document.querySelectorAll('#dlg .stabs button').forEach(b => { b.onclick = () => setSTab(b.dataset.t); });
$('btnCancel').onclick = () => $('dlg').close();
// Switching only the team number: the event's matches, rankings and Nexus data are already loaded, so repaint
// everything for the new team straight away, then fetch the team-specific bits in the background.
function quickTeam() {
  teamStatus = null; nxAlliances = null;
  if (cfg.demo && demo.matches) { const sorted = sortMatches(demo.matches); demo.team = sorted.some(m => sideOf(m, cfg.team)) ? null : num(sorted[0].alliances.red.team_keys[0]); try { demoBuild(); } catch {} }
  if (eventInfo && !cfg.demo) $('title').textContent = eventInfo.name + ' | Team ' + cfg.team;
  window.scoutInvalidate?.(); render(); window.teamSwitched?.();
  const cur = document.querySelector('#viewTabs [data-view].active'); if (cur && cur.dataset.view !== 'match' && VIEWS[cur.dataset.view]) VIEWS[cur.dataset.view]();   // reopen the open tab so it redraws for the new team
  if (!cfg.demo) { refresh(); clearInterval(timer); timer = setInterval(refresh, Math.max(10, Number(cfg.poll) || 30) * 1000); }
}
const DATA_KEYS = ['key', 'event', 'team', 'stream', 'nexus', 'frcUser', 'frcTok', 'tpw', 'greenlight', 'poll', 'alert', 'demo', 'demoEvent', 'demoReal', 'speed', 'start'];
const same = (x, y) => (typeof x === 'boolean' || typeof y === 'boolean') ? !!x === !!y : String(x ?? '') === String(y ?? '');   // form fields come back as strings
const onlyTeamChanged = (a, b) => !same(a.team, b.team) && DATA_KEYS.every(k => k === 'team' || same(a[k], b[k])) && (b.demo ? !!demo.matches : !!eventInfo);
$('btnSave').onclick = () => {
  const ev = $('fEvent').value.trim().toLowerCase(), team = $('fTeam').value.replace(/\D/g, '');
  if (!$('fKey').value.trim() || (!ev && !$('fDemo').checked) || !team) { $('err').textContent = $('fKey').value.trim() ? 'Event key and team number are required.' : 'Add your TBA API key in the API keys tab first.'; return; }
  const demoEvent = $('fDemoEvent').value.trim().toLowerCase();
  if ($('fDemo').checked && !demoEvent) { $('err').textContent = 'Pick a past event (or type its key) for demo mode.'; return; }
  let gl = $('fGL').value.trim();
  if (gl && !/^https?:\/\//i.test(gl)) gl = 'http://' + gl;
  window.__prevCfg = Object.assign({}, cfg);
  cfg = Object.assign({}, cfg, { key:$('fKey').value.trim(), event:ev, team, stream:$('fStream').value.trim(), nexus:$('fNexus').value.trim(), frcUser:$('fFU').value.trim(), frcTok:$('fFT').value.trim(), greenlight:gl, poll:$('fPoll').value, alert:$('fAlert').value,
          demo:$('fDemo').checked, demoEvent, demoReal:$('fDemoReal').checked, speed:$('fSpeed').value, start:$('fStart').value });
  const prev = window.__prevCfg || {}; delete window.__prevCfg;
  persist();
  if (onlyTeamChanged(prev, cfg)) { $('dlg').close(); updateGL(); quickTeam(); return; }
  eventInfo = null; lastMatches = []; demo.matches = null; ranks = {}; nx = null; nxMsg = ''; nxAlliances = null; teamStatus = null;
  window.scoutInvalidate?.();
  $('dlg').close(); updateGL(); renderStream(); start();
  if (!same(prev.team, cfg.team)) window.teamSwitched?.();
};
syncOn(LS, () => {
  const j = JSON.parse(localStorage.getItem(LS)); if (!j || typeof j !== 'object') return;
  const D = DATA_KEYS;   // these need a reload of the data
  const dataChanged = D.some(k => j[k] !== cfg[k]), prev = cfg;
  cfg = Object.assign({}, cfg, j); scrOverlay();
  applyLook(); window.pitSync?.();
  if (!dataChanged) return;
  if (onlyTeamChanged(prev, cfg)) { updateGL(); quickTeam(); return; }
  eventInfo = null; lastMatches = []; demo.matches = null; ranks = {}; nx = null; nxMsg = ''; nxAlliances = null; teamStatus = null;
  window.scoutInvalidate?.(); updateGL(); renderStream(); start();
});
// multi-monitor settings, edge lights that skip the seams, and blinking in lockstep across windows
function wallCfg() { return Object.assign({ n:3, align:'top' }, cfg.wall); }
function readSizes() { try { return JSON.parse(localStorage.getItem(SCRSZ) || '{}'); } catch { return {}; } }
function pubScreen() {
  if (!SCR) return;
  try { const z = readSizes(), d = window.devicePixelRatio || 1, me = { w:Math.round(screen.width * d), h:Math.round(screen.height * d) };   // real pixels, so different Windows scaling per monitor still compares fairly
     if (!z[SCR] || z[SCR].w !== me.w || z[SCR].h !== me.h) { z[SCR] = me; localStorage.setItem(SCRSZ, JSON.stringify(z)); } } catch {}
}
function scrDims(k) {   // monitor shape in real pixels, turned on its side if that screen is set to portrait
  const z = readSizes()[k] || {}, o = cfg.scr && cfg.scr[k] && cfg.scr[k].orient;
  let w = z.w || 1920, h = z.h || 1080;
  if ((o === 'port' && w > h) || (o === 'land' && h > w)) [w, h] = [h, w];
  return { w, h };
}
// where the monitors sit: rectangles in real pixels that touch but never overlap (like Windows display settings)
const rOver = (a, b) => a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1;
const rTouch = (a, b) => { const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y); return (Math.abs(ox) <= 2 && oy > 2) || (Math.abs(oy) <= 2 && ox > 2); };
function snapTo(r, others, thr) {   // the closest free spot against the side of another screen; close to lined up becomes exactly lined up
  let best = null;
  const slide = (v, len, q, ql) => { const m = Math.min(len, ql) * .1; let o = Math.max(q - len + m, Math.min(q + ql - m, v)), d = thr; const at = o; [q, q + ql - len, q + (ql - len) / 2].forEach(t => { if (Math.abs(t - at) < d) { d = Math.abs(t - at); o = t; } }); return o; };
  others.forEach(q => {
    const y = slide(r.y, r.h, q.y, q.h), x = slide(r.x, r.w, q.x, q.w);
    [[q.x - r.w, y], [q.x + q.w, y], [x, q.y - r.h], [x, q.y + q.h]].forEach(([cx, cy]) => {
      const c = { ...r, x:Math.round(cx), y:Math.round(cy) }, d = Math.hypot(cx - r.x, cy - r.y);
      if ((!best || d < best.d) && !others.some(o => rOver(c, o))) best = { ...c, d };
    });
  });
  return best || r;
}
function settle(rs) {   // close gaps left by a moved or resized screen; groups that touch move together
  const left = rs.slice(), done = [];
  const group = () => { const g = [left.shift()]; for (let i = 0; i < g.length; i++) for (let j = left.length - 1; j >= 0; j--) if (rTouch(g[i], left[j]) && !g.some(o => rOver(o, left[j]))) g.push(left.splice(j, 1)[0]); return g; };
  if (left.length) done.push(...group());
  while (left.length) {
    const g = group(); let best = null;
    if (!g.some(a => done.some(q => rOver(a, q))) && g.some(a => done.some(q => rTouch(a, q)))) { done.push(...g); continue; }
    g.forEach(a => { const c = snapTo(a, done, 0), dx = c.x - a.x, dy = c.y - a.y, d = Math.hypot(dx, dy), m = g.map(o => ({ ...o, x:o.x + dx, y:o.y + dy })); if ((!best || d < best.d) && !m.some(o => done.some(q => rOver(o, q)))) best = { d, m }; });
    if (best) done.push(...best.m); else g.forEach(a => done.push(snapTo(a, done, 0)));
  }
  return done.sort((a, b) => a.id - b.id);
}
function scrRects(n) {
  const w = wallCfg(), ds = Array.from({ length:n }, (_, i) => scrDims(i + 1)), mx = Math.max(...ds.map(d => d.h)), out = [];
  ds.forEach((d, i) => {
    const o = (cfg.scr && cfg.scr[i + 1]) || {}, last = out.reduce((a, r) => !a || r.x + r.w > a.x + a.w ? r : a, null), has = w.free && o.x != null;
    out.push({ id:i + 1, w:d.w, h:d.h, x:has ? +o.x || 0 : last ? last.x + last.w : 0, y:w.free ? (o.y != null ? +o.y || 0 : last ? last.y : 0) : w.align === 'center' ? (mx - d.h) / 2 : w.align === 'bottom' ? mx - d.h : 0 });
  });
  return settle(out);
}
function edgeLayout() {   // the edge lights stay dark wherever another monitor touches this one
  const E = k => document.querySelector('#edgeLights .' + k); if (!E('l')) return;
  const n = Math.min(MAXSCR, +wallCfg().n || 1), rs = SCR && SCR <= n ? scrRects(n) : [], me = rs.find(r => r.id === SCR), cut = { l:[], r:[], t:[], b:[] };
  if (me) rs.forEach(q => {
    if (q === me || !rTouch(me, q)) return;
    const near = (a, b) => Math.abs(a - b) <= 2, part = (a, al, b, bl) => [Math.max(0, (b - a) / al), Math.min(1, (b + bl - a) / al)];
    if (near(q.x + q.w, me.x)) cut.l.push(part(me.y, me.h, q.y, q.h)); else if (near(q.x, me.x + me.w)) cut.r.push(part(me.y, me.h, q.y, q.h));
    else if (near(q.y + q.h, me.y)) cut.t.push(part(me.x, me.w, q.x, q.w)); else if (near(q.y, me.y + me.h)) cut.b.push(part(me.x, me.w, q.x, q.w));
  });
  for (const k in cut) {
    const p = v => (v * 100).toFixed(2) + '%', c = cut[k].filter(v => v[1] > v[0]).sort((a, b) => a[0] - b[0]);
    const m = c.length ? `linear-gradient(to ${k === 'l' || k === 'r' ? 'bottom' : 'right'}, #000 0%, ${c.map(([a, b]) => `#000 ${p(a)}, transparent ${p(a)}, transparent ${p(b)}, #000 ${p(b)}`).join(', ')}, #000 100%)` : '';
    E(k).style.webkitMaskImage = m; E(k).style.maskImage = m;
  }
}
function scrUI() {
  document.body.dataset.screen = SCR || '';
  pubScreen(); edgeLayout();
  if (window.scTab && scTab.open()) scTab.draw();
  window.scIdentPaint?.();
}
function setScr(n) {
  SCR = n;
  try { if (n) sessionStorage.setItem(SCRKEY, String(n)); else sessionStorage.removeItem(SCRKEY); } catch {}
  if (n) { cfg.scr = cfg.scr || {}; cfg.scr[n] = cfg.scr[n] || {}; PER.forEach(k => { if (cfg.scr[n][k] == null) cfg.scr[n][k] = cfg[k]; }); scrOverlay(); }
  else { try { const prev = JSON.parse(localStorage.getItem(LS) || '{}'); cfg.idle = 'field'; PER.forEach(k => { if (prev[k] != null) cfg[k] = prev[k]; }); } catch {} }
  persist(); applyLook();
}
let testT = 0;
const edgeTop = v => { const e = $('edgeLights'); try { if (e.matches(':popover-open')) e.hidePopover(); if (v) e.showPopover(); } catch {} };   // during a test the lights go above the open Settings window
const edgeTest = () => { document.body.classList.add('nqtest'); edgeTop(true); clearTimeout(testT); testT = setTimeout(() => { document.body.classList.remove('nqtest'); edgeTop(false); }, 8000); };
$('sTest').onclick = () => { try { localStorage.setItem('frcTracker.edgetest.v1', String(Date.now())); } catch {} edgeTest(); };
syncOn('frcTracker.edgetest.v1', edgeTest, document.createElement('i'));   // runs even while someone is typing in that window
syncOn(SCRSZ, edgeLayout);

// Screens tab: how many screens, drag them into the order they sit on the desk, and per-screen settings
const wallN = () => (cfg.wall && cfg.wall.n) ? Math.max(1, Math.min(MAXSCR, +cfg.wall.n)) : (SCR ? 3 : 1);
const SCIDENT = 'frcTracker.scrident.v1', SCMAP = 'frcTracker.scrmap.v1', SCSEEN = 'frcTracker.scrseen.v1';
function adoptScr(n) {   // another window renumbered the screens: just take the new number (it already saved the settings)
  SCR = n;
  try { if (n) sessionStorage.setItem(SCRKEY, String(n)); else sessionStorage.removeItem(SCRKEY); } catch {}
  try { const j = JSON.parse(localStorage.getItem(LS) || '{}'); cfg.idle = 'field'; PER.forEach(k => { if (j[k] != null) cfg[k] = j[k]; }); cfg.scr = j.scr || cfg.scr; cfg.wall = j.wall || cfg.wall; } catch {}
  scrOverlay(); applyLook();
}
function sendMap(map) { try { localStorage.setItem(SCMAP, JSON.stringify({ t:Date.now(), map })); } catch {} }
syncOn(SCMAP, () => { try { const m = JSON.parse(localStorage.getItem(SCMAP) || '{}').map || {}; if (m[SCR] != null && m[SCR] !== SCR) adoptScr(m[SCR]); else if (SCR && m.all0) adoptScr(0); } catch {} });
// identify mode: the window with the Screens tab open pings; every window shows its number while pings keep coming
let identUntil = 0;
function seenMark() { if (!SCR) return; try { const z = JSON.parse(localStorage.getItem(SCSEEN) || '{}'); z[SCR] = Date.now(); localStorage.setItem(SCSEEN, JSON.stringify(z)); } catch {} }
function scIdentPaint() {
  const el = $('scIdent'), on = Date.now() < identUntil && wallN() > 1;
  el.hidden = !on; if (!on) return;
  const n = wallN();
  el.querySelector('.num').textContent = SCR ? SCR : '?';
  el.querySelector('.lbl').textContent = SCR ? (SCR > n ? 'Not used (only ' + n + ' screens are set up)' : 'Screen ' + SCR) : 'Which screen is this window on?';
  el.querySelector('.pick').innerHTML = SCR ? '' : Array.from({ length:n }, (_, i) => `<button type="button" data-n="${i + 1}">${i + 1}</button>`).join('');
}
window.scIdentPaint = scIdentPaint;
$('scIdent').addEventListener('click', e => { const b = e.target.closest('[data-n]'); if (b) { setScr(+b.dataset.n); seenMark(); scIdentPaint(); } });
syncOn(SCIDENT, () => { const v = +localStorage.getItem(SCIDENT) || 0; identUntil = v ? Date.now() + 4000 : 0; if (v) seenMark(); scIdentPaint(); });
setInterval(() => { if (identUntil && Date.now() > identUntil) { identUntil = 0; scIdentPaint(); } }, 1000);

const scTab = (() => {
  let sel = 0, timer = 0, drag = null;
  const open = () => $('dlg').open && !document.querySelector('#dlg [data-p="screens"]').hidden;
  const sizes = () => readSizes();
  const seen = () => { try { return JSON.parse(localStorage.getItem(SCSEEN) || '{}'); } catch { return {}; } };
  const dims = scrDims;
  function geom(rs) {   // tiles in the box, keeping real proportions, with room around them to drag into
    const box = $('scWall'), W = box.clientWidth, H = box.clientHeight, x0 = Math.min(...rs.map(r => r.x)), y0 = Math.min(...rs.map(r => r.y)), tw = Math.max(...rs.map(r => r.x + r.w)) - x0, th = Math.max(...rs.map(r => r.y + r.h)) - y0;
    const k = Math.min(W * .92 / tw, H * .8 / th, H * .42 / Math.max(...rs.map(r => r.h))), ox = (W - tw * k) / 2 - x0 * k, oy = (H - th * k) / 2 - y0 * k;
    return { k, ox, oy, tiles:rs.map(r => ({ id:r.id, left:ox + r.x * k + 2, top:oy + r.y * k + 2, w:r.w * k - 4, h:r.h * k - 4 })) };
  }
  function draw() {
    const n = wallN(), box = $('scWall');
    $('scN').querySelectorAll('button').forEach(b => b.classList.toggle('on', +b.dataset.n === n));
    $('scMore').hidden = n < 2; $('scEdge').hidden = n < 2;
    if (sel > n) sel = 0;
    const sn = seen(), now = Date.now();
    if (n < 2) {
      box.innerHTML = '<div class="scmon me" style="left:50%;top:50%;width:200px;height:113px;transform:translate(-50%,-50%);cursor:default"><b>1</b><small class="you">This window</small></div>';
      $('scHint').textContent = 'One screen: nothing else to set up. Pick 2 or more if you run the tracker on several monitors.';
      $('scDet').innerHTML = ''; return;
    }
    box.innerHTML = geom(scrRects(n)).tiles.map(g => {
      const me = g.id === SCR, live = me || (now - (sn[g.id] || 0) < 6000);
      const ori = dims(g.id), port = ori.h > ori.w;
      return `<div class="scmon ${me ? 'me' : ''} ${g.id === sel ? 'sel' : ''} ${live ? '' : 'off'}" data-id="${g.id}" style="left:${g.left}px;top:${g.top}px;width:${g.w}px;height:${g.h}px">
        <b style="font-size:${Math.max(16, Math.min(46, g.h * .45, g.w * .5)).toFixed(0)}px">${g.id}</b><small class="${me ? 'you' : ''}">${me ? 'This window' : live ? (port ? 'Portrait' : 'Open') : 'Not open'}</small></div>`;
    }).join('');
    $('scHint').textContent = SCR ? 'Drag the screens to match your desk: beside, above or below each other. They snap together. Click a screen to change its settings.' : 'This window isn\'t a numbered screen yet. Click the screen it\'s on, then "Use this window".';
    const k = sel;
    if (!k) { $('scDet').innerHTML = ''; return; }
    const o = (cfg.scr && cfg.scr[k]) || {}, ori = o.orient || 'auto';
    $('scDet').innerHTML = `<h3>Screen ${k}${k === SCR ? ' (this window)' : ''}</h3>
      <label>Orientation</label><div class="seg2" data-k="ori"><button type="button" data-v="auto" class="${ori === 'auto' ? 'on' : ''}">Auto</button><button type="button" data-v="land" class="${ori === 'land' ? 'on' : ''}">Landscape</button><button type="button" data-v="port" class="${ori === 'port' ? 'on' : ''}">Portrait</button></div>
      ${k === SCR ? '' : `<div class="scme"><button type="button" data-k="use">Use this window as screen ${k}</button></div>`}`;
  }
  function setN(n) {
    cfg.wall = Object.assign(wallCfg(), { n });
    const map = {};
    if (n < 2) { map.all0 = 1; if (SCR) setScr(0); else { persist(); applyLook(); } }
    else { for (let i = n + 1; i <= MAXSCR; i++) map[i] = 0; if (SCR > n) setScr(0); else { persist(); applyLook(); } }
    sendMap(map); draw();
  }
  $('scN').onclick = e => { const b = e.target.closest('[data-n]'); if (b) setN(+b.dataset.n); };
  $('scDet').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || !sel) return;
    const k = sel; cfg.scr = cfg.scr || {}; cfg.scr[k] = cfg.scr[k] || {};
    if (b.closest('[data-k="ori"]')) { cfg.scr[k].orient = b.dataset.v; persist(); applyLook(); draw(); }
    else if (b.dataset.k === 'use') { setScr(k); seenMark(); draw(); }
  });
  // drag a screen anywhere around the others, like the Windows display settings; the dashed outline shows where it will land
  $('scWall').addEventListener('pointerdown', e => {
    const t = e.target.closest('.scmon[data-id]'); if (!t || drag) return;
    e.preventDefault(); const r = t.getBoundingClientRect(), rs = scrRects(wallN());
    drag = { el:t, id:+t.dataset.id, dx:e.clientX - r.left, dy:e.clientY - r.top, x0:e.clientX, y0:e.clientY, moved:false, rs, g:geom(rs), to:null, ghost:null };
    t.setPointerCapture(e.pointerId);
  });
  $('scWall').addEventListener('pointermove', e => {
    if (!drag) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 5) return;
    const W = $('scWall'), box = W.getBoundingClientRect(), { g, el } = drag, me = drag.rs.find(r => r.id === drag.id);
    if (!drag.moved) { drag.moved = true; el.classList.add('drag'); drag.ghost = document.createElement('div'); drag.ghost.className = 'scghost'; W.append(drag.ghost); }
    const x = Math.max(0, Math.min(W.clientWidth - el.offsetWidth, e.clientX - box.left - W.clientLeft - drag.dx)), y = Math.max(0, Math.min(W.clientHeight - el.offsetHeight, e.clientY - box.top - W.clientTop - drag.dy));
    const to = drag.to = snapTo({ ...me, x:(x - 2 - g.ox) / g.k, y:(y - 2 - g.oy) / g.k }, drag.rs.filter(r => r !== me), 12 / g.k);
    const tl = g.ox + to.x * g.k + 2, tt = g.oy + to.y * g.k + 2, near = Math.hypot(tl - x, tt - y) < 14;   // close enough: the screen itself jumps into place
    el.style.left = (near ? tl : x) + 'px'; el.style.top = (near ? tt : y) + 'px';
    drag.ghost.style.cssText = `left:${tl}px;top:${tt}px;width:${el.offsetWidth}px;height:${el.offsetHeight}px`;
  });
  const end = () => {
    if (!drag) return; const d = drag; drag = null;
    if (!d.moved) { sel = sel === d.id ? 0 : d.id; draw(); return; }
    cfg.scr = cfg.scr || {};
    settle(d.rs.map(r => r.id === d.id ? d.to : r)).forEach(r => { cfg.scr[r.id] = Object.assign({}, cfg.scr[r.id], { x:Math.round(r.x), y:Math.round(r.y) }); });
    cfg.wall = Object.assign(wallCfg(), { n:wallN(), free:true }); persist(); applyLook();
    sel = d.id; draw();
  };
  $('scWall').addEventListener('pointerup', end); $('scWall').addEventListener('pointercancel', end);
  function tick() {   // keep the other windows showing their numbers, and notice which ones are open
    if (!open()) { stop(); return; }
    try { localStorage.setItem(SCIDENT, String(Date.now())); } catch {}
    identUntil = Date.now() + 4000; seenMark(); scIdentPaint();
    if (!drag) draw();
  }
  function start() {
    if (timer) return; tick(); timer = setInterval(tick, 1500); }
  function stop() { clearInterval(timer); timer = 0; try { localStorage.setItem(SCIDENT, '0'); } catch {} identUntil = 0; scIdentPaint(); }
  $('dlg').addEventListener('close', stop);
  return { open, draw, start, stop };
})();
window.scTab = scTab;
let oriT = 0; addEventListener('resize', () => { clearTimeout(oriT); oriT = setTimeout(() => { pubScreen(); if ((isPort() ? 'port' : 'land') !== document.body.dataset.orient) applyLook(); else edgeLayout(); }, 250); });
// Every blinking thing runs off the wall clock, so all windows on this computer blink in the same instant.
const BLINKS = { edge:700, lampblink:450, warnblink:700 };
function syncAnim(a) { const d = BLINKS[a.animationName]; if (!d || a.playState !== 'running') return;
  const want = Date.now() % d, cur = (a.currentTime || 0) % d, diff = Math.abs(want - cur);
  if (diff > 20 && diff < d - 20) a.currentTime = want; }
function syncBlinks() { if (document.hidden) return; try { document.getAnimations().forEach(syncAnim); } catch {} }
// line each blink up with the clock the moment it starts, instead of scanning every animation on the page all the time
document.addEventListener('animationstart', e => { if (BLINKS[e.animationName]) try { e.target.getAnimations().forEach(syncAnim); } catch {} }, true);
setInterval(syncBlinks, 10000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) syncBlinks(); });

$('btnRefresh').onclick = () => { if (scoutOpen) window.scoutReload?.(); else if (window.pitIsOpen?.()) window.pitReload?.(); else refresh(); };

// Purple Warehouse sign-in: send the user to TPW, read the key back from the redirect
function tpwConnect() {
  if (!/^https?:$/.test(location.protocol)) { $('tpsMsg').textContent = 'Open the tracker from a web address (for example by double-clicking Start-Royal-Event-Monitor.bat) first. Purple Warehouse has to redirect back to a real address, not a file.'; return; }
  // Query style, so a plain local server (python http.server) can serve the page that TPW sends you back to.
  const req = { site:location.hostname, redirect:location.origin + location.pathname + '?tpwauth=<DATA>', scopes:['tps.entry.get', 'tpw.teamNumber'] };
  // Base64 can contain "/" or "+", and a "/" in the path makes TPW answer "Not Found". Spaces are legal JSON whitespace, so shift until it is only letters and digits.
  const j = JSON.stringify(req); let b = null;
  for (let pad = 0; pad < 300 && !b; pad++) { const t = '{' + ' '.repeat(pad) + j.slice(1), x = btoa(t + ' '.repeat((3 - t.length % 3) % 3)); if (/^[A-Za-z0-9]+$/.test(x)) b = x; }
  location.href = 'https://thepurplewarehouse.com/scouting/auth/generate/' + (b || encodeURIComponent(btoa(j)));
}
$('btnTPW').onclick = tpwConnect;
window.tpwJustReturned = false; window.tpwMsg = '';
(function tpwReturn() {
  const m = /^\/auth\/(.+)$/.exec(location.pathname) || /[?&#]tpwauth=([^&#]*)/.exec(location.search + location.hash); if (!m) return;
  window.tpwJustReturned = true;
  history.replaceState(null, '', /\/auth\//.test(location.pathname) ? '/' : location.pathname);   // keep the key out of the address bar / history
  let step = 'start';
  try {
    const rawIn = m[1];
    if (/^(<|%3C)DATA(>|%3E)$/i.test(rawIn)) throw new Error('TPW sent back the literal text <DATA> instead of the key data');
    step = 'decode';
    let raw = decodeURIComponent(rawIn).replace(/ /g, '+').replace(/-/g, '+').replace(/_/g, '/'); while (raw.length % 4) raw += '=';
    const d = JSON.parse(atob(raw)), det = d && d.body && d.body.details;
    step = 'save';
    if (d.success && det && det.key) { cfg.tpw = det.key; persist(); showToast('Purple Warehouse connected' + (det.teamNumber ? ' for team ' + det.teamNumber : '') + '.', true); window.scoutInvalidate?.(); window.tpwMsg = 'Purple Warehouse connected. Your key is saved.'; }
    else if (d.success && det && !det.key) { window.tpwMsg = 'Purple Warehouse approved the sign-in' + (det.teamNumber ? ' for team ' + det.teamNumber : '') + ' but sent back no API key (key: null). This is a bug on Purple Warehouse\'s server: its sign-in page leaves out a required setting, so every key it tries to make fails to save. Nothing is wrong with your account. Once the TPW team fixes it, press Connect again, or paste a key below.'; showToast(window.tpwMsg); }
    else { showToast('Purple Warehouse sign-in was cancelled or rejected. No key was saved.'); window.tpwMsg = 'Purple Warehouse sign-in was cancelled or rejected. No key was saved.'; }
  } catch (e) { showToast('Could not read the Purple Warehouse sign-in response (' + step + ': ' + (e && e.message || e) + '). Paste the key manually in Choose data sources instead.'); window.tpwMsg = 'Could not read the Purple Warehouse response (' + step + ': ' + (e && e.message || e) + '). Paste the key manually instead.'; console.error('TPW auth', e); }
})();

applyLook();
updateGL();
renderStream();
if (cfg.key && cfg.team && (cfg.demo ? cfg.demoEvent : cfg.event)) start(); else $('btnSettings').click();
if (window.tpwJustReturned) addEventListener('load', () => { if (window.scoutApps) { window.scoutApps.open('tpw'); $('tpsMsg').textContent = window.tpwMsg; } });   // show the scouting menu (toasts hide behind dialogs)

