import { randomBytes, timingSafeEqual } from 'node:crypto';
import { access, readFile } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import { once } from 'node:events';
import express from 'express';
import { createApp } from '../dist/server/app.js';
import { database, httpsUrl, required } from './config.mjs';

const loopback = '127.0.0.1';
const origin = httpsUrl(required('PUBLIC_ORIGIN'), 'PUBLIC_ORIGIN');
if (origin.pathname !== '/') throw new Error('PUBLIC_ORIGIN must be an origin');

function port(value, name) {
  if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 65535) throw new Error(`Invalid ${name}`);
  return Number(value);
}

const appPort = port(process.env.APP_PORT ?? '4183', 'APP_PORT');
const tlsPort = port(process.env.TLS_PORT ?? (origin.port || '443'), 'TLS_PORT');
if (appPort === tlsPort) throw new Error('APP_PORT and TLS_PORT must differ');
const [cert, key] = await Promise.all([
  readFile(required('TLS_CERT_FILE')), readFile(required('TLS_KEY_FILE')),
  access(new URL('../dist/client/index.html', import.meta.url)),
]);

const pool = await database();
const healthPool = await database({ max: 1, statement_timeout: 1500, query_timeout: 2500 });
for (const db of [pool, healthPool]) db.on('error', () => console.error('Idle database connection lost'));

// Only this process's HTTPS listener can mint the upstream header, even on a shared loopback interface.
const proof = randomBytes(32).toString('hex');
const upstream = express();
upstream.disable('x-powered-by');
upstream.set('trust proxy', ip => ip === loopback);
upstream.use((req, res, next) => {
  const presented = Buffer.from(req.get('x-spectov-ingress') ?? '');
  if (req.socket.remoteAddress !== loopback || presented.length !== proof.length ||
      !timingSafeEqual(presented, Buffer.from(proof))) {
    res.set('Cache-Control', 'no-store').sendStatus(403);
    return;
  }
  delete req.headers['x-spectov-ingress'];
  next();
});

const healthResponse = (res, status, body) => res.set('Cache-Control', 'no-store').status(status).json({ status: body });
upstream.get('/health/live', (_req, res) => healthResponse(res, 200, 'live'));
upstream.get('/health/ready', async (_req, res) => {
  try {
    const result = await healthPool.query("SELECT 1 FROM public.production_migration WHERE name='012-production-accounts.sql'");
    if (result.rowCount === 1) return healthResponse(res, 200, 'ready');
  } catch {
    // Keep connection and SQL details out of the probe response.
  }
  return healthResponse(res, 503, 'unavailable');
});
const app = createApp(pool);
app.set('trust proxy', ip => ip === loopback);
upstream.use(app);

const hopByHop = ['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
  'proxy-connection', 'te', 'trailer', 'transfer-encoding', 'upgrade'];

function endToEnd(headers) {
  const connection = (headers.connection ?? '').split(',').map(value => value.trim().toLowerCase());
  return Object.fromEntries(Object.entries(headers).filter(([name]) =>
    !hopByHop.includes(name) && !connection.includes(name)));
}

const backend = http.createServer(upstream);
const proxy = https.createServer({ cert, key, minVersion: 'TLSv1.2' }, (req, res) => {
  res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.headers.host !== origin.host || !req.url.startsWith('/') || req.url.startsWith('//')) {
    res.writeHead(400, { 'Cache-Control': 'no-store' }).end();
    return;
  }
  const headers = endToEnd(req.headers);
  for (const name of Object.keys(headers)) {
    if (name === 'forwarded' || name.startsWith('x-forwarded-') || name.startsWith('x-spectov-test-')) delete headers[name];
  }
  Object.assign(headers, {
    host: origin.host,
    'x-forwarded-proto': 'https',
    'x-forwarded-for': req.socket.remoteAddress,
    'x-spectov-ingress': proof,
  });
  const request = http.request({ host: loopback, port: appPort, method: req.method, path: req.url, headers,
    timeout: 15000 }, response => {
    res.writeHead(response.statusCode, endToEnd(response.headers));
    response.on('error', () => res.destroy());
    response.pipe(res);
  });
  request.on('timeout', () => request.destroy(new Error('Upstream timeout')));
  request.on('error', () => {
    if (res.headersSent) res.destroy();
    else res.writeHead(502, { 'Cache-Control': 'no-store' }).end();
  });
  res.on('close', () => request.destroy());
  req.on('error', () => request.destroy());
  req.pipe(request);
});

try {
  await once(backend.listen(appPort, loopback), 'listening');
  await once(proxy.listen(tlsPort, process.env.TLS_BIND ?? loopback), 'listening');
} catch (error) {
  backend.close();
  proxy.close();
  await Promise.all([pool.end(), healthPool.end()]);
  throw error;
}
console.log('SpectoV HTTPS foundation listening');

function shutdown() {
  const deadline = setTimeout(() => process.exit(1), 10000);
  deadline.unref();
  proxy.close(() => backend.close(async () => {
    await Promise.all([pool.end(), healthPool.end()]);
    clearTimeout(deadline);
  }));
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
