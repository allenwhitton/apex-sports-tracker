// MLB Stats API (statsapi.mlb.com): schedule, pitch-by-pitch feed, and the Fan ABS strike-zone logic.
import { getJSON, ymd } from './api.js';

const API = 'https://statsapi.mlb.com/api/v1';
const API11 = 'https://statsapi.mlb.com/api/v1.1';

export async function schedule(date) {
  const d = date instanceof Date ? date : new Date(date);
  const iso = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const data = await getJSON(`${API}/schedule?sportId=1&date=${iso}&hydrate=team,linescore`, 30_000);
  return (data.dates?.[0]?.games || []).map(g => ({
    pk: g.gamePk, date: g.gameDate,
    state: g.status?.abstractGameState === 'Live' ? 'in' : g.status?.abstractGameState === 'Final' ? 'post' : 'pre',
    detail: g.status?.detailedState || '',
    away: { id: g.teams.away.team.id, name: g.teams.away.team.name, abbr: g.teams.away.team.abbreviation || '', score: g.teams.away.score },
    home: { id: g.teams.home.team.id, name: g.teams.home.team.name, abbr: g.teams.home.team.abbreviation || '', score: g.teams.home.score },
    inning: g.linescore ? `${g.linescore.inningHalf || ''} ${g.linescore.currentInningOrdinal || ''}`.trim() : '',
  }));
}

// Match an ESPN game to an MLB gamePk by team names on that day.
export async function findPk(g) {
  const games = await schedule(new Date(g.date));
  const norm = s => String(s).toLowerCase().replace(/[^a-z]/g, '');
  const hit = games.find(x => norm(x.home.name) === norm(g.home.name) && norm(x.away.name) === norm(g.away.name))
    || games.find(x => norm(x.home.name).includes(norm(g.home.name).slice(-6)) && norm(x.away.name).includes(norm(g.away.name).slice(-6)));
  return hit?.pk || null;
}

export const headshot = id => `https://img.mlbstatic.com/mlb-photos/image/upload/d_people:generic:headshot:67:current.png/w_96,q_auto:best/v1/people/${id}/headshot/67/current`;

const heightIn = s => {
  const m = /(\d+)'\s*(\d+)?/.exec(s || ''); return m ? +m[1] * 12 + (+m[2] || 0) : null;
};

const CALLED = { B: 'ball', '*B': 'ball', C: 'strike' };

export async function feed(pk) {
  const f = await getJSON(`${API11}/game/${pk}/feed/live`, 8_000);
  const gd = f.gameData || {}, ld = f.liveData || {};
  const heights = {};
  Object.values(gd.players || {}).forEach(p => { heights[p.id] = heightIn(p.height); });
  const pitches = [];
  (ld.plays?.allPlays || []).forEach(play => {
    const idx = play.about?.atBatIndex;
    (play.playEvents || []).forEach(ev => {
      if (!ev.isPitch) return;
      const pd = ev.pitchData || {}, co = pd.coordinates || {};
      const code = ev.details?.code || '';
      pitches.push({
        key: `${idx}-${ev.index}`,
        n: ev.pitchNumber, inning: play.about?.inning, half: play.about?.halfInning,
        batter: { id: play.matchup?.batter?.id, name: play.matchup?.batter?.fullName, side: play.matchup?.batSide?.code },
        pitcher: { id: play.matchup?.pitcher?.id, name: play.matchup?.pitcher?.fullName },
        code, call: ev.details?.call?.description || ev.details?.description || '',
        called: CALLED[code] || null,
        type: ev.details?.type?.description || '', speed: pd.startSpeed,
        px: co.pX, pz: co.pZ, szTop: pd.strikeZoneTop, szBot: pd.strikeZoneBottom,
        balls: ev.count?.balls, strikes: ev.count?.strikes,
        hIn: heights[play.matchup?.batter?.id] || null,
      });
    });
  });
  const ls = ld.linescore || {};
  return {
    pk,
    away: { name: gd.teams?.away?.name, abbr: gd.teams?.away?.abbreviation, runs: ls.teams?.away?.runs },
    home: { name: gd.teams?.home?.name, abbr: gd.teams?.home?.abbreviation, runs: ls.teams?.home?.runs },
    state: gd.status?.abstractGameState === 'Live' ? 'in' : gd.status?.abstractGameState === 'Final' ? 'post' : 'pre',
    detail: gd.status?.detailedState || '',
    inning: ls.currentInning ? `${ls.inningHalf || ''} ${ls.currentInningOrdinal || ''}`.trim() : '',
    count: { balls: ls.balls ?? 0, strikes: ls.strikes ?? 0, outs: ls.outs ?? 0 },
    on: [!!ls.offense?.first, !!ls.offense?.second, !!ls.offense?.third],
    batter: ls.offense?.batter?.fullName || '', pitcher: ls.defense?.pitcher?.fullName || '',
    pitches,
  };
}

// ---- ABS rules ----
// Zone: 17-inch plate width, vertical 27%..53.5% of the batter's height. Ball counts if any part touches the zone.
export const BALL_R = 1.45 / 12;            // ball radius in feet
export const PLATE_HALF = 17 / 24;          // half plate width in feet
export function zoneFor(p) {
  if (p.hIn) return { bot: 0.27 * p.hIn / 12, top: 0.535 * p.hIn / 12, src: 'ABS' };
  if (p.szTop && p.szBot) return { bot: p.szBot, top: p.szTop, src: 'feed' };
  return null;
}
export function absCall(p) {
  if (p.px == null || p.pz == null) return null;
  const z = zoneFor(p); if (!z) return null;
  // distance (ft) outside the zone edge; <= 0 means the ball touches the zone
  const dx = Math.abs(p.px) - PLATE_HALF, dz = Math.max(z.bot - p.pz, p.pz - z.top);
  const out = Math.max(dx, dz);
  const gap = (out - BALL_R) * 12; // inches clear of the zone (negative = touching)
  return { call: gap <= 0 ? 'strike' : 'ball', gapIn: gap, zone: z };
}
export function judge(p) {
  const a = absCall(p);
  if (!a || !p.called) return null;
  return { ...a, ump: p.called, overturn: a.call !== p.called };
}

// Most recent date (within the last 120 days) that has a finished game, for browsing in the offseason.
export async function latestGameDay() {
  const end = new Date(), start = new Date(end.getTime() - 120 * 86400000);
  const iso = d => d.toISOString().slice(0, 10);
  const data = await getJSON(`${API}/schedule?sportId=1&startDate=${iso(start)}&endDate=${iso(end)}`, 3600_000);
  const days = (data.dates || []).filter(d => d.games?.some(g => g.status?.abstractGameState === 'Final'));
  const last = days.at(-1)?.date;
  return last ? new Date(last + 'T12:00:00') : null;
}
