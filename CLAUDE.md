# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A mobile-first static web app (Singapore) that answers "will I get rained on while I wait for my bus?". It combines bus arrivals with a radar-based rain verdict for one stop. Personal/portfolio project, deployed on GitHub Pages at https://lohseng97.github.io/bus-rain-sg/. No build step, no dependencies, no framework, no service worker (home-screen install only: manifest + icons).

## Commands

```bash
python3 -m http.server 8765   # serve at http://localhost:8765 (GPS works on localhost or HTTPS only)
node --test                   # all unit tests (Node's built-in runner)
node --test --test-name-pattern="storm moving toward" lib.test.js   # a single test
```

Deploy = `git push` to `main`; GitHub Pages rebuilds in about a minute. There is no linter or bundler.

## Architecture

Two files carry all the logic; keep them separate:

- `lib.js`: pure ES module (no DOM, no network, no canvas) so it runs in both the browser and Node tests. Radar maths and the verdict live here: `assess(frames, lat, lng, bbox)` returns `{state: 'now'|'soon'|'dry', etaMin, speedKmh, fromDeg}`. "now" = at least 3 rainy pixels within 1 km of the stop; "soon" = block-matching the last 3 frames gives a shift per 5 min, then the 1 km circle is slid back along that motion for 1 to 15 min.
- `index.html`: everything else (UI, fetching, canvas decoding, map, localStorage), in one `<script type="module">` that imports `lib.js`. It decodes radar PNGs via canvas into rain masks (`maskFromRGBA`) and passes masks to `assess`. Leaflet 1.9.4 is loaded from cdnjs as a classic script (global `L`), guarded so the app still works if it fails to load.

Data flow per stop: bus stop list (busrouter.sg) gives name and lat/lng → nearest NEA forecast area (2-hour forecast) → radar frames (data.gov.sg, 480×480 PNG over a ~140 km box, about 290 m per pixel) → `assess` → verdict hero card, Leaflet map (OneMap tiles, radar frame as an `imageOverlay` using a canvas data URL so it never expires, 1 km ring, nearby stops), bus list from arrivelah2.

The page is split into persistent containers (`#stopBox`, `#verdictBox`, `#mapCard`, `#busBox`). `renderStop` re-renders the stop, verdict and bus boxes every 20 s but must never replace `#mapCard`, because that would destroy the Leaflet map; `updateMap` only rebuilds markers when the stop changes and the overlay when a new radar frame arrives. If radar is unavailable or the stop is outside the radar box, the UI falls back to a forecast-only verdict (`forecastVerdict`).

Persistence is only `localStorage` (`favs`, `last` stop), always wrapped in try/catch.

## Things that are easy to get wrong

- **Radar `?date=` URLs must not be percent-encoded.** Passing `encodeURIComponent('2026-12-02T13:20:00')` (`%3A`) makes the API return a response with no CORS headers, which looks like a CORS failure and silently drops the older frames (UI says "limited history — no motion estimate"). Use the raw string from `sgtString()`.
- Fetch the older radar frames **sequentially with a short delay and retries**, not in parallel or back to back; data.gov.sg rate-limits bursts and the failure also shows up as a CORS error. Frames are cached by timestamp in `radar.frames`; radar is polled at most once a minute (every ~15 s while history is incomplete).
- Radar endpoint: `https://api-open.data.gov.sg/v2/real-time/api/weather-radar-images/70km`. The dataset is **beta** and may change. A pixel is rain only if its colour matches the NEA legend in `LEGEND` (and alpha is not transparent). Frame bounds are treated as a plain lat/lng grid.
- arrivelah2 is an unofficial, single-maintainer wrapper: buses with `monitored: 0` have lat/lng 0,0 and are timetable estimates ("sched"); the API's `next2` duplicates `subsequent`, so the UI uses `next`, `subsequent`, `next3`.
- Stop names/coordinates come from `https://data.busrouter.sg/v1/stops.json` (about 400 KB, keyed by 5-digit stop code: `[lng, lat, name, road]`).
- Tests build synthetic discs of rain; the motion window in `estimateShift` is ±40 px around the stop, so test blobs must sit inside it or tracking returns `null`.
- Commits use the GitHub noreply address (`lohseng97@users.noreply.github.com`) so the personal email stays out of the public repo.

## Verification

Unit tests only cover logic on synthetic data. The real check is comparing the verdict with actual rain at a stop over several rainy days; the "N min" estimate cannot predict rain that forms or dies over the stop. Design decisions and limits are written up in `README.md`.
