# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Two equally important primary audiences, served by one cohesive interface with progressive disclosure (not two disconnected products):

1. **Everyday weather users**, mainly in Kathmandu and Nepal. They want to grasp current conditions immediately, see the airport observation and upcoming forecasts, and know whether a forecast is trustworthy, all without technical knowledge or dashboard navigation.
2. **Technical reviewers and evaluators**: engineers, instructors, aviation-weather enthusiasts. They inspect raw METARs and forecast data and evaluate accuracy by lead time and over time. They also check data provenance, timestamps, freshness, and pipeline and database health.

Secondary audiences are pilots, dispatchers and weather enthusiasts who read METARs.

## Product Purpose

Forelume ("Forecasts, illuminated by reality") is a forecast-verification study for Kathmandu's Tribhuvan International Airport (VNKT), not a forecasting service. It answers one question: which forecast is most useful at this airport, at this lead time, compared with assuming the weather will not change (persistence)?

Success means two things. Everyday weather information is effortless to understand. Reviewers get the depth, transparency and evidence they need to judge Forelume's reliability.

## Positioning

Forelume scores real model forecasts against the official airport METAR, point in time. Forecasts are stored as issued, with both their as-of time and valid time, so there is no hindsight. Every score is checked against a persistence baseline and shown with its sample size. Raw source responses are kept so any row can be replayed.

## Operating Context

- **Data sources:** NOAA Aviation Weather Center (METAR, every 30 minutes) and Open-Meteo (three models, a snapshot every 3 hours).
- **Infrastructure:** ingestion runs on GitHub Actions, dispatched by cron-job.org. Data lives in Neon PostgreSQL. The dashboard and its read-only API are hosted on Vercel.
- **Time zones:** storage and schedules use UTC; the UI shows Nepal time (NPT, UTC+5:45).
- **Devices:** desktop, tablet and mobile are equally important. Each breakpoint gets its own intentional layout, not a shrunken desktop.

## Capabilities and Constraints

- **Pages:** Simple Weather (public entry point), Detailed Weather, Live Comparison, Historical Analytics, Scoreboard, and Operations. Old single-page hash anchors still deep-link to these pages.
- **Measured variables:** temperature, dew point and wind speed are scored. The UI reports MAE, bias, persistence MAE and sample size.
- **Interface states:** the UI must show loading, empty, stale and API-error states.
- **Terminology:**
  - *observation* (METAR, measured) and *forecast* (model prediction) are different things, and the UI must never blur them.
  - *as-of* time is when a forecast was fetched; *valid* time is the moment it predicts.
  - *lead time*, *persistence baseline*, and *freshness*: data is fresh when the newest observation is at most 120 minutes old.
- **Scope limits:** one airport, a short collection window. The results are a Kathmandu study, not seasonal or regional conclusions.

## Brand Commitments

**Name and tagline:** FORELUME, "Forecasts, illuminated by reality." It already has a brand mark and logo (`src/components/icons/`) and a custom SVG weather-icon set. Weather icons must never be emoji.

**Voice.** One foundation of scientific honesty, adapted by audience.
- **Simple Weather:** approachable, natural everyday language. No jargon or abbreviations. Uncertainty is stated without intimidating.
  - Example: "The airport is currently reporting 18°C. Rain is possible later today."
- **Detailed, Historical Analytics, Scoreboard, Operations:** precise and analytical, using correct meteorological terms. Include timestamps, sources, units, methodological context and sample sizes.
  - Example: "The latest METAR reports 18°C. The forecast indicates possible precipitation during the upcoming period. This is a model prediction, not an observed event."
- Both registers must state the same evidence without contradicting each other.
- The voice should be approachable, intelligent, trustworthy, precise and transparent. Never robotic, academic, promotional or sensationalist.

**Non-negotiable: warmth never compromises accuracy.**
- Never exaggerate forecast accuracy, reliability or performance.
- Never draw seasonal or general conclusions from limited data.
- Always separate measured facts, model predictions and analytical interpretations.

**Binding design constraints from the owner (recorded, not expanded here):**
- The interface should feel intelligent, calm, trustworthy and technically credible without being intimidating.
- Avoid generic SaaS or AI-generated dashboard looks: no heavy gradients, glassmorphism, glowing borders, oversized rounded cards or decorative illustration.
- Every page must make immediately clear:
  - the current conditions;
  - whether a value is an observation or a forecast;
  - when it was recorded or forecast, and how fresh it is;
  - which source produced it;
  - how reliable it is, where evidence exists.
- Charts need labels, units, readable axes, tooltips and legends, and must never be decorative.
- Never rely on color alone to carry meaning.
- Light and dark themes are both supported.
- Motion must be subtle and purposeful, and must respect reduced-motion settings.

## Evidence on Hand

- Live and historical data: METAR observations and forecast snapshots in Neon, served through the read-only API (`api/`).
- Pipeline evidence: ingest-run lineage (`ingest_run`), raw payloads (`raw_payload`), data-quality issues (`dq_issue`), and the health endpoint (`/api/health`).
- Methodology docs: `architecture.md`, `spec.md`, `docs/data-dictionary.md`, `docs/decisions.md`.
- **Not yet available:** no published findings (`docs/findings.md` is empty), no testimonials, no users or press.

Never fabricate accuracy metrics, missing observations, historical values, findings or testimonials.

## Product Principles

1. **Observation is not prediction.** Every value says what it is, where it came from and when.
2. **Progressive disclosure.** The default view is approachable; depth is one deliberate step away and never pushed onto casual visitors.
3. **Evidence before claims.** Show sample sizes, baselines and limitations; say nothing the data cannot support.
4. **One product, two registers.** The same evidence, worded for the public or the reviewer, never contradicting itself.
5. **Freshness is visible.** The data's age and the pipeline's health are always findable, never hidden.

## Accessibility & Inclusion

- **Standard:** WCAG 2.2 AA.
- **Input:** keyboard access with visible focus indicators, and touch targets of an appropriate size.
- **Contrast:** enough in both light and dark themes.
- **Labels and charts:** meaningful labels and tooltips, plus text alternatives for chart content.
- **Errors:** error messages people can understand.
- **States:** disabled, loading and interactive states must be clearly distinct.
- **Motion:** respect reduced-motion settings.
- **Reading level:** understandable to someone with no weather knowledge.
