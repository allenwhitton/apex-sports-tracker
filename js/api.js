// Data layer: ESPN's public (unofficial) JSON endpoints, with a stale-while-offline cache.
export const LEAGUES = {
  nba: { sport: 'basketball', label: 'NBA' },
  mlb: { sport: 'baseball', label: 'MLB' },
  nfl: { sport: 'football', label: 'NFL' },
};
const SITE = 'https://site.api.espn.com/apis/site/v2/sports';
const V2 = 'https://site.api.espn.com/apis/v2/sports';

export const net = { offline: false, updated: 0 };

async function getJSON(url, ttl = 30_000) {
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

const ymd = d => d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
export const fmtDay = d => d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

function nflRange(d) {
  // Thursday-to-Wednesday window containing d
  const start = new Date(d); start.setDate(d.getDate() - ((d.getDay() + 3) % 7));
  const end = new Date(start); end.setDate(start.getDate() + 6);
  return { start, end };
}
export function stepFor(league) { return league === 'nfl' ? 7 : 1; }
export function dateLabel(league, d) {
  if (league !== 'nfl') return fmtDay(d);
  const { start, end } = nflRange(d);
  return `${fmtDay(start)} – ${fmtDay(end)}`;
}

const num = v => (v && typeof v === 'object') ? (v.value ?? Number(v.displayValue)) : Number(v);

export function normalize(ev, league) {
  const comp = ev.competitions?.[0] || {};
  const st = comp.status || ev.status || {};
  const type = st.type || {};
  const side = ha => {
    const c = (comp.competitors || []).find(x => x.homeAway === ha) || {};
    const t = c.team || c;
    return {
      id: String(t.id ?? c.id ?? ''),
      abbr: t.abbreviation || t.shortDisplayName || '',
      name: t.displayName || t.name || '',
      logo: t.logo || t.logos?.[0]?.href || '',
      score: c.score == null ? null : num(c.score),
      record: c.records?.[0]?.summary || c.record?.[0]?.displayValue || '',
      winner: !!c.winner,
      lines: (c.linescores || []).map(l => l.displayValue ?? l.value),
    };
  };
  return {
    id: String(ev.id), league, date: ev.date,
    state: type.state || 'pre', completed: !!type.completed,
    detail: type.shortDetail || type.detail || '',
    clock: st.displayClock, period: st.period,
    home: side('home'), away: side('away'),
    venue: comp.venue?.fullName || '',
    broadcast: (comp.broadcasts?.[0]?.names || []).join(', ') || comp.geoBroadcasts?.[0]?.media?.shortName || '',
    odds: comp.odds?.[0] ? { line: comp.odds[0].details, ou: comp.odds[0].overUnder } : null,
  };
}

export async function scoreboard(league, d) {
  const L = LEAGUES[league];
  let dates = ymd(d);
  if (league === 'nfl') { const r = nflRange(d); dates = ymd(r.start) + '-' + ymd(r.end); }
  const data = await getJSON(`${SITE}/${L.sport}/${league}/scoreboard?dates=${dates}&limit=100`, 20_000);
  return (data.events || []).map(e => normalize(e, league))
    .sort((a, b) => (a.state === 'in' ? -1 : 0) - (b.state === 'in' ? -1 : 0) || new Date(a.date) - new Date(b.date));
}

export async function standings(league) {
  const L = LEAGUES[league];
  const data = await getJSON(`${V2}/${L.sport}/${league}/standings?level=3`, 300_000);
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
          pct: s.winPercent?.value ?? s.winPercent?.displayValue ?? 0,
          pctD: g('winPercent'), gb: g('gamesBehind'), streak: g('streak'),
          diff: g('pointDifferential') !== '-' ? g('pointDifferential') : g('differential'),
          l10: g('record_last10') !== '-' ? g('record_last10') : '',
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
  const L = LEAGUES[league];
  const data = await getJSON(`${SITE}/${L.sport}/${league}/teams?limit=100`, 24 * 3600_000);
  const list = data.sports?.[0]?.leagues?.[0]?.teams || [];
  return list.map(x => x.team).map(t => ({
    league, id: String(t.id), abbr: t.abbreviation, name: t.displayName,
    logo: t.logos?.[0]?.href || '',
  })).sort((a, b) => a.name.localeCompare(b.name));
}

export async function schedule(league, teamId) {
  const L = LEAGUES[league];
  const data = await getJSON(`${SITE}/${L.sport}/${league}/teams/${teamId}/schedule`, 180_000);
  return (data.events || []).map(e => normalize(e, league));
}

export async function summary(league, eventId) {
  const L = LEAGUES[league];
  const d = await getJSON(`${SITE}/${L.sport}/${league}/summary?event=${eventId}`, 20_000);
  const leaders = (d.leaders || []).map(t => ({
    team: t.team?.abbreviation || '',
    items: (t.leaders || []).slice(0, 3).map(c => ({
      cat: c.displayName || c.name,
      who: c.leaders?.[0]?.athlete?.shortName || c.leaders?.[0]?.athlete?.displayName || '',
      val: c.leaders?.[0]?.displayValue || '',
    })),
  }));
  const wp = (d.winprobability || []).map(p => p.homeWinPercentage);
  return { leaders, wp };
}
