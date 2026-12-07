import rows from '../service-usage.json' with { type: 'json' };
import { buildDashboard } from '../usage.mjs';

// Precompute the default latest-7-day snapshot once per cold start; recompute only for custom range queries.
const defaultDashboard = buildDashboard(rows);

export default function usage(request, response) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.setHeader('Allow', 'GET, HEAD');
    return response.status(405).json({ error: 'Method not allowed' });
  }

  const url = new URL(request.url ?? '/api/usage', 'http://localhost');
  const start = url.searchParams.get('start');
  const end = url.searchParams.get('end');

  let payload = defaultDashboard;
  if (start !== null || end !== null) {
    if (!start || !end) {
      return response.status(400).json({ error: 'Provide both start and end dates (YYYY-MM-DD).' });
    }
    try {
      payload = buildDashboard(rows, { start, end });
    } catch (error) {
      return response.status(400).json({ error: error.message });
    }
  }

  if (request.method === 'HEAD') {
    return response.status(200).end();
  }

  return response.status(200).json(payload);
}
