// Keep default React import for Vite's classic JSX transform (no @vitejs/plugin-react).
import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';

const number = new Intl.NumberFormat('en-US');
const percent = new Intl.NumberFormat('en-US', {
  style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2,
});
const monthDay = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', timeZone: 'UTC',
});
const fullDate = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
});

function dateRange({ start, end }) {
  return monthDay.formatRange(new Date(start), new Date(end));
}

function errorRate(value) {
  return value === null ? '—' : percent.format(value);
}

function formatLatency(value) {
  return value == null ? '—' : number.format(value) + ' ms';
}

function percentagePoints(change) {
  if (change === null) return '—';
  if (change === 0) return '0.00 pp';
  const sign = change > 0 ? '+' : '−';
  const points = Math.abs(change * 100);
  return points < 0.01 ? sign + points.toFixed(3) + ' pp' : sign + points.toFixed(2) + ' pp';
}

function direction(change) {
  if (change > 0) return 'positive';
  if (change < 0) return 'negative';
  return '';
}

function partial(period) {
  return period.observed !== period.expected;
}

function unavailableComparison(service) {
  return partial(service.current) || partial(service.previous) ? 'Incomplete' : 'No comparison';
}

function Metric({ label, value, note, tone = '' }) {
  return (
    <div className="metric panel">
      <h2>{label}</h2>
      <p className={'metric-value ' + tone}>{value}</p>
      <p className="metric-note">{note}</p>
    </div>
  );
}

function RateCell({ period }) {
  return (
    <td>
      {errorRate(period.errorRate)}
      {partial(period) && <small className="region">{period.observed}/{period.expected} records</small>}
    </td>
  );
}

function ServiceTable({ services, topService, selected, query }) {
  return (
    <section className="panel services" aria-labelledby="service-heading">
      <header className="section-header">
        <h2 id="service-heading">Service comparison</h2>
        <p>{selected ? selected : 'Ranked by change in error rate'}</p>
      </header>
      <div className="table-scroll" tabIndex={0} role="region" aria-label="Service comparison table">
        <table>
          <thead>
            <tr>
              <th scope="col">Service</th>
              <th scope="col">Requests</th>
              <th scope="col">Current</th>
              <th scope="col">Prior</th>
              <th scope="col">Avg p95</th>
              <th scope="col">Change</th>
            </tr>
          </thead>
          <tbody>
            {services.length ? services.map(service => (
              <tr key={service.service} className={service.service === topService ? 'highlight' : ''}>
                <th scope="row">{service.service}<small className="region">{service.regions.join(', ')}</small></th>
                <td>{service.current.observed ? number.format(service.current.requests) : '—'}</td>
                <RateCell period={service.current} />
                <RateCell period={service.previous} />
                <td>{formatLatency(service.current.p95Ms)}</td>
                <td>
                  <span className={'change-badge ' + (service.change === null ? 'incomplete' : direction(service.change))}>
                    {service.change === null ? unavailableComparison(service) : percentagePoints(service.change)}
                  </span>
                </td>
              </tr>
            )) : (
              <tr>
                <td className="empty-cell" colSpan={6}>No services match “{query.trim()}”.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <footer className="table-note">Requests and Avg p95 reflect the current window. Change uses unrounded error rates.</footer>
    </section>
  );
}

function Trend({ daily, scope, window }) {
  const half = Math.max(0.0002, ...daily.map(day => day.errorRate ?? 0)) / 2;
  const magnitude = 10 ** Math.floor(Math.log10(half));
  const tick = ([1, 2, 5].find(step => step * magnitude >= half) ?? 10) * magnitude;
  const ceiling = 2 * tick;
  return (
    <section className="panel trend" aria-labelledby="trend-heading">
      <header className="section-header">
        <h2 id="trend-heading">Daily error rate</h2>
        <p>{scope} · {window}</p>
      </header>
      <div className="chart">
        <div className="plot" style={{ '--days': Math.max(1, daily.length) }}>
          <div className="plot-scale" aria-hidden="true">
            {[ceiling, tick, 0].map(value => <span key={value}>{errorRate(value)}</span>)}
          </div>
          <div className="plot-days">
            {daily.map(day => {
              const missing = day.errorRate == null;
              const partialDay = !missing && day.observed < day.expected;
              const label = missing
                ? 'Unavailable'
                : errorRate(day.errorRate) + (partialDay ? ` (${day.observed}/${day.expected} records)` : '');
              const barClasses = ['plot-day', missing ? 'unavailable' : '', partialDay ? 'partial' : '']
                .filter(Boolean)
                .join(' ');
              return (
                <div key={day.date} className={barClasses} role="img" tabIndex={0}
                  aria-label={monthDay.format(new Date(day.date)) + ', ' + label}>
                  <div className="bar-track">
                    <span className="bar" style={{ '--height': ((day.errorRate ?? 0) / ceiling) * 100 + '%' }} />
                  </div>
                  <span className="day-label">{day.date.slice(-2)}</span>
                  <span className="point-label">{label}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}

function DataQuality({ issues, visibleNames }) {
  const labels = {
    duplicates: () => 'Duplicate counted once',
    conflicts: () => 'Conflicting records excluded',
    missing: () => 'Missing record',
    invalidTraffic: () => 'Invalid traffic counts excluded',
    fieldAnomalies: issue =>
      issue.field === 'p95_ms' ? 'Missing p95 latency (row kept)' : 'Negative cost value (row kept)',
  };
  const notes = Object.entries(issues).flatMap(([type, items]) =>
    items
      .filter(issue => visibleNames.has(issue.service))
      .map((issue, index) => ({
        key: type + '-' + index,
        text: `${(labels[type] ?? (() => type))(issue)} · ${issue.service} (${issue.region}) · ${monthDay.format(new Date(issue.date))}`,
      }))
  );
  return (
    <details className="panel quality">
      <summary>Data quality <span>{notes.length} {notes.length === 1 ? 'issue' : 'issues'}</span></summary>
      <ul>
        {notes.length ? notes.map(note => <li key={note.key}>{note.text}</li>) : <li>No traffic data issues found.</li>}
      </ul>
    </details>
  );
}

function Dashboard({ data, customRange, onRangeChange, onResetRange, rangeError, updating }) {
  const [service, setService] = useState('');
  const [query, setQuery] = useState('');
  const select = useRef(null);

  const normalizedQuery = query.trim().toLowerCase();
  const matched = normalizedQuery
    ? data.services.filter(item =>
        item.service.includes(normalizedQuery) ||
        item.regions.some(region => region.includes(normalizedQuery))
      )
    : data.services;

  const selected = service ? data.services.find(item => item.service === service) : undefined;
  const visible = selected ? [selected] : matched;
  const focusedService = selected ?? (normalizedQuery && matched.length === 1 ? matched[0] : undefined);
  const scope = focusedService ?? data.overview;
  const top = visible.find(item => item.change > 0);
  const comparison = focusedService ?? top;

  const currentWindow = dateRange(data.windows.current);
  const priorWindow = dateRange(data.windows.previous);
  const latest = scope.current;
  const names = data.services.map(item => item.service).sort();
  const visibleNames = new Set(visible.map(item => item.service));

  const startValue = customRange?.start ?? data.windows.current.start;
  const endValue = customRange?.end ?? data.windows.current.end;
  const hasFilters = Boolean(service || query || customRange);

  const change = comparison?.change ?? null;
  const changeNote = focusedService
    ? (change === null ? unavailableComparison(focusedService) : 'Compared with ' + priorWindow)
    : (top?.service ?? 'No increase among comparable services');

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Service overview</h1>
          <p className="subtitle" aria-busy={updating}>
            {currentWindow} vs. {priorWindow}{updating ? ' · Updating…' : ''}
          </p>
        </div>
        <div className="controls">
          <div className="filter">
            <label htmlFor="search">Search</label>
            <input
              id="search"
              type="search"
              value={query}
              placeholder="Service or region…"
              onChange={event => {
                const next = event.target.value;
                setQuery(next);
                if (service) setService('');
              }}
            />
          </div>
          <div className="filter">
            <label htmlFor="service">Service</label>
            <div className="select-wrap">
              <select id="service" ref={select} value={service} onChange={event => setService(event.target.value)}>
                <option value="">All services</option>
                {names.map(name => <option value={name} key={name}>{name}</option>)}
              </select>
            </div>
          </div>
          <div className="filter date-filter">
            <label htmlFor="start">From</label>
            <input
              id="start"
              type="date"
              min={data.source.start}
              max={endValue}
              value={startValue}
              onChange={event => {
                const nextStart = event.target.value;
                if (!nextStart) return;
                onRangeChange({ start: nextStart, end: nextStart > endValue ? nextStart : endValue });
              }}
            />
          </div>
          <div className="filter date-filter">
            <label htmlFor="end">To</label>
            <input
              id="end"
              type="date"
              min={startValue}
              max={data.source.end}
              value={endValue}
              onChange={event => {
                const nextEnd = event.target.value;
                if (!nextEnd) return;
                onRangeChange({ start: nextEnd < startValue ? nextEnd : startValue, end: nextEnd });
              }}
            />
          </div>
          {hasFilters && (
            <button
              type="button"
              className="reset-btn"
              onClick={() => {
                setService('');
                setQuery('');
                onResetRange();
              }}
            >
              Reset
            </button>
          )}
        </div>
      </div>
      {rangeError && <p className="range-error" role="alert">{rangeError}</p>}
      <section className="metrics" aria-label="Period metrics">
        <Metric label="Requests served" value={latest.observed ? number.format(latest.requests) : '—'}
          note={partial(latest) ? latest.observed + '/' + latest.expected + ' records available' : currentWindow} />
        <Metric label="Error rate" value={errorRate(latest.errorRate)}
          note={latest.observed ? number.format(latest.errors) + ' failed requests' : 'No records available'} />
        <Metric label={focusedService ? 'Period error-rate change' : 'Largest error-rate increase'}
          value={percentagePoints(change)} note={changeNote} tone={direction(change)} />
      </section>
      <div className="dashboard-grid">
        <ServiceTable services={visible} topService={top?.service} selected={focusedService?.service ?? ''} query={query} />
        <aside className="side">
          {top && (
            <section className="panel insight" aria-labelledby="insight-label">
              <h2 id="insight-label">Worth a look</h2>
              <p className="insight-title">Investigate {top.service}</p>
              <p className="insight-text">
                Error rate rose from {errorRate(top.previous.errorRate)} to {errorRate(top.current.errorRate)}.
                {' '}In this window, {number.format(top.current.errors)} of {number.format(top.current.requests)} requests failed.
                {top.previous.p95Ms != null && top.current.p95Ms != null && (
                  <> Average daily p95 moved from {formatLatency(top.previous.p95Ms)} to {formatLatency(top.current.p95Ms)}.</>
                )}
              </p>
              <div className="impact">
                <p className="impact-value">About {number.format(top.excessErrors)} extra errors</p>
                <p>Compared with the errors expected at the prior period’s rate and current traffic.</p>
              </div>
              {!focusedService && <button type="button" onClick={() => {
                setService(top.service);
                select.current.focus();
              }}>View service</button>}
            </section>
          )}
          <Trend daily={scope.daily} scope={focusedService?.service || 'All services'} window={currentWindow} />
          <DataQuality issues={data.issues} visibleNames={visibleNames} />
        </aside>
      </div>
    </>
  );
}

function App() {
  const [data, setData] = useState(null);
  const [customRange, setCustomRange] = useState(null);
  const [updating, setUpdating] = useState(false);
  const [failed, setFailed] = useState(false);
  const [rangeError, setRangeError] = useState('');
  const hasLoaded = useRef(false);

  useEffect(() => {
    // Abort stale in-flight fetches when the user adjusts the date range quickly.
    const controller = new AbortController();
    const endpoint = customRange
      ? `/api/usage?start=${encodeURIComponent(customRange.start)}&end=${encodeURIComponent(customRange.end)}`
      : '/api/usage';

    async function load() {
      setUpdating(true);
      setRangeError('');
      try {
        const response = await fetch(endpoint, { signal: controller.signal });
        if (!response.ok) {
          const payload = await response.json().catch(() => ({}));
          throw new Error(payload.error || 'Usage API returned ' + response.status);
        }
        hasLoaded.current = true;
        setData(await response.json());
        setFailed(false);
      } catch (error) {
        if (error.name !== 'AbortError') {
          if (hasLoaded.current) setRangeError(error.message);
          else setFailed(true);
        }
      } finally {
        if (!controller.signal.aborted) setUpdating(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [customRange]);

  return (
    <>
      <header className="topbar">
        <div className="frame topbar-inner">
          <div className="brand"><span className="brand-mark" aria-hidden="true"><i /><i /><i /></span> Operations Brief</div>
          {data && <div className="source-range">Dataset through {fullDate.format(new Date(data.source.end))}</div>}
        </div>
      </header>
      <main className="frame">
        {data ? (
          <Dashboard
            data={data}
            customRange={customRange}
            onRangeChange={setCustomRange}
            onResetRange={() => setCustomRange(null)}
            rangeError={rangeError}
            updating={updating}
          />
        ) : (
          <>
            <h1>Service overview</h1>
            <p className="subtitle" role="status">
              {failed ? 'Could not load usage data. Refresh the page to try again.' : 'Loading usage data…'}
            </p>
          </>
        )}
      </main>
    </>
  );
}

createRoot(document.getElementById('root')).render(<App />);
