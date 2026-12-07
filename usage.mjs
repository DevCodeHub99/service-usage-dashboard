const DAY_MS = 86_400_000;
const WEEK = 7;

function parseUtcDate(date) {
  const timestamp = typeof date === 'string' ? Date.parse(date + 'T00:00:00Z') : NaN;
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== date) {
    return NaN;
  }
  return timestamp;
}

function daysEndingAt(lastDate, count) {
  const lastDay = parseUtcDate(lastDate);
  return Array.from({ length: count }, (_, index) =>
    new Date(lastDay - (count - 1 - index) * DAY_MS).toISOString().slice(0, 10)
  );
}

// Weight rates and daily p95s by request volume to prevent low-traffic days from distorting rollups (Simpson's paradox).
// Note: weighted daily p95 is a directional summary; exact weekly percentiles require raw request histograms.
function totals(buckets) {
  let requests = 0;
  let errors = 0;
  let observed = 0;
  let expected = 0;
  let p95WeightedSum = 0;
  let p95Requests = 0;

  for (const bucket of buckets) {
    requests += bucket.requests;
    errors += bucket.errors;
    observed += bucket.observed;
    expected += bucket.expected;
    if (bucket.p95Ms !== null && bucket.p95Ms !== undefined && bucket.requests > 0) {
      p95WeightedSum += bucket.p95Ms * bucket.requests;
      p95Requests += bucket.requests;
    }
  }

  return {
    requests,
    errors,
    errorRate: requests ? errors / requests : null,
    p95Ms: p95Requests ? Math.round(p95WeightedSum / p95Requests) : null,
    observed,
    expected,
  };
}

// Require complete day/region coverage in both comparison windows so missing or conflicting data cannot drive rankings.
function summarize(daily, windowDays) {
  const previous = totals(daily.slice(0, windowDays));
  const current = totals(daily.slice(windowDays));
  const comparable = previous.observed === previous.expected &&
    current.observed === current.expected &&
    previous.errorRate !== null && current.errorRate !== null;
  return {
    previous,
    current,
    change: comparable ? current.errorRate - previous.errorRate : null,
    excessErrors: comparable ? Math.round(current.errors - current.requests * previous.errorRate) : null,
    daily: daily.slice(windowDays),
  };
}

export function buildDashboard(rows, options = {}) {
  if (!Array.isArray(rows) || !rows.length) {
    throw new TypeError('Expected a nonempty array of daily usage records.');
  }
  const records = new Map();
  const regionsByService = new Map();
  const issues = { duplicates: [], conflicts: [], missing: [], invalidTraffic: [], fieldAnomalies: [] };
  const sourceDates = new Set();

  for (const row of rows) {
    if (!row || typeof row !== 'object') {
      throw new TypeError('Each row needs a calendar date, service, and region.');
    }
    const { date, requests, errors, p95_ms, cost_usd } = row;
    const timestamp = parseUtcDate(date);
    if (!Number.isFinite(timestamp) ||
        typeof row.service !== 'string' || !row.service.trim() ||
        typeof row.region !== 'string' || !row.region.trim()) {
      throw new TypeError('Each row needs a calendar date, service, and region.');
    }
    // Normalize service and region casing/whitespace so casing drift (e.g. "Payments-API") is caught as a conflict.
    const service = row.service.trim().toLowerCase();
    const region = row.region.trim().toLowerCase();
    sourceDates.add(date);
    if (!regionsByService.has(service)) regionsByService.set(service, new Set());
    regionsByService.get(service).add(region);

    const key = JSON.stringify([date, service, region]);
    if (!records.has(key)) records.set(key, { date, service, region, variants: new Map() });
    const variants = records.get(key).variants;
    const signature = JSON.stringify([requests, errors, p95_ms, cost_usd]);
    if (variants.has(signature)) issues.duplicates.push({ date, service, region });
    variants.set(signature, {
      requests,
      errors,
      hasP95: Object.hasOwn(row, 'p95_ms'),
      p95_ms,
      hasCost: Object.hasOwn(row, 'cost_usd'),
      cost_usd,
    });
  }

  const dates = [...sourceDates].sort();
  let windowEnd = dates.at(-1);
  let windowDays = WEEK;

  if (options.start !== undefined || options.end !== undefined) {
    const startTs = parseUtcDate(options.start);
    const endTs = parseUtcDate(options.end);
    if (!Number.isFinite(startTs) || !Number.isFinite(endTs)) {
      throw new TypeError('Expected valid start and end calendar dates (YYYY-MM-DD).');
    }
    if (startTs > endTs) {
      throw new RangeError('Start date must not be after end date.');
    }
    windowDays = 1 + Math.round((endTs - startTs) / DAY_MS);
    if (windowDays > 90) {
      throw new RangeError('Comparison window cannot exceed 90 days.');
    }
    windowEnd = options.end;
  }

  const comparisonDays = daysEndingAt(windowEnd, 2 * windowDays);
  const sourceDays = daysEndingAt(dates.at(-1), 1 + Math.round((parseUtcDate(dates.at(-1)) - parseUtcDate(dates[0])) / DAY_MS));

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
          const [entry] = variants.values();
          const { requests, errors, hasP95, p95_ms, hasCost, cost_usd } = entry;
          if (Number.isSafeInteger(requests) && Number.isSafeInteger(errors) &&
              requests >= 0 && errors >= 0 && errors <= requests) {
            const validP95 = typeof p95_ms === 'number' && Number.isFinite(p95_ms) && p95_ms >= 0;
            // Flag null latency or negative cost for auditability while keeping valid request/error counts.
            if (hasP95 && !validP95) {
              issues.fieldAnomalies.push({ ...context, field: 'p95_ms', value: p95_ms });
            }
            if (hasCost && !(typeof cost_usd === 'number' && Number.isFinite(cost_usd) && cost_usd >= 0)) {
              issues.fieldAnomalies.push({ ...context, field: 'cost_usd', value: cost_usd });
            }
            traffic.push({ requests, errors, p95Ms: validP95 ? p95_ms : null, observed: 1, expected: 1 });
          } else {
            issues.invalidTraffic.push(context);
          }
        }
      }
      return { date, ...totals(traffic), expected: regions.size };
    });

    const byDate = new Map(daily.map(day => [day.date, day]));
    const comparison = comparisonDays.map(date =>
      byDate.get(date) ?? { date, requests: 0, errors: 0, errorRate: null, p95Ms: null, observed: 0, expected: regions.size }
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
    ...summarize(comparison, windowDays),
  }));
  summaries.sort((a, b) => (b.change ?? -Infinity) - (a.change ?? -Infinity) ||
    a.service.localeCompare(b.service));

  return {
    source: { start: dates[0], end: dates.at(-1), rowCount: rows.length },
    windows: {
      previous: { start: comparisonDays[0], end: comparisonDays[windowDays - 1] },
      current: { start: comparisonDays[windowDays], end: comparisonDays.at(-1) },
    },
    overview: summarize(overview, windowDays),
    services: summaries,
    issues,
  };
}
