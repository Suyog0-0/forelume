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
- Page styles: `src/App.css` (topbar, simple/detailed page layouts, responsive breakpoints).
- Base: `src/styles/base.css` (reset, focus-visible, skip link, reduced-motion).
- Weather-condition tones: `data-wx-tone` attribute drives per-condition fg/bg variables (see `ui.css`); `src/weather.ts` maps WMO codes and METAR text to labels/icons/tones.

## Charts

Recharts (`ComposedChart`, `LineChart`, `BarChart`). Conventions: `var(--chart-grid)`/`var(--chart-axis)` tokens, `formatNpt` tick formatting, `isAnimationActive={false}`, tooltips styled by `.chart-tooltip` classes in `App.css`/`ui.css`, `maxWidth: calc(100vw - 40px)` wrapper to prevent mobile overflow.

## Time

`src/time.ts` — all UI timestamps render in `Asia/Kathmandu` via `formatNpt` / `formatNptDetailed`; `src/simpleComparison.ts` `parseNptIso` treats naive timestamps as `+05:45`.
