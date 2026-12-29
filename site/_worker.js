// Royal Event Monitor: team login and team data. Runs on Cloudflare Pages with a D1 database bound as DB.
// Teams (access keys) are managed at /admin (admin.html) through the /api/admin/* routes below.
// Those routes need the Cloudflare secret ADMIN_TOKEN (16+ characters) sent as "Authorization: Bearer <ADMIN_TOKEN>".

const SHARED_KEYS = new Set(['__shared', 'frcTracker.live.v1', 'frcTracker.robot.v1', 'frcTracker.status.v1', 'frcTracker.pick.v1', 'frcTracker.drive.v1', 'frcTracker.show.v1', 'frcChecklist', 'frcBatteries', 'frcBatStyle', 'frcPit.layouts.v1', 'frcStaff.v1', 'frcTracker.qrscout.v1', 'frcTracker.scoutApps.v1', 'frcTracker.otherApp.v1', 'frcTracker.pitScout.v1', 'frcTracker.practice.v1']);
const TEAM_ONLY_KEYS = new Set(['frcTracker.pitScout.v1', 'frcTracker.pick.v1', 'frcTracker.qrscout.v1', 'frcTracker.otherApp.v1']);   // scouting data: never sent to family sign-ins
const LIVE_KEY = 'frcTracker.live.v1';   // the pit screen's live state: changes all the time, so it never goes in the activity feed and can't be undone
const TEAM_KEY = '__team';               // activity rows written by team tools (pit person, sign-outs)
const UNDO_MAX = 200000;                 // before/after copies are only kept for items up to this size
const MAX_VALUE = 900000;          // bytes per saved item
const SESSION_DAYS = 60;
// pages an admin can lock to read-only, and the saved items each one writes (the live pit screen and shared settings are never locked)
const PAGE_KEYS = { tracker: ['frcTracker.status.v1', 'frcTracker.practice.v1'], pitmap: ['frcPit.layouts.v1'], data: ['frcTracker.pick.v1', 'frcTracker.qrscout.v1', 'frcTracker.scoutApps.v1', 'frcTracker.otherApp.v1', 'frcTracker.pitScout.v1'], schedule: ['frcTracker.drive.v1', 'frcStaff.v1'], tasks: ['frcChecklist'], batteries: ['frcBatteries'], robot: ['frcTracker.robot.v1'], showcase: ['frcTracker.show.v1'], team: [] };
const PAGE_NAMES = Object.keys(PAGE_KEYS);
// features an admin can switch off for the whole team: same keys as FEATURES in app.js. Stored in team_locks as 'feat:<key>', so they reach every device with the page locks.
const FEATURE_NAMES = { pit:'Pit Map', scout:'Data', bat:'Batteries', chk:'Checklists', drive:'Schedule', bot:'Robot Stats', show:'Showcase', prac:'Practice view', alerts:'Queue alerts', cheer:'Celebrations', bump:'Bumper swap notice', attract:'Showcase between matches', sound:'Queue chime' };
const KEY_PAGE = {}; for (const pg of PAGE_NAMES) for (const k of PAGE_KEYS[pg]) KEY_PAGE[k] = pg;
const isAdm = s => !!s && s.kind !== 'family' && !!s.admin;
const ADMIN_ONLY = () => json({ error: 'Admins only.' }, 403);
const MAX_FAILS = 8, FAIL_WINDOW = 15 * 60 * 1000;

let ready = null;
const setup = db => ready || (ready = (async () => {
  await db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS teams (team TEXT PRIMARY KEY, token TEXT NOT NULL)'),
    db.prepare('CREATE TABLE IF NOT EXISTS sessions (sid TEXT PRIMARY KEY, team TEXT NOT NULL, name TEXT NOT NULL, exp INTEGER NOT NULL)'),
    db.prepare('CREATE TABLE IF NOT EXISTS members (team TEXT NOT NULL, name_id TEXT NOT NULL, name TEXT NOT NULL, last_seen INTEGER NOT NULL, PRIMARY KEY (team, name_id))'),
    db.prepare('CREATE TABLE IF NOT EXISTS team_data (team TEXT NOT NULL, k TEXT NOT NULL, v TEXT NOT NULL, ts INTEGER NOT NULL, by_name TEXT, PRIMARY KEY (team, k))'),
    db.prepare('CREATE INDEX IF NOT EXISTS team_data_ts ON team_data (team, ts)'),
    db.prepare('CREATE TABLE IF NOT EXISTS fails (ip TEXT PRIMARY KEY, n INTEGER NOT NULL, since INTEGER NOT NULL)'),
    db.prepare('CREATE TABLE IF NOT EXISTS activity (id INTEGER PRIMARY KEY AUTOINCREMENT, team TEXT NOT NULL, ts INTEGER NOT NULL, name TEXT NOT NULL, k TEXT NOT NULL, text TEXT NOT NULL)'),
    db.prepare('CREATE INDEX IF NOT EXISTS activity_team_id ON activity (team, id)'),
    db.prepare('CREATE INDEX IF NOT EXISTS activity_team_ts ON activity (team, ts)'),
    // Purple Warehouse access token per team. Only this server ever reads it; no route sends it back to a browser.
    db.prepare('CREATE TABLE IF NOT EXISTS tpw_login (team TEXT PRIMARY KEY, token TEXT NOT NULL, set_by TEXT NOT NULL, set_at INTEGER NOT NULL)'),
    // FieldScout read-only key per team and event, plus the server it was saved for. Never sent back to a browser.
    db.prepare('CREATE TABLE IF NOT EXISTS fieldscout_login (team TEXT NOT NULL, event TEXT NOT NULL, origin TEXT NOT NULL, token TEXT NOT NULL, PRIMARY KEY (team, event))'),
    db.prepare('CREATE TABLE IF NOT EXISTS presence (team TEXT NOT NULL, name_id TEXT NOT NULL, name TEXT NOT NULL, seen INTEGER NOT NULL, view TEXT NOT NULL, PRIMARY KEY (team, name_id))'),
    // who the pit person is (one per team): their devices publish the live screen, everyone else follows it
    // invite links: open one and you are signed in as that name, read-only (family)
    db.prepare('CREATE TABLE IF NOT EXISTS invites (id INTEGER PRIMARY KEY AUTOINCREMENT, team TEXT NOT NULL, name TEXT NOT NULL, token TEXT NOT NULL UNIQUE, created_by TEXT NOT NULL, created_at INTEGER NOT NULL, last_used_at INTEGER, uses INTEGER NOT NULL DEFAULT 0, revoked INTEGER NOT NULL DEFAULT 0)'),
    db.prepare('CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY AUTOINCREMENT, team TEXT NOT NULL, to_name_id TEXT, text TEXT NOT NULL, from_name TEXT NOT NULL, created_at INTEGER NOT NULL)'),
    db.prepare('CREATE INDEX IF NOT EXISTS messages_team ON messages (team, id)'),
    db.prepare('CREATE TABLE IF NOT EXISTS team_locks (team TEXT NOT NULL, page TEXT NOT NULL, locked INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (team, page))'),
    db.prepare('CREATE TABLE IF NOT EXISTS team_pit (team TEXT PRIMARY KEY, name_id TEXT NOT NULL, name TEXT NOT NULL, set_by TEXT NOT NULL, set_at INTEGER NOT NULL)'),
  ]);
  // version number per saved item, used so two computers can never silently overwrite each other
  const cols = (await db.prepare("SELECT name FROM pragma_table_info('team_data')").all()).results.map(r => r.name);
  if (!cols.includes('ver')) await db.prepare('ALTER TABLE team_data ADD COLUMN ver INTEGER NOT NULL DEFAULT 1').run();
  const tcols = (await db.prepare("SELECT name FROM pragma_table_info('teams')").all()).results.map(r => r.name);
  if (!tcols.includes('created_at')) await db.prepare('ALTER TABLE teams ADD COLUMN created_at INTEGER').run();
  const acols = (await db.prepare("SELECT name FROM pragma_table_info('activity')").all()).results.map(r => r.name);
  for (const c of ['before', 'after', 'undone']) if (!acols.includes(c)) await db.prepare('ALTER TABLE activity ADD COLUMN ' + c + ' TEXT').run();
  const pcols = (await db.prepare("SELECT name FROM pragma_table_info('presence')").all()).results.map(r => r.name);
  const ptcols = (await db.prepare("SELECT name FROM pragma_table_info('team_pit')").all()).results.map(r => r.name);
  if (!ptcols.includes('device')) await db.prepare('ALTER TABLE team_pit ADD COLUMN device TEXT').run();
  if (!pcols.includes('role')) await db.prepare('ALTER TABLE presence ADD COLUMN role TEXT').run();
  const scols = (await db.prepare("SELECT name FROM pragma_table_info('sessions')").all()).results.map(r => r.name);
  if (!scols.includes('kind')) await db.prepare('ALTER TABLE sessions ADD COLUMN kind TEXT').run();   // null = full team member, 'family' = read-only
  if (!scols.includes('inv')) await db.prepare('ALTER TABLE sessions ADD COLUMN inv INTEGER').run();
  if (!tcols.includes('label')) await db.prepare('ALTER TABLE teams ADD COLUMN label TEXT').run();
  if (!tcols.includes('admin_key')) await db.prepare('ALTER TABLE teams ADD COLUMN admin_key TEXT').run();   // stored encrypted (enc1:); admins can reveal it in the Admin tab, only GET /api/tadmin/key returns it
  const icols = (await db.prepare("SELECT name FROM pragma_table_info('invites')").all()).results.map(r => r.name);
  if (!icols.includes('token_h')) await db.prepare('ALTER TABLE invites ADD COLUMN token_h TEXT').run();   // SHA-256 of the link token, used to look it up while token itself is stored encrypted
  await db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS invites_token_h ON invites (token_h)').run();
  if (!scols.includes('admin')) await db.prepare('ALTER TABLE sessions ADD COLUMN admin INTEGER NOT NULL DEFAULT 0').run();
  // admin account = a member flagged admin: signing in as them asks for the admin key on a second screen
  const mcols = (await db.prepare("SELECT name FROM pragma_table_info('members')").all()).results.map(r => r.name);
  if (!mcols.includes('admin')) {
    await db.prepare('ALTER TABLE members ADD COLUMN admin INTEGER NOT NULL DEFAULT 0').run();
    await db.prepare('UPDATE members SET admin = 1 WHERE EXISTS (SELECT 1 FROM sessions s WHERE s.team = members.team AND lower(s.name) = members.name_id AND s.admin = 1)').run();
  }
})().catch(e => { ready = null; throw e; }));

const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const sha = async s => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const same = async (a, b) => { const x = await sha(a), y = await sha(b); return crypto.subtle.timingSafeEqual(x, y); };
const te = s => new TextEncoder().encode(s);
const hex = u => Array.from(u, b => b.toString(16).padStart(2, '0')).join('');
// ---- secrets at rest. Session ids are stored as a SHA-256 hash ("h1:" + hex); team tokens, admin keys, invite links and the saved
// Purple Warehouse / FieldScout keys are stored AES-GCM encrypted ("enc1:" + base64 of iv + ciphertext) with a key derived (HKDF) from the
// ADMIN_TOKEN secret. Rows written before this change are plain text and still work; they are converted on first use and by migrate().
// If ADMIN_TOKEN is ever changed, the encrypted values can no longer be read (see HANDOFF). With no ADMIN_TOKEN, values stay plain text. ----
const hid = async s => 'h1:' + hex(await sha(s));
const SEALED = 'enc1:';
let keyCache = null;
async function dataKey(env) {
  const tok = env && env.ADMIN_TOKEN ? String(env.ADMIN_TOKEN) : '';
  if (tok.length < 16) return null;
  if (keyCache && keyCache.tok === tok) return keyCache.key;
  const base = await crypto.subtle.importKey('raw', te(tok), 'HKDF', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: te('rem-secrets-v1'), info: te('aes-gcm-at-rest') }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  keyCache = { tok, key };
  return key;
}
async function seal(env, plain, ctx) {
  const key = await dataKey(env);
  if (plain == null || !key) return plain;
  const iv = new Uint8Array(12); crypto.getRandomValues(iv);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: te(ctx) }, key, te(String(plain))));
  const all = new Uint8Array(12 + ct.length); all.set(iv); all.set(ct, 12);
  let bin = ''; for (let i = 0; i < all.length; i++) bin += String.fromCharCode(all[i]);
  return SEALED + btoa(bin);
}
// plain text (old rows) comes back unchanged; null when an encrypted value can't be read
async function unseal(env, stored, ctx) {
  if (typeof stored !== 'string' || !stored.startsWith(SEALED)) return stored == null ? null : stored;
  const key = await dataKey(env);
  if (!key) return null;
  try {
    const raw = Uint8Array.from(atob(stored.slice(SEALED.length)), c => c.charCodeAt(0));
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.slice(0, 12), additionalData: te(ctx) }, key, raw.slice(12)));
  } catch { return null; }
}
const isSealed = v => typeof v === 'string' && v.startsWith(SEALED);
// one-time (per server start) idempotent conversion of old plain-text rows. Never deletes anything; each update only matches the exact old value.
let migrated = null;
const migrate = env => migrated || (migrated = (async () => {
  const db = env.DB, canSeal = !!(await dataKey(env));
  const run = async stmts => { for (let i = 0; i < stmts.length; i += 40) await db.batch(stmts.slice(i, i + 40)); };
  for (let pass = 0; pass < 20; pass++) {
    const st = [];
    for (const r of (await db.prepare("SELECT sid FROM sessions WHERE sid NOT LIKE 'h1:%' LIMIT 200").all()).results) st.push(db.prepare('UPDATE sessions SET sid = ? WHERE sid = ?').bind(await hid(r.sid), r.sid));
    for (const r of (await db.prepare('SELECT id, team, token FROM invites WHERE token_h IS NULL LIMIT 100').all()).results) {
      const tok = isSealed(r.token) ? await unseal(env, r.token, 'invites.token:' + r.team) : r.token;
      if (tok == null) continue;
      st.push(db.prepare('UPDATE invites SET token_h = ?, token = ? WHERE id = ? AND token_h IS NULL AND token = ?').bind(await hid(tok), canSeal ? await seal(env, tok, 'invites.token:' + r.team) : tok, r.id, r.token));
    }
    if (canSeal) {
      for (const r of (await db.prepare("SELECT team, token, admin_key FROM teams WHERE token NOT LIKE 'enc1:%' OR (admin_key IS NOT NULL AND admin_key NOT LIKE 'enc1:%') LIMIT 100").all()).results) {
        if (!isSealed(r.token)) st.push(db.prepare('UPDATE teams SET token = ? WHERE team = ? AND token = ?').bind(await seal(env, r.token, 'teams.token:' + r.team), r.team, r.token));
        if (r.admin_key != null && !isSealed(r.admin_key)) st.push(db.prepare('UPDATE teams SET admin_key = ? WHERE team = ? AND admin_key = ?').bind(await seal(env, r.admin_key, 'teams.admin_key:' + r.team), r.team, r.admin_key));
      }
      for (const r of (await db.prepare("SELECT team, token FROM tpw_login WHERE token NOT LIKE 'enc1:%' LIMIT 100").all()).results) st.push(db.prepare('UPDATE tpw_login SET token = ? WHERE team = ? AND token = ?').bind(await seal(env, r.token, 'tpw_login.token:' + r.team), r.team, r.token));
      for (const r of (await db.prepare("SELECT team, event, token FROM fieldscout_login WHERE token NOT LIKE 'enc1:%' LIMIT 100").all()).results) st.push(db.prepare('UPDATE fieldscout_login SET token = ? WHERE team = ? AND event = ? AND token = ?').bind(await seal(env, r.token, 'fieldscout_login.token:' + r.team), r.team, r.event, r.token));
    }
    if (!st.length) break;
    await run(st);
  }
})().catch(e => { migrated = null; console.log('secret migration will retry: ' + (e && e.message)); }));
const rid = () => { const a = new Uint8Array(24); crypto.getRandomValues(a); return Array.from(a, b => b.toString(16).padStart(2, '0')).join(''); };

// the pit person (only counted while they are still a team member)
const pitQuery = (db, team) => db.prepare('SELECT p.name_id, p.name, p.set_at, p.device FROM team_pit p JOIN members m ON m.team = p.team AND m.name_id = p.name_id WHERE p.team = ?').bind(team);
// pit person + whether one of their team-mode screens is online right now (presence rows: {name_id, role, seen})
const pitInfo = (p, pres, now) => {
  if (!p) return null;
  const mine = (pres || []).filter(o => o.name_id === p.name_id && o.role !== 'family' && o.seen > now - 150000).map(o => o.seen);
  return { name_id: p.name_id, name: p.name, set_at: p.set_at, device: p.device || null, online: mine.length > 0, seen: mine.length ? Math.max(...mine) : null };
};
const membersQuery = (db, team, now) => db.prepare(`SELECT m.name_id, m.name,
  MAX(m.last_seen, COALESCE((SELECT MAX(p.seen) FROM presence p WHERE p.team = m.team AND (p.name_id = m.name_id OR p.name_id = m.name_id || char(1) || 'f')), 0)) AS last_seen,
  (SELECT COUNT(*) FROM sessions s WHERE s.team = m.team AND lower(s.name) = m.name_id AND s.exp > ?) AS devices,
  COALESCE((SELECT MAX(s.admin) FROM sessions s WHERE s.team = m.team AND lower(s.name) = m.name_id AND s.exp > ? AND s.kind IS NULL), 0) AS admin
  FROM members m WHERE m.team = ? ORDER BY m.name`).bind(now, now, team);

// messages for one person: addressed to them or to everyone, newest first, last 50
const msgsFor = async (db, team, nameId, since) => (await db.prepare('SELECT id, to_name_id, text, from_name, created_at FROM messages WHERE team = ? AND id > ? AND (to_name_id IS NULL OR to_name_id = ?) ORDER BY id DESC LIMIT 50').bind(team, since, nameId).all()).results.map(x => ({ id: x.id, all: x.to_name_id == null, text: x.text, from: x.from_name, at: x.created_at }));

// count a wrong guess against this address (shared with the team-login limit)
async function bumpFail(db, ip, f, now) {
  const fresh = !f || now - f.since >= FAIL_WINDOW;
  await db.prepare('INSERT INTO fails (ip, n, since) VALUES (?, 1, ?) ON CONFLICT(ip) DO UPDATE SET n = ' + (fresh ? '1' : 'n + 1') + ', since = ' + (fresh ? '?' : 'since')).bind(...(fresh ? [ip, now, now] : [ip, now])).run();
}
const validKey = k => typeof k === 'string' && k.length >= 6 && k.length <= 64 && !/\s/.test(k);
const locksFor = async (db, team) => { const o = {}; for (const r of (await db.prepare('SELECT page, locked FROM team_locks WHERE team = ?').bind(team).all()).results) if (r.locked) o[r.page] = 1; return o; };
const adminLog = (db, team, name, text, now) => db.prepare('INSERT INTO activity (team, ts, name, k, text) VALUES (?, ?, ?, ?, ?)').bind(team, now, name, TEAM_KEY, 'Admin: ' + text);

async function auth(req, env) {
  const m = /^Bearer ([a-f0-9]{48})$/.exec(req.headers.get('authorization') || '');
  if (!m) return null;
  const h = await hid(m[1]);
  let s = await env.DB.prepare('SELECT team, name, exp, kind, inv, admin FROM sessions WHERE sid = ?').bind(h).first();
  if (!s) {   // a session made before ids were hashed: still valid, and converted now
    s = await env.DB.prepare('SELECT team, name, exp, kind, inv, admin FROM sessions WHERE sid = ?').bind(m[1]).first();
    if (s) await env.DB.prepare('UPDATE sessions SET sid = ? WHERE sid = ?').bind(h, m[1]).run();
  }
  if (!s || s.exp < Date.now()) return null;
  s.sidKey = h;
  return s;
}

// Ask Purple Warehouse for something with the team's access token. Their API routes take ?team=&token= directly
// (middleware/requireScoutingAuth.ts in their code), so no login session has to be kept.
const TPW = 'https://thepurplewarehouse.com';
async function tpwGet(env, path, team, token, cacheSecs) {
  const target = `${TPW}${path}?team=${encodeURIComponent(team)}&token=${encodeURIComponent(token)}`;
  const base = (env && env.TPW_BASE) || '';   // only set for local testing
  const u = base ? target.replace(TPW, base) : target;
  // short cache so several screens at one event don't each ask Purple Warehouse every minute
  const ck = cacheSecs && typeof caches !== 'undefined' ? new Request('https://tpw-cache.invalid/' + team + '/' + (await sha(token + path)).slice(0, 8).join('-')) : null;
  if (ck) { const hit = await caches.default.match(ck); if (hit) return hit.json(); }
  let r, text;
  try {
    const ac = new AbortController(), to = setTimeout(() => ac.abort(), 10000);
    r = await fetch(u, { headers: { accept: 'application/json', 'user-agent': 'RoyalEventMonitor/1 (FRC 5842)' }, signal: ac.signal });
    clearTimeout(to); text = await r.text();
  } catch (e) { return { ok: false, error: 'Could not reach Purple Warehouse (' + (e && e.name === 'AbortError' ? 'timed out' : 'network error') + ').' }; }
  let d = null; try { d = JSON.parse(text); } catch {}
  if (!d) return { ok: false, error: r.ok ? 'Purple Warehouse sent back a page instead of data. The access token or team number may be wrong.' : 'Purple Warehouse error ' + r.status + '.' };
  if (d.success === false) return { ok: false, error: 'Purple Warehouse said: ' + String((d.error && d.error.message) || 'not allowed').replace(/<[^>]*>/g, '').slice(0, 200) };
  const out = { ok: true, data: d, at: Date.now() };
  if (ck) await caches.default.put(ck, new Response(JSON.stringify(out), { headers: { 'cache-control': 'max-age=' + cacheSecs, 'content-type': 'application/json' } }));
  return out;
}

// Only https://docs.google.com/spreadsheets/d/e/<id>/pub?output=csv, rebuilt from its parts so nothing else gets through.
const SHEET_MAX = 1500000;
function sheetUrl(text) {
  let u; try { u = new URL(String(text)); } catch { return ''; }
  const m = /^\/spreadsheets\/d\/e\/([\w-]{20,200})\/pub$/.exec(u.pathname);
  if (u.protocol !== 'https:' || u.hostname !== 'docs.google.com' || u.port || u.username || u.password || !m || u.searchParams.get('output') !== 'csv') return '';
  const gid = u.searchParams.get('gid');
  return 'https://docs.google.com/spreadsheets/d/e/' + m[1] + '/pub?output=csv' + (/^\d{1,12}$/.test(gid || '') ? '&gid=' + gid + '&single=true' : '');
}
async function sheetGet(target) {
  const bad = error => ({ error }), ac = new AbortController(), to = setTimeout(() => ac.abort(), 8000);
  try {
    let at = target, r;
    for (let hop = 0; ; hop++) {
      r = await fetch(at, { redirect: 'manual', signal: ac.signal });
      if (r.status < 300 || r.status > 399) break;
      const next = new URL(r.headers.get('location') || '', at);   // Google sends the file from googleusercontent.com
      if (hop >= 3 || next.protocol !== 'https:' || next.port || !(next.hostname === 'docs.google.com' || next.hostname.endsWith('.googleusercontent.com'))) return bad('That sheet is not published to the web.');
      at = next.toString();
    }
    if (!r.ok || !/^text\/csv\b/i.test(r.headers.get('content-type') || '')) return bad('That sheet is not published to the web as CSV.');
    const rd = r.body.getReader(), dec = new TextDecoder(); let size = 0, csv = '';
    for (;;) {
      const { done, value } = await rd.read(); if (done) break;
      size += value.byteLength;
      if (size > SHEET_MAX) { await rd.cancel(); return bad('That sheet is too big.'); }
      csv += dec.decode(value, { stream: true });
    }
    return { csv: csv + dec.decode() };
  } catch { return bad('Could not reach Google Sheets.'); }
  finally { clearTimeout(to); }
}

// family links never get the team's API keys. They see VIA_SERVER in place of a key and read TBA and Nexus through /api/proxy.
const VIA_SERVER = 'via-server';
const FAMILY_PLAIN = ['event', 'greenlight', 'stream', 'features', 'tc1', 'tc2'];   // the only shared settings copied to a family link
function familyShared(v) {
  let j = null; try { j = JSON.parse(v); } catch {}
  j = j || {};
  const out = {};
  for (const f of FAMILY_PLAIN) if (j[f] != null) out[f] = j[f];
  out.key = j.key ? VIA_SERVER : ''; out.nexus = j.nexus ? VIA_SERVER : ''; out.tpw = '';
  return JSON.stringify(out);
}
// fixed hosts, and only the paths the site itself reads
const EV = '\\d{4}[a-z0-9]{1,20}', TEAMP = 'frc\\d{1,5}';
const PROXY = {
  tba: { field: 'key', header: 'X-TBA-Auth-Key', base: 'https://www.thebluealliance.com/api/v3', env: 'TBA_BASE', paths: [
    new RegExp('^/event/' + EV + '(/(simple|matches|rankings|oprs|teams|teams/simple))?$'),
    new RegExp('^/team/' + TEAMP + '(/(simple|awards|years_participated|events|events/simple|events/\\d{4}/simple|matches/\\d{4}/simple|media/\\d{4}|event/' + EV + '/status))?$') ] },
  nexus: { field: 'nexus', header: 'Nexus-Api-Key', base: 'https://frc.nexus/api/v1', env: 'NEXUS_BASE', paths: [new RegExp('^/event/' + EV + '(/(alliances|map|pits|inspection))?$')] },
};
async function proxyGet(env, team, which, path) {
  const p = PROXY[which];
  if (!p || !p.paths.some(re => re.test(path))) return json({ error: 'Not found.' }, 404);
  const row = await env.DB.prepare('SELECT v FROM team_data WHERE team = ? AND k = ?').bind(team, '__shared').first();
  let key = ''; try { key = String(JSON.parse(row.v)[p.field] || ''); } catch {}
  if (!key || key === VIA_SERVER) return json({ error: 'Your team has not saved that key.' }, 404);
  // short cache so a stand full of family phones does not use up the team's key
  const ck = typeof caches !== 'undefined' ? new Request('https://proxy-cache.invalid/' + team + '/' + (await sha(key + which + path)).slice(0, 8).join('-')) : null;
  if (ck) { const hit = await caches.default.match(ck); if (hit) return json(await hit.json()); }
  let r, data;
  try {
    const ac = new AbortController(), to = setTimeout(() => ac.abort(), 10000);
    r = await fetch((env[p.env] || p.base) + path, { headers: { accept: 'application/json', [p.header]: key }, redirect: 'manual', signal: ac.signal });
    if (r.ok) data = await r.json();
    clearTimeout(to);
  } catch { return json({ error: 'Could not reach the data service.' }, 502); }
  // their error pages are never passed on
  if (!r.ok) return json({ error: 'The data service answered ' + r.status + '.' }, r.status === 404 ? 404 : 502);
  if (ck) await caches.default.put(ck, new Response(JSON.stringify(data), { headers: { 'cache-control': 'max-age=20', 'content-type': 'application/json' } }));
  return json(data);
}

// Practice schedule from the FIRST Events API, for events that are not on Nexus. Uses the login the team saved in its settings; without one this simply answers "off".
const FRC_EVKEY = /^\d{4}[a-z0-9]{2,12}$/, FRC_CODE = /^[A-Za-z0-9]{2,12}$/, FRC_TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?/;
async function practiceGet(env, url, team) {
  let user = '', tok = '';
  try { const j = JSON.parse((await env.DB.prepare('SELECT v FROM team_data WHERE team = ? AND k = ?').bind(team, '__shared').first()).v); user = String(j.frcUser || ''); tok = String(j.frcTok || ''); } catch {}
  const base = /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(env.FRC_API_BASE || '') ? env.FRC_API_BASE : 'https://frc-api.firstinspires.org';   // another address is only accepted for a test server on this same computer
  const headers = () => ({ accept: 'application/json', authorization: 'Basic ' + btoa(user + ':' + tok) });
  if (url.searchParams.get('check')) {   // Settings asks whether the saved login works
    if (!user || !tok) return json({ off: true });
    try { const r = await fetch(base + '/v3.0/' + new Date().getUTCFullYear(), { headers: headers(), redirect: 'manual', signal: AbortSignal.timeout(8000) }); return json(r.status === 401 || r.status === 403 ? { bad: true } : { ok: r.status < 500 && r.status !== 429 }); } catch { return json({ ok: false }); }
  }
  const ev = String(url.searchParams.get('event') || ''), given = String(url.searchParams.get('code') || '');
  if (!FRC_EVKEY.test(ev) || (given && !FRC_CODE.test(given))) return json({ error: 'That is not an event key.' }, 400);
  if (!user || !tok) return json({ matches: [], off: true });
  const year = ev.slice(0, 4), code = (given || ev.slice(4)).toUpperCase();
  const ck = typeof caches !== 'undefined' ? new Request('https://practice-cache.invalid/' + year + '/' + code) : null;
  if (ck) { const hit = await caches.default.match(ck); if (hit) return json(await hit.json()); }
  const matches = []; let ttl = 300;
  try {
    const ac = new AbortController(), to = setTimeout(() => ac.abort(), 8000);
    try {
      const r = await fetch(base + '/v3.0/' + year + '/schedule/' + code + '?tournamentLevel=Practice', { headers: headers(), redirect: 'manual', signal: ac.signal });
      if (r.status === 401 || r.status === 403) return json({ matches: [], bad: true });   // never cached: the cache is shared by every team
      if (r.ok && +(r.headers.get('content-length') || 0) < 1000000) {
        const t = await r.text(), list = t.length < 1000000 ? JSON.parse(t).Schedule : null;
        for (const m of Array.isArray(list) ? list.slice(0, 300) : []) {
          const n = +m.matchNumber, side = c => (Array.isArray(m.teams) ? m.teams : []).filter(x => new RegExp('^' + c + '[1-4]$').test(x.station) && +x.teamNumber > 0).sort((a, b) => a.station < b.station ? -1 : 1).map(x => +x.teamNumber);
          if (Number.isInteger(n) && n > 0 && n < 1000) matches.push({ n, time: FRC_TIME.test(m.startTime || '') ? m.startTime.slice(0, 19) : '', red: side('Red'), blue: side('Blue') });
        }
        matches.sort((a, b) => a.n - b.n);
      } else if (r.status === 429 || r.status === 404) ttl = 900;
    } finally { clearTimeout(to); }
  } catch {}
  // an event that is over never changes again
  const last = matches.reduce((x, m) => Math.max(x, Date.parse(m.time + 'Z') || 0), 0);
  if (last ? Date.now() - last > 3 * 86400000 : +year < new Date().getUTCFullYear()) ttl = 86400;
  const out = { matches };
  if (ck) await caches.default.put(ck, new Response(JSON.stringify(out), { headers: { 'cache-control': 'max-age=' + ttl, 'content-type': 'application/json' } }));
  return json(out);
}

// Owner-only team key management. Uses its own auth (env.ADMIN_TOKEN), not a team session.
const KEY_CHARS = 'abcdefghijkmnpqrstuvwxyz23456789';   // no 0 o 1 l
const newKey = () => {
  const a = new Uint8Array(12); crypto.getRandomValues(a);
  const c = Array.from(a, b => KEY_CHARS[b % KEY_CHARS.length]).join('');
  return 'rem-' + c.slice(0, 4) + '-' + c.slice(4, 8) + '-' + c.slice(8, 12);
};
// a token the owner typed (easy to remember) or a random one when left blank
const pickToken = b => {
  const t = b && b.token != null ? String(b.token).trim() : '';
  if (!t) return { token: newKey() };
  if (t.length < 6 || t.length > 64 || /\s/.test(t)) return { error: 'A custom token needs 6 to 64 characters with no spaces.' };
  return { token: t };
};
async function adminRoute(req, env, url, now) {
  const tok = env.ADMIN_TOKEN;
  if (!tok || String(tok).length < 16) return json({ error: 'Admin access is not set up. In Cloudflare: Workers & Pages > frc5842-tracker > Settings > Variables and Secrets, add a secret named ADMIN_TOKEN (at least 16 characters), then redeploy.' }, 503);
  const ip = 'admin:' + (req.headers.get('cf-connecting-ip') || 'x');
  const f = await env.DB.prepare('SELECT n, since FROM fails WHERE ip = ?').bind(ip).first();
  if (f && now - f.since < FAIL_WINDOW && f.n >= MAX_FAILS) return json({ error: 'Too many wrong tries. Wait 15 minutes and try again.' }, 429);
  const m = /^Bearer (.+)$/.exec(req.headers.get('authorization') || '');
  if (!m || !(await same(m[1], String(tok)))) {
    const fresh = !f || now - f.since >= FAIL_WINDOW;
    await env.DB.prepare('INSERT INTO fails (ip, n, since) VALUES (?, 1, ?) ON CONFLICT(ip) DO UPDATE SET n = ' + (fresh ? '1' : 'n + 1') + ', since = ' + (fresh ? '?' : 'since')).bind(...(fresh ? [ip, now, now] : [ip, now])).run();
    return json({ error: 'Wrong admin token.' }, 401);
  }
  if (f) await env.DB.prepare('DELETE FROM fails WHERE ip = ?').bind(ip).run();
  const db = env.DB, p = url.pathname, method = req.method;
  const body = async () => { try { const b = await req.json(); return b && typeof b === 'object' ? b : {}; } catch { return {}; } };

  if (p === '/api/admin/teams' && method === 'GET') {
    const r = await db.prepare(`SELECT t.team, t.token, t.created_at, t.label,
      (SELECT MAX(last_seen) FROM members m WHERE m.team = t.team) AS last_seen,
      (SELECT COUNT(*) FROM members m WHERE m.team = t.team) AS members,
      (SELECT COUNT(*) FROM team_data d WHERE d.team = t.team) AS items
      FROM teams t ORDER BY CAST(t.team AS INTEGER)`).all();
    return json({ teams: await Promise.all(r.results.map(async t => ({ ...t, token: await unseal(env, t.token, 'teams.token:' + t.team) }))) });
  }
  if (p === '/api/admin/teams' && method === 'POST') {
    const b = await body();
    const team = String(b.team || '').trim().replace(/^frc/i, '');
    if (!/^\d{1,5}$/.test(team)) return json({ error: 'Team number must be 1 to 5 digits.' }, 400);
    const id = String(+team);
    const label = b.name == null || String(b.name).trim() === '' ? null : String(b.name).trim().slice(0, 100);
    if (await db.prepare('SELECT 1 FROM teams WHERE team = ?').bind(id).first()) return json({ error: 'Team ' + id + ' already has a key. Use Rotate to replace it.' }, 409);
    const pk = pickToken(b); if (pk.error) return json({ error: pk.error }, 400);
    const token = pk.token;
    await db.prepare('INSERT INTO teams (team, token, created_at, label) VALUES (?, ?, ?, ?)').bind(id, await seal(env, token, 'teams.token:' + id), now, label).run();
    return json({ team: id, token });
  }
  const mm = /^\/api\/admin\/teams\/(\d{1,5})(\/rotate)?$/.exec(p);
  if (mm) {
    const id = String(+mm[1]);
    if (mm[2] && method === 'POST') {
      if (!(await db.prepare('SELECT 1 FROM teams WHERE team = ?').bind(id).first())) return json({ error: 'No such team.' }, 404);
      const pk = pickToken(await body()); if (pk.error) return json({ error: pk.error }, 400);
      const token = pk.token;
      await db.batch([
        db.prepare('UPDATE teams SET token = ? WHERE team = ?').bind(await seal(env, token, 'teams.token:' + id), id),
        db.prepare('DELETE FROM sessions WHERE team = ?').bind(id),
      ]);
      return json({ team: id, token });
    }
    if (!mm[2] && method === 'DELETE') {
      const b = await body();
      if (String(b.confirm || '').trim() !== id) return json({ error: 'Send {"confirm":"' + id + '"} to delete this team and all its data.' }, 400);
      await db.batch(['teams', 'sessions', 'invites', 'members', 'team_data', 'activity', 'presence', 'tpw_login', 'fieldscout_login', 'messages'].map(t => db.prepare('DELETE FROM ' + t + ' WHERE team = ?').bind(id)));
      return json({ ok: true });
    }
  }
  return json({ error: 'Not found.' }, 404);
}

// ---- FieldScout: event summaries from the team's own FieldScout server. Only a team admin can set the address, and the key saved
// with it is only ever sent there. Because this server fetches a typed address, only a plain public https website name is accepted. ----
const FS_MAX = 500000;   // bytes: 1000 teams is about half of this
const FS_OWN = /(^|\.)(royaleventmonitor\.com|frc5842-tracker\.pages\.dev)$/;
// returns the origin to use (any path the person pasted is dropped), or '' when it is not allowed
function fsOrigin(text, self, env) {
  let t = String(text || '').trim();
  if (!t || t.length > 300) return '';
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(t)) t = 'https://' + t;
  let u; try { u = new URL(t); } catch { return ''; }
  const host = u.hostname.toLowerCase();
  if (u.username || u.password) return '';
  // testing on a developer's computer only: needs the setting AND a dashboard that is itself on this computer
  if (env.FIELDSCOUT_LOCAL_TEST === '1' && /^(localhost|127\.0\.0\.1|([a-z0-9-]+\.)+localhost)$/.test(self) && u.protocol === 'http:' && host === '127.0.0.1') return u.origin;
  if (u.protocol !== 'https:' || u.port) return '';
  // a dotted name ending in letters: this refuses IP addresses (any spelling), "localhost" and one-word names
  if (!/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+([a-z]{2,63}|xn--[a-z0-9-]{2,59})$/.test(host)) return '';
  if (/\.(localhost|local|internal|lan|home|arpa|intranet|corp|private)$/.test(host)) return '';
  if (host === self || FS_OWN.test(host)) return '';
  return u.origin;
}
// reads at most FS_MAX bytes of the answer
async function fsRead(r) {
  const rd = r.body.getReader(), dec = new TextDecoder(); let size = 0, text = '';
  for (;;) {
    const { done, value } = await rd.read(); if (done) break;
    size += value.byteLength;
    if (size > FS_MAX) { await rd.cancel(); throw new Error('too big'); }
    text += dec.decode(value, { stream: true });
  }
  return JSON.parse(text + dec.decode());
}
const FS_FIELDS = ['teamNumber', 'matches', 'projectedEPA', 'averageOffense', 'averageAuto', 'averageTeleop', 'averageEndgame', 'averageDefense', 'breakdownRate'];
async function fieldScout(req, env, url, s) {
  if (s.kind === 'family') return ADMIN_ONLY();
  const event = url.searchParams.get('event') || '';
  if (!/^[a-z0-9_-]{1,48}$/.test(event)) return json({ error: 'Enter a FieldScout event code.' }, 400);
  if (!['GET', 'PUT', 'DELETE'].includes(req.method)) return json({ error: 'Unsupported method.' }, 405);
  if (req.method !== 'GET' && !isAdm(s)) return ADMIN_ONLY();
  const db = env.DB;
  if (req.method === 'DELETE') {
    await db.prepare('DELETE FROM fieldscout_login WHERE team = ? AND event = ?').bind(s.team, event).run();
    return json({ connected: false });
  }
  const saved = await db.prepare('SELECT token, origin FROM fieldscout_login WHERE team = ? AND event = ?').bind(s.team, event).first();
  const self = url.hostname.toLowerCase();
  // admins get the address back to fill the box (this event's, else the last one the team used). The key never goes back.
  let server = '';
  if (isAdm(s)) {
    const last = saved || await db.prepare('SELECT origin FROM fieldscout_login WHERE team = ? ORDER BY rowid DESC LIMIT 1').bind(s.team).first();
    server = last ? last.origin : '';
  }
  let key, origin;
  if (req.method === 'PUT') {
    const body = await req.json().catch(() => null);
    origin = fsOrigin(body && body.server, self, env);
    if (!origin) return json({ error: 'Enter your FieldScout website address. It must be a public https address, like https://scouting.example.com' }, 400);
    server = origin;
    key = body.key;
    if (typeof key !== 'string' || !/^fs_read_[a-f0-9]{64}$/.test(key)) return json({ error: 'Use a FieldScout read-only key for this event.' }, 400);
  } else {
    if (!saved) return json({ connected: false, server });
    origin = fsOrigin(saved.origin, self, env);
    if (!origin) return json({ connected: true, server, problem: 'The saved FieldScout address is not allowed. Connect this event again.' });
    key = await unseal(env, saved.token, 'fieldscout_login.token:' + s.team);
    if (!key) return json({ connected: true, server, problem: 'The saved FieldScout key could not be read. Connect this event again.' });
  }
  // their 401 is never passed on: the site treats a 401 as being signed out
  const problem = message => req.method === 'PUT' ? json({ error: message }, 400) : json({ connected: true, server, problem: message });
  let snapshot;
  const ac = new AbortController(), to = setTimeout(() => ac.abort(), 8000);
  try {
    // redirects are not followed, so the key only ever goes to that one server
    const r = await fetch(origin + '/v1/events/' + event + '/teams', { headers: { authorization: 'Bearer ' + key }, redirect: 'manual', signal: ac.signal });
    if (r.status === 401) return problem('The FieldScout key is wrong or was revoked. Connect this event again.');
    if (r.status === 403) return problem('That FieldScout key is for another event.');
    if (r.status === 404) return problem('Sync this event in FieldScout first.');
    if (!r.ok) throw new Error('upstream');
    const data = await fsRead(r);
    if (String(data.owner) !== s.team || data.event !== event) return problem('The FieldScout team number or event does not match.');
    if (!Number.isFinite(Date.parse(data.updatedAt)) || !Number.isSafeInteger(data.revision) || !Array.isArray(data.teams) || data.teams.length > 1000) throw new Error('bad data');
    const seen = new Set();
    const teams = data.teams.map(t => {   // only these numbers are passed on: no names or comments
      if (!Number.isSafeInteger(t.teamNumber) || t.teamNumber < 1 || seen.has(t.teamNumber) || !Number.isSafeInteger(t.matches) || t.matches < 1 ||
          !FS_FIELDS.every(f => Number.isFinite(t[f])) || t.breakdownRate < 0 || t.breakdownRate > 1) throw new Error('bad data');
      seen.add(t.teamNumber);
      return Object.fromEntries(FS_FIELDS.map(f => [f, t[f]]));
    });
    snapshot = { event, revision: data.revision, updatedAt: new Date(data.updatedAt).toISOString(), teams };
  } catch {
    return json({ error: 'Cannot get data from FieldScout. Check the server address and try again.' }, 503);
  } finally { clearTimeout(to); }
  if (req.method === 'PUT') {
    await db.prepare('INSERT INTO fieldscout_login (team, event, origin, token) VALUES (?, ?, ?, ?) ON CONFLICT(team, event) DO UPDATE SET origin = excluded.origin, token = excluded.token').bind(s.team, event, origin, await seal(env, key, 'fieldscout_login.token:' + s.team)).run();
  }
  return json({ connected: true, server, snapshot });
}


// input guard: refuse anything that looks like markup or script in any saved text
const BAD_TXT = [/<\/?[a-zA-Z!?]/, /javascript\s*:/i, /vbscript\s*:/i, /data\s*:\s*text\/html/i, /<[^>]*\bon[a-z]{3,}\s*=/i];
const looksBad = t => BAD_TXT.some(r => r.test(t)) || (/&#?\w+;/.test(t) && BAD_TXT.some(r => r.test(t.replace(/&lt;/gi, '<').replace(/&#0*60;/g, '<'))));
const SAFE_ID = /^[A-Za-z0-9_-]{1,40}$/;
function scanVal(v, depth, key) {   // returns an error text or ''
  if (depth > 40) return 'Too deeply nested.';
  if (typeof v === 'string') {
    if (v.length > 200000) return 'Text is too long.';
    if (looksBad(v)) return BAD_MSG;
    if (v.length > 1 && (v[0] === '{' || v[0] === '[')) { let j; try { j = JSON.parse(v); } catch { return ''; } return scanVal(j, depth + 1, key); }   // saved items are JSON inside a string
    return '';
  }
  if (Array.isArray(v)) { for (const x of v) { const e = scanVal(x, depth + 1, key); if (e) return e; } return ''; }
  if (v && typeof v === 'object') {
    for (const k of Object.keys(v)) {
      if (looksBad(k)) return BAD_MSG;
      if ((k === 'id' || k === 'name_id') && typeof v[k] === 'string' && key === 'frcChecklist' && !SAFE_ID.test(v[k])) return BAD_MSG;
      const e = scanVal(v[k], depth + 1, key); if (e) return e;
    }
  }
  return '';
}
const BAD_MSG = "Text can't contain HTML or script";
async function guardBody(req, url) {
  if (!['PUT', 'POST', 'PATCH'].includes(req.method)) return null;
  const raw = await req.clone().text();
  if (!raw || raw.length > 5000000) return raw ? json({ error: 'Too big to save.' }, 413) : null;
  let b; try { b = JSON.parse(raw); } catch { return null; }
  let key = url.pathname === '/api/data' && b && typeof b.key === 'string' ? b.key : '';
  const e = scanVal(b, 0, key);
  return e ? json({ error: e }, e === BAD_MSG ? 400 : 413) : null;
}
const securityHeaders = r => {
  const h = new Headers(r.headers);
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  h.set('X-Frame-Options', 'DENY');
  h.set('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(), payment=(), usb=()');
  if ((h.get('content-type') || '').includes('text/html')) h.set('Content-Security-Policy', "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'");
  return new Response(r.status === 304 || r.status === 204 ? null : r.body, { status: r.status, statusText: r.statusText, headers: h });
};
export default {
  async fetch(req, env) {
    return securityHeaders(await handle(req, env));
  },
};
async function handle(req, env) {
  {
    const url = new URL(req.url);
    // the free pages.dev address is switched off: everything goes to the real domain
    if (url.hostname.endsWith('.pages.dev')) return Response.redirect('https://royaleventmonitor.com' + (url.pathname === '/' ? '/' : url.pathname) + url.search, 301);
    if (!url.pathname.startsWith('/api/')) {
      // always re-check with the server (cheap 304) so a new deploy never leaves a browser on old script files
      const r = await env.ASSETS.fetch(req), h = new Headers(r.headers);
      h.set('cache-control', 'no-cache');
      return new Response(r.status === 304 || r.status === 204 ? null : r.body, { status: r.status, statusText: r.statusText, headers: h });
    }
    if (!env.DB) return json({ error: 'The database is not connected to this site yet.' }, 503);
    try {
      await setup(env.DB);
      await migrate(env);
      const now = Date.now();
      { const bad = await guardBody(req, url); if (bad) return bad; }

      if (url.pathname === '/api/ping') return json({ ok: true });
      if (url.pathname.startsWith('/api/admin/')) return await adminRoute(req, env, url, now);

      if (url.pathname === '/api/login' && req.method === 'POST') {
        const ip = req.headers.get('cf-connecting-ip') || 'x';
        const f = await env.DB.prepare('SELECT n, since FROM fails WHERE ip = ?').bind(ip).first();
        if (f && now - f.since < FAIL_WINDOW && f.n >= MAX_FAILS) return json({ error: 'Too many wrong tries. Wait 15 minutes and try again.' }, 429);
        let b; try { b = await req.json(); } catch { return json({ error: 'Bad request.' }, 400); }
        const team = String(b.team || '').trim().replace(/^frc/i, '');
        const name = String(b.name || '').trim().replace(/\s+/g, ' ');
        const token = String(b.token || '').trim();
        if (!/^\d{1,5}$/.test(team)) return json({ error: 'Enter your team number (numbers only).' }, 400);
        if (!name || name.length > 40) return json({ error: 'Enter your name (up to 40 characters).' }, 400);
        if (!token) return json({ error: 'Enter your access token.' }, 400);
        const t = await env.DB.prepare('SELECT token, admin_key FROM teams WHERE team = ?').bind(String(+team)).first();
        const adminKey = b.adminKey == null ? '' : String(b.adminKey);
        // always compare something so a wrong team number and a wrong token look the same
        const ok = await same(token, t ? (await unseal(env, t.token, 'teams.token:' + String(+team))) ?? rid() : rid());
        if (!t || !ok) {
          const fresh = !f || now - f.since >= FAIL_WINDOW;
          await env.DB.prepare('INSERT INTO fails (ip, n, since) VALUES (?, 1, ?) ON CONFLICT(ip) DO UPDATE SET n = ' + (fresh ? '1' : 'n + 1') + ', since = ' + (fresh ? '?' : 'since')).bind(...(fresh ? [ip, now, now] : [ip, now])).run();
          return json({ error: 'Team number or access token is wrong.' }, 401);
        }
        // an admin account (flagged member) must pass a second step: the admin key. No session is made until then.
        const nid0 = name.toLowerCase(), am = t.admin_key ? await env.DB.prepare('SELECT admin FROM members WHERE team = ? AND name_id = ?').bind(String(+team), nid0).first() : null;
        if (am && am.admin && !adminKey) return json({ needsAdminKey: true });
        // an admin key typed here makes this an admin session; a wrong one is refused and counts toward the same limit
        let admin = 0;
        if (t.admin_key && adminKey) {
          if (!(await same(adminKey, (await unseal(env, t.admin_key, 'teams.admin_key:' + String(+team))) ?? rid()))) { await bumpFail(env.DB, ip, f, now); return json({ error: 'Wrong admin key.' }, 401); }
          admin = 1;
        }
        await env.DB.prepare('DELETE FROM fails WHERE ip = ?').bind(ip).run();
        const teamId = String(+team), nameId = name.toLowerCase();
        // same person typed in any capital letters stays one member
        const mem = await env.DB.prepare('SELECT name FROM members WHERE team = ? AND name_id = ?').bind(teamId, nameId).first();
        const shown = mem ? mem.name : name;
        await env.DB.prepare('INSERT INTO members (team, name_id, name, last_seen, admin) VALUES (?, ?, ?, ?, ?) ON CONFLICT(team, name_id) DO UPDATE SET last_seen = excluded.last_seen, admin = CASE WHEN excluded.admin = 1 THEN 1 ELSE members.admin END').bind(teamId, nameId, shown, now, admin).run();
        const sid = rid();
        await env.DB.batch([
          env.DB.prepare('DELETE FROM sessions WHERE exp < ?').bind(now),
          env.DB.prepare('INSERT INTO sessions (sid, team, name, exp, admin) VALUES (?, ?, ?, ?, ?)').bind(await hid(sid), teamId, shown, now + SESSION_DAYS * 864e5, admin),
        ]);
        return json({ sid, team: teamId, name: shown, admin: !!admin, needsKey: !t.admin_key, locks: await locksFor(env.DB, teamId) });
      }

      if (url.pathname === '/api/invite/redeem' && req.method === 'POST') {
        const ip = req.headers.get('cf-connecting-ip') || 'x';
        const f = await env.DB.prepare('SELECT n, since FROM fails WHERE ip = ?').bind(ip).first();
        if (f && now - f.since < FAIL_WINDOW && f.n >= MAX_FAILS) return json({ error: 'Too many wrong tries. Wait 15 minutes and try again.' }, 429);
        let b; try { b = await req.json(); } catch { return json({ error: 'Bad request.' }, 400); }
        const token = String(b.token || '').trim();
        let inv = null;
        if (/^[A-Za-z0-9_-]{20,120}$/.test(token)) {
          const th = await hid(token);
          inv = await env.DB.prepare('SELECT id, team, name FROM invites WHERE token_h = ? AND revoked = 0').bind(th).first();
          if (!inv) {   // a link made before tokens were hashed: still valid, and converted now
            inv = await env.DB.prepare('SELECT id, team, name FROM invites WHERE token = ? AND token_h IS NULL AND revoked = 0').bind(token).first();
            if (inv) await env.DB.prepare('UPDATE invites SET token_h = ?, token = ? WHERE id = ? AND token = ?').bind(th, await seal(env, token, 'invites.token:' + inv.team), inv.id, token).run();
          }
        }
        const tm = inv ? await env.DB.prepare('SELECT team FROM teams WHERE team = ?').bind(inv.team).first() : null;
        if (!inv || !tm) {
          const fresh = !f || now - f.since >= FAIL_WINDOW;
          await env.DB.prepare('INSERT INTO fails (ip, n, since) VALUES (?, 1, ?) ON CONFLICT(ip) DO UPDATE SET n = ' + (fresh ? '1' : 'n + 1') + ', since = ' + (fresh ? '?' : 'since')).bind(...(fresh ? [ip, now, now] : [ip, now])).run();
          return json({ error: 'This link is no longer valid.' }, 401);
        }
        const sid = rid();
        await env.DB.batch([
          env.DB.prepare('DELETE FROM sessions WHERE exp < ?').bind(now),
          env.DB.prepare('INSERT INTO sessions (sid, team, name, exp, kind, inv) VALUES (?, ?, ?, ?, ?, ?)').bind(await hid(sid), inv.team, inv.name, now + SESSION_DAYS * 864e5, 'family', inv.id),
          env.DB.prepare('UPDATE invites SET last_used_at = ?, uses = uses + 1 WHERE id = ?').bind(now, inv.id),
        ]);
        return json({ sid, team: inv.team, name: inv.name, role: 'family' });
      }

      const s = await auth(req, env);
      if (!s) return json({ error: 'Signed out.' }, 401);
      // invite-link sessions are watch-only: they may read and sign out, nothing else
      if (s.kind === 'family' && !(url.pathname === '/api/logout' && req.method === 'POST') && !(req.method === 'GET' && url.pathname !== '/api/members' && url.pathname !== '/api/history' && !url.pathname.startsWith('/api/invites'))) return json({ error: 'Family links can only watch.' }, 403);

      if ((url.pathname === '/api/invites' || /^\/api\/invites\/\d/.test(url.pathname)) && !isAdm(s)) return ADMIN_ONLY();
      if (url.pathname === '/api/invites') {
        if (req.method === 'GET') {
          const r = await env.DB.prepare('SELECT id, name, token, created_by, created_at, last_used_at, uses FROM invites WHERE team = ? AND revoked = 0 ORDER BY id DESC').bind(s.team).all();
          return json({ invites: await Promise.all(r.results.map(async x => ({ ...x, token: await unseal(env, x.token, 'invites.token:' + s.team) }))) });
        }
        if (req.method === 'POST') {
          let b; try { b = await req.json(); } catch { return json({ error: 'Bad request.' }, 400); }
          const name = String(b.name || '').trim().replace(/\s+/g, ' ');
          if (!name || name.length > 40) return json({ error: 'Enter their name (up to 40 characters).' }, 400);
          const c = await env.DB.prepare('SELECT COUNT(*) AS n FROM invites WHERE team = ? AND revoked = 0').bind(s.team).first();
          if (c.n >= 50) return json({ error: 'You have 50 family links already. Revoke some first.' }, 400);
          const a = new Uint8Array(32); crypto.getRandomValues(a);
          const token = btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
          const r = await env.DB.prepare('INSERT INTO invites (team, name, token, token_h, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(s.team, name, await seal(env, token, 'invites.token:' + s.team), await hid(token), s.name, now).run();
          return json({ id: r.meta.last_row_id, name, token, created_at: now, created_by: s.name, uses: 0, last_used_at: null });
        }
      }
      const im = /^\/api\/invites\/(\d{1,12})$/.exec(url.pathname);
      if (im && req.method === 'DELETE') {
        const id = +im[1];
        const own = await env.DB.prepare('SELECT id FROM invites WHERE id = ? AND team = ?').bind(id, s.team).first();
        if (!own) return json({ error: 'Not found.' }, 404);
        const ss = await env.DB.prepare('SELECT name FROM sessions WHERE inv = ?').bind(id).all();
        await env.DB.batch([
          env.DB.prepare('UPDATE invites SET revoked = 1 WHERE id = ?').bind(id),
          env.DB.prepare('DELETE FROM sessions WHERE inv = ?').bind(id),
          // their presence row (family rows are keyed name + \u0001f)
          ...ss.results.map(x => env.DB.prepare('DELETE FROM presence WHERE team = ? AND name_id = ?').bind(s.team, x.name.toLowerCase() + '\u0001f')),
        ]);
        return json({ ok: true });
      }

      // team admin: admin key, page locks, member admin rights. Every route re-checks the admin flag on the session row.
      if (url.pathname.startsWith('/api/tadmin/')) {
        const tp = url.pathname, db = env.DB;
        const rb = async () => { try { const x = await req.json(); return x && typeof x === 'object' ? x : {}; } catch { return {}; } };
        const ip = req.headers.get('cf-connecting-ip') || 'x';
        const trow = await db.prepare('SELECT admin_key FROM teams WHERE team = ?').bind(s.team).first();
        if (!trow) return json({ error: 'No such team.' }, 404);
        if (tp === '/api/tadmin/me' && req.method === 'GET') return json({ admin: isAdm(s), keySet: !!trow.admin_key, locks: await locksFor(db, s.team) });
        if (s.kind === 'family') return ADMIN_ONLY();
        if (tp === '/api/tadmin/claim' && req.method === 'POST') {   // first key on a team that has none: atomic, the first to save wins
          const b = await rb();
          if (!validKey(b.key)) return json({ error: 'The admin key needs 6 to 64 characters with no spaces.' }, 400);
          const r = await db.prepare('UPDATE teams SET admin_key = ? WHERE team = ? AND admin_key IS NULL').bind(await seal(env, b.key, 'teams.admin_key:' + s.team), s.team).run();
          if (!r.meta.changes) return json({ error: 'Someone else just set the admin key. Enter it with "Enter admin key" to become an admin.', keySet: true }, 409);
          await db.batch([db.prepare('UPDATE sessions SET admin = 1 WHERE sid = ?').bind(s.sidKey), db.prepare('UPDATE members SET admin = 1 WHERE team = ? AND name_id = ?').bind(s.team, s.name.toLowerCase()), adminLog(db, s.team, s.name, 'set the first admin key', now)]);
          return json({ ok: true, admin: true, keySet: true });
        }
        if (tp === '/api/tadmin/elevate' && req.method === 'POST') {
          const f = await db.prepare('SELECT n, since FROM fails WHERE ip = ?').bind(ip).first();
          if (f && now - f.since < FAIL_WINDOW && f.n >= MAX_FAILS) return json({ error: 'Too many wrong tries. Wait 15 minutes and try again.' }, 429);
          const b = await rb();
          if (!trow.admin_key) return json({ error: 'This team has no admin key yet.', needsKey: true }, 409);
          if (!(await same(String(b.key || ''), (await unseal(env, trow.admin_key, 'teams.admin_key:' + s.team)) ?? rid()))) { await bumpFail(db, ip, f, now); return json({ error: 'Wrong admin key.' }, 401); }
          await db.batch([db.prepare('UPDATE sessions SET admin = 1 WHERE sid = ?').bind(s.sidKey), db.prepare('UPDATE members SET admin = 1 WHERE team = ? AND name_id = ?').bind(s.team, s.name.toLowerCase()), ...(f ? [db.prepare('DELETE FROM fails WHERE ip = ?').bind(ip)] : [])]);
          return json({ ok: true, admin: true });
        }
        if (!isAdm(s)) return ADMIN_ONLY();
        if (tp === '/api/tadmin/key') {
          if (req.method === 'GET') return json({ key: await unseal(env, trow.admin_key, 'teams.admin_key:' + s.team) });
          if (req.method === 'POST') {
            const b = await rb();
            if (!validKey(b.key)) return json({ error: 'The admin key needs 6 to 64 characters with no spaces.' }, 400);
            await db.batch([
              db.prepare('UPDATE teams SET admin_key = ? WHERE team = ?').bind(await seal(env, b.key, 'teams.admin_key:' + s.team), s.team),
              db.prepare('UPDATE sessions SET admin = 0 WHERE team = ? AND sid <> ?').bind(s.team, s.sidKey),
              adminLog(db, s.team, s.name, 'changed the admin key', now),
            ]);
            return json({ ok: true });
          }
        }
        if (tp === '/api/tadmin/lock' && req.method === 'POST') {
          const b = await rb();
          const pages = b.all === true || b.page === 'all' ? PAGE_NAMES : PAGE_NAMES.includes(b.page) ? [b.page] : null;
          if (!pages) return json({ error: 'Unknown page.' }, 400);
          const on = b.locked ? 1 : 0;
          await db.batch([
            ...pages.map(pg => db.prepare('INSERT INTO team_locks (team, page, locked) VALUES (?, ?, ?) ON CONFLICT(team, page) DO UPDATE SET locked = excluded.locked').bind(s.team, pg, on)),
            adminLog(db, s.team, s.name, (on ? 'locked ' : 'unlocked ') + (pages.length > 1 ? 'all pages' : 'the ' + pages[0] + ' page'), now),
          ]);
          return json({ ok: true, locks: await locksFor(db, s.team) });
        }
        if (tp === '/api/tadmin/feature' && req.method === 'POST') {
          const b = await rb();
          if (typeof b.feature !== 'string' || !Object.hasOwn(FEATURE_NAMES, b.feature)) return json({ error: 'Unknown feature.' }, 400);
          await db.batch([
            db.prepare('INSERT INTO team_locks (team, page, locked) VALUES (?, ?, ?) ON CONFLICT(team, page) DO UPDATE SET locked = excluded.locked').bind(s.team, 'feat:' + b.feature, b.off ? 1 : 0),
            adminLog(db, s.team, s.name, (b.off ? 'turned off ' : 'allowed ') + FEATURE_NAMES[b.feature] + ' for the whole team', now),
          ]);
          return json({ ok: true, locks: await locksFor(db, s.team) });
        }
        if (tp === '/api/tadmin/member-admin' && req.method === 'POST') {
          const b = await rb();
          const target = String(b.name_id || '').trim().toLowerCase().slice(0, 60);
          if (!target) return json({ error: 'Pick a person.' }, 400);
          if (target === s.name.toLowerCase()) return json({ error: 'You cannot change your own admin status here.' }, 400);
          const m = await db.prepare('SELECT name FROM members WHERE team = ? AND name_id = ?').bind(s.team, target).first();
          if (!m) return json({ error: 'No such team member.' }, 404);
          const on = b.admin ? 1 : 0;
          await db.batch([
            db.prepare('UPDATE sessions SET admin = ? WHERE team = ? AND lower(name) = ? AND kind IS NULL').bind(on, s.team, target),
            db.prepare('UPDATE members SET admin = ? WHERE team = ? AND name_id = ?').bind(on, s.team, target),
            adminLog(db, s.team, s.name, (on ? 'made ' : 'removed admin from ') + m.name + (on ? ' an admin' : ''), now),
          ]);
          return json({ ok: true });
        }
        if (tp === '/api/tadmin/signout-all' && req.method === 'POST') {
          const me = s.sidKey;
          const r = await db.prepare('DELETE FROM sessions WHERE team = ? AND sid <> ?').bind(s.team, me).run();
          await adminLog(db, s.team, s.name, 'signed out all other devices (' + (r.meta.changes || 0) + ')', now).run();
          return json({ ok: true, devices: r.meta.changes || 0 });
        }
        return json({ error: 'Not found.' }, 404);
      }

      const px = /^\/api\/proxy\/(tba|nexus)(\/[a-z0-9_\/]+)$/.exec(url.pathname);
      if (px && req.method === 'GET') return await proxyGet(env, s.team, px[1], px[2]);
      if (url.pathname === '/api/practice' && req.method === 'GET') return await practiceGet(env, url, s.team);

      if (url.pathname === '/api/logout' && req.method === 'POST') {
        await env.DB.prepare('DELETE FROM sessions WHERE sid = ?').bind(s.sidKey).run();
        return json({ ok: true });
      }

      if (url.pathname === '/api/data' && req.method === 'GET') {
        const since = Math.max(0, +url.searchParams.get('since') || 0);
        const lastAct = Math.max(0, +url.searchParams.get('a') || 0);
        const view = String(url.searchParams.get('v') || '').slice(0, 24);
        const nameId = s.name.toLowerCase();
        // a family-mode screen of the same person is its own row, so one person can be in both groups
        const role = url.searchParams.get('r') === 'family' ? 'family' : 'team', pkey = role === 'family' ? nameId + '\u0001f' : nameId;
        const q = [
          env.DB.prepare('SELECT k, v, ts, ver, by_name FROM team_data WHERE team = ? AND ts > ? ORDER BY ts').bind(s.team, since),
          lastAct
            ? env.DB.prepare('SELECT id, ts, name, k, text FROM activity WHERE team = ? AND id > ? AND k <> ? AND text NOT LIKE \'%: changed key\' ORDER BY id LIMIT 40').bind(s.team, lastAct, LIVE_KEY)
            : env.DB.prepare('SELECT MAX(id) AS id FROM activity WHERE team = ?').bind(s.team),
          // "who is online and where": only written when something changed or a minute has passed
          env.DB.prepare('INSERT INTO presence (team, name_id, name, seen, view, role) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(team, name_id) DO UPDATE SET seen = excluded.seen, view = excluded.view, name = excluded.name, role = excluded.role WHERE presence.seen < excluded.seen - 25000 OR presence.view <> excluded.view OR presence.role IS NOT excluded.role').bind(s.team, pkey, s.name, now, view, role),
          pitQuery(env.DB, s.team),
          env.DB.prepare('SELECT page FROM team_locks WHERE team = ? AND locked = 1').bind(s.team),
          env.DB.prepare('SELECT admin_key IS NOT NULL AS ks FROM teams WHERE team = ?').bind(s.team),
        ];
        const r = await env.DB.batch(q);
        // messages piggyback on this poll: one cheap MAX(id) lookup, and the real query only when something new exists
        const mp = url.searchParams.get('m');
        let msgs, mmax;
        if (mp != null && s.kind !== 'family') {
          mmax = ((await env.DB.prepare('SELECT MAX(id) AS id FROM messages WHERE team = ?').bind(s.team).first()) || {}).id || 0;
          const mv = +mp || 0;
          msgs = +mp >= 0 && mmax > mv ? await msgsFor(env.DB, s.team, nameId, mv) : [];
        }
        const act = lastAct ? r[1].results.filter(x => s.kind !== 'family' || !TEAM_ONLY_KEYS.has(x.k)) : [];
        const pt = r[3].results[0];
        return json({ rows: r[0].results.filter(x => s.kind !== 'family' || !TEAM_ONLY_KEYS.has(x.k)).map(x => ({ key: x.k, value: s.kind === 'family' && x.k === '__shared' ? familyShared(x.v) : x.v, ts: x.ts, ver: x.ver, by: x.by_name })), act, actMax: lastAct ? null : ((r[1].results[0] && r[1].results[0].id) || 0), pit: pt ? { name_id: pt.name_id, name: pt.name, set_at: pt.set_at, device: pt.device || null } : null, msgs, mmax, now,
          adm: { admin: isAdm(s), keySet: !!(r[5].results[0] && r[5].results[0].ks), locks: Object.fromEntries(r[4].results.map(x => [x.page, 1])) } });
      }

      if (url.pathname === '/api/team' && req.method === 'GET') {
        const r = await env.DB.batch([
          env.DB.prepare('SELECT name_id, name, view, seen, role FROM presence WHERE team = ? AND seen > ? ORDER BY name').bind(s.team, now - 150000),
          env.DB.prepare('SELECT id, ts, name, k, text FROM activity WHERE team = ? AND k <> ? AND text NOT LIKE \'%: changed key\' ORDER BY id DESC LIMIT 40').bind(s.team, LIVE_KEY),
          pitQuery(env.DB, s.team),
          membersQuery(env.DB, s.team, now),
        ]);
        return json({ online: r[0].results.map(o => ({ name: o.name, view: o.view, seen: o.seen, role: o.role === 'family' ? 'family' : 'team' })), act: r[1].results.filter(x => s.kind !== 'family' || !TEAM_ONLY_KEYS.has(x.k)), pit: pitInfo(r[2].results[0], r[0].results, now), members: r[3].results, now });
      }
      if (url.pathname === '/api/msgs') {
        if (req.method === 'GET') {
          if (s.kind === 'family') return json({ msgs: [], now });
          return json({ msgs: await msgsFor(env.DB, s.team, s.name.toLowerCase(), Math.max(0, +url.searchParams.get('since') || 0)), now });
        }
        if (req.method === 'POST') {
          if (!isAdm(s) && await env.DB.prepare('SELECT 1 FROM team_locks WHERE team = ? AND page = ? AND locked = 1').bind(s.team, 'team').first()) return json({ error: 'This page is locked to admins.' }, 403);
          let b; try { b = await req.json(); } catch { return json({ error: 'Bad request.' }, 400); }
          const text = String(b.text || '').replace(/\s+/g, ' ').trim();
          if (!text) return json({ error: 'Type a message first.' }, 400);
          if (text.length > 280) return json({ error: 'Messages can be up to 280 characters.' }, 400);
          let to = null;
          if (b.to !== 'all') {
            if (!Array.isArray(b.to) || !b.to.length || b.to.length > 100) return json({ error: 'Pick who gets it.' }, 400);
            to = [...new Set(b.to.map(x => String(x).trim().toLowerCase().slice(0, 60)).filter(Boolean))];
            if (!to.length) return json({ error: 'Pick who gets it.' }, 400);
          }
          const c = await env.DB.prepare('SELECT COUNT(*) AS n FROM messages WHERE team = ? AND from_name = ? AND created_at > ?').bind(s.team, s.name, now - 60000).first();
          if (c.n >= 40) return json({ error: 'Slow down: too many messages in the last minute.' }, 429);
          const stmts = (to ? to : [null]).map(t => env.DB.prepare('INSERT INTO messages (team, to_name_id, text, from_name, created_at) VALUES (?, ?, ?, ?, ?)').bind(s.team, t, text, s.name, now));
          if (Math.random() < 0.1) stmts.push(env.DB.prepare('DELETE FROM messages WHERE team = ? AND created_at < ?').bind(s.team, now - 3 * 864e5));
          await env.DB.batch(stmts);
          return json({ ok: true, sent: to ? to.length : 'all' });
        }
        return json({ error: 'Not found.' }, 404);
      }
      if (url.pathname === '/api/members' && req.method === 'GET') {
        return json({ members: (await membersQuery(env.DB, s.team, now).all()).results, now });
      }

      // the pit person: one per team. Their devices publish the live screen; every other signed-in device follows it.
      if (url.pathname === '/api/pit') {
        if (req.method === 'GET') {
          const r = await env.DB.batch([pitQuery(env.DB, s.team), env.DB.prepare('SELECT name_id, role, seen FROM presence WHERE team = ? AND seen > ?').bind(s.team, now - 150000)]);
          return json({ pit: pitInfo(r[0].results[0], r[1].results, now), now });
        }
        if (req.method === 'PUT') {
          if (!isAdm(s)) return ADMIN_ONLY();
          let b = {}; try { b = await req.json(); } catch {}
          const target = b && b.name_id != null ? String(b.name_id).trim().toLowerCase().slice(0, 60) : s.name.toLowerCase();
          const m = await env.DB.prepare('SELECT name_id, name FROM members WHERE team = ? AND name_id = ?').bind(s.team, target).first();
          if (!m) return json({ error: 'That person has not signed in to this team.' }, 404);
          // "I'm the pit" from one device pins the pit to that device, so the same person's phone follows it instead of competing
          const device = m.name_id === s.name.toLowerCase() && typeof b.device === 'string' && /^[a-z0-9]{8,40}$/i.test(b.device) ? b.device : null;
          const prev = await env.DB.prepare('SELECT name_id, device, set_at FROM team_pit WHERE team = ?').bind(s.team).first();
          if (prev && prev.name_id === m.name_id) {
            if ((prev.device || null) !== device) await env.DB.prepare('UPDATE team_pit SET device = ? WHERE team = ?').bind(device, s.team).run();
            return json({ ok: true, pit: { name_id: m.name_id, name: m.name, set_at: prev.set_at, device } });
          }
          const text = m.name_id === s.name.toLowerCase() ? 'became the pit screen' : 'made ' + m.name + ' the pit screen';
          await env.DB.batch([
            env.DB.prepare('INSERT INTO team_pit (team, name_id, name, set_by, set_at, device) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(team) DO UPDATE SET name_id = excluded.name_id, name = excluded.name, set_by = excluded.set_by, set_at = excluded.set_at, device = excluded.device').bind(s.team, m.name_id, m.name, s.name, now, device),
            env.DB.prepare('INSERT INTO activity (team, ts, name, k, text) VALUES (?, ?, ?, ?, ?)').bind(s.team, now, s.name, TEAM_KEY, 'Team tools: ' + text),
          ]);
          return json({ ok: true, pit: { name_id: m.name_id, name: m.name, set_at: now, device } });
        }
        if (req.method === 'DELETE') {
          if (!isAdm(s)) return ADMIN_ONLY();
          const prev = await env.DB.prepare('SELECT name FROM team_pit WHERE team = ?').bind(s.team).first();
          if (!prev) return json({ ok: true, pit: null });
          await env.DB.batch([
            env.DB.prepare('DELETE FROM team_pit WHERE team = ?').bind(s.team),
            env.DB.prepare('INSERT INTO activity (team, ts, name, k, text) VALUES (?, ?, ?, ?, ?)').bind(s.team, now, s.name, TEAM_KEY, 'Team tools: cleared the pit screen (was ' + prev.name + ')'),
          ]);
          return json({ ok: true, pit: null });
        }
      }

      // sign out every device of one teammate (not yourself: use Sign out for that)
      if (url.pathname === '/api/members/signout' && req.method === 'POST') {
        if (!isAdm(s)) return ADMIN_ONLY();
        let b = {}; try { b = await req.json(); } catch {}
        const target = String(b.name_id || '').trim().toLowerCase().slice(0, 60);
        if (!target) return json({ error: 'Pick a person.' }, 400);
        if (target === s.name.toLowerCase()) return json({ error: 'Use Sign out for your own devices.' }, 400);
        const m = await env.DB.prepare('SELECT name FROM members WHERE team = ? AND name_id = ?').bind(s.team, target).first();
        if (!m) return json({ error: 'No such team member.' }, 404);
        const r = await env.DB.batch([
          env.DB.prepare('DELETE FROM sessions WHERE team = ? AND lower(name) = ?').bind(s.team, target),
          env.DB.prepare('DELETE FROM presence WHERE team = ? AND (name_id = ? OR name_id = ?)').bind(s.team, target, target + '\u0001f'),
        ]);
        const n = r[0].meta.changes || 0;
        await env.DB.prepare('INSERT INTO activity (team, ts, name, k, text) VALUES (?, ?, ?, ?, ?)').bind(s.team, now, s.name, TEAM_KEY, 'Team tools: signed out ' + m.name + (n ? ' (' + n + ' device' + (n === 1 ? '' : 's') + ')' : ' (no devices were signed in)')).run();
        return json({ ok: true, devices: n });
      }

      // remove a teammate from the list (signs them out, clears their presence; nothing they saved is deleted; they reappear if they sign in again)
      if (url.pathname === '/api/members/remove' && req.method === 'POST') {
        if (!isAdm(s)) return ADMIN_ONLY();
        let b = {}; try { b = await req.json(); } catch {}
        const target = String(b.name_id || '').trim().toLowerCase().slice(0, 60);
        if (!target) return json({ error: 'Pick a person.' }, 400);
        if (target === s.name.toLowerCase()) return json({ error: 'You cannot remove yourself. Use Sign out.' }, 400);
        const m = await env.DB.prepare('SELECT name FROM members WHERE team = ? AND name_id = ?').bind(s.team, target).first();
        if (!m) return json({ error: 'No such team member.' }, 404);
        await env.DB.batch([
          env.DB.prepare('DELETE FROM sessions WHERE team = ? AND lower(name) = ?').bind(s.team, target),
          env.DB.prepare('DELETE FROM presence WHERE team = ? AND (name_id = ? OR name_id = ?)').bind(s.team, target, target + '\u0001f'),
          env.DB.prepare('DELETE FROM team_pit WHERE team = ? AND name_id = ?').bind(s.team, target),
          env.DB.prepare('DELETE FROM members WHERE team = ? AND name_id = ?').bind(s.team, target),
          env.DB.prepare('INSERT INTO activity (team, ts, name, k, text) VALUES (?, ?, ?, ?, ?)').bind(s.team, now, s.name, TEAM_KEY, 'Team tools: removed ' + m.name + ' from the team list'),
        ]);
        return json({ ok: true });
      }

      // change history (with before/after for undo, which the browser applies)
      if (url.pathname === '/api/history' && req.method === 'GET') {
        const limit = Math.min(100, Math.max(1, +url.searchParams.get('limit') || 50)), bid = Math.max(0, +url.searchParams.get('before_id') || 0);
        const adm = isAdm(s);
        const r = await env.DB.prepare('SELECT id, ts, name, k, text, ("before" IS NOT NULL AND "after" IS NOT NULL) AS u, undone FROM activity WHERE team = ? AND k <> ? AND text NOT LIKE \'%: changed key\' AND (? = 0 OR id < ?) ORDER BY id DESC LIMIT ?').bind(s.team, LIVE_KEY, bid, bid, limit).all();
        return json({ rows: r.results.map(x => ({ id: x.id, ts: x.ts, name: x.name, k: x.k, text: x.text, undoable: !!x.u && !x.undone && SHARED_KEYS.has(x.k) && (adm || x.name === s.name), mine: x.name === s.name, undone: x.undone || null })), admin: adm, now });
      }
      { const hm = /^\/api\/history\/(\d{1,12})$/.exec(url.pathname);
        if (hm && req.method === 'GET') {
          if (s.kind === 'family') return json({ error: 'Family links can only watch.' }, 403);
          const x = await env.DB.prepare('SELECT k, "before" AS b4, "after" AS af, undone FROM activity WHERE team = ? AND id = ?').bind(s.team, +hm[1]).first();
          if (!x || x.b4 == null || x.af == null) return json({ error: 'This change can no longer be undone.' }, 404);
          if (!isAdm(s)) { const who = await env.DB.prepare('SELECT name FROM activity WHERE team = ? AND id = ?').bind(s.team, +hm[1]).first(); if (!who || who.name !== s.name) return json({ error: 'Only an admin can undo someone else\'s change.' }, 403); }
          return json({ k: x.k, before: x.b4, after: x.af, undone: x.undone || null });
        } }

      if (url.pathname === '/api/data' && req.method === 'PUT') {
        let b; try { b = await req.json(); } catch { return json({ error: 'Bad request.' }, 400); }
        if (!SHARED_KEYS.has(b.key) || typeof b.value !== 'string') return json({ error: 'Not a saved item.' }, 400);
        if (b.value.length > MAX_VALUE) return json({ error: 'Too big to save.' }, 413);
        const base = Math.max(0, +b.base | 0), live = b.key === LIVE_KEY, note0 = String(b.note || '').slice(0, 220);
        const note = live ? (/^Event replay: skipped from [\w -]{1,40} to [\w -]{1,40}$/.test(note0) ? note0 : '') : /: changed key$/.test(note0) ? '' : note0;   // a match simply passing is not a change anybody made
        const undo = Math.max(0, +b.undo | 0);
        if (!isAdm(s)) {   // locked pages are read-only for non-admins; undoing someone else's change is admin-only. Both checked before anything is written.
          const pg = KEY_PAGE[b.key];
          if (pg && await env.DB.prepare('SELECT 1 FROM team_locks WHERE team = ? AND page = ? AND locked = 1').bind(s.team, pg).first()) return json({ error: 'This page is locked to admins.' }, 403);
          if (undo) { const u = await env.DB.prepare('SELECT name FROM activity WHERE id = ? AND team = ?').bind(undo, s.team).first(); if (!u || u.name !== s.name) return json({ error: 'Only an admin can undo someone else\'s change.' }, 403); }
        }
        // look first: if somebody saved before us (or the item already exists for a first save) hand back what is there, nothing is written
        const cur0 = await env.DB.prepare('SELECT v, ts, ver FROM team_data WHERE team = ? AND k = ?').bind(s.team, b.key).first();
        const conflict = c => json({ conflict: true, value: c ? c.v : null, ver: c ? c.ver : 0, ts: c ? c.ts : 0 }, 409);
        if (base === 0 ? !!cur0 : (!cur0 || cur0.ver !== base)) return conflict(cur0);
        if (b.key === '__shared') {   // the family placeholder is never saved over a real key
          let nv = null, ov = null;
          try { nv = JSON.parse(b.value); } catch {}
          try { ov = JSON.parse(cur0.v); } catch {}
          if (nv && ov && nv.frcTok === undefined && ov.frcTok) { nv.frcUser = ov.frcUser; nv.frcTok = ov.frcTok; b.value = JSON.stringify(nv); }   // a page from before this setting existed must not wipe it
          if (nv && (nv.key === VIA_SERVER || nv.nexus === VIA_SERVER)) {
            for (const f of ['key', 'nexus']) if (nv[f] === VIA_SERVER) nv[f] = (ov && ov[f]) || '';
            if (!nv.tpw && ov && ov.tpw) nv.tpw = ov.tpw;
            b.value = JSON.stringify(nv);
          }
        }
        const write = base === 0
          ? env.DB.prepare('INSERT OR IGNORE INTO team_data (team, k, v, ts, by_name, ver) VALUES (?, ?, ?, ?, ?, 1)').bind(s.team, b.key, b.value, now, s.name)
          : env.DB.prepare('UPDATE team_data SET v = ?, ts = ?, by_name = ?, ver = ver + 1 WHERE team = ? AND k = ? AND ver = ?').bind(b.value, now, s.name, s.team, b.key, base);
        const stmts = [write];
        if (note) {   // what it looked like before and after is kept (small items only) so a teammate can undo this change later
          const was = cur0 ? cur0.v : base === 0 && typeof b.prev === 'string' ? b.prev : null;   // a first save may say what it started from (the built-in default)
          const keep = !live && was !== null && was.length <= UNDO_MAX && b.value.length <= UNDO_MAX;
          stmts.push(env.DB.prepare('INSERT INTO activity (team, ts, name, k, text, "before", "after") SELECT ?, ?, ?, ?, ?, ?, ? WHERE changes() > 0').bind(s.team, now, s.name, live ? 'replay' : b.key, note, keep ? was : null, keep ? b.value : null));
        }
        const r = await env.DB.batch(stmts);
        if (!r[0].meta.changes) return conflict(await env.DB.prepare('SELECT v, ts, ver FROM team_data WHERE team = ? AND k = ?').bind(s.team, b.key).first());   // lost a race with another save
        if (undo) await env.DB.prepare('UPDATE activity SET undone = ? WHERE id = ? AND team = ? AND k = ? AND undone IS NULL').bind(s.name, undo, s.team, b.key).run();
        if (note && Math.random() < 0.03) await env.DB.batch([
          env.DB.prepare('DELETE FROM activity WHERE team = ? AND ts < ?').bind(s.team, now - 7 * 864e5),
          env.DB.prepare('UPDATE activity SET "before" = NULL, "after" = NULL WHERE team = ? AND ("before" IS NOT NULL OR "after" IS NOT NULL) AND id NOT IN (SELECT id FROM activity WHERE team = ? ORDER BY id DESC LIMIT 100)').bind(s.team, s.team),
        ]);
        return json({ ok: true, ver: base + 1, ts: now });
      }

      // pit scouting: read a Google Sheet that was "published to web" as CSV (the browser cannot do it reliably)
      if (url.pathname === '/api/pitsheet' && req.method === 'POST') {
        if (s.kind === 'family') return json({ error: 'Family links can only watch.' }, 403);
        let b; try { b = await req.json(); } catch { return json({ error: 'Bad request.' }, 400); }
        const target = sheetUrl(b && b.url);
        if (!target) return json({ error: 'Only published Google Sheets CSV links are allowed.' }, 400);
        const r = await sheetGet(target);
        return r.error ? json({ error: r.error }, 502) : json({ csv: r.csv });
      }

      if (url.pathname === '/api/fieldscout') return await fieldScout(req, env, url, s);

      // Purple Warehouse: this server signs in for the team and passes the shared scouting table along
      if (url.pathname === '/api/tpw/login') {
        if (req.method === 'GET') {
          const r = await env.DB.prepare('SELECT set_by, set_at FROM tpw_login WHERE team = ?').bind(s.team).first();
          if (r) return json({ connected: true, by: r.set_by, at: r.set_at });
          // nothing saved: many teams use the same access token here as in Purple Warehouse, so try the team's login token
          const t = await env.DB.prepare('SELECT token FROM teams WHERE team = ?').bind(s.team).first();
          const chk = t ? await tpwGet(env, `/api/v1/scouting/events/${new Date().getFullYear()}`, s.team, await unseal(env, t.token, 'teams.token:' + s.team), 600) : { ok: false };
          return json(chk.ok ? { connected: true, auto: true } : { connected: false });
        }
        if (req.method === 'DELETE') {
          await env.DB.prepare('DELETE FROM tpw_login WHERE team = ?').bind(s.team).run();
          return json({ ok: true });
        }
        if (req.method === 'PUT') {
          let b; try { b = await req.json(); } catch { return json({ error: 'Bad request.' }, 400); }
          const token = String(b.token || '').trim();
          if (!token || token.length > 300) return json({ error: 'Paste your team\'s Purple Warehouse access token.' }, 400);
          const chk = await tpwGet(env, `/api/v1/scouting/events/${new Date().getFullYear()}`, s.team, token);   // try it before saving
          if (!chk.ok) return json({ error: chk.error }, 400);
          await env.DB.prepare('INSERT INTO tpw_login (team, token, set_by, set_at) VALUES (?, ?, ?, ?) ON CONFLICT(team) DO UPDATE SET token = excluded.token, set_by = excluded.set_by, set_at = excluded.set_at').bind(s.team, await seal(env, token, 'tpw_login.token:' + s.team), s.name, now).run();
          return json({ ok: true, connected: true, by: s.name, at: now });
        }
      }
      if (url.pathname === '/api/tpw/data' && req.method === 'GET') {
        if (s.kind === 'family') return json({ error: 'Scouting data is for team members.', off: true }, 404);
        const ev = String(url.searchParams.get('event') || '').toLowerCase();
        if (!/^\d{4}[a-z0-9]{1,20}$/.test(ev)) return json({ error: 'Bad event key.' }, 400);
        let r = await env.DB.prepare('SELECT token FROM tpw_login WHERE team = ?').bind(s.team).first(), auto = false;
        if (r) r.token = await unseal(env, r.token, 'tpw_login.token:' + s.team);
        else { r = await env.DB.prepare('SELECT token FROM teams WHERE team = ?').bind(s.team).first(); auto = true; if (r) r.token = await unseal(env, r.token, 'teams.token:' + s.team); }   // same token as our site login, if the team uses one for both
        if (!r) return json({ error: 'Purple Warehouse is not connected for your team yet (Settings > Keys).', off: true }, 404);
        const got = await tpwGet(env, `/api/v1/scouting/entry/data/event/${ev}/csv`, s.team, r.token, 45);
        if (!got.ok) return auto ? json({ error: 'Purple Warehouse is not connected for your team yet (Settings > Keys).', off: true }, 404) : json({ error: got.error }, 502);
        const body = got.data.body || {};
        return json({ csv: typeof body.csv === 'string' ? body.csv : '', at: got.at });
      }

      return json({ error: 'Not found.' }, 404);
    } catch (e) {
      return json({ error: 'Server error: ' + (e && e.message || e) }, 500);
    }
  }
}
