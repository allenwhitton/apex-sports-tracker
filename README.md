# Apex Sports Tracker

One installable app for following games and your own training: live scores, standings, followed teams, a workout log, pick'em with friends, and an insights dashboard. NBA, MLB, NFL, college football, NHL and WNBA.

No build step and no dependencies: plain HTML, CSS and ES modules. It works as a PWA (add to home screen) and offline from cache.

## Features

- **Live tab**
  - **Football first-down tracker** (NFL and college football): field graphic with the line of scrimmage, the yellow first-down line, possession, down and distance, red zone and goal-to-go, timeouts, current drive, team stats, and a "First down!" alert when a team converts. Works in every live football game that the feed provides a situation for.
  - **Court tracker** (NBA, WNBA): shot chart with makes and misses by team, per-team FG tally, play-by-play, win probability.
  - **Every team**: Live → By team opens the live game for any team, or its most recent game when it isn't playing.
  - **Fan ABS Live** (MLB): pitch-by-pitch viewer (strike zone from the catcher's view, side-view flight animation, batter and pitcher headshots). Challenge any called ball or strike; a zone check using the ABS rules (17-inch plate, 27%–53.5% of batter height, any part of the ball touching counts) overturns or upholds it. You get 2 challenges per game and keep one when you win. Modes: Live, Review all, Replay (step or autoplay), plus a zone audit. Works for any past game, so it's usable in the offseason. No effect on real games.

- **Scores**: live scoreboard with 30s auto-refresh, date navigation (weekly window for NFL), line scores, stat leaders, win-probability chart, TV and odds when available.
- **Table**: standings by conference or division; tap ★ to follow a team.
- **Teams**: form guide (last 5), record, last result and next game for each followed team.
- **Train**: log sessions with minutes, effort (RPE) and distance; streak, weekly load chart, activity breakdown, personal bests.
- **Picks**: pick winners before game time, auto-graded when games finish; accuracy, streaks, per-league splits, and a friends leaderboard via share codes.
- **Insights**: games today, close games live, form guide, pick accuracy, training load, plus JSON export/import of all your data.

All of your data (follows, workouts, picks) is stored in the browser's localStorage. Nothing is sent to a server.

## Run locally

```bash
python3 -m http.server 8080
# open http://localhost:8080
```

(Use a local server rather than opening the file directly: ES modules and the service worker need http.)

## Deploy to GitHub Pages

1. Create a repo and push this folder to `main`.
2. In the repo go to Settings → Pages → Source: **GitHub Actions**.
3. The included workflow (`.github/workflows/pages.yml`) publishes the site on every push.

## Data sources

Fan ABS Live reads pitch tracking from MLB's public Stats API (`statsapi.mlb.com`). Everything else uses ESPN's public endpoints, described below.

Live data comes from ESPN's public, undocumented JSON endpoints (`site.api.espn.com`). They need no key and allow browser requests, but they are unofficial and can change or disappear without notice. All network code is isolated in `js/api.js` so you can swap in another provider.

## Layout

```
index.html        shell and tab bar
styles.css        theme (dark, auto light)
js/api.js         ESPN data fetching, caching, normalization
js/mlb.js         MLB Stats API feed and ABS zone logic
js/trackers.js    football field, shot chart, bases (SVG builders)
js/live.js        Live tab: trackers and Fan ABS
js/ui.js          shared UI helpers
js/store.js       local state, picks grading, training stats, backup
js/app.js         views and interactions
sw.js             offline shell
```

## Ideas to extend

- More leagues: add an entry to `LEAGUES` in `js/api.js` (soccer and college basketball use the same URL pattern).
- 3D player models and a full Gameday-style 3D pitcher/batter scene for Fan ABS Live.
- Hockey rink tracker (the feed has shot coordinates).
- Push notifications for close games or final scores.
- Shared leaderboards backed by a small server instead of share codes.
