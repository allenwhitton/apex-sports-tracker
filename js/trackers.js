// Pure SVG/HTML builders for live trackers: football field + first-down line, basketball shot chart, bases.
import { esc } from './ui.js';

const ord = n => ({ 1: '1st', 2: '2nd', 3: '3rd', 4: '4th' }[n] || (n ? n + 'th' : ''));

// ---------- football ----------
// Resolve the ball's position as yards from the possessing team's own goal line (0..100).
export function fieldPosition(g) {
  const s = g.sit; if (!s || s.kind !== 'football') return null;
  const poss = g.home.id === s.poss ? g.home : g.away.id === s.poss ? g.away : null;
  const goal = /goal/i.test(s.text);
  let yd = null;
  const m = /(?:at|on)\s+([A-Za-z&.]{2,6})\s+(\d{1,2})\b/.exec(s.text) || /\b([A-Z]{2,5})\s+(\d{1,2})\b/.exec(s.possText || '');
  if (m && poss) yd = m[1].toUpperCase() === (poss.abbr || '').toUpperCase() ? +m[2] : 100 - +m[2];
  else if (/\bat\s+50\b/i.test(s.text) || /\b50\b/.test(s.possText || '')) yd = 50;
  else if (s.yardLine != null && poss) yd = Math.max(0, Math.min(100, s.yardLine));
  if (yd == null) return { poss, goal, yd: null, dist: s.dist, fd: null };
  const fd = goal ? 100 : Math.min(100, yd + (s.dist || 10));
  return { poss, goal, yd, dist: s.dist, fd, red: yd >= 80 };
}

export function footballTracker(g, sum) {
  const s = g.sit;
  if (g.state === 'pre') return `<div class="empty"><b>Kickoff ${esc(new Date(g.date).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }))}</b>The first-down tracker turns on when the ball is in play.</div>`;
  if (!s) {
    return `<div class="empty"><b>${g.state === 'post' ? 'Final' : 'Waiting for the next snap'}</b>${g.state === 'post' ? 'Live down-and-distance only runs during games.' : 'No live situation from the feed right now (timeout, review or break).'}</div>${statsBlock(sum, g)}${drivesBlock(sum, g)}`;
  }
  const fp = fieldPosition(g);
  const W = 640, H = 230, X0 = 30, sc = 580 / 120;
  const X = yd => X0 + (10 + yd) * sc;
  const poss = fp.poss, opp = poss ? (poss === g.home ? g.away : g.home) : null;
  const c1 = poss?.color || '#35e0a1', c2 = opp?.color || '#5b8cff';
  let svg = `<rect x="${X0}" y="20" width="580" height="${H - 40}" rx="8" fill="#1d6b3a"/>`
    + `<rect x="${X0}" y="20" width="${10 * sc}" height="${H - 40}" fill="${c1}" opacity=".85"/>`
    + `<rect x="${X(100)}" y="20" width="${10 * sc}" height="${H - 40}" fill="${c2}" opacity=".85"/>`;
  if (fp.yd != null && fp.red) svg += `<rect x="${X(80)}" y="20" width="${20 * sc}" height="${H - 40}" fill="#ff4d4d" opacity=".16"/>`;
  for (let y = 0; y <= 100; y += 5) {
    svg += `<line x1="${X(y)}" x2="${X(y)}" y1="20" y2="${H - 20}" stroke="#fff" stroke-opacity="${y % 10 ? .25 : .6}" stroke-width="${y % 50 ? 1 : 2}"/>`;
    if (y % 10 === 0 && y > 0 && y < 100) {
      const n = y <= 50 ? y : 100 - y;
      svg += `<text x="${X(y)}" y="${H - 6}" text-anchor="middle" fill="#fff" opacity=".8">${n}</text><text x="${X(y)}" y="15" text-anchor="middle" fill="#fff" opacity=".8">${n}</text>`;
    }
  }
  svg += `<text x="${X0 + 5 * sc}" y="${H / 2}" fill="#fff" font-weight="800" text-anchor="middle" transform="rotate(-90 ${X0 + 5 * sc} ${H / 2})">${esc(poss?.abbr || '')}</text>`
    + `<text x="${X(105)}" y="${H / 2}" fill="#fff" font-weight="800" text-anchor="middle" transform="rotate(90 ${X(105)} ${H / 2})">${esc(opp?.abbr || '')}</text>`;
  // current drive trail
  const trail = (sum?.drive && sum.drive.team === s.poss ? sum.drive.plays : []).filter(p => p.from != null);
  trail.forEach(p => { svg += `<circle cx="${X(100 - p.from)}" cy="${H / 2 + 28}" r="3" fill="#fff" opacity=".55"/>`; });
  if (fp.yd != null) {
    const los = X(fp.yd), fd = X(fp.fd);
    svg += `<rect x="${los}" y="20" width="${Math.max(fd - los, 0)}" height="${H - 40}" fill="#ffd84d" opacity=".13"/>`
      + `<line x1="${los}" x2="${los}" y1="20" y2="${H - 20}" stroke="#4da3ff" stroke-width="4"/>`
      + `<line x1="${fd}" x2="${fd}" y1="20" y2="${H - 20}" stroke="#ffd84d" stroke-width="4"/>`
      + `<text x="${los}" y="34" text-anchor="middle" fill="#4da3ff" font-weight="800">LOS</text>`
      + `<text x="${fd}" y="34" text-anchor="middle" fill="#ffd84d" font-weight="800">${fp.goal ? 'GOAL' : '1ST'}</text>`
      + `<ellipse cx="${los}" cy="${H / 2}" rx="10" ry="6" fill="#8b4513" stroke="#fff"/>`
      + `<path d="M${los + 16} ${H / 2} h30 m-8 -7 l8 7 l-8 7" stroke="#fff" stroke-width="3" fill="none"/>`;
  }
  const to = (n, t) => `<span class="tos">${esc(t.abbr)} ${'●'.repeat(Math.max(0, +n || 0))}${'○'.repeat(Math.max(0, 3 - (+n || 0)))}</span>`;
  const big = s.text || [ord(s.down), s.dist != null ? '& ' + s.dist : ''].join(' ').trim() || 'In play';
  return `<div class="fd-head"><div><small>${esc(poss ? poss.name + ' ball' : 'Possession')}</small><b class="fd-big">${esc(big)}</b></div>
    <div class="fd-badges">${s.red ? '<span class="pill live">RED ZONE</span>' : ''}${fp.goal ? '<span class="pill pre">GOAL TO GO</span>' : ''}${fp.yd != null ? `<span class="pill final">${fp.fd - fp.yd > 0 && !fp.goal ? fp.fd - fp.yd + ' to go' : fp.goal ? fp.dist + ' to goal' : ''}</span>` : ''}</div></div>
    <svg class="chart field" viewBox="0 0 ${W} ${H}" role="img" aria-label="Football field with line of scrimmage and first-down line">${svg}</svg>
    <div class="legend"><span style="color:#4da3ff">━ line of scrimmage</span><span style="color:#ffd84d">━ first-down line</span><span>${to(g.away === poss ? s.awayTO : s.homeTO, poss || g.away)}${opp ? to(g.away === opp ? s.awayTO : s.homeTO, opp) : ''}</span></div>
    ${s.last ? `<div class="card" style="margin-top:10px"><h3>Last play</h3>${esc(s.last)}</div>` : ''}
    ${driveSummary(sum)}${statsBlock(sum, g)}${drivesBlock(sum, g)}`;
}
function driveSummary(sum) {
  const d = sum?.drive; if (!d) return '';
  const yds = d.plays.reduce((a, p) => a + (+p.yds || 0), 0);
  return `<div class="card"><h3>Current drive</h3><b>${d.plays.length} plays, ${yds} yards</b>${d.desc ? `<div class="sub" style="margin:4px 0 0">${esc(d.desc)}</div>` : ''}
    <div class="wlist" style="margin-top:8px">${d.plays.slice(-5).reverse().map(p => `<div class="wi"><div><b>${p.down ? ord(p.down) + ' & ' + p.dist : esc(p.type)}</b><br><small>${esc(p.text.slice(0, 120))}</small></div><b>${p.yds != null ? (p.yds > 0 ? '+' : '') + p.yds : ''}</b></div>`).join('')}</div></div>`;
}
function statsBlock(sum, g) {
  if (!sum?.stats?.length) return '';
  const rows = new Map();
  sum.stats.forEach(t => t.items.forEach(i => { const r = rows.get(i.key) || { label: i.label, v: {} }; r.v[t.team] = i.value; rows.set(i.key, r); }));
  if (!rows.size) return '';
  return `<div class="card"><h3>Team stats</h3><table class="tbl"><tr><th>${esc(g.away.abbr)}</th><th style="text-align:center"></th><th>${esc(g.home.abbr)}</th></tr>
    ${[...rows.values()].map(r => `<tr><td style="display:table-cell">${esc(r.v[g.away.id] ?? '–')}</td><td style="text-align:center;display:table-cell;color:var(--mute)">${esc(r.label)}</td><td>${esc(r.v[g.home.id] ?? '–')}</td></tr>`).join('')}</table></div>`;
}
function drivesBlock(sum, g) {
  const ds = (sum?.prevDrives || []).filter(Boolean).reverse();
  if (!ds.length) return '';
  const team = id => (id === g.home.id ? g.home.abbr : id === g.away.id ? g.away.abbr : '');
  return `<div class="card"><h3>Recent drives</h3><div class="wlist">${ds.map(d => `<div class="wi"><div><b>${esc(team(d.team))}</b> · ${esc(d.desc || d.plays.length + ' plays')}<br><small>${esc(d.result)}</small></div></div>`).join('')}</div></div>`;
}

// ---------- basketball ----------
export function shotChart(plays, g, filter = 'both') {
  const shots = plays.filter(p => p.shoot && p.x != null);
  if (!shots.length) return `<div class="empty"><b>No shot locations yet</b>The feed has no shot coordinates for this game${g.state === 'pre' ? ' (tip-off hasn\'t happened)' : ''}.</div>`;
  const W = 300, H = 282, S = 6; // 50ft x 47ft half court at 6px/ft
  const pt = p => {
    let x = p.x, y = p.y;
    if (y > 47) { y = 94 - y; x = 50 - x; }   // fold both ends onto one half court
    return [Math.max(0, Math.min(50, x)) * S, Math.max(0, Math.min(47, y)) * S];
  };
  const teamColor = id => (id === g.home.id ? 'var(--acc2)' : 'var(--warn)');
  const use = shots.filter(p => filter === 'both' || p.team === (filter === 'home' ? g.home.id : g.away.id));
  const dots = use.map(p => {
    const [x, y] = pt(p);
    return p.score
      ? `<circle cx="${x}" cy="${y}" r="5" fill="none" stroke="${teamColor(p.team)}" stroke-width="2.5"><title>${esc(p.text)}</title></circle>`
      : `<g stroke="${teamColor(p.team)}" stroke-width="2" opacity=".7"><line x1="${x - 4}" y1="${y - 4}" x2="${x + 4}" y2="${y + 4}"/><line x1="${x - 4}" y1="${y + 4}" x2="${x + 4}" y2="${y - 4}"/><title>${esc(p.text)}</title></g>`;
  }).join('');
  const court = `<rect x="0" y="0" width="${W}" height="${H}" fill="#c9a36b" opacity=".18" stroke="var(--line)"/>
    <rect x="${19 * S}" y="0" width="${12 * S}" height="${19 * S}" fill="none" stroke="var(--mute)" opacity=".6"/>
    <circle cx="${25 * S}" cy="${19 * S}" r="${6 * S}" fill="none" stroke="var(--mute)" opacity=".5"/>
    <path d="M${3 * S} 0 V${14 * S} A${23.75 * S} ${23.75 * S} 0 0 0 ${47 * S} ${14 * S} V0" fill="none" stroke="var(--mute)" opacity=".6"/>
    <circle cx="${25 * S}" cy="${5.25 * S}" r="${.75 * S}" fill="none" stroke="var(--acc)" stroke-width="2"/>
    <line x1="${22 * S}" x2="${28 * S}" y1="${4 * S}" y2="${4 * S}" stroke="var(--mute)" stroke-width="2"/>`;
  const tally = t => {
    const s = shots.filter(p => p.team === t.id);
    const made = s.filter(p => p.score).length;
    return `<div class="tile"><small>${esc(t.abbr)} shots with locations</small><b>${made}/${s.length}</b><em>${s.length ? Math.round(made / s.length * 100) : 0}% FG</em></div>`;
  };
  return `<svg class="chart court" viewBox="0 0 ${W} ${H}" role="img" aria-label="Shot chart">${court}${dots}</svg>
    <div class="legend"><span>◯ made</span><span>✕ missed</span><span style="color:var(--warn)">● ${esc(g.away.abbr)}</span><span style="color:var(--acc2)">● ${esc(g.home.abbr)}</span></div>
    <div class="tiles" style="margin-top:12px">${tally(g.away)}${tally(g.home)}</div>`;
}

export function playFeed(plays, g, n = 8) {
  const list = plays.filter(p => p.text).slice(-n).reverse();
  if (!list.length) return '';
  const abbr = id => (id === g.home.id ? g.home.abbr : id === g.away.id ? g.away.abbr : '');
  return `<div class="card"><h3>Play by play</h3><div class="wlist">${list.map(p => `<div class="wi"><div>${p.team ? `<b>${esc(abbr(p.team))}</b> · ` : ''}${esc(p.text.slice(0, 140))}<br><small>${p.period ? 'P' + p.period + ' ' : ''}${esc(p.clock)}</small></div>${p.score ? '<span class="pill pre">SCORE</span>' : ''}</div>`).join('')}</div></div>`;
}

// ---------- baseball (ESPN situation) ----------
export function diamond(on = [false, false, false], size = 120) {
  const b = (x, y, a) => `<rect x="${x - 9}" y="${y - 9}" width="18" height="18" transform="rotate(45 ${x} ${y})" fill="${a ? 'var(--warn)' : 'var(--panel2)'}" stroke="var(--mute)"/>`;
  return `<svg viewBox="0 0 120 110" width="${size}" role="img" aria-label="Bases">${b(60, 14, on[1])}${b(100, 54, on[0])}${b(20, 54, on[2])}<path d="M60 96 l10 -10 v-8 h-20 v8 z" fill="#fff" stroke="var(--mute)"/></svg>`;
}
export const dots = (n, max, color) => Array.from({ length: max }, (_, i) => `<i class="dot" style="background:${i < n ? color : 'var(--panel2)'}"></i>`).join('');
