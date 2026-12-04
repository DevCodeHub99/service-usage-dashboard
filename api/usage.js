import rows from '../service-usage.json' with { type: 'json' };
import { buildDashboard } from '../usage.mjs';

const dashboard = buildDashboard(rows);

export default function usage(request, response) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.setHeader('Allow', 'GET, HEAD');
    return response.status(405).json({ error: 'Method not allowed' });
  }

  if (request.method === 'HEAD') {
    return response.status(200).end();
  }

  return response.status(200).json(dashboard);
}
