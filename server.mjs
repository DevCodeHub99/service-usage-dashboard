import { fileURLToPath } from 'node:url';
import express from 'express';
import usage from './api/usage.js';

const app = express();
app.disable('x-powered-by');
app.all('/api/usage', usage);
app.use(express.static(fileURLToPath(new URL('./dist/', import.meta.url))));

const host = process.env.HOST ?? '127.0.0.1';
const port = Number(process.env.PORT ?? 3000);
const server = app.listen(port, host, error => {
  if (error) {
    console.error('Could not start the web server (' + error.code + ').');
    process.exitCode = 1;
    return;
  }
  console.log('Morning Ops Brief is running at http://' + host + ':' + server.address().port + '/');
});
