import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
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
