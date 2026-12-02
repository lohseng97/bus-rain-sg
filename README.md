# Bus & Rain SG

A mobile web app for one question: **"Will I get rained on while I wait for my bus?"**

Open it at a stop (GPS or type the stop number) and it shows the bus arrivals plus a verdict:

- 🌧️ **Raining now**: at least 3 rainy radar pixels within 1 km of the stop
- ⚠️ **Rain in about N min**: the rain's motion, estimated from the last 3 radar frames, brings it within 1 km in the next 15 minutes
- 🌤️ **Dry**: neither of the above

It also shows an interactive map (OneMap tiles, light or dark to match your phone) with the live radar overlaid, a dashed 1 km ring around the stop, and the neighbouring stops (tap one to switch). The verdict card shows how old the radar frame is, and NEA's 2-hour forecast appears as a softer "rain possible later" line.

## Who it's for

A regular commuter who takes the same few stops every day and doesn't want to open a weather app and a bus app and guess. A personal and portfolio project, not a product.

## Data

| Source | Used for |
| --- | --- |
| [arrivelah2](https://arrivelah2.busrouter.sg) (unofficial wrapper of LTA bus arrivals) | Next 3 buses per service, live or scheduled, crowding, wheelchair access |
| data.gov.sg: Weather Radar Images (NEA, **beta**) | "Rain now" and rain motion |
| data.gov.sg: 2-hour Weather Forecast (NEA) | Forecast line, and a fallback if radar is unavailable |
| [busrouter.sg stop list](https://data.busrouter.sg/v1/stops.json) | Stop names and coordinates |
| [OneMap](https://www.onemap.gov.sg) tiles (© Singapore Land Authority) + [Leaflet](https://leafletjs.com) (from cdnjs) | Base map |

## How the rain verdict works

All the logic is in [`lib.js`](lib.js) (no DOM, no network, so it's testable).

1. Radar PNGs are 480×480 over a ~140 km box, so about 290 m per pixel. A pixel counts as rain if its colour matches NEA's rainfall legend.
2. **Now:** count rainy pixels inside a 1 km circle around the stop.
3. **Soon:** block-match the rain around the stop between consecutive frames to get a shift per 5 minutes, then slide the circle back along that motion for 1 to 15 minutes and see if rain is there.

Known limits:
- Rain that forms or dies right over the stop can't be predicted by this method.
- Radar sometimes shows false echoes (stationary coloured patches). The 3-pixel minimum filters single-pixel noise only.
- Frame bounds are treated as a plain lat/lng grid, which is fine over Singapore's size.
- The radar dataset is beta and may change.

## Run it

```bash
python3 -m http.server 8765   # then open http://localhost:8765
node --test                   # unit tests for the verdict logic
```

GPS needs HTTPS or localhost. "Add to Home Screen" gives a standalone app (manifest and icons only: no service worker, so no offline mode).

## Deploy on GitHub Pages

Push this folder to a repo, then Settings → Pages → deploy from the main branch root. Everything is static; the APIs allow cross-origin requests.

## How to check it works

Unit tests cover the logic on synthetic data. The real test is to compare the verdict with what actually happens at your stop over a few rainy days.
