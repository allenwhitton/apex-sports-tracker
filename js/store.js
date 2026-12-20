// Local-first state. Everything persists in localStorage; export/import for backup.
const KEY = 'apex:v1';
const blank = () => ({ follows: [], workouts: [], picks: {}, friends: [], me: 'Me', prefs: { league: 'nba' }, abs: {} });

let state = blank();
try { state = { ...blank(), ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch {}

export const get = () => state;
export function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {}
}
export const uid = () => Math.random().toString(36).slice(2, 9);

export const isFollowing = (league, id) => state.follows.some(f => f.league === league && f.id === id);
export function toggleFollow(team) {
  const i = state.follows.findIndex(f => f.league === team.league && f.id === team.id);
  if (i >= 0) state.follows.splice(i, 1);
  else state.follows.push({ league: team.league, id: team.id, abbr: team.abbr, name: team.name, logo: team.logo });
  save();
  return i < 0;
}

export function addWorkout(w) { state.workouts.push({ id: uid(), ...w }); save(); }
export function removeWorkout(id) { state.workouts = state.workouts.filter(w => w.id !== id); save(); }

export function setPick(game, side) {
  const cur = state.picks[game.id];
  if (cur && cur.result) return false;
  state.picks[game.id] = {
    id: game.id, league: game.league, date: game.date, side,
    home: game.home.abbr, away: game.away.abbr, result: null,
  };
  save();
  return true;
}
export function gradePicks(games) {
  let changed = 0;
  for (const g of games) {
    const p = state.picks[g.id];
    if (!p || p.result || !g.completed) continue;
    if (g.home.score === g.away.score) { p.result = 'push'; changed++; continue; }
    const winner = g.home.score > g.away.score ? 'home' : 'away';
    p.result = p.side === winner ? 'win' : 'loss';
    changed++;
  }
  if (changed) save();
  return changed;
}

export function pickStats(picks = Object.values(state.picks)) {
  const done = picks.filter(p => p.result === 'win' || p.result === 'loss').sort((a, b) => new Date(a.date) - new Date(b.date));
  const w = done.filter(p => p.result === 'win').length;
  let streak = 0, best = 0, run = 0;
  for (const p of done) { run = p.result === 'win' ? run + 1 : 0; best = Math.max(best, run); }
  for (let i = done.length - 1; i >= 0 && done[i].result === 'win'; i--) streak++;
  const byLeague = {};
  for (const p of done) { const b = byLeague[p.league] ||= { w: 0, n: 0 }; b.n++; if (p.result === 'win') b.w++; }
  return { w, l: done.length - w, n: done.length, pct: done.length ? w / done.length : 0, streak, best, byLeague };
}

// ----- workouts -----
export const dayKey = d => { const x = new Date(d); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
export function trainStats(now = new Date()) {
  const ws = state.workouts;
  const days = new Set(ws.map(w => w.date));
  let streak = 0; const d = new Date(now);
  if (!days.has(dayKey(d))) d.setDate(d.getDate() - 1);
  while (days.has(dayKey(d))) { streak++; d.setDate(d.getDate() - 1); }
  const weeks = [];
  const mon = new Date(now); mon.setHours(0, 0, 0, 0); mon.setDate(mon.getDate() - ((mon.getDay() + 6) % 7));
  for (let i = 7; i >= 0; i--) {
    const s = new Date(mon); s.setDate(mon.getDate() - i * 7);
    const e = new Date(s); e.setDate(s.getDate() + 7);
    const inWeek = ws.filter(w => { const t = new Date(w.date + 'T12:00'); return t >= s && t < e; });
    weeks.push({
      label: (s.getMonth() + 1) + '/' + s.getDate(),
      min: inWeek.reduce((a, w) => a + w.min, 0),
      load: inWeek.reduce((a, w) => a + w.min * (w.rpe || 5), 0),
      n: inWeek.length,
    });
  }
  const byAct = {};
  ws.forEach(w => { byAct[w.activity] = (byAct[w.activity] || 0) + w.min; });
  const longest = ws.reduce((m, w) => (w.min > (m?.min || 0) ? w : m), null);
  const far = ws.filter(w => w.dist).reduce((m, w) => (w.dist > (m?.dist || 0) ? w : m), null);
  const cur = weeks[weeks.length - 1], prev = weeks[weeks.length - 2];
  return { streak, weeks, byAct, longest, far, total: ws.length, cur, prev };
}

// ----- sharing & backup -----
export function shareCode() {
  const s = pickStats();
  return btoa(JSON.stringify({ n: state.me, w: s.w, l: s.l, s: s.streak, b: s.best }));
}
export function addFriend(code) {
  const o = JSON.parse(atob(code.trim()));
  if (typeof o.w !== 'number' || typeof o.l !== 'number') throw new Error('bad code');
  const i = state.friends.findIndex(f => f.name === o.n);
  const f = { name: String(o.n).slice(0, 24), w: o.w, l: o.l, streak: o.s || 0, best: o.b || 0 };
  if (i >= 0) state.friends[i] = f; else state.friends.push(f);
  save();
}
export function setName(n) { state.me = n.trim().slice(0, 24) || 'Me'; save(); }
export function exportAll() { return JSON.stringify(state, null, 2); }
export function importAll(text) {
  const o = JSON.parse(text);
  state = { ...blank(), ...o };
  save();
}

// ----- Fan ABS challenges (no effect on real games) -----
export const ABS_START = 2;
export const absGame = pk => (state.abs[pk] ||= { left: ABS_START, ch: {} });
export function absChallenge(pk, key, overturned) {
  const g = absGame(pk);
  if (g.ch[key]) return null;
  g.ch[key] = overturned ? 'over' : 'upheld';
  if (!overturned) g.left = Math.max(0, g.left - 1);   // success keeps the challenge
  save();
  return g.ch[key];
}
export function absTotals() {
  let w = 0, n = 0;
  Object.values(state.abs).forEach(g => Object.values(g.ch).forEach(r => { n++; if (r === 'over') w++; }));
  return { w, n, pct: n ? w / n : 0 };
}
