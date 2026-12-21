---
name: Forelume
description: Forecasts, illuminated by reality.
colors:
  observation-orange: "#C2410C"
  observation-orange-hover: "#EA580C"
  observation-soft: "#fff7ed"
  observation-text: "#7C2D12"
  forecast-blue: "#1D4ED8"
  forecast-blue-hover: "#3B82F6"
  forecast-soft: "#eff6ff"
  forecast-text: "#1E3A8A"
  deck-paper: "#f7f5f0"
  surface: "#ffffff"
  surface-2: "#efece6"
  surface-3: "#e5e1d8"
  border: "#e2ddd3"
  border-strong: "#78716c"
  ink: "#161615"
  ink-2: "#57534e"
  ink-3: "#78716c"
  ok: "#15803D"
  ok-soft: "#DCFCE7"
  ok-text: "#14532D"
  warn: "#F59E0B"
  warn-soft: "#FEF3C7"
  warn-text: "#92400E"
  night-deck: "#0b0f17"
  night-surface-2: "#121722"
  night-surface-3: "#181f2e"
  night-border: "#20293b"
  night-ink: "#f2f0eb"
  night-ink-2: "#9ca3af"
  night-observation-orange: "#FDBA74"
  night-forecast-blue: "#3B82F6"
typography:
  display:
    fontFamily: "Newsreader, Inter, Helvetica Neue, sans-serif"
    fontSize: "clamp(2rem, 4vw, 2.75rem)"
    fontWeight: 500
    lineHeight: 1.08
    letterSpacing: "-0.04em"
  title:
    fontFamily: "Newsreader, Inter, Helvetica Neue, sans-serif"
    fontSize: "1rem"
    fontWeight: 500
    lineHeight: 1.3
    letterSpacing: "-0.018em"
  body:
    fontFamily: "Plus Jakarta Sans, Inter, Helvetica Neue, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.5
  body-sm:
    fontFamily: "Plus Jakarta Sans, Inter, Helvetica Neue, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Plus Jakarta Sans, Inter, Helvetica Neue, sans-serif"
    fontSize: "0.6875rem"
    fontWeight: 600
    letterSpacing: "0.01em"
  kicker-mono:
    fontFamily: "JetBrains Mono, Consolas, Roboto Mono, monospace"
    fontSize: "12px"
    fontWeight: 500
    lineHeight: "16px"
    letterSpacing: "0.06em"
  data-mono:
    fontFamily: "JetBrains Mono, Consolas, Roboto Mono, monospace"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: "16px"
    fontFeature: "tnum"
rounded:
  xs: "4px"
  sm: "6px"
  md: "8px"
  lg: "10px"
  full: "9999px"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "5": "20px"
  "6": "24px"
  "8": "32px"
  "10": "40px"
  "12": "48px"
components:
  panel:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.lg}"
    padding: "20px 24px 24px"
  button:
    backgroundColor: "{colors.surface-2}"
    textColor: "{colors.ink}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.sm}"
    padding: "0 16px"
    height: "38px"
  button-hover:
    backgroundColor: "{colors.surface-3}"
  button-primary:
    backgroundColor: "{colors.forecast-blue}"
    textColor: "{colors.surface}"
    rounded: "{rounded.sm}"
    height: "38px"
  button-primary-hover:
    backgroundColor: "{colors.forecast-blue-hover}"
  icon-button:
    backgroundColor: "{colors.surface-2}"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.sm}"
    size: "36px"
  badge:
    backgroundColor: "{colors.surface-3}"
    textColor: "{colors.ink-2}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    padding: "6px 11px"
  badge-ok:
    backgroundColor: "{colors.ok-soft}"
    textColor: "{colors.ok-text}"
  badge-warn:
    backgroundColor: "{colors.warn-soft}"
    textColor: "{colors.warn-text}"
  segmented:
    backgroundColor: "{colors.surface-3}"
    rounded: "{rounded.sm}"
    padding: "3px"
  segmented-option-active:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    height: "28px"
  notice:
    backgroundColor: "{colors.surface-2}"
    textColor: "{colors.ink-2}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.md}"
    padding: "12px 16px"
  data-table-header:
    backgroundColor: "{colors.surface-2}"
    textColor: "{colors.ink-3}"
    typography: "{typography.label}"
    padding: "11px 16px"
---

# Design System: Forelume

## Overview

**Creative North Star: "The Observation Deck"**

A calm, sophisticated airport observation deck. Real conditions stand in the foreground, and forecasts are presented as predictions to be examined against them.

The guiding principle: **observe reality first, evaluate predictions against it, and communicate the evidence honestly.**
- The interface puts immediate understanding of the current weather ahead of analytical depth.
- Detail arrives by progressive disclosure, never all at once.

The deck borrows from two neighbors:
- **From the Verification Desk, accountability:** every measurement is traceable to its source, timestamp and context.
- **From the Field Ledger, editorial clarity:** an editorial serif heads each page, structured layouts hold the information, and whitespace is balanced. There is no literal paper or notebook styling.

Aviation and meteorological instruments are conceptual references only. Never draw a control tower, a cockpit or an instrument panel.

The character is calm rather than flashy, technical rather than intimidating, premium rather than decorative, and analytical rather than sterile.

**Rejected:**
- the generic SaaS or AI-dashboard look;
- heavy gradients, glassmorphism and glowing borders;
- oversized rounded cards, card-on-card nesting and decorative illustration;
- emoji weather icons;
- motion used as decoration.

**Key Characteristics:**
- Observation Orange and Forecast Blue are the only colors that carry meaning; everything else is warm neutral.
- Newsreader headings over Plus Jakarta Sans body text, with JetBrains Mono for kickers, timestamps and instrument notes.
- Tabular numerals wherever measurements or times line up.
- Warm paper background in light mode, deep night blue in dark mode; both themes are first-class.
- A custom SVG icon and brand set (`src/components/icons/`).
- Restrained motion on a single ease curve, fully disabled under reduced motion.

## Colors

A warm neutral deck with exactly two meaning-carrying hues: orange for what was observed, blue for what is predicted.

### Primary

- **Observation Orange** (#C2410C light / #FDBA74 dark): actual measured conditions, meaning METAR reports, observed series, observation legends and observation labels. The hover variant is #EA580C. Text on a soft fill (#fff7ed) uses #7C2D12.
- **Forecast Blue** (#1D4ED8 light / #3B82F6 dark): model predictions, forecast series, model legends and forecast labels. The hover variant is #3B82F6. Text on a soft fill (#eff6ff) uses #1E3A8A.

### Neutral

- **Deck Paper** (#f7f5f0): the light-mode page background, a warm off-white.
- **Surfaces** (#ffffff, #efece6, #e5e1d8): panel, toolbar or table header, and control track, in rising tonal steps.
- **Hairline** (#e2ddd3) and **Strong Hairline** (#78716c): structural borders, and hover or emphasis borders.
- **Ink** (#161615, #57534e, #78716c): primary text, secondary text, and tertiary text or labels.
- **Night Deck** (#0b0f17, then #121722, #181f2e and #1d2534): the dark-mode page background and its surface steps. Dark-mode text is #f2f0eb, #9ca3af and #6e7d92.

### Status

- **OK** (#15803D on #DCFCE7), **Warn** (#F59E0B, with #92400E text on #FEF3C7), **Danger** (dark mode only: #FCA5A5, with #7F1D1D text on #FEE2E2).
- Status is always paired with a dot, an icon or a word, never color alone.

### Chart series (dark mode only today)

Observation is #fdba74, then #3b82f6, #22c55e, #facc15, #a855f7 and #ec4899. The grid is #181f2e and the axis is #6e7d92.

### Named Rules

**The Two Truths Rule.** Orange means observed and blue means predicted, on every page, chart, legend, chip and label. Neither hue may be used decoratively or for unrelated UI chrome. Audit test: cover the labels. You should still be able to tell observation from forecast by color, and the label should still say which is which without color.

**The Warm Neutral Rule.** Everything that is not an observation, a forecast or a status sits in the warm neutral ramp. New accent hues need a semantic reason.

### Resolved 2026-12-18

- Light theme now defines `--danger*`, `--series-*` and `--chart-grid/axis(-subtle)`; `--obs-tint` uses valid syntax.
- Chrome is neutral: `--accent` is a slate ink (`#2e3538` light / `#cfd6dc` dark) and `--focus` is ink (`#161615` / `#f2f0eb`). Orange and blue are data only; weather icons and condition chips are one-colour `--text-2`.
- Dark `--warn-soft`, `--danger-soft` and `--ok-soft` are dark fills with light text.

## Typography

**Display font:** Newsreader (fallbacks: Inter, Helvetica Neue, sans-serif). An editorial serif with optical sizing, used for page and panel headings. It gives the deck its considered, written-down voice.

**Body font:** Plus Jakarta Sans (fallbacks: Inter, Helvetica Neue). A clear, modern sans for reading text, labels and controls.

**Label and data font:** JetBrains Mono (fallbacks: Consolas, Roboto Mono). Used for timestamps and raw METAR text only. No kickers or eyebrows: pages open on the headline.

### Hierarchy

- **Display** (500, clamp(2rem, 4vw, 2.75rem), line-height 1.08, tracking -0.04em): one page headline per page.
- **Title** (500, 1rem, line-height 1.3, tracking -0.018em): panel headings.
- **Body** (400, 0.9375rem / 15px, line-height 1.5): default reading text. Descriptions are capped at 62–64ch.
- **Body small** (400, 0.8125rem / 13px): panel descriptions, notices, tables and buttons.
- **Label** (600, 0.6875rem / 11px, tracking 0.01em): field labels, segmented options, badges and table headers.
- **Data mono** (400, 12px / 16px, tabular): station chips, timestamps and instrument notes.

Larger values use the scale tokens `--text-2xl` (28px) and `--text-3xl` (36px), plus `--text-4xl`, clamp(2rem, 5vw, 4rem), for hero readings.

**The Tabular Rule.** Every measurement, timestamp and score that can line up uses `font-variant-numeric: tabular-nums`.

**Weights.** Only Newsreader 500 is loaded (`font-synthesis: none`), so every Newsreader rule uses 500. h1/h2 are Newsreader; h3/h4 are Plus Jakarta Sans. Panel titles are 18px.

## Layout

- **Width:** content runs to 1440px (`--content-max`), with a narrow measure of 960px (`--content-narrow`).
- **Top bar:** sticky, 60px tall, on a 95% surface mix with a hairline below.
- **Mobile navigation:** a fixed bottom bar with the first four pages (Simple, Detail, Compare, History) and More, a short menu right above the bar with the other two in full words. If one of those is open, More takes its icon and name. Targets are at least 46 px high.
- **Spacing:** a 4px base step, using steps 4, 8, 12, 16, 20, 24, 32, 40 and 48.
  - Panels pad 20px 24px 24px; toolbars 16px 24px; table cells 11px 16px, with 24px at the row edges.
- **Breakpoints:**
  - The main breaks are 767/768px (mobile to tablet) and 1023/1024px (tablet to desktop), with a 768–1199px tablet band.
  - Secondary adjustments happen at 420, 720, 860, 1040, 1120 and 1200px.
- **Density:** comfortable but information-rich. Pages open with a masthead (display headline and a one-line description), followed by stacked panels.

## Elevation & Depth

**Direction (confirmed 2026-12-18): go flatter.**
- Separate structure with tonal layering (page, then surface, then surface-2, then surface-3) and thin hairline borders.
- Regular dashboard panels stay flat and integrated into the page.
- Shadows are reserved for floating elements: popovers, tooltips, dropdowns and dialogs.
- Hierarchy comes from spacing, alignment, type and background contrast, not from a shadow around everything.

**Current state:** migrated. `--shadow-card` is `none`; hero gradients and the rainbow temperature bar are removed.

### Shadow Vocabulary

| Token | Light value | Use |
|---|---|---|
| `--shadow-xs` | `0 1px 2px rgba(0,0,0,0.05)` | The active segmented option |
| `--shadow-card` | `0 1px 3px rgba(0,0,0,0.06), 0 4px 6px -2px rgba(0,0,0,0.04)` | Now `none` (kept as a token for compatibility) |
| `--shadow-pop` | `0 16px 40px rgba(0,0,0,0.15), 0 0 0 1px rgba(255,255,255,0.05)` | Popovers and tooltips (allowed) |
| `--shadow-lg` / `--shadow-xl` | `0 8px 20px` / `0 16px 40px` at 0.1 alpha | Dropdowns and dialogs (allowed) |

**The Floating-Only Shadow Rule.** A shadow means the element floats above the page. Anything that sits in the page flow gets a tone or a hairline, never a shadow.

## Shapes

- **Radii are gently curved and small:** 4, 6, 8 and 10px, plus full for pills.
  - Panels use 10px; notices use 8px; buttons, inputs and the segmented track use 6px.
  - Badges and chips are full pills.
- **Borders:** 1px hairlines everywhere. Hover strengthens the border to `--border-strong` rather than adding glow or lift.
- **Focus:** a 2px solid `--focus` outline with a 2px offset, always visible on keyboard focus.

**The Small Radius Rule.** No radius above 10px on a rectangular container. Soft-blob cards are off-brand.

## Components

**Panel.** The deck's standard section frame: quiet and structural.
- Surface background, a 1px hairline and a 10px radius.
- The head (title, description and actions) pads 20/24/16px. An optional surface-2 toolbar holds controls. The body sits below a subtle hairline.

**Button.** A firm, compact control.
- 38px tall on a surface-2 fill with a hairline border, 13px semibold text, 6px radius.
- **Hover:** surface-3 fill with a strong border. **Active:** scales to 0.97. Hover styles apply only under `(hover: hover) and (pointer: fine)`. **Disabled:** 50% opacity with a not-allowed cursor. **Focus:** the focus outline.
- **Primary** uses the neutral ink accent fill.

**Icon Button.** A 36px square with the same hover, focus and active treatment; on press it scales to 0.97.

**Segmented Control.** Used for variable and range switches (Temperature, Dew point, Wind).
- The track is surface-3 with 3px padding. Options are 28px tall with 11px uppercase-free semibold labels.
- The checked option gets the active surface and `--shadow-xs`.
- It's built on native radio inputs, so keyboard behavior comes for free.

**Badge and Status Badge.**
- Full pills with 11px semibold text and an optional 6px dot in the current color.
- Variants: ok, warn, danger, accent and plain.
- Used for freshness ("Station API live"), sample notes ("Early sample (n=3) · directional") and data quality.

**Notice.** An inline explanation block (surface-2, hairline, 8px radius, 13px text) with info and warn variants. Used for "What this shows" methodology notes.

**Data Table.**
- Headers: 11px semibold on surface-2.
- Rows: hairline separators, with a surface-2 tint on hover.
- `.num` cells are right-aligned and tabular.
- Tables sit in a horizontally scrollable, focusable wrapper.

**Chips.**
- **meta-chip:** small fact chips; the accent variant tints blue.
- **wx-chip:** a weather-condition chip using per-condition `--wx-bg`/`--wx-fg` and the custom SVG weather icons.

**Signature: Telemetry Strip.** A row of source and freshness segments, each with an icon, kicker, primary value, secondary line, timestamp and status dot. It's the deck's live readout of what each source reported and when.

**Signature: Agreement Card.** A forecast-versus-observation agreement metric with a percentage, track bar and "typical" marker. It has an explicit empty-note state for when there isn't enough data.

**Chart Tooltip.** A floating panel with `--shadow-pop`, a title, and rows with series swatches. Forecast metadata (model, as-of time and lead time) appears in a meta line.

**Skeleton.** A pulsing tone block in `--skeleton` with an 8px radius, used for loading states.

## Chart grammar and motion

Added 2026-12-19. Two instruments, one grammar, applied to every chart:

- **Airport (measured):** discrete reports. Dots joined by a solid `--obs-color` line only while consecutive; a gap of more than 90 min is a visible break, never interpolated. The newest report is a larger dot.
- **Model (computed):** one continuous dashed `--fc-color` line. No area fill; temperature is not a quantity that accumulates. Hourly totals such as rainfall are bars.
- **Time is real:** a numeric time axis with ticks on whole Nepal-time hours (`chartTime.ts`) and the date at local midnight. Hours after "now" sit on a faint `--chart-future` field labelled "Model only".
- **Values are even:** y-axis ticks come from `chartScale.ts`, so gridlines land on round numbers.
- **Differences are neutral:** model-minus-airport bars use one neutral colour. Their position above or below zero carries the sign, and orange and blue stay reserved for the two sources.
- **Sample size is visible:** in the Scoreboard dot plot, rows below the ranking threshold are hollow and labelled `n=… · too few to rank`. No "best" badge is shown without enough pairs.

Motion (owned by `ChartFrame`):

| Event | Motion | Why |
|---|---|---|
| A chart's first appearance on a page visit | All series sweep in left to right as one edge (`clip-path: inset() view-box`), 700 ms, `--ease-sweep` | Shows the direction time runs. Plays once per chart per visit. |
| Measurement, window or series toggle | The frame dips to 25 % opacity and returns in 180 ms; data and axes change together | A replacement, never a morph. No in-between line is ever drawn against the wrong axis. |
| New airport report arrives | One fading ring on the newest dot (1.2 s, after the sweep) | Marks something new without moving any value. |
| Tooltip | Follows the pointer with no glide | The reading under the pointer is the one shown. |
| Reduced motion | No sweep, dip or ring; the result appears directly | Respects `prefers-reduced-motion`. |

| Page switch | Old view steps 10 px against the direction of travel and fades (150 ms); new view arrives from the other side (260 ms, `--ease-out`); the active-page mark slides between nav links (280 ms, `--ease-in-out`). Native View Transitions; skipped when unsupported or motion is reduced | Shows which way you moved in the nav order without delaying the page. |
| Theme switch | The new theme spreads in a circle from the toggle (520 ms, `--ease-sweep`) | Rare action; ties the change to the control that caused it. |
| Segmented controls | One thumb slides to the selected option (200 ms, `--ease-out`) | The selection moves rather than swaps. |
| Panels entering on scroll | Native scroll timeline: 28 px rise and fade from 35 % over the first 200 px of entry | Depth while scrolling with no JS and no scroll-jacking; content is never fully hidden. |
| Simple hero, first load of a visit | Temperature rises 14 px (560 ms), condition 90 ms later, metrics as one block at 160 ms; location and source only fade | One entrance per container; skipped after a page switch and on return visits. |

### The world (3D on every page)

One persistent WebGL stage sits under the top bar. Page text stands on it as HTML and the page's panels scroll up over it. Each page has its own environment, built from the values that page already shows:

- **Simple, the valley:** real terrain (NASA SRTM, out to the Himalaya), Tribhuvan International as mapped by OpenStreetMap with the town round it, cloud decks at their reported bases, wind, visibility ring. The whole page is one scroll through it (see below).
- **Detailed, the column:** a cut piece of the real valley on an hour dial, with the cloud at its reported base, the estimated condensation level, a height staff, visibility line, wind vane, and measured and forecast temperature bars.
- **Live, the deck:** two glass profiles on a stone bench; a steel blade fills the gap at every report, and the same blades lie flat from a zero line. A longer blade is a bigger error.
- **Historical, the archive:** one ridge per Nepal day whose crest is the readings, in low sun, with cut earth where no report was stored.
- **Scoreboard, the instrument:** gauge bars on granite, pushed against the measured edge: length is mean error, the steel stop is persistence.
- **Operations, the pipeline:** a plant room on the real route from source to screen; parts move only while their layer reports working.

These five share one set of materials, room light and contact shadows (`env/matter.ts`), so they read as one place.

Rules:

- Orange is measured, blue is modelled, everything else is neutral. Geometry carries data; motion that is not data is named as illustrative in the stage note.
- Every environment keeps moving while visible and someone is there; after a minute without input it comes to rest, and moves on at the first touch. Motion eases when something is hovered, focused or selected. Under reduced motion, or when paused, the scene is still and redraws only on change.
- On the five data pages the stage has two composed views; scrolling sets off for the other and the clock takes it there. Drag turns the view; vertical swipes always scroll. Turn, Reset and Pause are buttons; labels that open details are real buttons.
- Page changes pass through mist (340 ms in, 950 ms settle). Missing data gives an empty scene that says so, never placeholder values. Without WebGL2 the page stands alone.

**The opening.** On first load only: see "The opening" below.

**The scene index.** On the five data pages the heading carries a short list of what stands in the view. Each line has a colour tick and a value, no box, and selects that thing in the scene.

**The Simple journey.** Ten chapters on one pinned stage: Now, Report, Departure, Flight deck, Compare, Last 24 h, Next 24 h, Week, Return, In short. Scroll stays the browser's own. The journey is a film of 128 seconds with stops. One gesture (a notch, a swipe, a key) plays it to the next stop by the clock, and it needs no hand on the way. The opposite gesture turns it round; another in the same direction a little later passes one stop without waiting there; anything more is dropped, so nothing piles up. It is never faster than it was made to be seen, except backwards through stillness. The way home, from the week to the stand, is one movement and starts only from rest. A nudge of a finger does nothing. Only a jump (chapter bar, End, scrollbar, or far back) skips, under mist, never by rushing.

- **The return.** After the week the aircraft turns right over the valley, lines up from the north with the runway it left, comes down with wheels and flaps out, touches main wheels first, rolls out, turns off and stops at a stand. One path, one aircraft, one camera rule from the holding point to the stand. No weather is shortened for it. The page says it is not a published approach.
- **The readings.** From the report to the end of the landing roll a small table without a ground gives VNKT, Open-Meteo and the difference for temperature, wind, visibility and cloud, with both times. It says that these are conditions on the ground at the airport, names a model hour that differs, and says when the report is old. It leaves where the chapter itself compares, and when the aircraft turns for the terminal.
- **What the report says, drawn in the land.** Cloud: a ring at the reported base, its filled eighths the reported share of sky, the lighter ones the rest of the range. Visibility: a line on the ground at the reported distance, with haze beyond it only. Wind: a windsock by the runway and a few fine streaks, both along the reported direction. One is lit at a time, with the line of text that names it. Nothing is drawn for a value that was not reported.

- **The departure.** A twin turboprop modelled on the ATR 72-500, painted in Buddha Air's colours as photographs of its ATRs show them (white nose and roof, navy belly, tail cone, fin and engines, a gold line and a gold crescent under a navy wave behind the flight deck, the white title aft of the wing on both sides, the airline's two doves on the fin and engines; no registration, as it is no particular aircraft), leaves runway 20, passes the terminal, lifts off and climbs into a right turn. The view is already looking back past it at the airport, goes in through the captain's window, and ends in the right-hand seat with the same airport behind the right wing and below. No cut, no turn of the head on the way. The page says it is an illustration, not a live flight or a published route.
- **The flight deck** is a dark room in both themes; the light theme has a paler cabin. Looking back goes with what has happened (Compare, Last 24 h), read at the side window with the airport above it; the hours ahead are read on the hood, against the Himalaya.
- **The data is glass.** Profiles of smoked glass, lit from the cut edge as an aircraft's light plates are, rise from a slot in a housing built into the cockpit: one on the side console, one on the hood. The edge is the value; scale lines are engraved in the glass, a ruler stands at its left, and the strip on the slot carries hours, night and gaps. Orange is measured, blue is modelled. No board, grid, beam or glow behind them, and the land and the aircraft's own screens stay in view. The glass goes down into one recorder before it rises from the other, so a chart never flies across the view.
- Every scale includes zero and prints its ticks. The shaded space between the two lines is the difference, which also has its own view and its own scale, zero in the middle.
- The first movement goes from the wide valley down to the airport: over the threshold of runway 02, low along the centreline past its markings, then a turn over the taxiway and apron to rest where the sign, the terminal and the runway are all in view. The temperature is one element throughout: it holds, then shrinks in place, and the airport's name and report settle under it. A light runs once down the runway on arrival.
- Runways, aprons and building outlines are mapped. The terminal, its sign and the tower follow photographs, with the sign about three times its real width so it can be read. Car parks, road widths and dirt roads are mapped too. Building heights, colours, parked aircraft and cars are illustrative, aircraft carry no airline's marks, and the page says so there.
- Last 24 h, Next 24 h and Week share one time axis that runs left to right: the day behind, then the day ahead, then the same axis drawn closer until the week fits. Night hours are shaded, each report is a dot, a missing stretch is a hatched gap and is never joined, and forecast hours are finely hatched. A day in the week is a block from its low to its high with the hourly forecast through it.
- In the next 24 hours the light and the sun follow the real sun at the hour shown.
- The scene carries no playback controls. A dragged view drifts back by itself; a "Still background" button exists for the keyboard only.
- Chapter text stands **straight on the scene**: no panel, tint, gradient, blur, border or shadow box, on any page. What makes it readable is where it stands and its ink. It starts at the top of the view, over sky and far hills (in the side window, over the pale city), clear of the terminal, the aircraft and the instruments. Ink is pale in the dark theme. In the light theme each piece of text takes dark or pale ink from the picture actually drawn behind it, judged by APCA a few times a second: pale over the cabin, the hood, the city and dim hills, dark over bright sky, haze and snow; where it is a close call it follows its chapter or table. While the sun is below about 7° snow and cloud are held short of white, as in the dark theme. Secondary text steps down in size, not in contrast; in the light theme small text is one step heavier. Each theme's day is lit for its ink: in the light theme shade and deep sky stop short of black so dark text holds. Letters carry an edge one stroke wide, never a glow. Filters and status are plain type; the chosen one has a line under it. In the dark theme snow and cloud stop short of white so pale text holds.
- **Labels are placards:** solid, dark, 3px corners, no border, on a short stem, the same on every page and in both themes. Scale marks are smaller and have no stem.
- When it is night in the scene, the page over it, the navigation and the instruments take the dark colours (`.night`) in either theme.
- **The navigation is a horizon:** names over one thin line, with the half-risen sun of the brand mark over the page that is open; it moves along the line on a change of page. Groups are set apart by room alone. No ruler, pill or glass. Clear over the opening view, plain page colour elsewhere. It leaves when the journey goes on and returns when it goes back, at the start, under the pointer at the top edge, and for keyboard focus. It follows which way the film runs, not the scroll position, so it cannot flicker.
- **The opening** is the valley before sunrise: the real northern skyline, a scale with a needle, one line of words. The needle and the sun move only when something has really arrived (the report, the scene, the first drawn view). No percentage, no fixed length. The sun then becomes the core of the Forelume mark, the rest is drawn round it, and the mark goes to its place in the bar while the view opens. Under reduced motion it simply fades.
- Film grading applies to land, sky and cloud only. Data colours are never graded.
- Text leaves early in a crossing and returns just before its stage, so the scene has the crossing to itself. Every value in 3D is also in HTML beside it.
- Reduced motion replaces travel with stops and holds the camera still. Without WebGL2 the chapters become an ordinary two-column page.

Rejected deliberately: point-to-point morphing between datasets; bars growing from zero; a tooltip that trails the pointer; a staggered entrance on frequent filter changes.

## Do's and Don'ts

### Do:
- **Do** use Observation Orange (#C2410C / #FDBA74) only for measured conditions, and Forecast Blue (#1D4ED8 / #3B82F6) only for predictions.
- **Do** label every value with its source and time, and use tabular numerals for measurements and timestamps.
- **Do** separate sections with tonal steps (#f7f5f0, #ffffff, #efece6, #e5e1d8) and 1px hairlines (#e2ddd3).
- **Do** keep radii at 10px or below on containers, with pills only for badges and chips.
- **Do** use the single ease curve, `cubic-bezier(0.22, 1, 0.36, 1)`, at 100, 160 or 240ms, and honor `prefers-reduced-motion`.
- **Do** pair every status color with a dot, an icon or a word.
- **Do** use the custom SVG icon set for weather conditions and navigation.

### Don't:
- **Don't** use orange or blue as decoration, for focus rings or for unrelated accents.
- **Don't** put shadows on in-flow panels; shadows are for popovers, tooltips, dropdowns and dialogs only.
- **Don't** nest cards inside cards, or add gradients, glassmorphism, glow borders or decorative illustration.
- **Don't** literally draw a control tower, a cockpit or an instrument panel.
- **Don't** use emoji as weather icons.
- **Don't** ship a token in only one theme. Every color token must exist in both light and dark.
- **Don't** set a Newsreader weight that isn't loaded (only 400 and 500 are).
