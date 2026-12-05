import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { access, readFile } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import { once } from 'node:events';
import express from 'express';
import { createApp } from '../dist/server/app.js';
import { admit } from '../dist/server/sessions.js';
import { database, httpsUrl, required, secret } from './config.mjs';
import { registerCatalogPage } from './catalog.mjs';
import { registerDevicePage } from './devices.mjs';
import { registerWorkspace } from './workspace.mjs';
import { registerPeople } from './people.mjs';
import { inviteClaimer, registerInvitePage } from './invites.mjs';
import { productionOidc } from './oidc.mjs';
import { loginAttempts, readCookie, sessions } from './session.mjs';

const loopback = '127.0.0.1';
const origin = httpsUrl(required('PUBLIC_ORIGIN'), 'PUBLIC_ORIGIN');
if (origin.pathname !== '/') throw new Error('PUBLIC_ORIGIN must be an origin');

function port(value, name) {
  if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 65535) throw new Error(`Invalid ${name}`);
  return Number(value);
}

// INGRESS=platform: a hosting platform (Render) terminates HTTPS and forwards plain HTTP to PORT.
// INGRESS=tls (default): this process terminates HTTPS itself in front of a loopback application port.
const platform = process.env.INGRESS === 'platform';
if (!platform && process.env.INGRESS !== undefined && process.env.INGRESS !== 'tls') throw new Error('Invalid INGRESS');
const appPort = port(process.env.APP_PORT ?? process.env.PORT ?? '4183', 'APP_PORT');
const tlsPort = platform ? 0 : port(process.env.TLS_PORT ?? (origin.port || '443'), 'TLS_PORT');
if (appPort === tlsPort) throw new Error('APP_PORT and TLS_PORT must differ');
const [cert, key] = platform
  ? await access(new URL('../dist/client/index.html', import.meta.url)).then(() => [])
  : await Promise.all([readFile(required('TLS_CERT_FILE')), readFile(required('TLS_KEY_FILE')),
    access(new URL('../dist/client/index.html', import.meta.url))]);

const pool = await database();
const healthPool = await database({ max: 1, statement_timeout: 1500, query_timeout: 2500 });
for (const db of [pool, healthPool]) db.on('error', () => console.error('Idle database connection lost'));

// Only this process's HTTPS listener can mint the upstream header, even on a shared loopback interface.
const proof = randomBytes(32).toString('hex');
const upstream = express();
upstream.disable('x-powered-by');
const trust = platform ? 1 : ip => ip === loopback;
upstream.set('trust proxy', trust);
upstream.use((req, res, next) => {
  if (platform) {
    // The platform's proxy is the one trusted hop. Health probes may arrive without forwarding headers.
    if (req.path.startsWith('/health/')) return next();
    if (req.protocol !== 'https' || req.get('host') !== origin.host) {
      res.set('Cache-Control', 'no-store').sendStatus(400);
      return;
    }
    res.set({ 'Strict-Transport-Security': 'max-age=31536000', 'X-Content-Type-Options': 'nosniff' });
    return next();
  }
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
    const result = await healthPool.query("SELECT 1 FROM public.production_migration WHERE name='015-production-workspace.sql'");
    if (result.rowCount === 1) return healthResponse(res, 200, 'ready');
  } catch {
    // Keep connection and SQL details out of the probe response.
  }
  return healthResponse(res, 503, 'unavailable');
});
const session = sessions(await secret('SESSION_SECRET'));
const attempts = loginAttempts();
const login = await productionOidc(pool, inviteClaimer(pool));
const noStore = res => res.set('Cache-Control', 'no-store');
const rejected = res => noStore(res).status(403).type('html')
  .send('<!doctype html><title>SpectoV</title><p>Sign-in was not completed. <a href="/login">Try again</a></p>');

upstream.get('/login', async (req, res) => {
  try {
    const { authorizationUrl, attempt } = await login.beginLogin();
    noStore(res).append('Set-Cookie', attempts.put(req, attempt)).redirect(303, authorizationUrl.href);
  } catch {
    noStore(res).sendStatus(503);
  }
});
// Where sign-in lands: My Counts, except for a conflict resolver with nothing to count, whose screen is the
// review list at '/' (My Counts lists counts by counter, Reviewer and Coordinator roles only).
async function landing({ tenantId, userId }) {
  try {
    const { rows: [who] } = await pool.query(`SELECT
      EXISTS (SELECT 1 FROM conflict_resolver d JOIN shared_count c USING (tenant_id,count_id)
        WHERE d.tenant_id=$1 AND d.actor=$2 AND d.enabled AND c.is_open) AS resolver,
      EXISTS (SELECT 1 FROM count_assignment a JOIN shared_row r ON r.tenant_id=a.tenant_id AND r.item_id=a.item_id
        JOIN shared_count c ON c.tenant_id=r.tenant_id AND c.count_id=r.count_id
        WHERE a.tenant_id=$1 AND a.user_id=$2 AND a.assignment_active AND a.can_count AND c.is_open) AS counter,
      EXISTS (SELECT 1 FROM count_coordinator WHERE tenant_id=$1 AND actor=$2 AND enabled) AS coordinator`, [tenantId, userId]);
    return who.resolver && !who.counter && !who.coordinator ? '/' : '/#/counts';
  } catch {
    return '/#/counts';
  }
}
upstream.get('/login/callback', async (req, res) => {
  try {
    const principal = await login.completeLogin(new URL(req.originalUrl, origin).href, state => attempts.take(req, state));
    noStore(res).append('Set-Cookie', session.issue(principal)).redirect(303, await landing(principal));
  } catch {
    rejected(res);
  }
});
// A navigation to the app without a live session goes to sign-in. Once installed, the shell worker
// serves the entry page from its cache and this redirect no longer fires: a client link to /login
// is due after H5-02 merges (it changes the same client files).
upstream.get(['/', '/index.html'], async (req, res, next) => {
  if (req.get('sec-fetch-mode') !== 'navigate' && !req.accepts('html')) return next();
  const principal = session.read(req);
  try {
    if (principal && await admit(pool, principal)) return next();
  } catch {
    return noStore(res).sendStatus(503);
  }
  noStore(res).redirect(303, '/login');
});

// Device policy (owner decision 2026-12-05). A device enrolled for this tenant is qualified for protected
// offline work under the existing 24-hour lease and recovery rules. Every other signed-in browser is
// online-only: it works while connected, locks when it is not, and is refused protected recovery.
const deviceCookie = '__Host-spectov-device';
const digest = value => createHash('sha256').update(value).digest('hex');
// Text typed into an admin form but not yet submitted survives leaving the page: it is kept in this tab
// (sessionStorage), restored on return with a note, and cleared once the form is submitted.
const keepDrafts = `(() => {
  const key = 'spectov-form:' + location.pathname;
  const fields = () => [...document.querySelectorAll('form input:not([type=hidden]):not([type=checkbox]), form textarea')]
    .filter(field => field.name);
  let saved = {};
  try { saved = JSON.parse(sessionStorage.getItem(key) || '{}'); } catch {}
  let restored = false;
  for (const field of fields()) {
    if (typeof saved[field.name] === 'string' && saved[field.name] && !field.value) { field.value = saved[field.name]; restored = true; }
  }
  if (restored) {
    const note = document.createElement('p');
    note.setAttribute('role', 'note');
    note.textContent = 'Restored text you had not saved yet.';
    document.querySelector('form')?.before(note);
  }
  const store = () => sessionStorage.setItem(key, JSON.stringify(Object.fromEntries(fields().map(f => [f.name, f.value]))));
  document.addEventListener('input', store);
  document.addEventListener('submit', event => {
    if (event.target.querySelector('input:not([type=hidden]), textarea')) sessionStorage.removeItem(key);
  });
})();`;
// Server-rendered pages (sign-in notices, enrollment, People, Catalog, Devices) share the app's look. A page
// given an active section is a Coordinator page and gets the full shell: top bar, sidebar and footer.
const pageStyle = `*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:#1c2b23;background:#f3f6f4}
.topbar{display:flex;align-items:center;gap:1rem;height:3.5rem;padding:0 1.5rem;background:#17402f;color:#fff}
.brand{font-weight:800;font-size:1.2rem;color:#fff;text-decoration:none;letter-spacing:.02em}.brand small{font-weight:500;opacity:.75;margin-left:.5rem;font-size:.85rem}
.topbar .who{margin-left:auto;font-size:.9rem;opacity:.9}
.layout{display:grid;grid-template-columns:15rem 1fr;min-height:calc(100vh - 3.5rem)}
.sidebar{background:#fff;border-right:1px solid #dbe5dd;padding:1rem .75rem}.sidebar a{display:block;padding:.6rem .8rem;margin:.1rem 0;border-radius:.45rem;color:#2c4337;text-decoration:none;font-weight:600}
.sidebar a:hover{background:#eef5f0}.sidebar a.active{background:#1f6b4a;color:#fff}.sidebar .group{margin:1.1rem .8rem .3rem;font-size:.72rem;text-transform:uppercase;letter-spacing:.08em;color:#7a8d81}
.content{display:flex;flex-direction:column}main{width:min(100% - 2rem,62rem);margin:1.5rem auto;flex:1}
.plain main{width:min(100% - 2rem,40rem);margin:3rem auto;padding:1.5rem;background:#fff;border:1px solid #dbe5dd;border-radius:.75rem}
footer{padding:1rem 1.5rem;color:#6b7f72;font-size:.82rem;border-top:1px solid #dbe5dd;background:#fff}
.card{background:#fff;border:1px solid #dbe5dd;border-radius:.75rem;padding:1.1rem 1.25rem;margin-bottom:1rem;box-shadow:0 1px 2px rgb(0 0 0/.04)}
a{color:#1f6b4a}h1{font-size:1.6rem;margin:0 0 1rem}h2{font-size:1.1rem;margin:0 0 .3rem}.muted{color:#6b7f72;font-size:.9rem}
label{display:inline-flex;flex-direction:column;gap:.3rem;margin:.4rem 1rem .4rem 0;font-weight:600;font-size:.9rem}label.check{flex-direction:row;align-items:center}
input,textarea,select{font:inherit;padding:.5rem .6rem;border:1px solid #b5c4ba;border-radius:.4rem;background:#fff}textarea{width:100%}
.row{display:flex;flex-wrap:wrap;align-items:flex-end;gap:.25rem}form.inline{display:inline-flex;gap:.4rem;align-items:center;margin:0}
button{font:inherit;padding:.5rem .95rem;background:#1f6b4a;color:#fff;border:0;border-radius:.4rem;cursor:pointer;font-weight:600}
button:hover{background:#17402f}button.secondary{background:#e5efe8;color:#17402f}button.secondary:hover{background:#d3e4d8}button.danger{background:#fff;color:#9b2c1a;border:1px solid #e3b5ab}button.danger:hover{background:#fbeae6}
table{width:100%;border-collapse:collapse;margin-top:.75rem}th,td{text-align:left;padding:.6rem;border-bottom:1px solid #e6ede8;vertical-align:middle}
thead th{font-size:.75rem;text-transform:uppercase;letter-spacing:.05em;color:#6b7f72}td.actions{white-space:nowrap}
.count{display:inline-block;min-width:1.6rem;padding:0 .45rem;border-radius:1rem;background:#e5efe8;color:#17402f;font-size:.8rem;text-align:center}
.badge{display:inline-block;padding:.15rem .55rem;border-radius:1rem;font-size:.78rem;font-weight:700}.badge.joined{background:#dcf1e3;color:#17603c}
.badge.invited{background:#fff3d6;color:#7a5600}.badge.disabled{background:#f6e0dc;color:#8a2c1b}
.chip{display:inline-block;margin:.1rem 0;padding:.15rem .5rem;border-radius:.35rem;background:#eef3f8;color:#2a4766;font-size:.82rem}
[role=status]{padding:.7rem .9rem;background:#e8f5ec;border-left:4px solid #1f6b4a;border-radius:.4rem}[role=note]{padding:.6rem .9rem;background:#eef3f8;border-radius:.4rem}
@media (max-width:760px){.layout{grid-template-columns:1fr}.sidebar{display:flex;flex-wrap:wrap;border-right:0;border-bottom:1px solid #dbe5dd}.sidebar .group{display:none}}`;
const sections = [['dashboard', '/#/counts', 'Dashboard'], ['setup', '/#/setup', 'Set up a count'], ['reports', '/#/reports', 'Reports'],
  ['people', '/admin/invites', 'People'], ['catalog', '/admin/catalog', 'Catalog'], ['devices', '/admin/devices', 'Offline devices']];
const sidebar = active => `<aside class="sidebar"><nav aria-label="Sections">${sections.map(([id, href, label], index) =>
  `${index === 0 ? '<div class="group">Work</div>' : index === 3 ? '<div class="group">Manage</div>' : index === 5 ? '<div class="group">Settings</div>' : ''}<a href="${href}"${id === active ? ' class="active" aria-current="page"' : ''}>${label}</a>`).join('')}</nav></aside>`;
const footer = '<footer>SpectoV stock counts · Your work saves on this device and follows you to your other devices automatically.</footer>';
const page = (res, status, body, active) => noStore(res).status(status).type('html')
  .send(`<!doctype html><meta name="viewport" content="width=device-width"><title>SpectoV</title><style>${pageStyle}</style>
<header class="topbar"><a class="brand" href="/#/counts">SpectoV<small>Stock counts</small></a>${active ? '<span class="who">Coordinator</span>' : ''}</header>
${active ? `<div class="layout">${sidebar(active)}<div class="content"><main>${body}</main>${footer}</div></div>`
    : `<div class="plain"><main>${body}</main></div>`}<script>${keepDrafts}</script>`);
const liveSession = async req => {
  const principal = session.read(req);
  return principal && await admit(pool, principal) ? principal : null;
};

registerInvitePage(upstream, { pool, origin, liveSession, page });
registerDevicePage(upstream, { pool, origin, liveSession, page });
registerCatalogPage(upstream, { pool, origin, liveSession, page });
registerWorkspace(upstream, { pool, origin, liveSession });
registerPeople(upstream, { pool, liveSession });

upstream.get('/device/enroll', (req, res) => {
  const code = typeof req.query.code === 'string' && /^[A-Za-z0-9_-]{24}$/.test(req.query.code) ? req.query.code : '';
  page(res, code ? 200 : 400, code ? `<h1>Qualify this device for offline work</h1>
    <p>Only do this on the device your Coordinator named. Work saved here stays usable offline for up to 24 hours after sign-in.</p>
    <form method="post"><input type="hidden" name="code" value="${code}"><button type="submit">Qualify this device</button></form>`
    : '<p>This enrollment link is incomplete.</p>');
});
upstream.post('/device/enroll', express.urlencoded({ extended: false, limit: '1kb' }), async (req, res) => {
  if (req.get('origin') !== origin.origin) return page(res, 403, '<p>Enrollment must be confirmed on this site.</p>');
  try {
    const principal = await liveSession(req);
    if (!principal) return page(res, 401, '<p>Sign in first. <a href="/login">Sign in</a></p>');
    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    const key = randomBytes(32).toString('base64url');
    const result = await pool.query(`UPDATE production_device SET device_hash=$3, enrolled_at=now()
      WHERE code_hash=$1 AND tenant_id=$2 AND device_hash IS NULL AND revoked_at IS NULL AND code_expires_at > now()
      RETURNING label`, [digest(code), principal.tenantId, digest(key)]);
    if (result.rowCount !== 1) return page(res, 403, '<p>This enrollment code is not valid, was already used or has expired.</p>');
    noStore(res).append('Set-Cookie', `${deviceCookie}=${key}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=34560000`);
    page(res, 200, `<p>This device is now qualified for offline work as <b>${result.rows[0].label}</b>. <a href="/#/counts">Continue</a></p>`);
  } catch {
    page(res, 503, '<p>Enrollment is unavailable. Try again.</p>');
  }
});
upstream.use('/api', async (req, _res, next) => {
  req.spectovQualified = false;
  const principal = session.read(req);
  const key = readCookie(req, deviceCookie);
  if (principal && key) {
    try {
      const { rowCount } = await pool.query(`SELECT 1 FROM production_device WHERE device_hash=$1 AND tenant_id=$2
        AND revoked_at IS NULL`, [digest(key), principal.tenantId]);
      req.spectovQualified = rowCount === 1;
    } catch (error) {
      return next(error);
    }
  }
  next();
});
const qualified = req => req.spectovQualified === true ? true : 'online';
const app = createApp(pool, session.read, qualified, session.read);
app.set('trust proxy', trust);
upstream.use(app);

const hopByHop = ['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
  'proxy-connection', 'te', 'trailer', 'transfer-encoding', 'upgrade'];

function endToEnd(headers) {
  const connection = (headers.connection ?? '').split(',').map(value => value.trim().toLowerCase());
  return Object.fromEntries(Object.entries(headers).filter(([name]) =>
    !hopByHop.includes(name) && !connection.includes(name)));
}

const backend = http.createServer(upstream);
const proxy = platform ? null : https.createServer({ cert, key, minVersion: 'TLSv1.2' }, (req, res) => {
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
  await once(backend.listen(appPort, platform ? '0.0.0.0' : loopback), 'listening');
  if (proxy) await once(proxy.listen(tlsPort, process.env.TLS_BIND ?? loopback), 'listening');
} catch (error) {
  backend.close();
  proxy?.close();
  await Promise.all([pool.end(), healthPool.end()]);
  throw error;
}
console.log('SpectoV HTTPS foundation listening');

function shutdown() {
  const deadline = setTimeout(() => process.exit(1), 10000);
  deadline.unref();
  const closeBackend = () => backend.close(async () => {
    await Promise.all([pool.end(), healthPool.end()]);
    clearTimeout(deadline);
  });
  if (proxy) proxy.close(closeBackend); else closeBackend();
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
