# Frontend architecture

React 19 + Vite 7 SPA. No client router — navigation is hash-based and mapped in `src/App.tsx`.

## Entry and routing

- `index.html` → `src/main.tsx` → `src/App.tsx`.
- Two experiences selected by hash: `#simple` (default landing) and `#detailed` plus its section hashes (`DETAILED_HASHES` set in `App.tsx`). Unknown hashes fall back to Simple Weather.
- Both pages are lazy-loaded chunks (`loadSimpleWeather` / `loadDetailedWeather`); the active route's chunk and first API calls are kicked off at module scope for parallel warm-up.
- `src/components/DetailedWeather.tsx` has a sticky section nav (`detail-nav`) with IntersectionObserver-driven active-section tracking and progressive section unlocking.

## Components

| Area | Files |
|---|---|
| Pages | `src/components/SimpleWeather.tsx`, `src/components/DetailedWeather.tsx` |
| Comparison (shared logic) | `src/simpleComparison.ts` (pure builder: `buildSimpleComparison`), `src/components/SimpleWeatherComparison.tsx`, `src/components/LiveComparisonAnalytics.tsx` |
| Detailed sections | `LiveCard.tsx`, `WeatherWorkspace.tsx` + `WeatherWorkspaceChart.tsx`, `CompareChart.tsx`, `Scoreboard.tsx`, `ReportComparison.tsx`, `OpsPanel.tsx`, `SourcePerformance.tsx` |
| Shared UI | `src/components/ui/`: `Panel`, `StatusBadge`, `Select`, `Segmented`, `Skeleton`, `Notice`, `RefreshControl`, `SourceTelemetry`, `AgreementMetric`, `TableWrap`, `DeferredSection`, `Icon` |
| Icons | `src/components/icons/`: `AppIcon` (interface icons, 24px frame / 1.7 stroke), `WeatherIcon` (condition artwork), `BrandLogo` |

## Data contracts and hooks

- `src/contracts.ts` — all API response types (`LatestResponse`, `ScoreboardResponse`, `OpsResponse`, `NepalWeatherResponse`, `ReportComparisonResponse`, `SourcePerformanceResponse`, …).
- `src/api.ts` — fetch layer with in-memory response cache (`getCachedResponse`), clamped params, abort support.
- `src/useNepalWeather.ts` — Simple Weather data hook (weather + station report, refresh, error states).
- `src/theme.ts` — `useTheme()` hook; persisted theme with system fallback; `data-theme` attribute on `<html>`.
- `src/weatherTruth.ts` — canonical observation selection (`pickNewestObservation`, `resolveCanonicalHeroReading`) so the hero temperature aligns with the newest valid airport report.

## Styling and design system

- Design tokens: `src/styles/tokens.css` (light + dark palettes; source colors: airport observation = `--obs-color` orange, forecast = `--fc-color` blue; typography, spacing, radius, shadow scales).
- UI primitives: `src/styles/ui.css` (panel, badge, segmented, select, notice, table, skeleton, telemetry, wx-tone system).
- Page styles: `src/App.css` (simple/detailed page layouts, responsive breakpoints). Navigation: `src/styles/nav.css`, top rule and phone bar in one place.
- Base: `src/styles/base.css` (reset, focus-visible, skip link, reduced-motion).
- Weather-condition tones: `data-wx-tone` attribute drives per-condition fg/bg variables (see `ui.css`); `src/weather.ts` maps WMO codes and METAR text to labels/icons/tones.

## Charts

Recharts (`ComposedChart`, `LineChart`, `BarChart`) inside the shared `src/components/ui/ChartFrame.tsx`, which owns the accessible label and all chart motion (see DESIGN.md "Chart grammar and motion"). Shared pieces:
- `src/components/charts/chartStyle.ts`: axis, grid and tooltip props (tooltip `isAnimationActive: false`, so it follows the pointer exactly).
- `src/components/charts/ObsForecastChart.tsx`: airport-vs-model temperature chart used by Simple Weather and Live Comparison.
- `src/components/charts/ScoreDotPlot.tsx`: Scoreboard MAE dot plot (HTML, no SVG) with sample-size encoding.
- `src/components/charts/LegendSwatch.tsx`: legend keys drawn with the chart's own marks.
- `src/chartTime.ts` (NPT-aligned time ticks), `src/chartScale.ts` (even value ticks), `src/chartGaps.ts` (`withGapBreaks`, `splitIntoRuns` for sparse series in a shared table).
Every series keeps `isAnimationActive={false}`; time series use a numeric `scale="time"` axis, never a categorical one.

## 3D world and page motion

- **Opening:** `index.html` holds a small inline-styled loader (the northern skyline, computed from `vnkt-terrain.json`, and a scale); `public/theme-init.js` sets the theme and `html[data-boot="hold"]` before first paint. `src/boot.ts` moves it on with `arrived("data" | "scene", ok)`, which only real arrivals call, and opens the page once, when the first page's words are in and its view has drawn a frame (`viewDrawn`), after 7.5 s regardless, or when the reader asks. `failed` shows a message if the app never starts. Never remove `data-boot` anywhere else, and keep scripts out of `index.html` (CSP allows none inline). `form()` then builds the brand mark from a copy of the bar's own (`data-boot="form"`) and sends it there (`"open"`).
- **Stage lifecycle:** an environment is `pending`, then `coming` (built, shaders compiled with `warm()`), then installed; the old one is freed only after the new one is in. `World` reports "ready" on the first drawn frame, not before. The opening move runs on its own clock added to the pose, so scroll and opening cannot fight. `prepareGround()` builds the valley's fixed parts while the page still waits for its data. A view that is left is kept (five, two on touch devices) with its lights, so going back does not build it again; it is rebuilt when its data or the theme has changed.
- **Theme:** `html[data-theme]` is the only source. The stage watches it and rebuilds in the same task, so the view transition captures page and scene together.
- **Scene index:** `SceneIndex.tsx` with `indexStore.ts` lists what is in the view beside the heading on the five data pages; its buttons select the thing in the scene. Environments supply it through `index`. Hidden below 1000 px, where the labels themselves are buttons.
- **Text over the scene** has no surface on any page. `.world-room` boxes are invisible; they only mark the room the text takes, for label avoidance and camera framing. Ink tokens live on `.ch-stage` in `world.css`. In the light theme the ink comes from the rendered frame: `stage.ts` calls `inkFrom` (`journeyStore.ts`) on every sixth drawn frame, which snapshots the canvas at 240×150 with `createImageBitmap`, has `inkWorker.ts` read it off the main thread (OffscreenCanvas; without it the stage-wide ink stays), then reads the luminance behind each text run, chapter, table and bar, and sets `data-ink="pale"|"dark"` by `inkFor` (APCA, `journey.ts`, tested in `test/ink.test.ts`). Close calls drop their own `data-ink` and follow their chapter or table. The `:where()` colour rule keeps authored series colours, resolved from the element's own tokens. `valley.ts` still sets `journey.night` (stage-wide default), and `data-on-dark` (`RUNWAY`, `HOOD`) now only moves the hood note, not its ink. `uHold` in `air.ts` caps highlights for the dark theme, for a phone on its side, and in the light theme while the sun is below about 7° (`low` in `valley.ts`; the dark theme's rule is untouched); `uLift` is its mirror for the light theme, a floor under shade and sky (asphalt excepted) so dark ink keeps its contrast at any sun; `uCabinHold`/`uCabinDay` hold only the cabin, where a phone's text lies on it. Check contrast at several report hours, not one. Use no `backdrop-filter`, panel fill or gradient.
- **Recorders:** `RECORDERS` in `env/departure.ts` says where the two data housings are and must agree with `recorder(...)` in `scripts/models/aircraft.py`. `AHEAD_FROM` (11.5) is the moment one hands over to the other, while both are empty. `env/timeline.ts` draws the glass (`GLASS`, `plateOf`), the slot's strip and the ruler.
- `src/components/world/World.tsx` mounts once in `App.tsx`, outside the routed page. It lazy-loads `scenes.ts` (three.js, terrain and all environments) only when WebGL2 exists.
- Pages publish what they already render with `useWorldData(id, data)` (`worldData.ts`): `undefined` is loading, `null` is nothing to show. The world never fetches. After 7 s of loading it shows the empty scene instead of mist.
- `stage.ts` owns the renderer, camera, labels, mist and frame loop. The loop runs only while the stage is on screen, the tab is visible and motion is on; pixel ratio is capped, also by a pixel budget (`PIXELS`), and steps down when frames are slow (a slow frame counts eight times a fast one, so about one dropped in nine triggers it; it never steps back up). After 3 s without input it draws every other frame, after a minute not at all: call `stir()` for something a person did, `wake()` for anything else that needs a frame. The valley's target is 8-bit sRGB (`kept()` dithers it) and its land is 49 tiles, so what is out of view is not drawn.
- `env/*.ts` hold one environment per page, each an `Environment { group, radius, pose(scroll, narrow), frame(t, dt, hold) }`. Give every new geometry, material and texture to the group so `disposeTree` can free it.
- `.stage-copy` is page text over the stage; `.sheet` is the opaque content that scrolls over it. Mark text with `data-world-avoid` to keep labels and, on narrow screens, the scene clear of it.
- `env/matter.ts` holds what the five data pages' scenes share: materials, room light, contact shadows, turned and bevelled parts.
- **Airport ground:** `env/field.ts` (pure, tested) shapes car parks, roads and junctions from `vnkt-airport.json`; `env/grounds.ts` shades them and grows the grass near the camera, bent by the reported wind. The last number of each `PATCHES` entry is the density on phones.
- **Page switching:** `warmPage(page)` in `DetailedWeather.tsx` asks ahead for what a page opens with, on hover, focus, or once idle (not with data saving). `useWorldData` does not publish the same data again.
- **Navigation:** `src/navVisibility.ts` hides and shows the bars from the direction of the film inside the journey and from scroll below it.
- **Simple's scroll journey:** `src/journey.ts` (pure, tested) holds progress `g` (0 to `END` = 18; chapter i spans 2i to 2i+1, then crosses to the next), the seventeen `RESTS`, where the text is (`panelAt`), scales, matched hours and the "now" measures. Time in it is **film seconds**, 0 to `FILM`: `STRETCH` is the cutting list, `progressAt(t)` and `filmOf(g)` convert. `follow()` is the only thing that moves it, by the clock, capped at `paceAt()` (one film second per second forwards). `components/world/journeyStore.ts` reads wheel, finger and keys (`wheelReader`, `touchReader`); each gesture is one `ask(dir)`, which sets `aim` to the next of `RESTS`, and the film plays there without a hand. Turning round changes `aim`; a second request the same way sets `passing`. Never move `g` any other way. The scroll position only follows (`wasSynced` tells other listeners). No listener calls `preventDefault`. A jump of more than 9 film seconds cuts under mist (`veil`). `advance(now)` steps it once a frame for text and scene alike. It shares `g`, the chosen source, measure, metric and hour between page and scene; subscribe with `useJourney(pick)` returning a primitive. `components/simple/Chapters.tsx` is the text, `env/valley.ts` the camera keys, `env/land.ts` terrain, ground cover and cast shadows, `env/air.ts` the shared light, sky, ray-marched cloud and final pass, `env/marks.ts` the report drawn in the land (cloud ring, visibility line, windsock and streaks), `env/airport.ts` the airport and town (instanced boxes sorted by size and dropped with distance; past 17 km the land's own roof texture takes over, `built` in `land.ts`), `env/timeline.ts` the comparison posts and the one time axis of the day and week stages, projected on the flight deck. `src/navVisibility.ts` hides the navigation on Simple only. The scene's "now" moves every 10 minutes so the minute clock does not rebuild it.
- **Flight:** `src/flight.ts` (pure, tested) is one path from the holding point round to the stand: place, heading, pitch and bank for a distance `s`, and `timetable(flight)` for the distance at a film second. Touchdown is `TOUCHDOWN`, the stop `STANDS`; the taxi way is `TAXI`. `env/departure.ts` directs it: camera keys in metres about the aircraft, the drift while nobody scrolls (`spareAt`), and where the glass stands. `env/aircraft.ts` draws the aircraft and cabin in a second pass, in metres, with the valley's camera and cleared depth, because a cabin and a mountain range do not fit one depth buffer. It shares the valley's light and `film()`. A pose with `rig` is followed exactly by `stage.ts`, not damped.
- The timeline lives in `trip.holo`, in its own units. Its labels stay HTML: `valley.ts` wraps `ctx.label` to turn their places into world ones, and turns the pointer's ray back.
- **Aircraft model:** `src/assets/aircraft.glb` (an ATR 72-500 by shape; 1.4 MB, fetched after the opening view) is built by `scripts/models/aircraft.py` in Blender; the commands are at its top. Cabin light is baked into vertex colours; there are no textures, which the CSP would block. Panel joints, control surfaces and paint edges are computed in `env/aircraft.ts` (`PAINT`, `WING`) from the position on the airframe. If it cannot be fetched, the glass stands over the valley without it. Its Buddha Air livery is not in the model: `SKIN` in `env/aircraft.ts` paints navy, gold, the wave and crescent from each point's place in metres, and `drawMarks()` draws the title and the doves once into a 1024×512 texture laid on as decals (the title flipped on the right side so it reads, the doves mirrored so they fly forward), so changing the paint needs no new export.
- `src/worldMath.ts` has the tested helpers (`valueAt`, `ridgesByDay`). `src/metarSky.ts` parses sky groups from `raw_metar`; `src/solar.ts` gives the sun's azimuth.
- Terrain is regenerated with `node --experimental-strip-types scripts/fetch-terrain.ts` (NASA SRTM via OpenTopoData, paced for its public limits, about 16 minutes; pass `near`, `north` or `far` to refresh one grid).
- The airport layout is regenerated with `node --experimental-strip-types scripts/fetch-airport.ts` (OpenStreetMap via Overpass, ODbL: keep the credit on the page). Output is `src/assets/vnkt-airport.json`, about 190 KB gzipped, loaded only with the 3D scenes.
- `src/components/world/SkyFacts.tsx` gives the Simple page's report in words, so nothing depends on the canvas.
- `App.tsx` wraps hash navigation and theme toggling in `document.startViewTransition`, tagged by `html[data-vt]`; CSS in `ui.css`. Skipped when unsupported or under reduced motion.
- Page switches use View Transitions; the world has its own layer there so the canvas stays live.

## Time

`src/time.ts` — all UI timestamps render in `Asia/Kathmandu` via `formatNpt` / `formatNptDetailed`; `src/simpleComparison.ts` `parseNptIso` treats naive timestamps as `+05:45`.
