import * as api from './api.js';
import * as store from './store.js';

const $ = s => document.querySelector(s);
const view = $('#view');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const S = store.get();

const ui = {
  tab: 'scores',
  league: S.prefs?.league || 'nba',
  date: new Date(),
  open: new Set(),
  details: {},
  games: {},
  standLeague: 'nba',
  pickerLeague: 'nba',
  token: 0,
};

// ---------- helpers ----------
const logo = (t, cls = '') => t.logo
  ? `<img src="${esc(t.logo)}" alt="" loading="lazy" class="${cls}">`
  : `<span class="logo-ph">${esc((t.abbr || '?').slice(0, 3))}</span>`;
const timeOf = iso => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const pct = x => (x * 100).toFixed(0) + '%';
const sameDay = (a, b) => a.toDateString() === b.toDateString();

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.h); toast.h = setTimeout(() => (t.hidden = true), 2200);
}
function sheet(html) {
  const s = $('#sheet'); s.innerHTML = `<div class="sheet-in">${html}</div>`; s.hidden = false;
}
const closeSheet = () => { $('#sheet').hidden = true; };

function bars(vals, labels, color = 'var(--acc)') {
  const W = 320, H = 130, pad = 18, max = Math.max(...vals, 1);
  const bw = (W - pad * 2) / vals.length;
  const rects = vals.map((v, i) => {
    const h = Math.round((H - 40) * v / max);
    return `<rect x="${pad + i * bw + 4}" y="${H - 20 - h}" width="${bw - 8}" height="${Math.max(h, 2)}" rx="4" fill="${color}" opacity="${i === vals.length - 1 ? 1 : .6}"/>`
      + `<text x="${pad + i * bw + bw / 2}" y="${H - 6}" text-anchor="middle">${esc(labels[i])}</text>`
      + (v ? `<text x="${pad + i * bw + bw / 2}" y="${H - 24 - h}" text-anchor="middle">${v}</text>` : '');
  }).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Bar chart">${rects}</svg>`;
}
function winProb(wp, home, away) {
  if (!wp?.length) return '';
  const W = 320, H = 70, n = wp.length;
  const pts = wp.map((v, i) => `${(i / (n - 1 || 1) * W).toFixed(1)},${(H - v * H).toFixed(1)}`).join(' ');
  return `<svg class="chart" viewBox="0 0 ${W} ${H + 14}" role="img" aria-label="Win probability">
    <line x1="0" x2="${W}" y1="${H / 2}" y2="${H / 2}" stroke="var(--line)" stroke-dasharray="3 3"/>
    <polyline points="${pts}" fill="none" stroke="var(--acc2)" stroke-width="2"/>
    <text x="2" y="${H + 11}">${esc(home)} win probability ↑ / ${esc(away)} ↓</text></svg>`;
}
const skeleton = n => Array.from({ length: n }, () => '<div class="sk"></div>').join('');
const errorCard = (msg, act = 'refresh') => `<div class="card err"><b>Couldn't load data.</b><div class="sub">${esc(msg)}</div><button class="btn sm" data-action="${act}">Try again</button></div>`;
const empty = (t, s) => `<div class="empty"><b>${esc(t)}</b>${esc(s || '')}</div>`;
const leagueSeg = (cur, action) => `<div class="seg">${Object.entries(api.LEAGUES).map(([k, v]) => `<button class="${k === cur ? 'on' : ''}" data-action="${action}" data-v="${k}">${v.label}</button>`).join('')}</div>`;

// ---------- Scores ----------
function pickBar(g) {
  const p = S.picks[g.id];
  const btn = (side, t) => {
    const mine = p?.side === side;
    let cls = mine ? 'on' : '';
    if (mine && p.result === 'win') cls = 'right';
    if (mine && p.result === 'loss') cls = 'wrong';
    return `<button class="${cls}" data-action="pick" data-id="${g.id}" data-side="${side}" ${g.state === 'pre' ? '' : 'disabled'}>${mine ? '✓ ' : ''}${esc(t.abbr)}</button>`;
  };
  if (g.state !== 'pre' && !p) return '';
  return `<div class="pickbar">${btn('away', g.away)}${btn('home', g.home)}</div>`;
}
function gameCard(g) {
  const live = g.state === 'in', fin = g.state === 'post';
  const pill = live ? `<span class="pill live">LIVE</span>` : fin ? `<span class="pill final">${esc(g.detail || 'Final')}</span>` : `<span class="pill pre">${esc(timeOf(g.date))}</span>`;
  const row = (t, other) => {
    const lose = fin && other.score != null && t.score < other.score;
    return `<div class="row ${lose ? 'lose' : ''}">${logo(t)}<div class="nm"><b>${esc(t.name || t.abbr)}</b><small>${esc(t.record)}</small></div><div class="sc">${g.state === 'pre' ? '' : t.score ?? ''}</div></div>`;
  };
  const open = ui.open.has(g.id);
  return `<div class="card game">
    <button class="game-main" data-action="toggle-game" data-id="${g.id}">
      <div class="gh"><span>${live ? esc(g.detail) : esc(g.venue)}</span>${pill}</div>
      ${row(g.away, g.home)}${row(g.home, g.away)}
    </button>
    ${pickBar(g) ? `<div style="padding:0 14px 14px">${pickBar(g)}</div>` : ''}
    ${open ? detailHTML(g) : ''}
  </div>`;
}
function detailHTML(g) {
  const d = ui.details[g.id];
  const n = Math.max(g.home.lines.length, g.away.lines.length);
  let ls = '';
  if (n && g.state !== 'pre') {
    const hdr = Array.from({ length: n }, (_, i) => `<th>${i + 1}</th>`).join('');
    const r = t => `<tr><td>${esc(t.abbr)}</td>${Array.from({ length: n }, (_, i) => `<td>${esc(t.lines[i] ?? '')}</td>`).join('')}<td><b>${t.score ?? ''}</b></td></tr>`;
    ls = `<table class="linescore"><tr><th></th>${hdr}<th>T</th></tr>${r(g.away)}${r(g.home)}</table>`;
  }
  const leaders = d?.leaders?.length
    ? `<div class="leaders">${d.leaders.map(t => `<div><b>${esc(t.team)}</b>${t.items.map(i => `<small>${esc(i.cat)}</small>${esc(i.who)} ${esc(i.val)}`).join('<br>')}</div>`).join('')}</div>` : '';
  const meta = [g.broadcast && '📺 ' + g.broadcast, g.odds?.line && 'Line ' + g.odds.line, g.odds?.ou && 'O/U ' + g.odds.ou, g.venue].filter(Boolean).map(esc).join('</span><span>');
  return `<div class="detail">${ls}${d ? winProb(d.wp, g.home.abbr, g.away.abbr) : '<div class="sub">Loading details…</div>'}${leaders}<div class="meta"><span>${meta}</span></div></div>`;
}

async function loadScores(silent) {
  const my = ++ui.token;
  if (!silent) view.innerHTML = head() + skeleton(4);
  try {
    const games = await api.scoreboard(ui.league, ui.date);
    if (my !== ui.token) return;
    games.forEach(g => (ui.games[g.id] = g));
    store.gradePicks(games);
    ui.lastGames = games;
    view.innerHTML = head() + (games.length ? games.map(gameCard).join('') : empty('No games', 'Nothing scheduled in this window. Try another day.'));
    stamp();
    scheduleAuto(games.some(g => g.state === 'in'));
  } catch (e) {
    if (my === ui.token) view.innerHTML = head() + errorCard(e.message);
  }
  function head() {
    return leagueSeg(ui.league, 'league') + `<div class="datebar"><button data-action="day" data-v="-1">‹</button><b>${esc(api.dateLabel(ui.league, ui.date))}</b><button data-action="day" data-v="1">›</button></div>`;
  }
}
let autoH;
function scheduleAuto(live) {
  clearTimeout(autoH);
  if (live && ui.tab === 'scores') autoH = setTimeout(() => ui.tab === 'scores' && loadScores(true), 30_000);
}

// ---------- Standings ----------
async function loadStandings() {
  const my = ++ui.token;
  const head = leagueSeg(ui.standLeague, 'stand-league');
  view.innerHTML = head + skeleton(3);
  try {
    const groups = await api.standings(ui.standLeague);
    if (my !== ui.token) return;
    const nfl = ui.standLeague === 'nfl';
    view.innerHTML = head + (groups.map(g => `<div class="card"><h3>${esc(g.name)}</h3><table class="tbl">
      <tr><th>Team</th><th>W</th><th>L</th>${nfl ? '<th>T</th>' : ''}<th>PCT</th><th>${nfl ? 'DIFF' : 'STRK'}</th></tr>
      ${g.rows.map((r, i) => `<tr><td><span class="rk">${i + 1}</span>${logo(r)}${esc(r.abbr || r.name)}<button class="star ${store.isFollowing(ui.standLeague, r.id) ? 'on' : ''}" data-action="follow" data-league="${ui.standLeague}" data-id="${esc(r.id)}" data-abbr="${esc(r.abbr)}" data-name="${esc(r.name)}" data-logo="${esc(r.logo)}" aria-label="Follow">★</button></td>
      <td>${esc(r.w)}</td><td>${esc(r.l)}</td>${nfl ? `<td>${esc(r.t)}</td>` : ''}<td>${esc(r.pctD)}</td><td>${esc(nfl ? r.diff : r.streak)}</td></tr>`).join('')}
    </table></div>`).join('') || empty('No standings available'));
    stamp();
  } catch (e) { if (my === ui.token) view.innerHTML = head + errorCard(e.message); }
}

// ---------- My teams ----------
function teamForm(f, events) {
  const done = events.filter(e => e.completed).sort((a, b) => new Date(a.date) - new Date(b.date));
  const mine = e => (e.home.id === f.id ? [e.home, e.away] : [e.away, e.home]);
  const res = done.map(e => {
    const [me, op] = mine(e);
    const r = me.score > op.score ? 'W' : me.score < op.score ? 'L' : 'T';
    return { r, e, me, op };
  });
  const next = events.filter(e => e.state !== 'post').sort((a, b) => new Date(a.date) - new Date(b.date))[0];
  const w = res.filter(x => x.r === 'W').length, l = res.filter(x => x.r === 'L').length;
  return { res, next, last5: res.slice(-5), w, l };
}
async function followData() {
  return Promise.all(S.follows.map(async f => {
    try { return { f, ...teamForm(f, await api.schedule(f.league, f.id)) }; }
    catch { return { f, res: [], last5: [], failed: true }; }
  }));
}
async function loadTeams() {
  const my = ++ui.token;
  const add = `<div class="rowbtn" style="margin:0 0 12px"><button class="btn" data-action="add-team">+ Follow a team</button></div>`;
  if (!S.follows.length) { view.innerHTML = add + empty('No teams yet', 'Follow teams to get form guides, next games and results. You can also tap ★ in the standings.'); return; }
  view.innerHTML = add + skeleton(S.follows.length);
  const data = await followData();
  if (my !== ui.token) return;
  view.innerHTML = add + data.map(({ f, last5, next, w, l, res, failed }) => {
    const last = res.at(-1);
    return `<div class="card">
      <div class="row">${logo(f)}<div class="nm"><b>${esc(f.name)}</b><small>${api.LEAGUES[f.league].label}${failed ? ' · offline' : ` · ${w}-${l} this season`}</small></div>
      <button class="btn ghost sm" data-action="follow" data-league="${f.league}" data-id="${f.id}" data-name="${esc(f.name)}" data-abbr="${esc(f.abbr)}" data-logo="${esc(f.logo)}">Unfollow</button></div>
      <div class="form" style="margin:8px 0">${last5.map(x => `<i class="${x.r}">${x.r}</i>`).join('') || '<small class="sub">No results yet</small>'}</div>
      ${last ? `<div class="sub" style="margin:0">Last: <b>${last.r}</b> ${last.me.score}–${last.op.score} ${last.me === last.e.home ? 'vs' : '@'} ${esc(last.op.abbr)}</div>` : ''}
      ${next ? `<div class="sub" style="margin:4px 0 0">Next: ${next.state === 'in' ? '<b style="color:var(--live)">LIVE</b> ' : ''}${next.home.id === f.id ? 'vs' : '@'} ${esc((next.home.id === f.id ? next.away : next.home).abbr)} · ${new Date(next.date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })} ${esc(timeOf(next.date))}</div>` : ''}
    </div>`;
  }).join('');
  stamp();
}
async function openTeamPicker() {
  sheet(`<h2>Follow a team</h2>${leagueSeg(ui.pickerLeague, 'picker-league')}<div id="plist">${skeleton(2)}</div><div class="rowbtn"><button class="btn ghost" data-action="close-sheet">Done</button></div>`);
  try {
    const list = await api.teams(ui.pickerLeague);
    const el = $('#plist'); if (!el) return;
    el.innerHTML = `<div class="pgrid">${list.map(t => `<button class="pteam ${store.isFollowing(t.league, t.id) ? 'on' : ''}" data-action="follow" data-sheet="1" data-league="${t.league}" data-id="${t.id}" data-name="${esc(t.name)}" data-abbr="${esc(t.abbr)}" data-logo="${esc(t.logo)}">${logo(t)}<span>${esc(t.name)}</span></button>`).join('')}</div>`;
  } catch (e) { $('#plist').innerHTML = errorCard(e.message, 'add-team'); }
}

// ---------- Train ----------
const ACTS = ['Basketball', 'Baseball', 'Football', 'Run', 'Lift', 'Bike', 'Swim', 'Walk', 'Yoga', 'Other'];
function loadTrain() {
  const t = store.trainStats();
  const wk = t.cur, pv = t.prev;
  const delta = pv.min ? Math.round((wk.min - pv.min) / pv.min * 100) : null;
  const acts = Object.entries(t.byAct).sort((a, b) => b[1] - a[1]);
  const recent = [...S.workouts].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 12);
  view.innerHTML = `
    <div class="rowbtn" style="margin:0 0 12px"><button class="btn" data-action="log-workout">+ Log workout</button></div>
    <div class="tiles">
      <div class="tile"><small>Streak</small><b>${t.streak}d</b></div>
      <div class="tile"><small>This week</small><b>${wk.min}m</b>${delta != null ? `<em>${delta >= 0 ? '▲' : '▼'} ${Math.abs(delta)}% vs last week</em>` : ''}</div>
      <div class="tile"><small>Sessions</small><b>${t.total}</b></div>
      <div class="tile"><small>Longest</small><b>${t.longest ? t.longest.min + 'm' : '–'}</b>${t.longest ? `<em>${esc(t.longest.activity)}</em>` : ''}</div>
    </div>
    <div class="card"><h3>Weekly training load (minutes × effort)</h3>${bars(t.weeks.map(w => w.load), t.weeks.map(w => w.label), 'var(--acc2)')}</div>
    ${acts.length ? `<div class="card"><h3>Minutes by activity</h3>${acts.map(([a, m]) => `<div class="wi" style="margin-bottom:6px"><span>${esc(a)}</span><b>${m}m</b></div>`).join('')}</div>` : ''}
    <div class="card"><h3>Recent</h3>${recent.length ? `<div class="wlist">${recent.map(w => `<div class="wi"><div><b>${esc(w.activity)}</b> · ${w.min}m${w.dist ? ` · ${w.dist} ${esc(w.unit || 'km')}` : ''} · RPE ${w.rpe}<br><small>${esc(w.date)}${w.note ? ' · ' + esc(w.note) : ''}</small></div><button data-action="del-workout" data-id="${w.id}" aria-label="Delete">✕</button></div>`).join('')}</div>` : empty('Nothing logged', 'Add your first session to start a streak.')}</div>`;
}
function workoutSheet() {
  sheet(`<h2>Log workout</h2><form data-form="workout">
    <div class="grid2"><div><label>Activity</label><select name="activity">${ACTS.map(a => `<option>${a}</option>`).join('')}</select></div>
    <div><label>Date</label><input type="date" name="date" value="${store.dayKey(new Date())}" required></div></div>
    <div class="grid2"><div><label>Minutes</label><input type="number" name="min" min="1" max="600" inputmode="numeric" required></div>
    <div><label>Effort (1–10)</label><input type="number" name="rpe" min="1" max="10" value="6" inputmode="numeric"></div></div>
    <div class="grid2"><div><label>Distance (optional)</label><input type="number" name="dist" min="0" step="0.01" inputmode="decimal"></div>
    <div><label>Unit</label><select name="unit"><option>km</option><option>mi</option></select></div></div>
    <label>Notes</label><textarea name="note" rows="2" maxlength="200"></textarea>
    <div class="rowbtn"><button class="btn" type="submit">Save</button><button class="btn ghost" type="button" data-action="close-sheet">Cancel</button></div></form>`);
}

// ---------- Picks ----------
async function gradePending() {
  const now = Date.now();
  const pend = Object.values(S.picks).filter(p => !p.result && now - new Date(p.date) > 3 * 3600_000);
  const groups = new Map();
  pend.forEach(p => groups.set(p.league + '|' + store.dayKey(p.date), p));
  for (const [k, p] of groups) {
    try { store.gradePicks(await api.scoreboard(p.league, new Date(p.date))); } catch {}
  }
}
async function loadPicks() {
  const my = ++ui.token;
  view.innerHTML = skeleton(3);
  await gradePending();
  if (my !== ui.token) return;
  const st = store.pickStats();
  const board = [{ name: S.me + ' (you)', w: st.w, l: st.l, streak: st.streak, me: true }, ...S.friends]
    .sort((a, b) => (b.w / Math.max(b.w + b.l, 1)) - (a.w / Math.max(a.w + a.l, 1)) || b.w - a.w);
  const mine = Object.values(S.picks).sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 25);
  view.innerHTML = `
    <div class="tiles">
      <div class="tile"><small>Record</small><b>${st.w}-${st.l}</b></div>
      <div class="tile"><small>Accuracy</small><b>${st.n ? pct(st.pct) : '–'}</b></div>
      <div class="tile"><small>Streak</small><b>${st.streak}</b><em>best ${st.best}</em></div>
      <div class="tile"><small>Pending</small><b>${Object.values(S.picks).filter(p => !p.result).length}</b></div>
    </div>
    <div class="card"><h3>Leaderboard</h3><table class="tbl"><tr><th>Player</th><th>W-L</th><th>PCT</th><th>STRK</th></tr>
      ${board.map(p => `<tr><td>${esc(p.name)}</td><td>${p.w}-${p.l}</td><td>${p.w + p.l ? pct(p.w / (p.w + p.l)) : '–'}</td><td>${p.streak}</td></tr>`).join('')}</table>
      <div class="rowbtn"><button class="btn sm" data-action="share">Share my code</button><button class="btn ghost sm" data-action="add-friend">Add friend</button><button class="btn ghost sm" data-action="set-name">Rename me</button></div></div>
    <div class="card"><h3>Your picks</h3>${mine.length ? `<div class="wlist">${mine.map(p => `<div class="wi"><div><b>${esc(p.away)} @ ${esc(p.home)}</b><br><small>${esc(api.LEAGUES[p.league].label)} · picked ${esc(p[p.side === 'home' ? 'home' : 'away'] || p.side)} · ${new Date(p.date).toLocaleDateString()}</small></div><span class="pill ${p.result === 'win' ? 'pre' : 'final'}">${p.result ? p.result.toUpperCase() : 'PENDING'}</span></div>`).join('')}</div>` : empty('No picks yet', 'Open Scores and tap a team under any upcoming game.')}</div>`;
}

// ---------- Insights ----------
async function loadInsights() {
  const my = ++ui.token;
  view.innerHTML = skeleton(4);
  const today = new Date();
  const [slates, follows] = await Promise.all([
    Promise.all(Object.keys(api.LEAGUES).map(l => api.scoreboard(l, today).catch(() => []))),
    followData(),
  ]);
  if (my !== ui.token) return;
  slates.flat().forEach(g => (ui.games[g.id] = g));
  store.gradePicks(slates.flat());
  const all = slates.flat();
  const live = all.filter(g => g.state === 'in');
  const ps = store.pickStats(), ts = store.trainStats();
  const close = live.filter(g => g.home.score != null && Math.abs(g.home.score - g.away.score) <= (g.league === 'mlb' ? 1 : g.league === 'nfl' ? 8 : 6));
  view.innerHTML = `
    <div class="tiles">
      <div class="tile"><small>Games today</small><b>${all.length}</b><em>${live.length} live now</em></div>
      <div class="tile"><small>Close games live</small><b>${close.length}</b></div>
      <div class="tile"><small>Pick accuracy</small><b>${ps.n ? pct(ps.pct) : '–'}</b><em>${ps.w}-${ps.l}</em></div>
      <div class="tile"><small>Training streak</small><b>${ts.streak}d</b><em>${ts.cur.min}m this week</em></div>
    </div>
    ${close.length ? `<div class="card"><h3>Watch now</h3>${close.map(g => `<div class="wi" style="margin-bottom:6px"><span>${esc(g.away.abbr)} ${g.away.score} – ${g.home.score} ${esc(g.home.abbr)}</span><small>${esc(api.LEAGUES[g.league].label)} · ${esc(g.detail)}</small></div>`).join('')}</div>` : ''}
    <div class="card"><h3>Form guide · your teams</h3>${follows.length ? follows.map(({ f, last5, w, l }) => `<div class="row">${logo(f)}<div class="nm"><b>${esc(f.name)}</b><small>${w}-${l}</small></div><div class="form">${last5.map(x => `<i class="${x.r}">${x.r}</i>`).join('')}</div></div>`).join('') : '<div class="sub">Follow teams to see their form here.</div>'}</div>
    <div class="card"><h3>Pick accuracy by league</h3>${Object.keys(ps.byLeague).length ? Object.entries(ps.byLeague).map(([k, v]) => `<div class="wi" style="margin-bottom:6px"><span>${api.LEAGUES[k].label}</span><b>${pct(v.w / v.n)} <small>(${v.w}/${v.n})</small></b></div>`).join('') : '<div class="sub">Graded picks will appear here.</div>'}</div>
    <div class="card"><h3>Training load · last 8 weeks</h3>${bars(ts.weeks.map(w => w.load), ts.weeks.map(w => w.label), 'var(--acc2)')}</div>
    <div class="card"><h3>Your data</h3><div class="sub">Everything is stored on this device. Back it up or move it.</div><div class="rowbtn"><button class="btn sm" data-action="export">Export</button><button class="btn ghost sm" data-action="import">Import</button></div></div>`;
  stamp();
}

// ---------- shell ----------
function stamp() {
  $('#sync').textContent = api.net.offline ? 'offline · cached' : api.net.updated ? 'Updated ' + new Date(api.net.updated).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
}
function go(tab) {
  ui.tab = tab; clearTimeout(autoH);
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  window.scrollTo(0, 0);
  ({ scores: () => loadScores(), standings: loadStandings, teams: loadTeams, train: loadTrain, picks: loadPicks, insights: loadInsights })[tab]();
}
const reloadCurrent = () => go(ui.tab);

document.addEventListener('click', async e => {
  if (e.target.id === 'sheet') return closeSheet();
  const tabBtn = e.target.closest('#tabs button');
  if (tabBtn) return go(tabBtn.dataset.tab);
  const el = e.target.closest('[data-action]'); if (!el) return;
  const d = el.dataset;
  switch (d.action) {
    case 'refresh': return reloadCurrent();
    case 'league': ui.league = d.v; S.prefs.league = d.v; store.save(); ui.date = new Date(); return loadScores();
    case 'day': ui.date = new Date(ui.date.getTime() + Number(d.v) * api.stepFor(ui.league) * 86400000); return loadScores();
    case 'toggle-game': {
      const id = d.id;
      if (ui.open.has(id)) ui.open.delete(id); else {
        ui.open.add(id);
        const g = ui.games[id];
        if (g && !ui.details[id]) api.summary(g.league, id).then(x => { ui.details[id] = x; if (ui.tab === 'scores') loadScores(true); }).catch(() => { ui.details[id] = { leaders: [], wp: [] }; if (ui.tab === 'scores') loadScores(true); });
      }
      return loadScores(true);
    }
    case 'pick': {
      const g = ui.games[d.id]; if (!g) return;
      if (g.state !== 'pre') return toast('Picks lock at game time');
      store.setPick(g, d.side); toast('Pick saved: ' + g[d.side].abbr);
      return loadScores(true);
    }
    case 'stand-league': ui.standLeague = d.v; return loadStandings();
    case 'follow': {
      const on = store.toggleFollow({ league: d.league, id: d.id, abbr: d.abbr, name: d.name, logo: d.logo });
      toast(on ? 'Following ' + d.name : 'Unfollowed');
      if (d.sheet) { el.classList.toggle('on', on); return; }
      return reloadCurrent();
    }
    case 'add-team': return openTeamPicker();
    case 'picker-league': ui.pickerLeague = d.v; return openTeamPicker();
    case 'close-sheet': closeSheet(); return ui.tab === 'teams' && loadTeams();
    case 'log-workout': return workoutSheet();
    case 'del-workout': store.removeWorkout(d.id); return loadTrain();
    case 'share': {
      const code = store.shareCode();
      try { await navigator.clipboard.writeText(code); toast('Code copied. Send it to a friend.'); }
      catch { sheet(`<h2>Your code</h2><textarea rows="4" readonly>${esc(code)}</textarea><div class="rowbtn"><button class="btn ghost" data-action="close-sheet">Close</button></div>`); }
      return;
    }
    case 'add-friend': return sheet(`<h2>Add friend</h2><div class="sub">Paste the code they shared.</div><form data-form="friend"><textarea name="code" rows="3" required></textarea><div class="rowbtn"><button class="btn" type="submit">Add</button><button class="btn ghost" type="button" data-action="close-sheet">Cancel</button></div></form>`);
    case 'set-name': return sheet(`<h2>Display name</h2><form data-form="name"><input name="name" value="${esc(S.me)}" maxlength="24"><div class="rowbtn"><button class="btn" type="submit">Save</button></div></form>`);
    case 'export': {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([store.exportAll()], { type: 'application/json' }));
      a.download = 'apex-backup-' + store.dayKey(new Date()) + '.json'; a.click(); return;
    }
    case 'import': return sheet(`<h2>Import backup</h2><div class="sub">This replaces data on this device.</div><form data-form="import"><input type="file" name="file" accept="application/json" required><div class="rowbtn"><button class="btn" type="submit">Import</button><button class="btn ghost" type="button" data-action="close-sheet">Cancel</button></div></form>`);
  }
});

document.addEventListener('submit', async e => {
  const f = e.target.closest('form[data-form]'); if (!f) return;
  e.preventDefault();
  const fd = new FormData(f), kind = f.dataset.form;
  try {
    if (kind === 'workout') {
      store.addWorkout({ activity: fd.get('activity'), date: fd.get('date'), min: +fd.get('min'), rpe: +fd.get('rpe') || 5, dist: +fd.get('dist') || 0, unit: fd.get('unit'), note: String(fd.get('note') || '').trim() });
      closeSheet(); toast('Workout saved'); loadTrain();
    } else if (kind === 'friend') {
      store.addFriend(String(fd.get('code'))); closeSheet(); toast('Friend added'); loadPicks();
    } else if (kind === 'name') {
      store.setName(String(fd.get('name'))); closeSheet(); loadPicks();
    } else if (kind === 'import') {
      store.importAll(await fd.get('file').text()); closeSheet(); toast('Imported'); location.reload();
    }
  } catch { toast(kind === 'friend' ? 'That code is not valid' : 'Something went wrong'); }
});

window.addEventListener('online', reloadCurrent);
document.addEventListener('visibilitychange', () => { if (!document.hidden && ui.tab === 'scores') loadScores(true); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

go('scores');
