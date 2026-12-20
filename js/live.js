// Live tab: game trackers (football first-down field, basketball shot chart, MLB), team trackers, and Fan ABS Live.
import * as api from './api.js';
import * as mlb from './mlb.js';
import * as store from './store.js';
import * as T from './trackers.js';
import { view, esc, logo, timeOf, skeleton, errorCard, empty, leagueSeg, seg, sheet, closeSheet, toast, onSheetClose, pct } from './ui.js';

const L = {
  sub: 'now', teamLeague: 'nba', court: 'both',
  games: {},            // `${league}:${id}` -> game
  trk: null, trkTimer: null,
  absDate: new Date(), abs: null, absTimer: null, playTimer: null,
};
const gkey = (l, id) => l + ':' + id;
export const cache = games => games.forEach(g => (L.games[gkey(g.league, g.id)] = g));

function stopAll() {
  clearInterval(L.trkTimer); clearInterval(L.absTimer); clearInterval(L.playTimer);
  L.trk = null; L.abs = null;
}
onSheetClose(stopAll);

// ---------- first-down detection (used by Scores refresh and the tracker) ----------
const lastSit = new Map();
export function firstDowns(games) {
  const out = [];
  for (const g of games) {
    const s = g.sit;
    if (!s || s.kind !== 'football') { lastSit.delete(g.league + g.id); continue; }
    const prev = lastSit.get(g.league + g.id);
    if (prev && s.down === 1 && prev.down > 1 && prev.poss === s.poss) {
      const t = g.home.id === s.poss ? g.home : g.away;
      out.push(`First down, ${t.abbr}!`);
    }
    lastSit.set(g.league + g.id, { down: s.down, poss: s.poss });
  }
  return out;
}

// ---------- Live tab ----------
const SUBS = [['now', 'Live now'], ['team', 'By team'], ['abs', 'Fan ABS']];
export function render() {
  const head = seg(L.sub, 'live-sub', SUBS);
  if (L.sub === 'now') return renderNow(head);
  if (L.sub === 'team') return renderTeams(head);
  return renderAbsHome(head);
}

function gameRow(g) {
  const live = g.state === 'in';
  const tag = g.sit?.text ? `<span class="pill final">${esc(g.sit.text)}</span>`
    : g.sit?.kind === 'baseball' ? `<span class="pill final">${g.sit.balls}-${g.sit.strikes}, ${g.sit.outs} out</span>` : '';
  return `<button class="card game-main trow" data-action="open-tracker" data-league="${g.league}" data-id="${g.id}">
    <div class="gh"><span>${api.LEAGUES[g.league].label}${g.sit?.red ? ' · <b style="color:var(--live)">RED ZONE</b>' : ''}</span>${live ? '<span class="pill live">LIVE</span>' : g.state === 'post' ? `<span class="pill final">${esc(g.detail || 'Final')}</span>` : `<span class="pill pre">${esc(timeOf(g.date))}</span>`}</div>
    <div class="row">${logo(g.away)}<div class="nm"><b>${esc(g.away.name || g.away.abbr)}</b></div><div class="sc">${g.state === 'pre' ? '' : g.away.score ?? ''}</div></div>
    <div class="row">${logo(g.home)}<div class="nm"><b>${esc(g.home.name || g.home.abbr)}</b></div><div class="sc">${g.state === 'pre' ? '' : g.home.score ?? ''}</div></div>
    ${tag ? `<div style="margin-top:6px">${tag}</div>` : ''}</button>`;
}

async function renderNow(head) {
  view.innerHTML = head + skeleton(4);
  const sets = await Promise.allSettled(Object.keys(api.LEAGUES).map(l => api.scoreboard(l, new Date())));
  if (L.sub !== 'now') return;
  const all = sets.flatMap(s => (s.status === 'fulfilled' ? s.value : []));
  cache(all);
  const today = new Date().toDateString();
  const live = all.filter(g => g.state === 'in');
  const later = all.filter(g => g.state === 'pre' && new Date(g.date).toDateString() === today);
  const done = all.filter(g => g.state === 'post' && new Date(g.date).toDateString() === today).slice(0, 20);
  const sec = (t, list) => list.length ? `<h3 class="sec">${t}</h3>${list.map(gameRow).join('')}` : '';
  view.innerHTML = head + (sets.every(s => s.status === 'rejected') ? errorCard('Network unavailable', 'refresh')
    : (sec(`Live now (${live.length})`, live) + sec('Later today', later) + sec('Finished today', done)
      || empty('No games today', 'Use By team to open the most recent game for any team, or Fan ABS to replay an MLB game.')));
  firstDowns(live).forEach(toast);
}

async function renderTeams(head) {
  view.innerHTML = head + leagueSeg(L.teamLeague, 'team-league') + skeleton(3);
  try {
    const list = await api.teams(L.teamLeague);
    if (L.sub !== 'team') return;
    view.innerHTML = head + leagueSeg(L.teamLeague, 'team-league')
      + `<div class="sub">Tap any team to open its live game tracker, or its most recent game when it isn't playing.</div>`
      + `<div class="pgrid">${list.map(t => `<button class="pteam" data-action="team-tracker" data-league="${t.league}" data-id="${t.id}">${logo(t)}<span>${esc(t.name)}</span></button>`).join('')}</div>`;
  } catch (e) { view.innerHTML = head + leagueSeg(L.teamLeague, 'team-league') + errorCard(e.message); }
}

async function openTeamTracker(league, id) {
  toast('Finding game…');
  try {
    const ev = await api.schedule(league, id);
    const sorted = [...ev].sort((a, b) => new Date(a.date) - new Date(b.date));
    const g = sorted.find(e => e.state === 'in')
      || [...sorted].reverse().find(e => e.state === 'post')
      || sorted.find(e => e.state === 'pre');
    if (!g) return toast('No games found for that team');
    cache([g]);
    openTracker(league, g.id);
  } catch { toast('Could not load that team'); }
}

// ---------- game tracker sheet ----------
async function openTracker(league, id) {
  const g = L.games[gkey(league, id)]; if (!g) return;
  if (league === 'mlb') {
    toast('Opening MLB tracker…');
    const pk = await mlb.findPk(g).catch(() => null);
    if (pk) return openAbs(pk);
  }
  stopAll();
  L.trk = { g, sum: null };
  sheet(`<div id="trk">${skeleton(3)}</div>`, true);
  await refreshTracker();
  if (L.trk && L.trk.g.state !== 'post') L.trkTimer = setInterval(refreshTracker, 12_000);
}

async function refreshTracker() {
  if (!L.trk) return;
  const g0 = L.trk.g;
  try {
    const [board, sum] = await Promise.all([
      api.scoreboard(g0.league, new Date(g0.date)).catch(() => []),
      api.summary(g0.league, g0.id).catch(() => null),
    ]);
    if (!L.trk) return;
    const g = board.find(x => x.id === g0.id) || g0;
    firstDowns([g]).forEach(m => { toast(m); document.querySelector('.fd-big')?.classList.add('flash'); });
    L.trk = { g, sum };
    paintTracker();
    if (g.state === 'post') clearInterval(L.trkTimer);
  } catch (e) {
    const el = document.getElementById('trk'); if (el) el.innerHTML = errorCard(e.message, 'close-sheet');
  }
}

function paintTracker() {
  const el = document.getElementById('trk'); if (!el || !L.trk) return;
  const { g, sum } = L.trk;
  const live = g.state === 'in';
  const head = `<div class="trk-top"><div class="row">${logo(g.away)}<div class="nm"><b>${esc(g.away.abbr)}</b></div><div class="sc">${g.away.score ?? ''}</div><span style="width:14px"></span><div class="sc">${g.home.score ?? ''}</div><div class="nm" style="text-align:right"><b>${esc(g.home.abbr)}</b></div>${logo(g.home)}</div>
    <div class="gh" style="margin:4px 0 10px"><span>${esc(api.LEAGUES[g.league].label)} · ${esc(g.detail)}</span>${live ? '<span class="pill live">LIVE · auto-updating</span>' : ''}<button class="btn ghost sm" data-action="close-sheet">Close</button></div></div>`;
  let body = '';
  if (api.isFootball(g.league)) body = T.footballTracker(g, sum);
  else if (api.isBasketball(g.league)) {
    body = `<div class="seg" style="padding-bottom:8px">${[['both', 'Both'], ['away', g.away.abbr], ['home', g.home.abbr]].map(([k, t]) => `<button class="${L.court === k ? 'on' : ''}" data-action="court-filter" data-v="${k}">${esc(t)}</button>`).join('')}</div>`
      + T.shotChart(sum?.plays || [], g, L.court) + T.playFeed(sum?.plays || [], g);
  } else {
    body = (g.sit?.kind === 'baseball' ? `<div class="card"><div class="row"><div>${T.diamond(g.sit.on, 90)}</div><div class="nm"><b>${esc(g.sit.batter)}</b><small>batting vs ${esc(g.sit.pitcher)}</small><div class="legend"><span>B ${T.dots(g.sit.balls, 4, 'var(--acc2)')}</span><span>S ${T.dots(g.sit.strikes, 3, 'var(--warn)')}</span><span>O ${T.dots(g.sit.outs, 3, 'var(--bad)')}</span></div></div></div></div>` : '')
      + T.playFeed(sum?.plays || [], g, 10)
      + (!(sum?.plays || []).length ? empty('No play data yet', 'Play-by-play appears once the game starts.') : '');
  }
  el.innerHTML = head + body + (sum?.wp?.length ? `<div class="card"><h3>Win probability</h3>${winProbSvg(sum.wp, g)}</div>` : '');
}
function winProbSvg(wp, g) {
  const W = 320, H = 70, n = wp.length;
  const pts = wp.map((v, i) => `${(i / (n - 1 || 1) * W).toFixed(1)},${(H - v * H).toFixed(1)}`).join(' ');
  return `<svg class="chart" viewBox="0 0 ${W} ${H + 14}"><line x1="0" x2="${W}" y1="${H / 2}" y2="${H / 2}" stroke="var(--line)" stroke-dasharray="3 3"/><polyline points="${pts}" fill="none" stroke="var(--acc2)" stroke-width="2"/><text x="2" y="${H + 11}">${esc(g.home.abbr)} ↑ / ${esc(g.away.abbr)} ↓</text></svg>`;
}

// ---------- Fan ABS Live ----------
const dayLabel = d => d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });

async function renderAbsHome(head) {
  const t = store.absTotals();
  const bar = head + `<div class="card"><b>Fan ABS Live</b><div class="sub" style="margin:2px 0 0">Watch any MLB game pitch by pitch and challenge ball/strike calls. A strike-zone check (17&quot; plate, 27–53.5% of batter height) settles each one. It has no effect on the real game.</div>
    <div class="tiles" style="margin:10px 0 0"><div class="tile"><small>Challenges won</small><b>${t.w}/${t.n}</b></div><div class="tile"><small>Success rate</small><b>${t.n ? pct(t.pct) : '–'}</b></div></div></div>
    <div class="datebar"><button data-action="abs-date" data-v="-1">‹</button><b>${esc(dayLabel(L.absDate))}</b><button data-action="abs-date" data-v="1">›</button></div>`;
  view.innerHTML = bar + skeleton(3);
  try {
    const games = await mlb.schedule(L.absDate);
    if (L.sub !== 'abs') return;
    view.innerHTML = bar + (games.length ? games.map(g => `<button class="card game-main trow" data-action="abs-open" data-pk="${g.pk}">
      <div class="gh"><span>${esc(g.inning || g.detail)}</span>${g.state === 'in' ? '<span class="pill live">LIVE</span>' : g.state === 'post' ? '<span class="pill final">Final</span>' : `<span class="pill pre">${esc(timeOf(g.date))}</span>`}</div>
      <div class="row"><div class="nm"><b>${esc(g.away.name)}</b></div><div class="sc">${g.state === 'pre' ? '' : g.away.score ?? ''}</div></div>
      <div class="row"><div class="nm"><b>${esc(g.home.name)}</b></div><div class="sc">${g.state === 'pre' ? '' : g.home.score ?? ''}</div></div></button>`).join('')
      : `<div class="empty"><b>No MLB games on this day</b>The offseason has no live games, but every past game can be replayed.<div class="rowbtn" style="justify-content:center"><button class="btn" data-action="abs-latest">Jump to latest game day</button></div></div>`);
  } catch (e) { view.innerHTML = bar + errorCard(e.message, 'refresh'); }
}

async function openAbs(pk) {
  stopAll();
  L.abs = { pk, data: null, mode: 'review', idx: 0, sel: null, anim: null, audit: false };
  sheet(`<div id="abs">${skeleton(3)}</div>`, true);
  await loadAbs();
}
async function loadAbs() {
  if (!L.abs) return;
  try {
    const data = await mlb.feed(L.abs.pk);
    if (!L.abs) return;
    L.abs.data = data;
    if (L.abs.first !== true) {
      L.abs.first = true;
      L.abs.mode = data.state === 'in' ? 'live' : 'review';
      if (data.state === 'in') L.absTimer = setInterval(loadAbs, 8_000);
    }
    if (data.state === 'post') clearInterval(L.absTimer);
    paintAbs();
  } catch (e) {
    const el = document.getElementById('abs'); if (el) el.innerHTML = errorCard(e.message, 'close-sheet');
  }
}

const pitchColor = p => p.called === 'ball' ? '#5b8cff' : p.called === 'strike' ? '#ff5d6c'
  : /swing|miss/i.test(p.call) ? '#ffb84d' : /foul/i.test(p.call) ? '#ffd84d' : /in play/i.test(p.call) ? '#35e0a1' : '#8a97ad';
const visible = A => (A.mode === 'replay' ? A.data.pitches.slice(0, A.idx + 1) : A.data.pitches);
const inWindow = (A, vis, p) => A.mode === 'review' || vis.slice(-3).some(x => x.key === p.key);

function paintAbs() {
  const el = document.getElementById('abs'); if (!el || !L.abs?.data) return;
  const A = L.abs, D = A.data, vis = visible(A);
  const fan = store.absGame(A.pk);
  const sel = vis.find(p => p.key === A.sel) || vis.at(-1) || null;
  if (sel && A.sel !== sel.key && A.mode !== 'review') A.sel = sel.key;
  const j = sel ? mlb.judge(sel) : null;
  const done = sel && fan.ch[sel.key];
  const tracked = vis.filter(p => p.px != null);
  const canCh = sel && j && !done && fan.left > 0 && inWindow(A, vis, sel);

  // catcher's-view zone: pitches from the selected plate appearance
  const ab = sel ? sel.key.split('-')[0] : null;
  const pa = sel ? vis.filter(p => p.key.split('-')[0] === ab && p.px != null) : [];
  const X = x => 150 + x * 70, Y = z => 330 - z * 70;
  const zn = sel ? mlb.zoneFor(sel) : null;
  let zone = `<rect x="0" y="0" width="300" height="340" rx="14" fill="var(--panel2)"/>`;
  if (zn) {
    zone += `<rect x="${X(-mlb.PLATE_HALF)}" y="${Y(zn.top)}" width="${mlb.PLATE_HALF * 140}" height="${(zn.top - zn.bot) * 70}" fill="var(--acc)" opacity=".10" stroke="var(--acc)" stroke-width="2" stroke-dasharray="6 4"/>`
      + `<text x="${X(0)}" y="${Y(zn.top) - 6}" text-anchor="middle" style="fill:var(--acc)">ABS zone</text>`;
    if (sel.szTop && sel.szBot) zone += `<rect x="${X(-mlb.PLATE_HALF)}" y="${Y(sel.szTop)}" width="${mlb.PLATE_HALF * 140}" height="${(sel.szTop - sel.szBot) * 70}" fill="none" stroke="var(--mute)" stroke-dasharray="2 4" opacity=".7"/>`;
  }
  zone += `<path d="M${X(-.708)} ${Y(0) + 6} h${1.416 * 70} v8 l-${.708 * 70} 10 l-${.708 * 70} -10 z" fill="#fff" opacity=".85"/>`;
  pa.forEach(p => {
    const on = sel && p.key === sel.key;
    zone += `<circle cx="${X(p.px)}" cy="${Y(p.pz)}" r="${mlb.BALL_R * 70}" fill="${pitchColor(p)}" fill-opacity="${on ? .95 : .55}" stroke="${on ? '#fff' : 'none'}" stroke-width="2.5"><title>${esc(p.type)} ${p.speed || ''}</title></circle>`
      + `<text x="${X(p.px)}" y="${Y(p.pz) + 3}" text-anchor="middle" style="fill:#fff;font-size:9px;font-weight:700">${p.n ?? ''}</text>`;
  });
  if (!pa.length) zone += `<text x="150" y="170" text-anchor="middle">${vis.length ? 'No tracking data for this pitch' : 'Waiting for the first pitch'}</text>`;

  // side view with animated trajectory (pitcher left, plate right, height = pZ)
  const Z = z => 150 - z * 24;
  const side = sel && sel.pz != null ? `
    <svg class="chart" viewBox="0 0 340 170" id="sideview" role="img" aria-label="Pitch flight, side view">
      <rect width="340" height="170" rx="14" fill="var(--panel2)"/>
      <path d="M0 156 H340" stroke="var(--line)"/><path d="M14 156 q26 -12 52 0 z" fill="#8b6b3d" opacity=".7"/>
      <circle cx="40" cy="${Z(5.2)}" r="6" fill="var(--mute)"/><path d="M40 ${Z(4.8)} v${24 * 2.2} M40 ${Z(4.2)} l-14 12 M40 ${Z(4.2)} l16 -10" stroke="var(--mute)" stroke-width="4" stroke-linecap="round" fill="none"/>
      <circle cx="322" cy="${Z(5.6)}" r="6" fill="var(--mute)"/><path d="M322 ${Z(5.2)} v${24 * 2.4}" stroke="var(--mute)" stroke-width="5" stroke-linecap="round"/>
      ${zn ? `<rect x="294" y="${Z(zn.top)}" width="9" height="${(zn.top - zn.bot) * 24}" fill="var(--acc)" opacity=".35"/>` : ''}
      <path id="traj" d="M52 ${Z(6)} Q180 ${Z(6) - 22} 298 ${Z(sel.pz)}" fill="none" stroke="${pitchColor(sel)}" stroke-width="2" stroke-dasharray="3 4" opacity=".7"/>
      <circle id="ball" cx="52" cy="${Z(6)}" r="5" fill="${pitchColor(sel)}" stroke="#fff"/>
    </svg>` : '';

  const rows = [...vis].reverse().slice(0, 40).map(p => {
    const r = fan.ch[p.key], jj = mlb.judge(p);
    const can = jj && !r && fan.left > 0 && inWindow(A, vis, p);
    return `<div class="wi ${sel && p.key === sel.key ? 'selrow' : ''}" data-action="abs-pitch" data-key="${p.key}">
      <div><b style="color:${pitchColor(p)}">●</b> <b>${esc(p.call || 'Pitch')}</b> · ${esc(p.type)}${p.speed ? ' ' + Math.round(p.speed) + ' mph' : ''}<br><small>${esc(p.batter.name || '')} vs ${esc(p.pitcher.name || '')} · ${p.balls}-${p.strikes}${r && jj ? ' · ' + (r === 'over' ? 'OVERTURNED' : 'UPHELD') : ''}</small></div>
      ${can ? `<button class="btn sm" data-action="abs-challenge" data-key="${p.key}">Challenge</button>` : ''}</div>`;
  }).join('');

  const audit = A.audit ? (() => {
    const calls = D.pitches.filter(p => mlb.judge(p));
    const miss = calls.filter(p => mlb.judge(p).overturn);
    return `<div class="card"><h3>Zone audit (spoilers)</h3><b>${miss.length}</b> of ${calls.length} called pitches would be overturned.</div>`;
  })() : '';

  const verdict = sel && j && done ? `<div class="card ${done === 'over' ? 'win' : ''}"><b>${done === 'over' ? 'OVERTURNED' : 'UPHELD'}</b> · umpire called ${j.ump}, zone check says <b>${j.call}</b> (${Math.abs(j.gapIn).toFixed(1)} in ${j.gapIn <= 0 ? 'inside' : 'outside'} the zone edge). ${done === 'over' ? 'You keep your challenge.' : 'You lose a challenge.'}</div>` : '';
  const live = D.state === 'in';
  el.innerHTML = `
    <div class="trk-top"><div class="gh"><span>${esc(D.away.abbr || '')} @ ${esc(D.home.abbr || '')} · ${esc(D.inning || D.detail)}</span>${live ? '<span class="pill live">LIVE</span>' : ''}<button class="btn ghost sm" data-action="close-sheet">Close</button></div>
      <div class="row"><b style="flex:1">${esc(D.away.name || '')}</b><div class="sc">${D.away.runs ?? ''}</div></div>
      <div class="row"><b style="flex:1">${esc(D.home.name || '')}</b><div class="sc">${D.home.runs ?? ''}</div></div>
      ${live ? `<div class="row"><div>${T.diamond(D.on, 70)}</div><div class="nm"><small>${esc(D.batter)} vs ${esc(D.pitcher)}</small><div class="legend"><span>B ${T.dots(D.count.balls, 4, 'var(--acc2)')}</span><span>S ${T.dots(D.count.strikes, 3, 'var(--warn)')}</span><span>O ${T.dots(D.count.outs, 3, 'var(--bad)')}</span></div></div></div>` : ''}</div>
    ${seg2(A.mode, live)}
    ${A.mode === 'replay' ? `<div class="rowbtn" style="margin:0 0 10px"><button class="btn ghost sm" data-action="abs-step" data-v="-1">‹ Prev</button><button class="btn sm" data-action="abs-play">${L.playTimer ? 'Pause' : 'Play'}</button><button class="btn ghost sm" data-action="abs-step" data-v="1">Next ›</button><span class="sub" style="margin:0 0 0 auto;align-self:center">${Math.min(A.idx + 1, D.pitches.length)}/${D.pitches.length}</span></div>` : ''}
    <div class="tiles"><div class="tile"><small>Your challenges left</small><b>${'◉'.repeat(fan.left)}${'○'.repeat(store.ABS_START - fan.left)}</b></div><div class="tile"><small>Tracked pitches</small><b>${tracked.length}</b></div></div>
    ${sel ? `<div class="grid2 scene"><svg class="chart" viewBox="0 0 300 340" id="zoneview" role="img" aria-label="Strike zone, catcher view">${zone}</svg><div>${side}
      <div class="card" style="margin-top:10px"><div class="row">${sel.batter.id ? `<img class="hs" src="${mlb.headshot(sel.batter.id)}" alt="" onerror="this.style.display='none'">` : ''}<div class="nm"><small>Batter</small><b>${esc(sel.batter.name || '')}</b></div></div>
      <div class="row">${sel.pitcher.id ? `<img class="hs" src="${mlb.headshot(sel.pitcher.id)}" alt="" onerror="this.style.display='none'">` : ''}<div class="nm"><small>Pitcher</small><b>${esc(sel.pitcher.name || '')}</b></div></div>
      <div class="sub" style="margin:6px 0 0">${esc(sel.call)} · ${esc(sel.type)} ${sel.speed ? Math.round(sel.speed) + ' mph' : ''}</div>
      ${canCh ? `<div class="rowbtn"><button class="btn" data-action="abs-challenge" data-key="${sel.key}">Challenge this ${sel.called}</button></div>` : sel.called && !j ? '<div class="sub">No tracking data for this pitch.</div>' : ''}</div></div></div>` : empty('No pitches yet', 'Pitch tracking appears once the game starts.')}
    ${verdict}${audit}
    <div class="card"><h3>Pitches</h3><div class="wlist">${rows || '<div class="sub">Nothing to show yet.</div>'}</div>
    <div class="rowbtn"><button class="btn ghost sm" data-action="abs-audit">${A.audit ? 'Hide' : 'Show'} zone audit</button></div></div>`;
  if (sel && sel.pz != null && A.anim !== sel.key) { A.anim = sel.key; animateBall(); }
}
const seg2 = (mode, live) => `<div class="seg">${[...(live ? [['live', 'Live']] : []), ['review', 'Review all'], ['replay', 'Replay']].map(([k, t]) => `<button class="${mode === k ? 'on' : ''}" data-action="abs-mode" data-v="${k}">${t}</button>`).join('')}</div>`;

function animateBall() {
  const path = document.getElementById('traj'), ball = document.getElementById('ball');
  if (!path || !ball) return;
  const len = path.getTotalLength(), t0 = performance.now(), dur = 520;
  const step = now => {
    const k = Math.min(1, (now - t0) / dur), pt = path.getPointAtLength(len * k);
    ball.setAttribute('cx', pt.x); ball.setAttribute('cy', pt.y);
    if (k < 1 && document.body.contains(ball)) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// ---------- action dispatch (called from app.js) ----------
export function handle(action, d) {
  switch (action) {
    case 'live-sub': L.sub = d.v; render(); return true;
    case 'team-league': L.teamLeague = d.v; render(); return true;
    case 'open-tracker': openTracker(d.league, d.id); return true;
    case 'team-tracker': openTeamTracker(d.league, d.id); return true;
    case 'court-filter': L.court = d.v; paintTracker(); return true;
    case 'abs-date': L.absDate = new Date(L.absDate.getTime() + Number(d.v) * 86400000); render(); return true;
    case 'abs-latest': mlb.latestGameDay().then(x => { if (x) { L.absDate = x; render(); } else toast('No recent games found'); }).catch(() => toast('Could not look that up')); return true;
    case 'abs-open': openAbs(Number(d.pk)); return true;
    case 'abs-pitch': if (L.abs) { L.abs.sel = d.key; L.abs.anim = null; paintAbs(); } return true;
    case 'abs-mode': if (L.abs) {
      clearInterval(L.playTimer); L.playTimer = null;
      L.abs.mode = d.v; L.abs.idx = 0; L.abs.sel = null; L.abs.anim = null; paintAbs();
    } return true;
    case 'abs-step': if (L.abs) { stepReplay(Number(d.v)); } return true;
    case 'abs-play': if (L.abs) {
      if (L.playTimer) { clearInterval(L.playTimer); L.playTimer = null; } else L.playTimer = setInterval(() => stepReplay(1, true), 1800);
      paintAbs();
    } return true;
    case 'abs-audit': if (L.abs) { L.abs.audit = !L.abs.audit; paintAbs(); } return true;
    case 'abs-challenge': if (L.abs?.data) {
      const p = L.abs.data.pitches.find(x => x.key === d.key), j = p && mlb.judge(p);
      if (!j) return true;
      const r = store.absChallenge(L.abs.pk, d.key, j.overturn);
      if (r) toast(r === 'over' ? 'Overturned! Zone says ' + j.call : 'Upheld. Zone agrees with the umpire');
      L.abs.sel = d.key; L.abs.anim = null; paintAbs();
    } return true;
  }
  return false;
}
function stepReplay(v, auto) {
  const A = L.abs; if (!A?.data) return;
  const n = A.data.pitches.length;
  A.idx = Math.max(0, Math.min(n - 1, A.idx + v));
  A.sel = null; A.anim = null;
  if (auto && A.idx >= n - 1) { clearInterval(L.playTimer); L.playTimer = null; }
  paintAbs();
}
