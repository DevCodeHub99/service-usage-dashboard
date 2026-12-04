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

function ServiceTable({ services, topService, selected }) {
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
              <th scope="col">This week</th>
              <th scope="col">Prior week</th>
              <th scope="col">Change</th>
            </tr>
          </thead>
          <tbody>
            {services.map(service => (
              <tr key={service.service} className={service.service === topService ? 'highlight' : ''}>
                <th scope="row">{service.service}<small className="region">{service.regions.join(', ')}</small></th>
                <td>{service.current.observed ? number.format(service.current.requests) : '—'}</td>
                <RateCell period={service.current} />
                <RateCell period={service.previous} />
                <td>
                  <span className={'change-badge ' + (service.change === null ? 'incomplete' : direction(service.change))}>
                    {service.change === null ? unavailableComparison(service) : percentagePoints(service.change)}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <footer className="table-note">Requests reflect the latest week. Change is calculated from unrounded rates.</footer>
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
        <div className="plot">
          <div className="plot-scale" aria-hidden="true">
            {[ceiling, tick, 0].map(value => <span key={value}>{errorRate(value)}</span>)}
          </div>
          <div className="plot-days">
            {daily.map(day => {
              const label = day.errorRate === null ? 'Unavailable' : errorRate(day.errorRate);
              return (
                <div key={day.date} className="plot-day" role="img" tabIndex={0}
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

function DataQuality({ issues, selected }) {
  const descriptions = {
    duplicates: 'Duplicate counted once',
    conflicts: 'Conflicting records excluded',
    missing: 'Missing record',
    invalidTraffic: 'Invalid traffic counts excluded',
  };
  const notes = Object.entries(issues).flatMap(([type, items]) =>
    items.filter(issue => !selected || issue.service === selected).map((issue, index) => ({
      key: type + '-' + index,
      text: descriptions[type] + ' · ' + issue.service + ' · ' + monthDay.format(new Date(issue.date)),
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

function Dashboard({ data }) {
  const [service, setService] = useState('');
  const select = useRef(null);
  const selected = data.services.find(item => item.service === service);
  const visible = selected ? [selected] : data.services;
  const scope = selected ?? data.overview;
  const top = visible.find(item => item.change > 0);
  const comparison = selected ?? top;
  const currentWindow = dateRange(data.windows.current);
  const priorWindow = dateRange(data.windows.previous);
  const latest = scope.current;
  const names = data.services.map(item => item.service).sort();
  const change = comparison?.change ?? null;
  const changeNote = selected
    ? (change === null ? unavailableComparison(selected) : 'Compared with ' + priorWindow)
    : (top?.service ?? 'No increase among comparable services');

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Service overview</h1>
          <p className="subtitle">{currentWindow} vs. {priorWindow}</p>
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
      </div>
      <section className="metrics" aria-label="Weekly metrics">
        <Metric label="Requests served" value={latest.observed ? number.format(latest.requests) : '—'}
          note={partial(latest) ? latest.observed + '/' + latest.expected + ' records available' : currentWindow} />
        <Metric label="Error rate" value={errorRate(latest.errorRate)}
          note={latest.observed ? number.format(latest.errors) + ' failed requests' : 'No records available'} />
        <Metric label={selected ? 'Weekly error-rate change' : 'Largest error-rate increase'}
          value={percentagePoints(change)} note={changeNote} tone={direction(change)} />
      </section>
      <div className="dashboard-grid">
        <ServiceTable services={visible} topService={top?.service} selected={service} />
        <aside className="side">
          {top && (
            <section className="panel insight" aria-labelledby="insight-label">
              <h2 id="insight-label">Worth a look</h2>
              <p className="insight-title">Investigate {top.service}</p>
              <p className="insight-text">
                Error rate rose from {errorRate(top.previous.errorRate)} to {errorRate(top.current.errorRate)}.
                {' '}This week, {number.format(top.current.errors)} of {number.format(top.current.requests)} requests failed.
              </p>
              <div className="impact">
                <p className="impact-value">About {number.format(top.excessErrors)} extra errors</p>
                <p>Compared with the errors expected at last week’s rate and this week’s traffic.</p>
              </div>
              {!selected && <button type="button" onClick={() => {
                setService(top.service);
                select.current.focus();
              }}>View service</button>}
            </section>
          )}
          <Trend daily={scope.daily} scope={service || 'All services'} window={currentWindow} />
          <DataQuality issues={data.issues} selected={service} />
        </aside>
      </div>
    </>
  );
}

function App() {
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch('/api/usage', { signal: controller.signal });
        if (!response.ok) throw new Error('Usage API returned ' + response.status);
        setData(await response.json());
      } catch (error) {
        if (error.name !== 'AbortError') setFailed(true);
      }
    }
    void load();
    return () => controller.abort();
  }, []);

  return (
    <>
      <header className="topbar">
        <div className="frame topbar-inner">
          <div className="brand"><span className="brand-mark" aria-hidden="true"><i /><i /><i /></span> Morning Ops Brief</div>
          {data && <div className="source-range">Dataset through {fullDate.format(new Date(data.source.end))}</div>}
        </div>
      </header>
      <main className="frame">
        {data ? <Dashboard data={data} /> : (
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
