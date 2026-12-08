import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { access, readFile } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import { once } from 'node:events';
import express from 'express';
import { createApp } from '../dist/server/app.js';
import { hostedPolicy } from '../dist/server/policy.js';
import { admit, sessionKey } from '../dist/server/sessions.js';
import { database, httpsUrl, required, secret } from './config.mjs';
import { registerCatalogPage } from './catalog.mjs';
import { registerDevicePage } from './devices.mjs';
import { registerWorkspace } from './workspace.mjs';
import { registerEditor } from './editor.mjs';
import { welcomePage } from './welcome.mjs';
import { registerPeople } from './people.mjs';
import { registerTenantDeletionRoutes, hasFreshAuthentication } from './tenant-deletion.mjs';
import { resolveMembership, registrationEnabled, normalizeInventoryName, DEFAULT_INVENTORY_NAME } from './registration.mjs';
import { coordinatorOf, escape, registerInvitePage } from './invites.mjs';
import { productionOidc } from './oidc.mjs';
import { productionAccountStatus } from './account-removal.mjs';
import { loginAttempts, sessions } from './session.mjs';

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
// Every response tells the browser it talks to the hosted server, so the client's hosted-only behaviour (7-day
// sign-in that survives background tabs, offline work, the Counts page) holds from the first page on any screen,
// not only after the count editor was opened once. Readable by the page; it carries no authority.
upstream.use((req, res, next) => { res.append('Set-Cookie', 'spectov-hosted=1; Path=/; Secure; SameSite=Lax; Max-Age=31536000'); next(); });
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
    const result = await healthPool.query("SELECT 1 FROM public.production_migration WHERE name='021-tenant-deletion.sql'");
    if (result.rowCount === 1) return healthResponse(res, 200, 'ready');
  } catch {
    // Keep connection and SQL details out of the probe response.
  }
  return healthResponse(res, 503, 'unavailable');
});
const session = sessions(await secret('SESSION_SECRET'));

// A disabled membership is different from an expired, revoked or absent session. Check the
// signed principal against the account table before ordinary session admission can collapse
// that distinction into a generic 401.
const disabledExemptions = new Set(['/account-disabled', '/welcome', '/login', '/login/callback',
  '/login/invitation', '/register']);
upstream.use(async (req, res, next) => {
  if (disabledExemptions.has(req.path)) return next();
  const principal = session.read(req);
  if (!principal) return next();
  const api = req.path.startsWith('/api/');
  const navigation = req.get('sec-fetch-mode') === 'navigate' ||
    (req.method === 'GET' && /text\/html/.test(req.get('accept') ?? ''));
  if (!api && !navigation) return next();
  try {
    const status = await productionAccountStatus(pool, principal);
    if (status === 'enabled') return next();
    noStore(res);
    if (api) {
      if (status === 'disabled') return res.status(403).json({ code: 'ACCOUNT_DISABLED' });
      return res.sendStatus(401);
    }
    return res.redirect(303, status === 'disabled' ? '/account-disabled' : '/welcome');
  } catch {
    return noStore(res).sendStatus(503);
  }
});

// A readable, non-authorizing browser cache namespace. Only the signed HttpOnly
// session authenticates requests. Old pages send their original namespace.
const contextName = '__Host-spectov-context';
const contextFor = p => createHash('sha256').update('browser-context:' + p.sessionId).digest('hex');
const contextCookie = p => `${contextName}=${contextFor(p)}; Path=/; Secure; SameSite=Lax; Max-Age=${Math.max(0, Math.floor((p.authenticatedAt + 7 * 86400000 - Date.now()) / 1000))}`;
upstream.use(['/api','/admin','/device'], (req,res,next) => {
  const p = session.read(req);
  if (p) {
    const context = contextFor(p);
    res.locals.context = context;
    const supplied = req.get('x-spectov-context');
    const scope = req.get('x-spectov-scope');
    if ((supplied && supplied !== context) || (scope && scope !== JSON.stringify([p.tenantId,p.userId])))
      return res.set('Cache-Control','no-store').sendStatus(401);
    if (!req.headers.cookie?.includes(contextName + '=')) res.append('Set-Cookie', contextCookie(p));
  }
  next();
});
upstream.post(['/admin/*path','/device/enroll'], express.urlencoded({ extended:false, limit:'64kb' }), (req,res,next) => {
  if (res.locals.context && req.body?.pageContext !== res.locals.context) return res.set('Cache-Control','no-store').sendStatus(403);
  next();
});
const attempts = loginAttempts();
const selections = loginAttempts();
const login = await productionOidc(pool, (identity, catalog, inventoryName) => resolveMembership(pool, identity, catalog, undefined, inventoryName));
const noStore = res => res.set('Cache-Control', 'no-store');
const rejected = res => noStore(res).status(403).type('html')
  .send('<!doctype html><title>InventoryStocks</title><p>Sign-in was not completed. <a href="/welcome">Try again</a></p>');

async function startLogin(req, res, catalog, inventoryName) {
  try {
    const { authorizationUrl, attempt } = await login.beginLogin();
    attempt.catalog = catalog;
    attempt.inventoryName = inventoryName;
    noStore(res).append('Set-Cookie', attempts.put(req, attempt)).redirect(303, authorizationUrl.href);
  } catch {
    noStore(res).sendStatus(503);
  }
}
upstream.get('/account-disabled', (_req, res) => page(res, 200, `
  <h1>Your account has been disabled</h1>
  <p>Your access to this inventory has been disabled by its Coordinator.</p>
  <p>Please contact your Coordinator and request that they re-enable your account.</p>
  <p>Your previous inventory records have not been deleted.</p>
  <p><a href="/welcome">Return to homepage</a></p>`));

upstream.get('/login', (req, res) => startLogin(req, res));
upstream.get('/register', (_req, res) => {
  if (!registrationEnabled()) return noStore(res).sendStatus(404);
  page(res, 200, `<h1>Create your inventory</h1><p>Sign in with Google to manage your own inventory.
    If you already have an account, you will return to it.</p>
    <form method="post"><label for="inventoryName">What would you like to call your inventory?</label>
    <input id="inventoryName" name="inventoryName" maxlength="80" value="${DEFAULT_INVENTORY_NAME}" required>
    <fieldset><legend>How would you like to start?</legend>
    <label><input type="radio" name="catalog" value="empty" checked> Empty inventory</label>
    <label><input type="radio" name="catalog" value="sample"> Sample catalog (8 items)</label></fieldset>
    <button>Continue with Google</button></form><a href="/welcome">Back</a>`);
});
// Bound anonymous registration attempts per ingress client. Only the configured
// ingress hop is trusted for req.ip. OIDC attempts also have a global bound.
const registrationStarts = new Map();
upstream.post('/register', express.urlencoded({extended:false, limit:'1kb'}), (req,res) => {
  if (!registrationEnabled()) return noStore(res).sendStatus(404);
  const inventoryName = normalizeInventoryName(req.body?.inventoryName);
  if (req.get('origin') !== origin.origin || !['empty','sample'].includes(req.body?.catalog) || !inventoryName) return rejected(res);
  const now = Date.now();
  for (const [ip, entry] of registrationStarts) if (entry.until <= now) registrationStarts.delete(ip);
  const hits = registrationStarts.get(req.ip) ?? { count: 0, until: now + 60000 };
  if (hits.count >= 30 || (!hits.count && registrationStarts.size >= 1000))
    return noStore(res).set('Retry-After','60').sendStatus(429);
  hits.count++;
  registrationStarts.set(req.ip, hits);
  return startLogin(req,res,req.body.catalog,inventoryName);
});
upstream.get('/login/callback', async (req, res) => {
  let consumedAttempt;
  try {
    const principal = await login.completeLogin(new URL(req.originalUrl, origin).href, state => {
      consumedAttempt = attempts.take(req, state);
      return consumedAttempt;
    });
    if (principal.disabled) return noStore(res).redirect(303, '/account-disabled');

    const reauth = consumedAttempt?.tenantDeletionReauth;
    if (reauth) {
      const current = session.read(req);
      if (!current || current.tenantId !== reauth.tenantId || current.userId !== reauth.userId ||
          sessionKey(current) !== reauth.sessionKey ||
          principal.tenantId !== reauth.tenantId || principal.userId !== reauth.userId ||
          await productionAccountStatus(pool, current) !== 'enabled' || !await admit(pool, current)) {
        return rejected(res);
      }
      const { rowCount: coordinator } = await pool.query(
        'SELECT 1 FROM count_coordinator WHERE tenant_id=$1 AND actor=$2 AND enabled',
        [current.tenantId, current.userId]);
      if (!coordinator) return rejected(res);
      return noStore(res).append('Set-Cookie', session.issue(principal))
        .append('Set-Cookie', contextCookie(principal)).redirect(303, '/admin/delete-inventory');
    }
    if (principal.choices) {
      const state = randomUUID();
      const selection = { ...principal, state, expiresAt: Date.now() + 300000 };
      noStore(res).append('Set-Cookie', selections.put(req, selection));
      return page(res, 200, `<h1>Choose your invitation</h1><form method="post" action="/login/invitation">
        <input type="hidden" name="state" value="${state}">${principal.choices.map((row, i) =>
          `<button name="choice" value="${i}">${escape(row.tenantId)} · ${escape(row.role)}</button>`).join('')}</form>`);
    }
    finishLogin(res, principal);
  } catch {
    if (consumedAttempt?.tenantDeletionReauth) {
      return page(res, 403,
        '<h1>Recent Google sign-in not confirmed</h1>' +
        '<p>Google did not provide a signed, recent <code>auth_time</code>. A new sign-in token alone does not prove that you signed in to Google again.</p>' +
        '<p>Google does not let this app force a Google Account reauthentication. Sign out of Google in this browser, return to the Danger zone, and try again.</p>' +
        '<p>Google Auth Platform must also have Session age claims enabled for this OAuth app.</p>' +
        '<p><a href="/admin/delete-inventory/reauth">Try the Google verification step again</a> · <a href="/admin/delete-inventory">Back</a></p>',
        'danger');
    }
    return rejected(res);
  }
});
// Bypass a previous build's cache-first /index.html on the first page of a
// browser sign-in. Serve the current entry under a network-only URL, then
// restore the normal dashboard URL before React and the shell worker start.
const signedInEntry = (await readFile(new URL('../dist/client/index.html', import.meta.url), 'utf8'))
  .replace('<head>', `<head><script>history.replaceState(null,'','/?signed-in=1#/counts');</script>`);
upstream.get('/signed-in', async (req,res) => {
  const principal = session.read(req);
  if (!principal || await productionAccountStatus(pool, principal) !== 'enabled' ||
      !await admit(pool, principal)) return noStore(res).redirect(303,'/welcome');
  noStore(res).type('html').send(signedInEntry);
});
function finishLogin(res, principal) {
  noStore(res).append('Set-Cookie', session.issue(principal))
    .append('Set-Cookie', contextCookie(principal)).redirect(303, '/signed-in');
}
upstream.post('/login/invitation', express.urlencoded({extended:false, limit:'1kb'}), async (req,res) => {
  if (req.get('origin') !== origin.origin) return rejected(res);
  const selection = selections.take(req, req.body?.state);
  const choice = selection?.choices.find((_, i) => String(i) === req.body?.choice);
  if (!choice || selection.expiresAt <= Date.now()) return rejected(res);
  try {
    const authenticatedAt = Date.now();
    const account = await resolveMembership(pool, selection.identity, undefined, choice);
    if (!account) return rejected(res);
    finishLogin(res, { ...account, authenticatedAt, sessionId: randomUUID() });
  } catch { rejected(res); }
});
// A navigation to the app without a live session goes to sign-in. Once installed, the shell worker
// serves the entry page from its cache and this redirect no longer fires: a client link to /login
// is due after H5-02 merges (it changes the same client files).
upstream.get(['/', '/index.html'], async (req, res, next) => {
  // Only a page navigation is sent to sign-in. The shell worker's install fetch (no cookies, Accept */*) must get
  // the static entry page itself, or the worker never installs and nothing opens offline.
  const mode = req.get('sec-fetch-mode');
  if (mode ? mode !== 'navigate' : !/text\/html/.test(req.get('accept') ?? '')) return next();
  // The signing-out screen reads no account data: it shows with or without a session, then moves on to /welcome.
  if ('signed-out' in req.query) return next();
  const principal = session.read(req);
  try {
    if (principal && await admit(pool, principal)) return next();
  } catch {
    return noStore(res).sendStatus(503);
  }
  noStore(res).redirect(303, '/welcome');
});
// The first page before sign-in (owner request, December 6, 2026). Someone already signed in goes on to their Overview.
upstream.get('/welcome', async (req, res) => {
  const principal = session.read(req);
  try {
    if (principal && await productionAccountStatus(pool, principal) === 'enabled' &&
        await admit(pool, principal)) return noStore(res).redirect(303, '/?signed-in=1#/counts');
  } catch { /* show the page */ }
  noStore(res).type('html').send(welcomePage(iconSvg, registrationEnabled()));
});

// Device enrollment (replaced by the owner's second December 5, 2026 decision: every device is qualified).
// The enrollment routes below still answer existing links; the cookie they set is no longer read.
const deviceCookie = '__Host-spectov-device';
const digest = value => createHash('sha256').update(value).digest('hex');
// Text typed into an admin form but not yet submitted survives leaving the page: it is kept in this tab
// (sessionStorage), restored on return with a note, and cleared once the form is submitted.
const keepDrafts = context => `(() => {
  const context = ${JSON.stringify(context)};
  const current = () => document.cookie.split('; ').includes('__Host-spectov-context=' + context);
  const check = () => { if (!current()) { document.body.hidden = true; location.replace('/welcome'); } };
  addEventListener('focus', check); addEventListener('pageshow', check);
  addEventListener('storage', check); setInterval(check, 1000); check();
  const key = 'spectov-form:' + context + ':' + location.pathname;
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
// The InventoryStocks mark (same as client/icon.tsx), inline so it also shows offline.
const iconSvg = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 64 64\"><rect width=\"64\" height=\"64\" rx=\"15\" fill=\"#1C3A33\"/><path d=\"M31 10 50 20 31 30 12 20Z\" fill=\"#E9A23B\"/><path d=\"M12 20 31 30v23L12 43Z\" fill=\"#D7B07A\"/><path d=\"M50 20 31 30v23l19-10Z\" fill=\"#B5502C\"/><path d=\"m21.5 15 19 10v6.5\" fill=\"none\" stroke=\"#FFF7E8\" stroke-opacity=\".6\" stroke-width=\"3\" stroke-linejoin=\"round\"/><circle cx=\"48\" cy=\"48\" r=\"11\" fill=\"#FFF7E8\"/><path d=\"m43 48 3.5 3.5 6.5-7\" fill=\"none\" stroke=\"#2F6B5A\" stroke-width=\"3.4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></svg>";
const iconUri = 'data:image/svg+xml,' + encodeURIComponent(iconSvg);
// Server-rendered pages (sign-in notices, enrollment, People, Catalog, Devices) share the app's look: the blue header with
// the Coordinator's sections and the round profile button. A page given an active section is a Coordinator page.
const pageStyle = `*{box-sizing:border-box}body{margin:0;font-family:"Segoe UI",system-ui,-apple-system,Arial,sans-serif;color:#2A2621;background:#F4EFE6;font-size:15px;line-height:1.45}
.topbar{position:sticky;top:0;z-index:20;display:flex;align-items:center;gap:1.25rem;min-height:3.75rem;padding:0 max(1rem,calc((100% - 72rem)/2));background:#1C3A33;color:#fff;box-shadow:0 1px 6px rgb(0 0 0/.2)}
.brand{display:inline-flex;align-items:center;gap:.6rem;color:#FFFDF9;text-decoration:none;flex:none}.brand>span{display:flex;flex-direction:column;line-height:1.1}
.brand b{font-size:1.2rem;font-style:italic}.brand small{font-size:.72rem;font-style:italic;color:#EEE7DA;margin-top:.1rem}.brand small i{color:#E9A23B;font-style:normal}
.brand img{border-radius:22%;box-shadow:0 0 0 2px rgb(255 255 255/.25)}
.mainnav{display:flex;gap:.25rem;flex:1;min-width:0;overflow-x:auto;scrollbar-width:none}.mainnav a{display:flex;align-items:center;padding:0 .85rem;min-height:3.75rem;color:#FFFDF9;text-decoration:none;font-weight:500;white-space:nowrap;border-bottom:3px solid transparent;border-top:3px solid transparent;opacity:.92}
.mainnav a:hover{background:rgb(255 255 255/.08);opacity:1}.mainnav a.active{color:#fff;border-bottom-color:#E9A23B;font-weight:700;opacity:1}
.profile-menu{position:relative;margin-left:auto;flex:none}.avatar{display:inline-grid;place-items:center;width:2.4rem;height:2.4rem;padding:0;border-radius:50%;background:#E9A23B;color:#1C3A33;font-weight:800;font-size:.9rem;border:2px solid #FFFDF9;box-shadow:0 1px 4px rgb(0 0 0/.25);cursor:pointer}
.menu{position:absolute;right:0;top:calc(100% + .6rem);width:18rem;background:#FFFDF9;color:#2A2621;border-radius:8px;box-shadow:0 8px 28px rgb(0 0 0/.22);overflow:hidden}
.menu-head{display:flex;gap:.75rem;align-items:center;padding:1rem;background:linear-gradient(135deg,#E4EFE9,#FFFDF9)}.menu-head b{display:block}.menu-head span{display:block;color:#786F64;font-size:.82rem;overflow-wrap:anywhere}
.menu .avatar.large{width:3rem;height:3rem;border-color:#E4EFE9;box-shadow:none;cursor:default}.menu-facts{padding:.3rem 1rem .6rem;border-bottom:1px solid #EEE7DA;font-size:.85rem}
.menu-facts div{display:flex;justify-content:space-between;margin-top:.45rem}.menu-facts span{color:#786F64}.menu a{display:block;padding:.8rem 1rem;color:#2A2621;text-decoration:none;font-weight:500}.menu a:hover{background:#F6F0E5}.menu a.out{color:#B3261E;border-top:1px solid #EEE7DA}
.content{display:flex;flex-direction:column;min-height:calc(100vh - 3.75rem)}main{width:min(100% - 2rem,72rem);margin:1.5rem auto;flex:1}
.plain main{width:min(100% - 2rem,40rem);margin:3rem auto;padding:1.5rem;background:#FFFDF9;border-radius:10px;box-shadow:0 1px 2px rgb(0 0 0/.12)}
footer{display:flex;align-items:center;justify-content:center;gap:.5rem;padding:1.1rem 1.5rem;font-size:.8rem;background:#1C3A33;color:#D5DDD7}
.card{background:#FFFDF9;border-radius:10px;padding:1.15rem 1.3rem;margin-bottom:1rem;box-shadow:0 1px 2px rgb(0 0 0/.12),0 2px 8px rgb(47 107 90 / .05)}
a{color:#2F6B5A}h1{font-size:1.5rem;font-weight:600;margin:0 0 1rem}h2{font-size:1.1rem;font-weight:600;margin:0 0 .3rem}.muted{color:#786F64;font-size:.9rem}
label{display:inline-flex;flex-direction:column;gap:.3rem;margin:.4rem 1rem .4rem 0;font-weight:500;font-size:.88rem;color:#555}label.check{flex-direction:row;align-items:center}
input,textarea,select{font:inherit;color:#2A2621;padding:.6rem .7rem;border:1px solid #E3DACB;border-radius:4px;background:#FFFDF9}input:focus,select:focus,textarea:focus{outline:none;border-color:#2F6B5A;box-shadow:0 0 0 3px rgb(47 107 90 / .15)}textarea{width:100%}
.row{display:flex;flex-wrap:wrap;align-items:flex-end;gap:.25rem}form.inline{display:inline-flex;gap:.4rem;align-items:center;margin:0}
button{font:inherit;padding:.55rem 1rem;background:#B5502C;color:#FFFDF9;border:0;border-radius:8px;cursor:pointer;font-weight:600;font-size:.9rem;box-shadow:0 1px 2px rgb(0 0 0/.18)}
button:hover{background:#94401F}button.secondary{background:#FFFDF9;color:#2F6B5A;border:1px solid #E3DACB;box-shadow:none}button.secondary:hover{background:#E4EFE9}
button.danger{background:#FFFDF9;color:#B3261E;border:1px solid #EBC3BC;box-shadow:none}button.danger:hover{background:#FBE9E6}
table{width:100%;border-collapse:collapse;margin-top:.75rem;font-size:.92rem}th,td{text-align:left;padding:.65rem;border-bottom:1px solid #EEE7DA;vertical-align:middle}
thead th{font-size:.74rem;font-weight:600;text-transform:uppercase;letter-spacing:.06em;color:#786F64;background:#F8F3EA;border-bottom:1px solid #E3DACB}tbody tr:hover{background:#FAF5EC}td.actions{white-space:nowrap}
.count{display:inline-block;min-width:1.6rem;padding:0 .45rem;border-radius:1rem;background:#E4EFE9;color:#2F6B5A;font-size:.8rem;text-align:center;font-weight:700}
.badge{display:inline-block;padding:.12rem .55rem;border-radius:3px;font-size:.74rem;font-weight:700}.badge.joined{background:#E5F1E6;color:#2F6B3F}
.badge.invited{background:#FBEBCF;color:#8A5A12}.badge.disabled{background:#FBE9E6;color:#B3261E}
.chip{display:inline-block;margin:.1rem 0;padding:.15rem .5rem;border-radius:3px;background:#E4EFE9;color:#2F6B5A;font-size:.8rem;font-weight:500}
[role=status]{padding:.7rem .9rem;background:#E5F1E6;border-left:4px solid #3E7C4F;border-radius:4px;color:#2F6B3F}[role=note]{padding:.6rem .9rem;background:#E4EFE9;border-left:4px solid #2F6B5A;border-radius:4px}
.scroll{overflow-x:auto}
@media (max-width:760px){.topbar{flex-wrap:wrap;gap:0 .75rem;padding:.55rem .85rem 0;min-height:0}.mainnav{order:3;flex-basis:100%;margin:.35rem -.85rem 0;padding:0 .4rem}.mainnav a{min-height:2.6rem;padding:0 .7rem}
main{width:calc(100% - 1.2rem);margin:.8rem auto}.card{padding:1rem}label{margin-right:.5rem}.menu{width:min(18rem,calc(100vw - 1.5rem))}}
.backbar{width:min(100% - 2rem,72rem);margin:1rem auto -.6rem}button.back{background:#FFFDF9;color:#1C3A33;border:1px solid #E3DACB;box-shadow:none;padding:.4rem .85rem .4rem .7rem}button.back:hover{background:#E4EFE9}
.lead{margin:-.4rem 0 1rem;color:#5E564C;font-size:1rem}
@media (max-width:640px){.backbar{width:calc(100% - 1.2rem);margin:.7rem auto -.4rem}.mainnav{justify-content:space-between}.mainnav a{flex:1 0 auto;justify-content:center;padding:0 .45rem;font-size:.86rem}
table,table tbody,table tr,table td,table tbody th{display:block;width:100%}table thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
table tbody tr{background:#FFFDF9;border:1px solid #E3DACB;border-radius:10px;padding:.55rem .85rem;margin-bottom:.6rem}tbody tr:hover{background:#FFFDF9}
table tbody th{padding:.25rem 0 .35rem;border:0;font-size:1rem}table td{display:flex;justify-content:space-between;align-items:center;gap:1rem;padding:.35rem 0;border:0;text-align:right}
table td[data-label]::before{content:attr(data-label);flex:none;color:#786F64;font-size:.76rem;font-weight:600;text-transform:uppercase;letter-spacing:.04em;text-align:left}
td.actions{flex-wrap:wrap;justify-content:flex-start;white-space:normal}td.actions::before{flex-basis:100%}form.inline{flex-wrap:wrap}
label{display:flex;width:100%;margin-right:0}input,select{width:100%}.row{flex-direction:column;align-items:stretch}}`;
const sections = [['dashboard', '/#/counts', 'Overview'], ['setup', '/#/setup', 'Counts'], ['reports', '/#/reports', 'Reports'],
  ['people', '/admin/invites', 'People'], ['catalog', '/admin/catalog', 'Catalog'],
  ['danger', '/admin/delete-inventory', 'Danger zone']];
const mainnav = active => `<nav class="mainnav" aria-label="Sections">${sections.map(([id, href, label]) =>
  `<a href="${href}"${id === active ? ' class="active" aria-current="page"' : ''}>${label}</a>`).join('')}</nav>`;
// The profile button reads the signed-in person from /api/me in the browser, like the app's own header.
const profileMenu = `<div class="profile-menu"><button type="button" class="avatar" id="avatar" aria-haspopup="menu" aria-expanded="false" aria-label="Account menu">·</button>
<div class="menu" role="menu" hidden><div class="menu-head"><span class="avatar large" id="avatar2">·</span><div><b id="me-name"></b><span id="me-email"></span></div></div>
<div class="menu-facts"><div><span>Role</span><b id="me-role"></b></div><div><span>Inventory</span><b id="me-org"></b></div></div>
<a role="menuitem" href="/#/profile">Profile and sessions</a><a role="menuitem" class="out" href="/#/profile">Sign out…</a></div></div>`;
const profileScript = context => `(() => {
  const button = document.getElementById('avatar'); if (!button) return;
  const menu = button.nextElementSibling; const set = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
  const roles = { counter: 'Counter', reviewer: 'Reviewer', resolver: 'Conflict resolver', coordinator: 'Coordinator' };
  fetch('/api/me', { cache: 'no-store', headers: { 'x-spectov-context': ${JSON.stringify(context)} } }).then(r => r.ok ? r.json() : null).then(me => { if (!me) return;
    const ini = (me.userId.match(/[a-z0-9]+/gi) || ['?']).slice(0, 2).map(p => p[0]).join('').toUpperCase();
    set('avatar', ini); set('avatar2', ini); set('me-name', me.userId); set('me-email', me.email || ''); set('me-role', roles[me.role] || me.role); set('me-org', me.tenantName || me.tenantId); set('tenant-name', me.tenantName || me.tenantId);
    button.setAttribute('aria-label', 'Account menu for ' + me.userId); }).catch(() => {});
  const show = open => { menu.hidden = !open; button.setAttribute('aria-expanded', String(open)); };
  button.addEventListener('click', () => show(menu.hidden));
  document.addEventListener('mousedown', e => { if (!button.parentElement.contains(e.target)) show(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') show(false); });
})();`;
// Back returns to the previous page of this app, or to the Overview when the page was opened directly.
const backButton = `<div class="backbar"><button type="button" class="back" id="back"><span aria-hidden="true">←</span> Back</button></div>`;
// On phones each table row shows as a card, so every cell carries its column name.
const tableLabels = `(() => {
  const back = document.getElementById('back');
  if (back) back.addEventListener('click', () => { if (document.referrer.startsWith(location.origin) && history.length > 1) history.back(); else location.assign('/#/counts'); });
  for (const table of document.querySelectorAll('table')) {
    const heads = [...table.querySelectorAll('thead th')].map(th => th.textContent.trim());
    for (const row of table.querySelectorAll('tbody tr')) [...row.children].forEach((cell, i) => { if (heads[i] && !cell.hasAttribute('colspan')) cell.setAttribute('data-label', heads[i]); });
  }
})();`;
const footer = `<footer><img src="${iconUri}" width="18" height="18" alt=""> InventoryStocks · Your work saves on this device and follows you to your other devices automatically.</footer>`;
const page = (res, status, body, active) => {
  body = res.locals.context ? body.replace(/<form\b[^>]*method="post"[^>]*>/gi, tag =>
  tag + '<input type="hidden" name="pageContext" value="' + res.locals.context + '">') : body;
  return noStore(res).status(status).type('html')
  .send(`<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#1C3A33"><title>InventoryStocks</title>
<link rel="icon" type="image/svg+xml" href="${iconUri}"><style>${pageStyle}</style>
<header class="topbar"><a class="brand" href="/#/counts"><img src="${iconUri}" width="34" height="34" alt=""><span><b>InventoryStocks</b><small id="tenant-name">Stock counts ✦</small></span></a>${active ? mainnav(active) + profileMenu : ''}</header>
${active ? `<div class="content">${backButton}<main>${body}</main>${footer}</div>` : `<div class="plain"><main>${body}</main></div>`}${res.locals.context && active ? `<script>${keepDrafts(res.locals.context)}</script>` : ''}${active ? `<script>${profileScript(res.locals.context)}</script><script>${tableLabels}</script>` : ''}`);
};
const liveSession = async req => {
  const principal = session.read(req);
  if (!principal || await productionAccountStatus(pool, principal) !== 'enabled') return null;
  return await admit(pool, principal) ? principal : null;
};

const deletionCoordinator = coordinatorOf(pool, liveSession);
upstream.get('/admin/delete-inventory/reauth', async (req, res) => {
  const principal = await deletionCoordinator(req).catch(() => null);
  if (!principal) return page(res, 403, '<h1>Access denied</h1><p>Only a signed-in Coordinator can verify their Google account.</p>');
  if (hasFreshAuthentication(principal)) return noStore(res).redirect(303, '/admin/delete-inventory');
  return page(res, 200,
    '<h1>Verify your Google account</h1>' +
    '<p>Google does not allow this app to force a fresh Google Account sign-in while your Google browser session is still active.</p>' +
    '<ol><li>In this same browser, sign out of your Google account. Keep this InventoryStocks tab open.</li>' +
    '<li>Return here and select <b>Continue with Google</b>.</li>' +
    '<li>Sign in to the Google account that is the Coordinator of this inventory.</li></ol>' +
    '<p>We verify Google\'s signed <code>auth_time</code> claim. Selecting an already signed-in account is not enough.</p>' +
    '<form method="post" action="/admin/delete-inventory/reauth"><button type="submit">I have signed out of Google — continue</button></form>' +
    '<p><a href="/admin/delete-inventory">Cancel</a></p>',
    'danger');
});
upstream.post('/admin/delete-inventory/reauth', async (req, res) => {
  if (req.get('origin') !== origin.origin) return page(res, 403, '<h1>Request refused</h1>');
  const principal = await deletionCoordinator(req).catch(() => null);
  if (!principal) return page(res, 403, '<h1>Access denied</h1>');
  if (hasFreshAuthentication(principal)) return noStore(res).redirect(303, '/admin/delete-inventory');
  try {
    const { authorizationUrl, attempt } = await login.beginLogin({ requireRecentAuth: true });
    attempt.tenantDeletionReauth = {
      tenantId: principal.tenantId,
      userId: principal.userId,
      sessionKey: sessionKey(principal)
    };
    return noStore(res).append('Set-Cookie', attempts.put(req, attempt)).redirect(303, authorizationUrl.href);
  } catch {
    return noStore(res).sendStatus(503);
  }
});

registerInvitePage(upstream, { pool, origin, liveSession, page });
registerTenantDeletionRoutes(upstream, {
  pool, origin, liveSession, page, clearSession: () => session.clear()
});
registerDevicePage(upstream, { pool, origin, liveSession, page });
registerCatalogPage(upstream, { pool, origin, liveSession, page });
registerWorkspace(upstream, { pool, origin, liveSession });
registerEditor(upstream, { pool, origin, liveSession });
registerPeople(upstream, { pool, liveSession, origin });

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
// Owner decision, December 5, 2026 (second, replacing the Laptop A / Tablet B policy): every signed-in device
// gets the same 24-hour offline lease, with the unchanged lease, revocation, recovery and conflict rules. No
// device needs enrolling. The enrollment routes stay only so existing links answer; they no longer change anything.
const qualified = () => true;
// Owner decisions, December 5, 2026 (third): 7-day sign-in with a 24-hour lease from the last server contact,
// no fresh sign-in after a Return, and a reason for any variance at Record Count (server/policy.ts).
hostedPolicy.enabled = true;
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
console.log('InventoryStocks HTTPS foundation listening');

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
