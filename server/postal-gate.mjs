// Psycho: the sign-in gate for the Postal edition (/postal/).
//
// The Postal edition plays the original game's own data, which only the site's admin may use, so
// nginx asks this server about every /postal/ request (auth_request). Sign-in is danceparty.games'
// own log-in: the hub shares its session cookie (dpg_session) with its subdomains, and its
// GET /auth/admin answers 200 for an admin (ADMIN_USERNAMES on the hub), 403 for other members and
// a redirect to log in for everyone else. This server asks it with the visitor's cookie.
//
//   GET /_check   (internal) 204 for an admin, else 403
//   GET /_login   (internal) where a refused request goes: to the hub's log-in (back to the page
//                 asked for afterwards), or "admins only" for a member who isn't one
//
// Plain Node, no dependencies. Listens on 127.0.0.1:${POSTAL_GATE_PORT:-8082}.
//
//   DPG_ORIGIN   the hub, e.g. https://danceparty.games

import http from 'node:http';
import crypto from 'node:crypto';

const PORT = Number(process.env.POSTAL_GATE_PORT || 8082);
const HUB = (process.env.DPG_ORIGIN || '').replace(/\/$/, '');
const COOKIE = 'dpg_session';
// An admin's answer is kept briefly, so a page load doesn't ask the hub once per file.
const CACHE_MS = 60 * 1000;

if (!/^https?:\/\/[^/]+$/.test(HUB)) {
  console.error('postal-gate: DPG_ORIGIN (e.g. https://danceparty.games) is required');
  process.exit(1);
}

function log(...a) { console.log(new Date().toISOString(), 'postal-gate:', ...a); }

function sessionCookie(req) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === COOKIE && rest.length) return rest.join('=');
  }
  return undefined;
}

const admins = new Map();   // sha256(session) -> expiry (ms)

// 'admin', 'member' (signed in, not an admin), 'signed_out' or 'error' (fails closed).
async function ask(req) {
  const session = sessionCookie(req);
  if (!session) return 'signed_out';
  const key = crypto.createHash('sha256').update(session).digest('hex');
  const now = Date.now();
  if ((admins.get(key) || 0) > now) return 'admin';
  try {
    const res = await fetch(`${HUB}/auth/admin`, {
      headers: { Cookie: `${COOKIE}=${session}` },
      redirect: 'manual',
      signal: AbortSignal.timeout(5000)
    });
    if (res.status === 200) {
      for (const [k, exp] of admins) if (exp <= now) admins.delete(k);
      admins.set(key, now + CACHE_MS);
      return 'admin';
    }
    if (res.status === 403) return 'member';
    if (res.status >= 300 && res.status < 400) return 'signed_out';
    log(`hub answered ${res.status}`);
    return 'error';
  } catch (err) {
    log(`could not reach the hub: ${err.message}`);
    return 'error';
  }
}

// This site's own address, as the browser sees it (nginx passes the proxy's headers on).
function selfOrigin(req) {
  const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
  return `${proto === 'https' ? 'https' : 'http'}://${req.headers.host}`;
}

// Only paths inside the Postal edition, so the way back can't lead elsewhere.
function postalPath(uri) {
  return typeof uri === 'string' && /^\/postal\/[^\s\\]*$/.test(uri) ? uri : '/postal/';
}

function send(res, status, headers = {}, body = '') {
  res.writeHead(status, { 'Cache-Control': 'no-store', ...headers });
  res.end(body);
}

const text = { 'Content-Type': 'text/plain; charset=utf-8' };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://gate');

  if (url.pathname === '/_check') return send(res, (await ask(req)) === 'admin' ? 204 : 403);

  if (url.pathname === '/_login') {
    const answer = await ask(req);
    if (answer === 'member') return send(res, 403, text, 'The Postal edition is for the site admin only.\n');
    if (answer === 'error') return send(res, 503, text, 'Sign-in is unavailable right now. Try again in a minute.\n');
    if (answer === 'admin') return send(res, 302, { Location: postalPath(req.headers['x-original-uri']) });
    const back = selfOrigin(req) + postalPath(req.headers['x-original-uri']);
    return send(res, 302, { Location: `${HUB}/login?next=${encodeURIComponent(back)}` });
  }

  send(res, 404);
});

server.listen(PORT, '127.0.0.1', () => log(`listening on 127.0.0.1:${PORT}, asking ${HUB}/auth/admin`));
