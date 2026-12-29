// Nexus parts requests: data layer only. Fed by the existing Nexus poll in app.js (no extra network request).
// window.Parts.pitOf(team) is a resolver the Pit Map sets (team -> pit id); until then pit is null.
(function () {
  const clean = v => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
  const teamNum = v => String(v == null ? '' : v).replace(/^frc/i, '').replace(/\D/g, '');
  let items = [], sig = '[]', demoMode = false;
  const subs = new Set(), demoBase = Date.now() - 4 * 60000; // demo requests look a few minutes old
  const P = {
    demo: false,
    pitOf: null,
    list() {
      return items.map(r => { let pit = r.pit; try { if (P.pitOf) pit = P.pitOf(r.team) || pit; } catch {} return Object.assign({}, r, { pit: pit || null }); });
    },
    has(team) { const t = teamNum(team); return !!t && items.some(r => r.team === t); },
    byTeam(team) { const t = teamNum(team); return t ? P.list().filter(r => r.team === t) : []; },
    count() { return items.length; },
    onChange(fn) { if (typeof fn !== 'function') return () => {}; subs.add(fn); return () => subs.delete(fn); },
    // Called from app.js with the raw partsRequests array (or null when Nexus is off / failed).
    feed(raw) {
      if (demoMode) return;
      let next = [];
      try {
        next = (Array.isArray(raw) ? raw : []).map((r, i) => {
          if (!r || typeof r !== 'object') return null;
          const team = teamNum(r.requestedByTeam || r.team), text = clean(r.parts || r.text || r.message);
          if (!team || !text) return null;
          const ts = +r.postedTime || 0;
          return { id: clean(r.id) || (team + ':' + ts + ':' + i), team, pit: null, text, parts: [text], ts, raw: r };
        }).filter(Boolean).sort((a, b) => b.ts - a.ts);
      } catch { next = []; }
      set(next);
    },
    // Deterministic fake requests for demo mode, built from the demo event's matches. No network.
    feedDemo(matches, us) {
      demoMode = true; P.demo = true;
      const ours = teamNum(us), seen = [], red = new Set();
      const nm = k => teamNum(k);
      let partner = '';
      (matches || []).slice().sort((a, b) => (a.match_number || 0) - (b.match_number || 0)).forEach(m => {
        const al = m.alliances || {};
        ['red', 'blue'].forEach(c => {
          const ks = ((al[c] || {}).team_keys || []).map(nm);
          if (ours && ks.includes(ours) && !partner) partner = ks.find(x => x && x !== ours) || '';
          ks.forEach(t => { if (t && !red.has(t)) { red.add(t); seen.push(t); } });
        });
      });
      const pool = seen.filter(t => t !== ours && t !== partner);
      const texts = ['Need 1/2in hex shaft', 'Need a 40A breaker', 'Need 6mm bolts, M6x20', 'Need a spare battery connector', 'Need zip ties and Velcro'];
      const teams = (partner ? [partner] : []).concat(pool.filter((_, i) => i % Math.max(1, Math.floor(pool.length / 5)) === 0)).slice(0, 5);
      const base = demoBase;
      set(teams.map((t, i) => ({ id: 'demo' + i, team: t, pit: null, text: texts[i], parts: [texts[i]], ts: base - i * 11 * 60000, raw: { demo: true, requestedByTeam: t, parts: texts[i] } })));
    },
    clearDemo() { if (demoMode) { demoMode = false; P.demo = false; set([]); } }
  };
  function set(next) {
    const s = JSON.stringify(next.map(r => [r.id, r.team, r.text]));
    items = next;
    if (s === sig) return;
    sig = s;
    subs.forEach(fn => { try { fn(P.list()); } catch {} });
  }
  window.Parts = P;
})();
