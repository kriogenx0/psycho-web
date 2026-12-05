// Psycho: the sign-in gate for the Postal edition (/postal/).
//
// The Postal edition plays the original game's own data, which only the site's admin may use, so
// nginx asks this server about every /postal/ request (auth_request). Sign-in is danceparty.games'
// own log-in: with no valid session here, the browser goes to the hub's /auth/handoff, which sends
// a signed-in admin back to /postal/_signin with a short-lived pass signed with the shared secret
// (DPG_HANDOFF_SECRET here, HANDOFF_SECRET on the hub; see the hub's server/services/handoff.ts).
// This server checks the pass and keeps its own signed session cookie, scoped to /postal/.
//
//   GET /_check            (internal) 204 with a valid session, else 403
//   GET /_login            (internal) 302 to the hub's handoff, back to the page asked for
//   GET /postal/_signin    ?dpg_token=<pass>&next=<path>: checks the pass, sets the session
//
// Plain Node, no dependencies. Listens on 127.0.0.1:${POSTAL_GATE_PORT:-8082}.
//
//   DPG_ORIGIN           the hub, e.g. https://danceparty.games
//   DPG_HANDOFF_SECRET   shared with the hub (at least 32 characters)

import http from 'node:http';
import crypto from 'node:crypto';

const PORT = Number(process.env.POSTAL_GATE_PORT || 8082);
const HUB = (process.env.DPG_ORIGIN || '').replace(/\/$/, '');
const SECRET = process.env.DPG_HANDOFF_SECRET || '';
const COOKIE = 'psycho_postal';
const SESSION_SECONDS = 12 * 60 * 60;

if (!HUB || SECRET.length < 32) {
  console.error('postal-gate: DPG_ORIGIN and DPG_HANDOFF_SECRET (32+ characters) are required');
  process.exit(1);
}

function log(...a) { console.log(new Date().toISOString(), 'postal-gate:', ...a); }

function hmac(purpose, payload) {
  return crypto.createHmac('sha256', SECRET).update(`${purpose}.${payload}`).digest('base64url');
}

function sameSignature(a, b) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// "<base64url JSON>.<signature>" signed for `purpose`, or undefined.
function readSigned(purpose, token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 2 || !sameSignature(hmac(purpose, parts[0]), parts[1])) return undefined;
  try { return JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')); } catch { return undefined; }
}

function writeSigned(purpose, data) {
  const payload = Buffer.from(JSON.stringify(data)).toString('base64url');
  return `${payload}.${hmac(purpose, payload)}`;
}

const now = () => Math.floor(Date.now() / 1000);

// Passes already used, so one can't be replayed (they expire within 2 minutes anyway).
const usedPasses = new Map();
function useOnce(jti, exp) {
  const t = now();
  for (const [id, e] of usedPasses) if (e < t) usedPasses.delete(id);
  if (typeof jti !== 'string' || !jti || usedPasses.has(jti)) return false;
  usedPasses.set(jti, exp);
  return true;
}

function readCookie(req, name) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return rest.join('=');
  }
  return undefined;
}

function session(req) {
  const s = readSigned('psycho-postal-session', readCookie(req, COOKIE));
  return s && typeof s.sub === 'string' && s.exp > now() ? s : undefined;
}

// This site's own address, as the browser sees it (nginx passes the proxy's headers on).
function selfOrigin(req) {
  const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
  return `${proto === 'https' ? 'https' : 'http'}://${req.headers.host}`;
}

// Only paths inside the Postal edition, so ?next= can't send people elsewhere.
function safeNext(next) {
  return typeof next === 'string' && /^\/postal\/[^\s\\]*$/.test(next) && !next.startsWith('/postal/_signin') ? next : '/postal/';
}

function send(res, status, headers = {}, body = '') {
  res.writeHead(status, { 'Cache-Control': 'no-store', ...headers });
  res.end(body);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', 'http://gate');

  if (url.pathname === '/_check') return send(res, session(req) ? 204 : 403);

  if (url.pathname === '/_login') {
    const back = `${selfOrigin(req)}/postal/_signin?next=${encodeURIComponent(safeNext(req.headers['x-original-uri']))}`;
    return send(res, 302, { Location: `${HUB}/auth/handoff?return=${encodeURIComponent(back)}` });
  }

  if (url.pathname === '/postal/_signin') {
    const origin = selfOrigin(req);
    const pass = readSigned('dpg-handoff', url.searchParams.get('dpg_token'));
    if (!pass || pass.adm !== true || pass.aud !== origin || !(pass.exp >= now()) || typeof pass.sub !== 'string' || !useOnce(pass.jti, pass.exp)) {
      log('refused a sign-in pass');
      return send(res, 403, { 'Content-Type': 'text/plain; charset=utf-8' }, 'That sign-in didn’t work. Open /postal/ again to retry.\n');
    }
    const value = writeSigned('psycho-postal-session', { sub: pass.sub, exp: now() + SESSION_SECONDS });
    const secure = origin.startsWith('https:') ? '; Secure' : '';
    log(`signed in ${pass.sub}`);
    return send(res, 303, {
      Location: safeNext(url.searchParams.get('next')),
      'Set-Cookie': `${COOKIE}=${value}; Path=/postal/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_SECONDS}${secure}`,
      'Referrer-Policy': 'no-referrer'
    });
  }

  send(res, 404);
});

server.listen(PORT, '127.0.0.1', () => log(`listening on 127.0.0.1:${PORT}, signing in through ${HUB}`));
