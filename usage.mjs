const DAY_MS = 86_400_000;
const WEEK = 7;

function daysEndingAt(lastDate, count) {
  const lastDay = Date.parse(lastDate + 'T00:00:00Z');
  return Array.from({ length: count }, (_, index) =>
    new Date(lastDay - (count - 1 - index) * DAY_MS).toISOString().slice(0, 10)
  );
}

function totals(buckets) {
  let requests = 0;
  let errors = 0;
  let observed = 0;
  for (const bucket of buckets) {
    requests += bucket.requests;
    errors += bucket.errors;
    observed += bucket.observed;
  }
  return {
    requests,
    errors,
    errorRate: requests ? errors / requests : null,
    observed,
    expected: buckets.reduce((count, bucket) => count + bucket.expected, 0),
  };
}

function summarize(daily) {
  const previous = totals(daily.slice(0, WEEK));
  const current = totals(daily.slice(WEEK));
  const comparable = previous.observed === previous.expected &&
    current.observed === current.expected &&
    previous.errorRate !== null && current.errorRate !== null;
  return {
    previous,
    current,
    change: comparable ? current.errorRate - previous.errorRate : null,
    excessErrors: comparable ? Math.round(current.errors - current.requests * previous.errorRate) : null,
    daily: daily.slice(WEEK),
  };
}

export function buildDashboard(rows) {
  if (!Array.isArray(rows) || !rows.length) {
    throw new TypeError('Expected a nonempty array of daily usage records.');
  }
  const records = new Map();
  const regionsByService = new Map();
  const issues = { duplicates: [], conflicts: [], missing: [], invalidTraffic: [] };
  const sourceDates = new Set();

  for (const row of rows) {
    const { date, region, requests, errors, p95_ms, cost_usd } = row;
    const timestamp = Date.parse(date + 'T00:00:00Z');
    if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== date ||
        typeof row.service !== 'string' || !row.service.trim() || typeof region !== 'string' || !region.trim()) {
      throw new TypeError('Each row needs a calendar date, service, and region.');
    }
    const service = row.service.trim().toLowerCase();
    sourceDates.add(date);
    if (!regionsByService.has(service)) regionsByService.set(service, new Set());
    regionsByService.get(service).add(region);
    const key = JSON.stringify([date, service, region]);
    if (!records.has(key)) records.set(key, { date, service, region, variants: new Map() });
    const variants = records.get(key).variants;
    const signature = JSON.stringify([requests, errors, p95_ms, cost_usd]);
    if (variants.has(signature)) issues.duplicates.push({ date, service, region });
    variants.set(signature, { requests, errors });
  }

  const dates = [...sourceDates].sort();
  const comparisonDays = daysEndingAt(dates.at(-1), 2 * WEEK);
  const sourceDays = daysEndingAt(dates.at(-1), 1 + (Date.parse(dates.at(-1)) - Date.parse(dates[0])) / DAY_MS);

  const services = [...regionsByService].map(([service, regions]) => {
    const daily = sourceDays.map(date => {
      const traffic = [];
      for (const region of regions) {
        const variants = records.get(JSON.stringify([date, service, region]))?.variants;
        const context = { date, service, region };
        if (!variants) {
          issues.missing.push(context);
        } else if (variants.size > 1) {
          issues.conflicts.push(context);
        } else {
          const [{ requests, errors }] = variants.values();
          if (Number.isSafeInteger(requests) && Number.isSafeInteger(errors) &&
              requests >= 0 && errors >= 0 && errors <= requests) {
            traffic.push({ requests, errors, observed: 1, expected: 1 });
          } else {
            issues.invalidTraffic.push(context);
          }
        }
      }
      return { date, ...totals(traffic), expected: regions.size };
    });
    const byDate = new Map(daily.map(day => [day.date, day]));
    const comparison = comparisonDays.map(date =>
      byDate.get(date) ?? { date, requests: 0, errors: 0, observed: 0, expected: regions.size }
    );
    return { service, regions: [...regions], comparison };
  });

  const overview = comparisonDays.map((date, index) => ({
    date,
    ...totals(services.map(service => service.comparison[index])),
  }));
  const summaries = services.map(({ service, regions, comparison }) => ({
    service,
    regions,
    ...summarize(comparison),
  }));
  summaries.sort((a, b) => (b.change ?? -Infinity) - (a.change ?? -Infinity) ||
    a.service.localeCompare(b.service));

  return {
    source: { start: dates[0], end: dates.at(-1), rowCount: rows.length },
    windows: {
      previous: { start: comparisonDays[0], end: comparisonDays[WEEK - 1] },
      current: { start: comparisonDays[WEEK], end: comparisonDays.at(-1) },
    },
    overview: summarize(overview),
    services: summaries,
    issues,
  };
}
