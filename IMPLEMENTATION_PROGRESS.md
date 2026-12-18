# Google Stitch UI implementation — progress

Status as of 2026-12-18. Nothing committed.

| Phase | Status | Notes |
|---|---|---|
| Initial project inspection | Done | `main` up to date with origin; pre-existing edits to `App.css`, `App.tsx`, `tokens.css` kept. No Tailwind in the project: styling stays plain CSS + tokens. |
| Design inspection | Done | 6 desktop + 6 mobile Stitch exports read. Tablet is the desktop file's `md` branch (second nav row). |
| Shared design system | Done | Stitch colours, fonts, radii were already in `src/styles/tokens.css`. Changed light `--border` to Stitch outline-variant `#E2DDD3`. |
| Shared components | Done | App shell in `src/App.tsx`: brand, station chip, 6-link nav, live status, theme toggle; tablet nav row; mobile bottom nav. Masthead + instrument strip CSS in `src/App.css`. |
| Simple Weather | Done (unchanged) | Already on Stitch tokens; now sits in the new shell. |
| Detailed Weather | Done | `#detailed`: masthead, LiveCard, 4-up instrument strip. |
| Live Comparison | Done | `#live`: LiveComparisonAnalytics. |
| Historical Analytics | Done | `#history`: WeatherWorkspace + CompareChart. |
| Scoreboard | Done | `#scoreboard`: model Scoreboard + SourcePerformance disclosure. |
| Operations | Done | `#operations`: OpsPanel + ReportComparison. |
| Responsive | Done | Checked 1440×900, 768×1024, 390×844; no horizontal overflow on any page at 390. |
| Theme | Done | Light and dark checked; toggle works. |
| Functional | Done | All 6 routes, bottom-nav links, theme toggle clicked in browser; old anchors (`#overview`, `#forecast-analysis`, …) redirect to the matching page. No console errors. |
| Final testing | Done | `npm run typecheck` ok, `npm test` 50/50 (adds `test/pages.test.ts` for hash routing), `npm run build` ok. |
| Release audit | Done | Re-checked all 6 pages at 1440/768/390 in light and dark: no page overflow (wide tables and the hourly strip scroll inside their containers). Added a visually hidden `h1` to Simple Weather. Routing moved to `src/pages.ts`; prototype keys like `#constructor` now fall back to Simple. |

## Deliberate differences from the Stitch mockups

- **Mockup data not used.** The mockups show London, Singapore, Pokhara, Tokyo and others, plus made-up values. The app tracks only VNKT, so every page shows real VNKT data and nothing was invented.
- **Scoreboard ranks forecast models, not airports**, because that is what the data supports.
- **No station dropdown.** It shows a static `Kathmandu · VNKT` chip (as in the Detailed mockup), since there is only one station.
- **The inline desktop nav starts at 1200px, not 1024px.** Six full labels plus the station chip don't fit below that; 768–1199px uses the tablet nav row.
- **Page bodies keep the existing components and charts (Recharts)**, restyled through tokens. They were not rebuilt as the mockups' hand-drawn SVGs, which only plot fixed values.
- Mastheads use neutral titles, not the mockups' data claims (e.g. "Seven days of valley inversion bias").
