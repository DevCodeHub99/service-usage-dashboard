import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import usage from './api/usage.js';
import { buildDashboard } from './usage.mjs';

const dataset = JSON.parse(readFileSync(new URL('./service-usage.json', import.meta.url), 'utf8'));

test('an exact duplicate leaves traffic totals unchanged', () => {
  const clean = dataset.filter((row, index) =>
    index === dataset.findIndex(other => JSON.stringify(row) === JSON.stringify(other))
  );
  const original = buildDashboard(dataset);
  const deduped = buildDashboard(clean);
  assert.deepEqual(original.issues.duplicates, [
    { date: '2026-10-12', service: 'payments-api', region: 'ap-south-1' },
  ]);
  assert.deepEqual(original.services, deduped.services);
  assert.deepEqual(original.overview, deduped.overview);
});

test('conflicting and missing rows cannot drive the weekly ranking', () => {
  const brief = buildDashboard(dataset);
  const payments = brief.services.find(row => row.service === 'payments-api');
  const gateway = brief.services.find(row => row.service === 'web-gateway');
  assert.equal(brief.issues.conflicts[0].date, '2026-10-19');
  for (const service of [payments, gateway]) {
    assert.equal(service.previous.observed, 6);
    assert.equal(service.previous.expected, 7);
    assert.equal(service.change, null);
    assert.equal(service.excessErrors, null);
  }
  assert.equal(payments.previous.requests, dataset.filter(row =>
    row.service === 'payments-api' && row.date >= '2026-10-17' &&
    row.date < '2026-10-24' && row.date !== '2026-10-19'
  ).reduce((sum, row) => sum + row.requests, 0));
  assert.equal(brief.services[0].service, 'search');
  assert.equal((brief.services[0].current.errorRate * 100).toFixed(2), '2.70');
  assert.equal((brief.services[0].previous.errorRate * 100).toFixed(2), '0.84');
  assert.equal(brief.services[0].excessErrors, 29009);
});

test('region names normalize case and whitespace like service names', () => {
  const rows = Array.from({ length: 14 }, (_, index) => ({
    date: `2026-10-${String(index + 1).padStart(2, '0')}`,
    service: index % 2 === 0 ? 'auth-api' : ' Auth-API ',
    region: index % 2 === 0 ? 'us-east-1' : ' US-EAST-1 ',
    requests: 1000,
    errors: index < 7 ? 10 : 20,
  }));
  const brief = buildDashboard(rows);
  assert.deepEqual(brief.services[0].regions, ['us-east-1']);
  assert.equal(brief.issues.missing.length, 0);
  assert.equal(brief.services[0].previous.observed, 7);
  assert.equal(brief.services[0].current.observed, 7);
  assert.equal(brief.services[0].change, 0.01);
});

test('short histories fill missing daily error rates with null instead of undefined', () => {
  const brief = buildDashboard([
    { date: '2026-10-30', service: 'search', region: 'ap-southeast-1', requests: 500, errors: 5 },
  ]);
  assert.equal(brief.services[0].change, null);
  assert.equal(brief.services[0].excessErrors, null);
  assert.equal(brief.services[0].daily.length, 7);
  for (const day of brief.services[0].daily.slice(0, 6)) {
    assert.equal(day.errorRate, null);
    assert.equal(day.observed, 0);
  }
  assert.equal(brief.services[0].daily[6].errorRate, 0.01);
});

test('invalid rows and invalid traffic counts are rejected or excluded cleanly', () => {
  assert.throws(() => buildDashboard([null]), {
    name: 'TypeError',
    message: 'Each row needs a calendar date, service, and region.',
  });
  const brief = buildDashboard([
    { date: '2026-10-01', service: 'search', region: 'us-east-1', requests: 100, errors: 150 },
    { date: '2026-10-02', service: 'search', region: 'us-east-1', requests: -10, errors: 0 },
  ]);
  assert.equal(brief.issues.invalidTraffic.length, 2);
  assert.equal(brief.services[0].current.observed, 0);
  assert.equal(brief.services[0].current.errorRate, null);
});

test('usage API handler supports GET and HEAD and rejects other methods with 405', () => {
  function mockResponse() {
    const res = {
      statusCode: null,
      headers: {},
      body: undefined,
      ended: false,
      setHeader(name, value) { res.headers[name] = value; },
      status(code) { res.statusCode = code; return res; },
      json(payload) { res.body = payload; res.ended = true; return res; },
      end() { res.ended = true; return res; },
    };
    return res;
  }

  const getRes = mockResponse();
  usage({ method: 'GET' }, getRes);
  assert.equal(getRes.statusCode, 200);
  assert.equal(getRes.body.services[0].service, 'search');

  const headRes = mockResponse();
  usage({ method: 'HEAD' }, headRes);
  assert.equal(headRes.statusCode, 200);
  assert.equal(headRes.ended, true);
  assert.equal(headRes.body, undefined);

  const postRes = mockResponse();
  usage({ method: 'POST' }, postRes);
  assert.equal(postRes.statusCode, 405);
  assert.equal(postRes.headers.Allow, 'GET, HEAD');
  assert.deepEqual(postRes.body, { error: 'Method not allowed' });

  const rangeRes = mockResponse();
  usage({ method: 'GET', url: '/api/usage?start=2026-10-17&end=2026-10-30' }, rangeRes);
  assert.equal(rangeRes.statusCode, 200);
  assert.deepEqual(rangeRes.body.windows, {
    previous: { start: '2026-10-03', end: '2026-10-16' },
    current: { start: '2026-10-17', end: '2026-10-30' },
  });

  const partialRangeRes = mockResponse();
  usage({ method: 'GET', url: '/api/usage?start=2026-10-17' }, partialRangeRes);
  assert.equal(partialRangeRes.statusCode, 400);

  const invertedRangeRes = mockResponse();
  usage({ method: 'GET', url: '/api/usage?start=2026-10-30&end=2026-10-17' }, invertedRangeRes);
  assert.equal(invertedRangeRes.statusCode, 400);
});

test('latency p95 rollups skip null days and flag field anomalies without dropping traffic', () => {
  const brief = buildDashboard(dataset);
  const search = brief.services.find(row => row.service === 'search');
  assert.equal(search.previous.p95Ms, 336);
  assert.equal(search.current.p95Ms, 1105);
  assert.deepEqual(brief.issues.fieldAnomalies, [
    { date: '2026-10-15', service: 'auth-api', region: 'ap-south-1', field: 'p95_ms', value: null },
    { date: '2026-10-09', service: 'search', region: 'ap-southeast-1', field: 'cost_usd', value: -130.28 },
    { date: '2026-10-05', service: 'media-resize', region: 'us-east-1', field: 'p95_ms', value: null },
  ]);
});

test('custom date ranges compare equal-length preceding windows and reject invalid ranges', () => {
  const brief = buildDashboard(dataset, { start: '2026-10-10', end: '2026-10-16' });
  assert.deepEqual(brief.windows, {
    previous: { start: '2026-10-03', end: '2026-10-09' },
    current: { start: '2026-10-10', end: '2026-10-16' },
  });
  assert.equal(brief.overview.previous.observed, 56);
  assert.equal(brief.overview.current.observed, 56);
  assert.throws(() => buildDashboard(dataset, { start: '2026-10-30', end: '2026-10-20' }), RangeError);
  assert.throws(() => buildDashboard(dataset, { start: 'bad-date', end: '2026-10-30' }), TypeError);
});
