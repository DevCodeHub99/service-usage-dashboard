import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import usage from './api/usage.js';

function parsePort(raw) {
  if (raw === undefined || raw.trim() === '') return 3000;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new RangeError(`Invalid PORT "${raw}": expected an integer between 0 and 65535.`);
  }
  const value = Number(trimmed);
  if (value > 65535) {
    throw new RangeError(`Invalid PORT "${raw}": expected an integer between 0 and 65535.`);
  }
  return value;
}

const distDir = fileURLToPath(new URL('./dist/', import.meta.url));
if (!existsSync(join(distDir, 'index.html'))) {
  console.error('Missing build output at dist/index.html. Run "npm run build" or "npm start" first.');
  process.exitCode = 1;
} else {
  const host = (process.env.HOST ?? '').trim() || '127.0.0.1';
  let port;
  try {
    port = parsePort(process.env.PORT);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }

  if (port !== undefined) {
    const app = express();
    app.disable('x-powered-by');
    app.get('/healthz', (_request, response) => response.status(200).json({ status: 'ok' }));
    app.all('/api/usage', usage);
    app.use(express.static(distDir));

    // Express 5 forwards startup bind failures (e.g. EADDRINUSE) as the first callback argument.
    const server = app.listen(port, host, error => {
      if (error) {
        console.error('Could not start the web server (' + error.code + ').');
        process.exitCode = 1;
        return;
      }
      console.log('Operations Brief is running at http://' + host + ':' + server.address().port + '/');
    });

    const shutdown = () => server.close();
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  }
}
