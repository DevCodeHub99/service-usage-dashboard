# Operations Brief

**Live app:** [service-usage-dashboard99.vercel.app](https://service-usage-dashboard99.vercel.app)

Operations Brief is a triage dashboard built for an operations lead with 30 days of service telemetry and 10 minutes to decide what needs attention first.

## Morning takeaway from the dataset

- **Top regression (`search`, `ap-southeast-1`)**: Error rate jumped from **0.84% to 2.70%** (+1.85 percentage points), producing an estimated **29,009 extra errors** at current traffic (`42,156 / 1,564,182` requests failed).
- **Corroborating latency spike**: Request-weighted average daily `p95_ms` for `search` more than tripled from **336 ms to 1,105 ms** (peaking at **1,389 ms** on Oct 30).
- **Data integrity protection**: Incomplete services (`payments-api` and `web-gateway`, each 6/7 days in the prior week) are surfaced transparently and excluded from the regression ranking so missing/conflicting telemetry never creates false alarms.

## Run locally

Prerequisites: **Node.js 22.12+** and **npm**.

```sh
npm ci
npm start
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000).

- `npm start` builds the Vite bundle into `dist/` and starts the Express server in one command.
- `npm run build` compiles only the client assets; `npm run serve` serves an existing `dist/` build without rebuilding.
- Environment variables: `HOST` (default `127.0.0.1`) and `PORT` (default `3000`, integer `0–65535`). Health probe: `GET /healthz`.

## Features (Core + Stretches)

- **Decision KPIs**: Requests served, error rate, and largest error-rate increase (scoped automatically when filtering).
- **Proactive "Worth a look" callout**: Automatically highlights the worst-regressing service with error rate delta, latency shift, and estimated extra errors.
- **Search, service filter & date-range comparison**:
  - Search by service name or region (`Search` box).
  - Focus a single service (`Service` dropdown or **View service** button).
  - Compare any `From` / `To` window against the immediately preceding window of equal length (`GET /api/usage?start=YYYY-MM-DD&end=YYYY-MM-DD`).
- **Daily trend & Data Quality drawer**: Visualizes unavailable or partial-coverage days cleanly and lists every detected data anomaly with service, region, and date.

## How rough edges in `service-usage.json` are handled

| Anomaly found in source data | Where it appears | How the app handles it |
| :--- | :--- | :--- |
| Exact duplicate row | `payments-api` (`ap-south-1`), Oct 12 | Counted once in traffic totals and logged under **Data quality**. |
| Case mismatch & conflicting metrics | `payments-api` vs. `Payments-API`, Oct 19 | Service and region names are trimmed and lowercased; conflicting variants (`588,035` reqs / `46 ms` vs. `95,398` reqs / `183 ms`) are excluded from totals and flagged as a conflict. |
| Missing daily record | `web-gateway` (`ap-south-1`), Oct 19 | Flagged as missing (`6/7` coverage); held out of regression ranking (`change: null`) with `Incomplete` badge. *(Note: the conflicting Oct 19 `Payments-API` row matches `web-gateway`'s normal traffic/latency/cost profile.)* |
| Missing `p95_ms` (`null`) | `media-resize` (Oct 5), `auth-api` (Oct 15) | Valid `requests` and `errors` are kept; `p95` rollups skip `null` days and log the field anomaly. |
| Negative `cost_usd` (`-130.28`) | `search` (Oct 9) | Traffic counts stay intact; negative cost is flagged in **Data quality**. |

## Architecture

| File | Responsibility |
| :--- | :--- |
| [`usage.mjs`](usage.mjs) | Normalizes rows, detects duplicates/conflicts/gaps/anomalies, and computes period comparisons (`buildDashboard`). |
| [`api/usage.js`](api/usage.js) | Serves cached default metrics (`GET`/`HEAD /api/usage`) and validated custom `?start=&end=` windows (`400` on invalid input, `405` on unsupported methods). |
| [`server.mjs`](server.mjs) | Validates `PORT`/`dist/`, serves the Vite build, `/api/usage`, and `/healthz` via Express 5 with graceful shutdown. |
| [`client/main.jsx`](client/main.jsx) | React dashboard with search, service filter, date-range picker, KPI cards, comparison table, daily chart, and Data Quality drawer. |
| [`client/styles.css`](client/styles.css) | Responsive accessible styles (WCAG AA contrast, `44px` coarse-pointer touch targets, and distinct missing/partial chart states). |

On Vercel ([`vercel.json`](vercel.json)), `npm run build` outputs static assets to `dist/` and [`api/usage.js`](api/usage.js) runs as a Node serverless function (ensure Vercel's Node.js runtime is `22.x` or newer to match `engines.node` for ESM JSON import attributes).

## Tests

```sh
npm test
```

Runs `node --test` against [`usage.test.mjs`](usage.test.mjs), verifying duplicate deduplication, incomplete-week exclusion from rankings, region normalization, `< 7`-day `errorRate: null` fallbacks, `p95Ms` & `fieldAnomalies` handling, custom date-range windows, and API HTTP status codes (`200`, `400`, `405`).

## What I'd do differently / with more time

1. **Multi-week baseline & seasonality**: Comparing against a single 7-day prior window can be skewed by a single noisy week—especially since `search` actually began degrading mid-prior-week on Oct 21 (`p95` climbed from `225 ms` on Oct 20 to `598 ms` by Oct 23). A 3–4 week day-of-week-aware baseline would sharpen anomaly detection.
2. **True latency percentiles from raw histograms**: Averaging daily `p95_ms` values weighted by request volume is only a directional summary; exact multi-day p95/p99 requires aggregating raw latency buckets or DDSketch/HDR histograms.
3. **Deployment & incident markers**: Overlaying release timestamps on the daily error/latency chart would help an ops lead immediately link regressions like Oct 21's `search` inflection to a specific deploy or config change.
