# Morning Ops Brief

Morning Ops Brief is a React dashboard for an operations lead deciding which service to investigate first. It compares the latest seven days in the supplied dataset with the preceding seven days across eight services.

In the sample data, Search's error rate rose from **0.84% to 2.70%**. At its latest traffic volume, that corresponds to an estimated **29,009 additional errors** compared with the prior week's rate.

## Run locally

Prerequisites are Node.js 22.12 or newer and npm. From the repository root, install the locked dependencies and start the app.

```sh
npm ci
npm start
```

Open [the local dashboard](http://127.0.0.1:3000). On subsequent runs, `npm start` builds and serves the app. The default port is 3000 and can be set through the `PORT` environment variable.

## What you can do

- Compare request volume, error rate, and the largest increase in error rate across services.
- Filter by service to focus the metrics, comparison table, and daily trend.
- Review a suggested investigation and see how incomplete records affect the ranking.

## Architecture

| File | Responsibility |
| --- | --- |
| [`client/main.jsx`](client/main.jsx) | Renders the dashboard and applies the service filter. |
| [`usage.mjs`](usage.mjs) | Cleans the source rows, checks coverage, and computes the weekly metrics. |
| [`api/usage.js`](api/usage.js) | Serves the computed dashboard data through `GET /api/usage`. |
| [`server.mjs`](server.mjs) | Serves the Vite build and API together via Express for local use. |

The API returns the date windows, weekly totals and changes, daily error rates for the latest week, and a list of data quality issues. React fetches the response once. On Vercel, the Vite build serves the page and the same API handler runs as a function. The supplied JSON is bundled with the app.

## Data and calculation decisions

- **Error rate** is total errors divided by total requests. This gives each request equal weight. Weekly changes use unrounded rates and display in percentage points.
- **Estimated additional errors** are the observed errors minus the errors expected at the prior week's rate and current traffic. This estimates the size of the change while leaving the cause open for investigation.
- **Duplicates** are detected after trimming and lowercasing service names. The exact `payments-api` duplicate on Oct 12 counts once.
- **Conflicts and gaps** are flagged by date, service, and region. Two normalized `payments-api` rows disagree on Oct 19, and `web-gateway` has no row for that day. The prior-week rates for those services come from six days of usable data. The dashboard shows their coverage and leaves them out of the ranking. The check assumes each observed service and region should have one row per day.
- **Other fields** stay in the source file. Missing latency values and a negative cost entry are outside the request and error calculations.

## Tests

```sh
npm test
```

The tests verify that an exact duplicate leaves totals unchanged, incomplete weeks stay out of the ranking, and the Search finding matches the supplied data.

## With more time

I’d use several weeks of history to establish a baseline for each service. The current comparison uses one prior week, so a traffic mix shift or an unusual baseline week can affect the estimate.
