# Apex Sports Tracker

One installable app for following games and your own training: live scores, standings, followed teams, a workout log, pick'em with friends, and an insights dashboard. NBA, MLB and NFL.

No build step and no dependencies: plain HTML, CSS and ES modules. It works as a PWA (add to home screen) and offline from cache.

## Features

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

## Data source

Live data comes from ESPN's public, undocumented JSON endpoints (`site.api.espn.com`). They need no key and allow browser requests, but they are unofficial and can change or disappear without notice. All network code is isolated in `js/api.js` so you can swap in another provider.

## Layout

```
index.html        shell and tab bar
styles.css        theme (dark, auto light)
js/api.js         data fetching, caching, normalization
js/store.js       local state, picks grading, training stats, backup
js/app.js         views and interactions
sw.js             offline shell
```

## Ideas to extend

- More leagues: add an entry to `LEAGUES` in `js/api.js` (NHL, WNBA, college, soccer use the same URL pattern).
- Push notifications for close games or final scores.
- Shared leaderboards backed by a small server instead of share codes.
