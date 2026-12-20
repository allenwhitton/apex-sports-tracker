// Data layer: ESPN's public (unofficial) JSON endpoints, with a stale-while-offline cache.
export const LEAGUES = {
  nba: { sport: 'basketball', path: 'nba', label: 'NBA' },
  mlb: { sport: 'baseball', path: 'mlb', label: 'MLB' },
  nfl: { sport: 'football', path: 'nfl', label: 'NFL', weekly: true, football: true },
  cfb: { sport: 'football', path: 'college-football', label: 'CFB', weekly: true, football: true },
  nhl: { sport: 'hockey', path: 'nhl', label: 'NHL' },
  wnba: { sport: 'basketball', path: 'wnba', label: 'WNBA' },
};
const SITE = 'https://site.api.espn.com/apis/site/v2/sports';
const V2 = 'https://site.api.espn.com/apis/v2/sports';
const base = (kind, league) => `${kind}/${LEAGUES[league].sport}/${LEAGUES[league].path}`;
export const isFootball = l => !!LEAGUES[l]?.football;
export const isBasketball = l => LEAGUES[l]?.sport === 'basketball';

export const net = { offline: false, updated: 0 };

export async function getJSON(url, ttl = 30_000) {
  const key = 'c:' + url;
  let cached = null;
  try { cached = JSON.parse(localStorage.getItem(key) || 'null'); } catch {}
  if (cached && Date.now() - cached.t < ttl) return cached.d;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const d = await res.json();
    net.offline = false; net.updated = Date.now();
    try { localStorage.setItem(key, JSON.stringify({ t: Date.now(), d })); }
    catch { pruneCache(); }
    return d;
  } catch (e) {
    if (cached) { net.offline = true; return cached.d; }
    throw e;
  }
}
function pruneCache() {
  const ks = Object.keys(localStorage).filter(k => k.startsWith('c:'));
  ks.slice(0, Math.ceil(ks.length / 2)).forEach(k => localStorage.removeItem(k));
}

export const ymd = d => d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
export const fmtDay = d => d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

function weekRange(d) {
  // Thursday-to-Wednesday window containing d
  const start = new Date(d); start.setDate(d.getDate() - ((d.getDay() + 3) % 7));
  const end = new Date(start); end.setDate(start.getDate() + 6);
  return { start, end };
}
export function stepFor(league) { return LEAGUES[league]?.weekly ? 7 : 1; }
export function dateLabel(league, d) {
  if (!LEAGUES[league]?.weekly) return fmtDay(d);
  const { start, end } = weekRange(d);
  return `${fmtDay(start)} – ${fmtDay(end)}`;
}

const num = v => (v && typeof v === 'object') ? (v.value ?? Number(v.displayValue)) : Number(v);

// Live "situation" block (down & distance, count, bases...). Only present while a game is in progress.
function parseSituation(s, league, state) {
  if (!s || state !== 'in') return null;
  const last = s.lastPlay?.text || '';
  if (isFootball(league)) {
    return {
      kind: 'football',
      down: s.down != null ? Number(s.down) : null,
      dist: s.distance != null ? Number(s.distance) : null,
      text: s.downDistanceText || s.shortDownDistanceText || '',
      poss: s.possession != null ? String(s.possession) : '',
      possText: s.possessionText || '',
      red: !!s.isRedZone,
      yardLine: s.yardLine != null ? Number(s.yardLine) : null,
      homeTO: s.homeTimeouts, awayTO: s.awayTimeouts,
      last,
    };
  }
  if (league === 'mlb') {
    return {
      kind: 'baseball',
      balls: s.balls, strikes: s.strikes, outs: s.outs,
      on: [!!s.onFirst, !!s.onSecond, !!s.onThird],
      batter: s.batter?.athlete?.displayName || s.batter?.athlete?.shortName || '',
      pitcher: s.pitcher?.athlete?.displayName || s.pitcher?.athlete?.shortName || '',
      last,
    };
  }
  return last ? { kind: 'generic', last } : null;
}

export function normalize(ev, league) {
  const comp = ev.competitions?.[0] || {};
  const st = comp.status || ev.status || {};
  const type = st.type || {};
  const state = type.state || 'pre';
  const side = ha => {
    const c = (comp.competitors || []).find(x => x.homeAway === ha) || {};
    const t = c.team || c;
    return {
      id: String(t.id ?? c.id ?? ''),
      abbr: t.abbreviation || t.shortDisplayName || '',
      name: t.displayName || t.name || '',
      logo: t.logo || t.logos?.[0]?.href || '',
      color: t.color ? '#' + t.color : '',
      score: c.score == null ? null : num(c.score),
      record: c.records?.[0]?.summary || c.record?.[0]?.displayValue || '',
      winner: !!c.winner,
      lines: (c.linescores || []).map(l => l.displayValue ?? l.value),
    };
  };
  return {
    id: String(ev.id), league, date: ev.date,
    state, completed: !!type.completed,
    detail: type.shortDetail || type.detail || '',
    clock: st.displayClock, period: st.period,
    home: side('home'), away: side('away'),
    venue: comp.venue?.fullName || '',
    broadcast: (comp.broadcasts?.[0]?.names || []).join(', ') || comp.geoBroadcasts?.[0]?.media?.shortName || '',
    odds: comp.odds?.[0] ? { line: comp.odds[0].details, ou: comp.odds[0].overUnder } : null,
    sit: parseSituation(comp.situation, league, state),
  };
}

export async function scoreboard(league, d) {
  let dates = ymd(d);
  if (LEAGUES[league].weekly) { const r = weekRange(d); dates = ymd(r.start) + '-' + ymd(r.end); }
  const extra = league === 'cfb' ? '&groups=80' : '';
  const data = await getJSON(`${SITE}/${LEAGUES[league].sport}/${LEAGUES[league].path}/scoreboard?dates=${dates}&limit=300${extra}`, 20_000);
  return (data.events || []).map(e => normalize(e, league))
    .sort((a, b) => (a.state === 'in' ? -1 : 0) - (b.state === 'in' ? -1 : 0) || new Date(a.date) - new Date(b.date));
}

export async function standings(league) {
  const data = await getJSON(`${V2}/${LEAGUES[league].sport}/${LEAGUES[league].path}/standings?level=3`, 300_000);
  const groups = [];
  const walk = (node, trail, isRoot = false) => {
    const name = [...trail, node.name].filter(Boolean).join(' · ');
    if (node.standings?.entries?.length) {
      const rows = node.standings.entries.map(e => {
        const s = {}; (e.stats || []).forEach(x => { s[x.name] = x; });
        const g = k => s[k]?.displayValue ?? '-';
        const t = e.team || {};
        return {
          id: String(t.id), abbr: t.abbreviation, name: t.displayName || t.name, logo: t.logos?.[0]?.href || '',
          w: g('wins'), l: g('losses'), t: s.ties ? g('ties') : null,
          otl: s.otLosses ? g('otLosses') : null,
          pct: s.winPercent?.value ?? s.winPercent?.displayValue ?? s.points?.value ?? 0,
          pctD: g('winPercent') !== '-' ? g('winPercent') : g('points'),
          gb: g('gamesBehind'), streak: g('streak'),
          diff: g('pointDifferential') !== '-' ? g('pointDifferential') : g('differential'),
        };
      }).sort((a, b) => Number(b.pct) - Number(a.pct));
      groups.push({ name, rows });
    }
    (node.children || []).forEach(c => walk(c, isRoot ? [] : [...trail, node.name]));
  };
  walk(data, [], true);
  return groups;
}

export async function teams(league) {
  const extra = league === 'cfb' ? '&groups=80' : '';
  const data = await getJSON(`${SITE}/${LEAGUES[league].sport}/${LEAGUES[league].path}/teams?limit=400${extra}`, 24 * 3600_000);
  const list = data.sports?.[0]?.leagues?.[0]?.teams || [];
  return list.map(x => x.team).map(t => ({
    league, id: String(t.id), abbr: t.abbreviation, name: t.displayName,
    logo: t.logos?.[0]?.href || '',
  })).sort((a, b) => a.name.localeCompare(b.name));
}

export async function schedule(league, teamId) {
  const data = await getJSON(`${SITE}/${LEAGUES[league].sport}/${LEAGUES[league].path}/teams/${teamId}/schedule`, 180_000);
  return (data.events || []).map(e => normalize(e, league));
}

const STAT_KEYS = ['firstDowns', 'thirdDownEff', 'fourthDownEff', 'totalYards', 'possessionTime', 'turnovers', 'fieldGoalPct', 'threePointFieldGoalsMade-threePointFieldGoalsAttempted'];
const STAT_LABEL = { firstDowns: '1st downs', thirdDownEff: '3rd down', fourthDownEff: '4th down', totalYards: 'Total yards', possessionTime: 'Possession', turnovers: 'Turnovers' };

export function mapPlay(p) {
  const c = p.coordinate;
  const ok = c && Number.isFinite(c.x) && Number.isFinite(c.y) && Math.abs(c.x) < 1000 && Math.abs(c.y) < 1000;
  return {
    id: String(p.id ?? ''), text: p.text || p.shortText || '',
    team: String(p.team?.id ?? ''), shoot: !!p.shootingPlay, score: !!p.scoringPlay,
    val: p.scoreValue, type: p.type?.text || '',
    period: p.period?.number, clock: p.clock?.displayValue || '',
    x: ok ? c.x : null, y: ok ? c.y : null,
  };
}
function mapDrive(d) {
  if (!d) return null;
  return {
    team: String(d.team?.id ?? ''), desc: d.description || '', result: d.displayResult || d.result || '',
    plays: (d.plays || []).map(p => ({
      text: p.text || p.shortText || '', down: p.start?.down, dist: p.start?.distance,
      from: p.start?.yardsToEndzone, to: p.end?.yardsToEndzone, yds: p.statYardage,
      type: p.type?.text || '', scoring: !!p.scoringPlay,
    })),
  };
}

export async function summary(league, eventId) {
  const d = await getJSON(`${SITE}/${LEAGUES[league].sport}/${LEAGUES[league].path}/summary?event=${eventId}`, 10_000);
  const leaders = (d.leaders || []).map(t => ({
    team: t.team?.abbreviation || '',
    items: (t.leaders || []).slice(0, 3).map(c => ({
      cat: c.displayName || c.name,
      who: c.leaders?.[0]?.athlete?.shortName || c.leaders?.[0]?.athlete?.displayName || '',
      val: c.leaders?.[0]?.displayValue || '',
    })),
  }));
  const wp = (d.winprobability || []).map(p => p.homeWinPercentage);
  const plays = (d.plays || []).map(mapPlay);
  const stats = (d.boxscore?.teams || []).map(t => ({
    team: String(t.team?.id ?? ''), abbr: t.team?.abbreviation || '',
    items: (t.statistics || []).filter(s => STAT_KEYS.includes(s.name)).map(s => ({ key: s.name, label: STAT_LABEL[s.name] || s.label || s.name, value: s.displayValue })),
  }));
  return {
    leaders, wp, plays, stats,
    drive: mapDrive(d.drives?.current),
    prevDrives: (d.drives?.previous || []).slice(-3).map(mapDrive),
  };
}
