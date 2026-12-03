#!/usr/bin/env node
// GSF-E's sign-in and account, for the person, in chat: the plugin's signin skill runs it, from any folder. One sign-in
// per computer for each GSF-E service, kept in the person's own folder (sign-in-store.js), never in a project. The
// GSF-E Terms are accepted (or declined) on the GSF-E service's own page in the browser, never in chat.
//   node signin.js status                  whether this computer is signed in to the service and has accepted its current
//                                          Terms (no pop-up)
//   node signin.js start --name "<name>"   a WorkOS page opens in the browser with the code filled in, for the display
//                                          name the person chose; the code is said here too, for the person to check
//                                          (a pop-up when the address is not GSF-E's own); --again: a new sign-in
//   node signin.js wait                    wait for the person to click Confirm there (100 seconds at a time: run it
//                                          again while it says it is still waiting); then, when the service says the
//                                          Terms are needed, their page opens in the browser
//   node signin.js terms                   open the GSF-E Terms page (<service>/signup) in the browser, when they are needed
//   node signin.js terms --wait            wait for the person's answer there (100 seconds at a time; 15 minutes in all)
//   node signin.js whoami                  this computer's GSF-E id and display name (no pop-up: nothing changes)
//   node signin.js name "<new name>" | sign-out | close-account     each with a pop-up
// Which service: --server <address> (an address the person named), else GSF-E's own. Nothing else picks it: no
// setting, and no project's file. The service decides who may sign up (its Terms page); this only opens it and waits.
// GSF_E_BROWSER=none opens no browser (tests). Needs Node 18 or later; uses nothing outside Node itself.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./sign-in-store.js');

const PRODUCTION = store.PRODUCTION;
const PLUGIN = (() => { try { return String(JSON.parse(fs.readFileSync(path.join(__dirname, '..', '.claude-plugin', 'plugin.json'), 'utf8')).version || ''); } catch { return ''; } })();
const oneLine = (t) => String(t).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').trim();
const say = (m) => console.log(m);
const opt = (args, name) => { const i = args.indexOf(`--${name}`); return i >= 0 && i + 1 < args.length ? args[i + 1] : undefined; };
const WAIT_S = () => { const n = Number(process.env.GSF_E_SIGN_IN_WAIT_SECONDS); return Number.isFinite(n) && n > 0 ? n : 100; };

// The service address this run is for: --server (an address the person named), else GSF-E's own. A setting
// (GSF_E_SERVER) and a folder's .gsf-e/project.json are never read here: a repository can set both. { address, from,
// named }; address null when what is named is not one
function addressFor({ args = [] } = {}) {
  const named = opt(args, 'server');
  if (named !== undefined) return { address: store.addressOf(named), from: 'server', named };
  return { address: PRODUCTION, from: 'default', named: PRODUCTION };
}
const resourceFits = store.resourceFits;
// A display name, by the GSF-E service's own rule (its X-GSF-E-Name, and the name a project's record keeps): 1 to 60
// characters once trimmed, on one line, with no control or text-direction character, whole Unicode (no half of a
// character pair, which no header can carry), and not "a closed account"
const NAME_CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/;
const wellFormed = (t) => (typeof t.isWellFormed === 'function' ? t.isWellFormed() : !/[\ud800-\udfff]/.test(t.replace(/[\ud800-\udbff][\udc00-\udfff]/g, '')));
const nameOk = (n) => { if (typeof n !== 'string') return false; const t = n.trim(); return t.length >= 1 && t.length <= 60 && wellFormed(t) && !NAME_CONTROL.test(t) && t.toLowerCase() !== 'a closed account'; };
// a page the browser may open: https, or http on this computer; nothing a shell could read as more than one word
function pageOk(url) {
  let u;
  try { u = new URL(String(url)); } catch { return null; }
  if (u.username || u.password) return null;
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && store.isLoopback(`${u.protocol}//${u.host}`))) return null;
  const href = u.href;
  return href.length <= 2048 && !/[\s"'`<>\\^|]/.test(href) ? href : null;
}
// Opens the page in the person's browser, with no shell in between (on Windows, rundll32 hands it to the default
// browser as one argument, so & or a quote in it is never a command). False when it was not opened
function openPage(url) {
  if (/^(none|off|no|0)$/i.test(String(process.env.GSF_E_BROWSER || ''))) return false;
  const href = pageOk(url);
  if (!href) return false;
  const { spawn } = require('child_process');
  const [cmd, args] = process.platform === 'win32'
    ? [path.join(process.env.SystemRoot || process.env.windir || 'C:\\Windows', 'System32', 'rundll32.exe'), ['url.dll,FileProtocolHandler', href]]
    : process.platform === 'darwin' ? ['open', [href]] : ['xdg-open', [href]];
  try { const p = spawn(cmd, args, { stdio: 'ignore', detached: true, windowsHide: true, shell: false }); p.on('error', () => {}); p.unref(); return true; } catch { return false; }
}

// ---------- plain words when something cannot be reached (never "fetch failed") ----------
class Unreachable extends Error { constructor(message) { super(message); this.name = 'Unreachable'; } }
const SERVICE_DOWN = (address, what) => new Unreachable(`Couldn't reach the GSF-E service${address === PRODUCTION ? '' : ` at ${address}`}, so ${what}. Please try again in a minute.`);
const SIGN_IN_DOWN = (what) => new Unreachable(`Couldn't reach the GSF-E sign-in service, so ${what}. Please try again in a minute.`);

// one call to the service: { status, body }; with a token when this computer is signed in to it
async function call(address, method, p, body, { auth = true, what = 'nothing was done' } = {}) {
  const headers = { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(PLUGIN ? { 'X-GSF-E-Plugin': PLUGIN } : {}) };
  let b = null;
  if (auth) b = await store.bearer(address);
  if (b) { headers.Authorization = `Bearer ${b.token}`; if (b.name) headers['X-GSF-E-Name'] = encodeURIComponent(b.name); }
  else if (auth) headers['X-GSF-E-Account'] = process.env.GSF_E_ACCOUNT || 'demo';
  let r;
  try { r = await fetch(`${address}${p}`, { method, headers, body: body ? JSON.stringify(body) : undefined, redirect: 'error', signal: AbortSignal.timeout(20000) }); } catch { throw SERVICE_DOWN(address, what); }
  let data = null;
  try { data = JSON.parse(await r.text()); } catch { /* not the service's */ }
  return { status: r.status, body: data && typeof data === 'object' ? data : {}, retryAfter: r.headers.get('retry-after') };
}
const said = (r, fallback) => (typeof r.body.error === 'string' && r.body.error ? oneLine(r.body.error).slice(0, 600) : fallback);
const later = (r) => (Number(r.retryAfter) > 0 ? `in ${Number(r.retryAfter)} seconds` : 'in a minute');
// the service's sign-in (GET /): { issuer, clientId, resource } or null in the simulation (no sign-in)
async function signInOf(address, what) {
  const r = await call(address, 'GET', '/', null, { auth: false, what });
  if (r.status === 503 || r.status === 429) throw new Unreachable(`The GSF-E service is busy right now, so ${what}. Please try again ${later(r)}.`);
  if (r.status !== 200) throw new Unreachable(`The GSF-E service${address === PRODUCTION ? '' : ` at ${address}`} didn't answer as it should (HTTP ${r.status}), so ${what}. Please try again in a minute.`);
  const s = r.body.signIn;
  if (!s || s.mode !== 'workos') return null;
  return { issuer: s.issuer, clientId: s.deviceClientId, resource: s.resource };
}
// Where this computer's sign-in stands with the GSF-E Terms, as the service says (GET /kit/terms with its token: the
// Terms in effect, the sign-up page's address, signUp, and the account's standing, account: { status, until,
// answeredAt, reason }). status: 'accepted' (the Terms in effect), 'update' (an earlier version: its last day is until),
// 'needed' (never accepted), 'declined' (said no to the version in effect: the account kept), 'refused' (not offered
// to them: kept, and blocked; reason says why), 'closed' (no such account: deleted after a first sign-up said no or was
// refused, or closed), 'unknown' (the service could not look just now: ask again). Returned as { version, url, page,
// status, until, answeredAt, reason, needed }, or { busy } (try again), or { signedOut } (the token is not taken)
async function termsOf(address, what = 'nothing was checked') {
  const r = await call(address, 'GET', '/kit/terms', null, { what });
  if (r.status === 503 || r.status === 429) return { busy: true, retry: later(r) };
  if (r.status === 401) return { signedOut: true, error: said(r, '') };
  // (a sign-in the service refuses outright, such as an impersonated one: said in its words)
  if (r.status === 403) return { refusedCall: true, error: said(r, 'the GSF-E service refused this sign-in.') };
  const t = r.body;
  if (r.status !== 200 || typeof t.version !== 'string') throw new Unreachable(`The GSF-E service${address === PRODUCTION ? '' : ` at ${address}`} didn't say where your GSF-E Terms stand (HTTP ${r.status}), so ${what}. Please try again in a minute.`);
  const a = t.account && typeof t.account === 'object' ? t.account : null;
  const known = ['accepted', 'update', 'needed', 'declined', 'refused', 'closed', 'unknown'];
  let status = a && known.includes(a.status) ? a.status : null;
  // (a service that does not say: the Terms claim this computer's token carries tells)
  if (!status) { const claim = claimOf((await store.bearer(address) || {}).token); status = claim === t.version ? 'accepted' : claim ? 'update' : 'needed'; }
  const text = (v, n) => (typeof v === 'string' && v ? oneLine(v).slice(0, n) : null);
  if (status === 'unknown') return { busy: true, retry: 'in a moment', version: t.version };
  const id = a && typeof a.id === 'string' && /^user_[A-Za-z0-9]{1,64}$/.test(a.id) ? a.id : null;
  return { version: t.version, url: t.url, page: pageFor(address, t.signUp, id), status, until: text(a && a.until, 40), counts: !(a && a.counts === false), answeredAt: text(a && a.answeredAt, 40), reason: text(a && a.reason, 40), needed: status !== 'accepted' };
}
const claimOf = (token) => { const c = store.claimsOf(token); return c && typeof c['urn:gsf-e:terms'] === 'string' ? c['urn:gsf-e:terms'] : ''; };
// The Privacy Notice's link, given before a sign-in starts (the owner, 2026-11-18; Privacy Notice, section 3): signing in
// makes an account at WorkOS, with the person's email address and name, before the sign-up page. The link the service
// names (GET /kit/terms, an open call), else GSF-E's own
const PRIVACY = 'https://aiforproducts.in/legal/privacy/';
async function privacyOf(address) {
  try { const r = await call(address, 'GET', '/kit/terms', null, { auth: false }); return (r.status === 200 && typeof r.body.privacyUrl === 'string' && pageOk(r.body.privacyUrl)) || PRIVACY; } catch { return PRIVACY; }
}
const PRIVACY_WHY = 'signing in makes an account at WorkOS, GSF-E\'s sign-in service, with your email address and name; if you don\'t finish signing up, it is deleted after 7 days';
// The sign-up page to open: the one the service names (signUp) when it is on the service's own address (a service on
// this computer may name itself by another loopback name, on the same port), else <service>/signup; never a page
// elsewhere, so a service never sends the person's browser to another site. With ?for=<this account> (the page refuses
// another account signed in in that browser) and &plugin=<this plugin's version> (kept with the acceptance)
function pageFor(address, named, id) {
  let base = pageOk(`${address}/signup`);
  const p = typeof named === 'string' ? pageOk(named) : null;
  if (p) {
    try {
      const a = new URL(address), u = new URL(p);
      if (u.origin === a.origin || (store.isLoopback(a.origin) && store.isLoopback(u.origin) && u.protocol === a.protocol && u.port === a.port)) base = p;
    } catch { /* not one */ }
  }
  if (!base) return null;
  const u = new URL(base);
  if (id) u.searchParams.set('for', id);
  if (/^\d+\.\d+\.\d+$/.test(PLUGIN)) u.searchParams.set('plugin', PLUGIN);
  return pageOk(u.href);
}
// after a sign-in or an acceptance in the middle of a session, in a GSF-E project: the connection signed in when the
// session began, so it reconnects only in a new one
function reconnectLine() {
  try { if (fs.existsSync(path.join(process.cwd(), '.gsf-e', 'project.json'))) return 'This folder is a GSF-E project: please close Claude Code and open it again here, so GSF-E reconnects with your sign-in.'; } catch { /* not one */ }
  return null;
}
const sayReconnect = () => { const l = reconnectLine(); if (l) say(l); };

// ---------- what is waiting (a device sign-in, or the Terms page), beside the store, user-only ----------
const pendingFile = () => path.join(store.dirOf(), 'sign-in-pending.json');
function readPending(kind) {
  try { const p = JSON.parse(fs.readFileSync(pendingFile(), 'utf8')); if (!p || typeof p !== 'object') return null; return kind === 'terms' ? (p.kind === 'terms' && typeof p.address === 'string' ? p : null) : (typeof p.deviceCode === 'string' ? p : null); } catch { return null; }
}
function writePending(p) {
  fs.mkdirSync(store.dirOf(), { recursive: true, mode: 0o700 });
  const tmp = `${pendingFile()}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(p, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
  fs.renameSync(tmp, pendingFile());
}
const dropPending = () => { try { fs.rmSync(pendingFile(), { force: true }); } catch { /* gone */ } };

const form = async (url, fields, ms = 15000) => {
  const r = await fetch(url, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(ms), headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: new URLSearchParams(fields).toString() });
  let b = null;
  try { b = await r.json(); } catch { /* below */ }
  return { status: r.status, body: b && typeof b === 'object' ? b : {} };
};
// the sign-in service's device and token endpoints, from its own metadata, on its own address
async function endpointsOf(issuer) {
  const base = store.addressOf(issuer);
  let r, m = null;
  try { r = await fetch(`${base}/.well-known/oauth-authorization-server`, { redirect: 'error', signal: AbortSignal.timeout(15000) }); m = await r.json().catch(() => null); } catch { throw SIGN_IN_DOWN('nothing was started'); }
  const own = (u) => { const a = store.addressOf(u); return a && new URL(a).origin === new URL(base).origin ? a : null; };
  const device = m && own(m.device_authorization_endpoint), token = m && own(m.token_endpoint);
  if (!r.ok || !device || !token) throw new Unreachable(`The GSF-E sign-in service didn't name its sign-in page as it should, so nothing was started. Please try again in a minute.`);
  return { device, token };
}

async function startSignIn(address, args) {
  const name = opt(args, 'name');
  if (!nameOk(name)) { say('GSF-E: sign-in needs the display name the person chose (1 to 60 characters on one line, with no special characters), so nothing was started: ask them for one, then start again with it.'); return 1; }
  const s = await signInOf(address, 'nothing was started');
  if (!s) { say(`The GSF-E service at ${address} is the local simulation: it has no sign-in, so there is nothing to sign in to.`); return 0; }
  if (store.entryFor(address) && !args.includes('--again')) {
    try { const b = await store.bearer(address); if (b) { say(`This computer is already signed in to GSF-E as ${oneLine(b.name || b.account)} (GSF-E id ${b.account}).`); return afterSignIn(address, false); } } catch { /* ended: sign in again */ }
  }
  const issuer = store.addressOf(s.issuer), resource = store.addressOf(s.resource);
  if (!issuer || typeof s.clientId !== 'string' || !/^[\w.-]{1,200}$/.test(s.clientId) || !resource) { say(`GSF-E: the service at ${address} named a sign-in GSF-E cannot use, so nothing was started.`); return 1; }
  // a sign-in meant for another service is never started: its token would be sent here
  if (!resourceFits(resource, address)) { say(`GSF-E: the service at ${address} asked for a sign-in meant for another service (${resource}), so nothing was started. Its token would go to ${address}, which it is not for.`); return 1; }
  const ep = await endpointsOf(issuer);
  const privacy = await privacyOf(address);
  let d;
  try { d = await form(ep.device, { client_id: s.clientId, scope: 'openid profile offline_access', resource }); } catch { throw SIGN_IN_DOWN('nothing was started'); }
  const b = d.body;
  if (d.status !== 200 || typeof b.device_code !== 'string' || typeof b.user_code !== 'string' || !/^[A-Za-z0-9-]{4,20}$/.test(b.user_code)) {
    say(`GSF-E: the GSF-E sign-in service didn't start a sign-in just now (${oneLine(b.error || `HTTP ${d.status}`).slice(0, 80)}), so nothing was started. Please try again in a minute.`);
    return 1;
  }
  const page = pageOk(b.verification_uri_complete) || pageOk(b.verification_uri);
  const plain = pageOk(b.verification_uri) || page;
  if (!page) { say('GSF-E: the sign-in service named a sign-in page GSF-E will not open, so nothing was started.'); return 1; }
  const expires = Date.now() + Math.min(Number.isFinite(b.expires_in) ? b.expires_in : 600, 1800) * 1000;
  writePending({ address, issuer, clientId: s.clientId, audience: resource, token: ep.token, deviceCode: b.device_code, userCode: b.user_code, interval: Math.min(Math.max(Number.isFinite(b.interval) ? b.interval : 5, 1), 60), expires, name: name.trim(), page });
  // (the Privacy Notice first: the person reads it before they sign in on the WorkOS page)
  say(`Before you sign in: GSF-E's Privacy Notice (${privacy}) says what GSF-E keeps about you and why. In short, ${PRIVACY_WHY}.`);
  const opened = openPage(page);
  // (the code is said here as well as filled in on the page: the person checks the two match before Confirm, so a page
  // someone else started never gets their sign-in)
  say(`${opened ? 'A WorkOS page has opened in your browser' : `Open this WorkOS page in your browser: ${page}`}. Your code is ${b.user_code}: check that the page shows this same code before you click Confirm. If it shows another code, don't confirm: close the page and tell me. Sign in with Google or GitHub, then click Confirm.${opened ? ` (If no page opened, it is ${plain}, and the code is ${b.user_code}.)` : ''}`);
  say(`Next: wait for the person to confirm (node signin.js wait). The code works for ${Math.round((expires - Date.now()) / 60000)} minutes.`);
  return 0;
}

async function waitSignIn() {
  const p = readPending();
  if (!p) { say('GSF-E: no sign-in is waiting on this computer: start one first.'); return 1; }
  const until = Math.min(p.expires, Date.now() + WAIT_S() * 1000);
  let interval = p.interval;
  let t = null, misses = 0;
  for (;;) {
    if (Date.now() >= p.expires) { dropPending(); say('GSF-E: the sign-in code ran out before it was confirmed, so nothing was kept. Start the sign-in again.'); return 1; }
    let r;
    try { r = await form(p.token, { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: p.deviceCode, client_id: p.clientId }); misses = 0; } catch { r = { status: 0, body: {} }; misses++; }
    const err = r.body.error;
    if (r.status === 200 && typeof r.body.access_token === 'string') { t = r.body; break; }
    if (err === 'slow_down') interval += 5; // (RFC 8628: five seconds more between polls from now on)
    else if (err === 'access_denied') { dropPending(); say('GSF-E: the sign-in was declined on the WorkOS page, so nothing was kept.'); return 1; }
    else if (err === 'expired_token') { dropPending(); say('GSF-E: the sign-in code ran out before it was confirmed, so nothing was kept. Start the sign-in again.'); return 1; }
    else if (err && err !== 'authorization_pending') { dropPending(); say(`GSF-E: the sign-in service ended this sign-in (${oneLine(err).slice(0, 60)}), so nothing was kept. Start it again.`); return 1; }
    if (Date.now() + interval * 1000 >= until) {
      writePending({ ...p, interval });
      say(misses ? 'Couldn\'t reach the GSF-E sign-in service just now; the sign-in is still waiting. Wait again (the same command) in a minute.' : 'Still waiting for the person to click Confirm on the WorkOS page. When they have, wait again (the same command).');
      return 3;
    }
    await new Promise((res) => setTimeout(res, interval * 1000));
  }
  dropPending();
  // WorkOS's device-code grant ignores the resource (Staging, 2026-11-19): its token's aud is the WorkOS environment,
  // not this service. That token is never kept nor sent: its refresh token is swapped at once for one naming the service
  const first = store.claimsOf(t.access_token);
  if (first && typeof t.refresh_token === 'string' && !store.goesTo(t.access_token, p.address, { account: first.sub, audience: p.audience })) {
    let r;
    try { r = await form(p.token, { grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id: p.clientId, resource: p.audience }); } catch { r = { status: 0, body: {} }; }
    if (r.status !== 200 || typeof r.body.access_token !== 'string') {
      await form(store.addressOf(p.issuer) + '/oauth2/revoke', { token: t.refresh_token, token_type_hint: 'refresh_token', client_id: p.clientId }, 5000).catch(() => null);
      say(`GSF-E: the sign-in service did not give a sign-in for ${p.address} just now${r.body.error ? ` (${oneLine(r.body.error).slice(0, 60)})` : ''}, so nothing was kept. Start the sign-in again.`);
      return 1;
    }
    t = { ...r.body, refresh_token: typeof r.body.refresh_token === 'string' && r.body.refresh_token ? r.body.refresh_token : t.refresh_token };
  }
  const c = store.claimsOf(t.access_token);
  const entry = { issuer: p.issuer, clientId: p.clientId, audience: p.audience, account: c && c.sub, name: p.name, accessToken: t.access_token,
    accessExpires: c && Number.isFinite(c.exp) ? c.exp : Math.floor(Date.now() / 1000) + (Number.isFinite(t.expires_in) ? t.expires_in : 300),
    refreshToken: typeof t.refresh_token === 'string' ? t.refresh_token : undefined, signedIn: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z') };
  const revoke = () => (entry.refreshToken ? form(store.addressOf(p.issuer) + '/oauth2/revoke', { token: entry.refreshToken, token_type_hint: 'refresh_token', client_id: p.clientId }, 5000).catch(() => null) : null);
  // a token for another service, or not a person's, is never kept (and its sign-in is ended at once)
  if (!c || typeof c.sub !== 'string' || !/^user_[A-Za-z0-9]{1,64}$/.test(c.sub)) { await revoke(); say('GSF-E: the sign-in that came back is not a person\'s GSF-E account, so it was not kept.'); return 1; }
  if (!store.goesTo(entry.accessToken, p.address, entry)) { await revoke(); say(`GSF-E: the sign-in that came back is for another service (${oneLine([].concat(c.aud).join(', ')).slice(0, 200)}), not ${p.address}, so it was not kept.`); return 1; }
  const before = store.entryFor(p.address);
  if (before && before.account !== entry.account) await store.signOut(p.address).catch(() => null);
  await store.save(p.address, entry);
  say(`Signed in to GSF-E as ${oneLine(entry.name)} (GSF-E id ${entry.account}). This computer stays signed in: other projects here use the same sign-in.`);
  return afterSignIn(p.address, true);
}
// what comes after a sign-in: the Terms page in the browser when the service says they are needed, else nothing
async function afterSignIn(address, fresh) {
  let t;
  try { t = await termsOf(address, 'the GSF-E Terms were not checked yet'); } catch (e) { say(e.message); return 1; }
  if (t.busy) { say(`The GSF-E service is busy right now, so the GSF-E Terms were not checked yet. Please try again ${t.retry} (say "accept the GSF-E Terms").`); return 1; }
  if (t.signedOut) { say(`GSF-E: the GSF-E service did not take this computer's sign-in just now. ${t.error ? `${t.error.replace(/^GSF-E: /, '')} ` : ''}Start the sign-in again.`); return 1; }
  if (t.refusedCall) { say(`GSF-E: ${t.error.replace(/^GSF-E: /, '')}`); return 1; }
  if (t.status === 'accepted') {
    say(`The GSF-E Terms (version ${oneLine(t.version)}) are accepted: nothing more to do.`);
    if (fresh) sayReconnect();
    return 0;
  }
  if (t.status === 'closed') return closedHere(address);
  return openTerms(address, t);
}
// the account this computer is signed in to no longer exists (closed, or deleted after a first sign-up that said no
// or was refused): this computer keeps nothing of it
async function closedHere(address, words = 'This GSF-E account no longer exists (it was closed), so this computer is signed out. You can sign in again any time.') {
  dropPending();
  await store.remove(address).catch(() => null);
  say(`GSF-E: ${words}`);
  return 1;
}
// the plain words for a refusal's reason (the service's sign-up page says the same)
const REFUSED = { age: 'GSF-E is for people 18 or older', country: 'GSF-E isn\'t offered in your country yet', sanctions: 'GSF-E can\'t be offered to you' };
const refusedWords = (reason) => REFUSED[reason] || 'GSF-E isn\'t offered to you';

// ---------- the GSF-E Terms, on the service's own page ----------
const TERMS_MINUTES = 15;
async function openTerms(address, t) {
  const page = t.page || pageOk(`${address}/signup`);
  if (!page) { say(`GSF-E: the GSF-E service's Terms page is not one GSF-E opens (${address}/signup), so nothing was opened.`); return 1; }
  // (the answer it waits for is a new one: one given after the page opened)
  writePending({ kind: 'terms', address, until: Date.now() + TERMS_MINUTES * 60000, seen: t.answeredAt || null });
  const opened = openPage(page);
  const v = oneLine(t.version);
  const what = t.status === 'update' ? `the updated GSF-E Terms (version ${v})${t.until ? `, which need your OK by ${t.until},` : ''}`
    : t.status === 'declined' ? `the GSF-E Terms (version ${v}), which you said no to before,` : `the GSF-E Terms (version ${v})`;
  say(`${opened ? 'A GSF-E page has opened in your browser' : `Open this GSF-E page in your browser: ${page}`}: it shows ${what} and the Privacy Notice, and asks you to accept them or say no. Your answer there is recorded by GSF-E.${opened ? ` (If no page opened, it is ${page}.)` : ''}`);
  say('Next: wait for the person\'s answer on that page (node signin.js terms --wait).');
  return 0;
}
async function terms(address, args) {
  const s = await signInOf(address, 'nothing was opened');
  if (!s) { say(`The GSF-E service at ${address} is the local simulation: it has no Terms to accept. Nothing to do.`); return 0; }
  if (!store.entryFor(address)) { say('GSF-E: this computer is not signed in to GSF-E yet, so there are no Terms to accept here: sign in first.'); return 1; }
  if (args.includes('--wait')) return waitTerms(address);
  let t;
  try { t = await termsOf(address, 'nothing was opened'); } catch (e) { say(e.message); return 1; }
  if (t.busy) { say(`The GSF-E service is busy right now, so nothing was opened. Please try again ${t.retry}.`); return 1; }
  if (t.signedOut) { say(`GSF-E: the GSF-E service did not take this computer's sign-in. ${t.error ? `${t.error.replace(/^GSF-E: /, '')} ` : ''}Sign in again first.`); return 1; }
  if (t.refusedCall) { say(`GSF-E: ${t.error.replace(/^GSF-E: /, '')}`); return 1; }
  if (t.status === 'accepted') { say(`The GSF-E Terms (version ${oneLine(t.version)}) are accepted already: nothing to do.`); return 0; }
  if (t.status === 'closed') return closedHere(address);
  return openTerms(address, t);
}
// Waits for the person's answer on the page: one given after it opened (its answeredAt), or the account gone
async function waitTerms(address) {
  const p = readPending('terms');
  const mine = p && p.address === address;
  const deadline = mine && Number.isFinite(p.until) ? p.until : Date.now() + TERMS_MINUTES * 60000;
  const seen = mine ? p.seen || null : undefined;
  const until = Math.min(deadline, Date.now() + WAIT_S() * 1000);
  let misses = 0, renewed = false;
  const GONE = 'Your answer on the GSF-E Terms page ended the sign-up: GSF-E deleted the account this sign-in made, and keeps nothing of yours. This computer is signed out. You can come back any time.';
  for (;;) {
    let t = null;
    try { t = await termsOf(address, 'nothing was checked'); misses = 0; } catch (e) {
      // (a sign-in that has ended at its renewal: the account is gone, as when the service says 'closed')
      if (e instanceof store.SignInNeeded) return closedHere(address, GONE);
      if (e instanceof store.StoreUnread || e instanceof store.LockLost) throw e;
      misses++;
    }
    if (t && t.signedOut && !renewed) {
      // the service did not take the token: renewed once, and asked again
      renewed = true;
      try { await store.bearer(address, { force: true }); } catch (e) { if (e instanceof store.SignInNeeded) return closedHere(address, GONE); }
      continue;
    }
    if (t && t.signedOut) {
      dropPending();
      say(`GSF-E: the GSF-E service did not take this computer's sign-in just now, so your answer on the page could not be checked. ${t.error ? `${t.error.replace(/^GSF-E: /, '')} ` : ''}Sign in again, then say "accept the GSF-E Terms".`);
      return 1;
    }
    if (t && t.refusedCall) { dropPending(); say(`GSF-E: ${t.error.replace(/^GSF-E: /, '')}`); return 1; }
    if (t && t.status === 'accepted') {
      dropPending();
      // the acceptance reaches this computer's sign-in when it is renewed
      let claim = '';
      try { const nb = await store.bearer(address, { force: true }); claim = nb ? claimOf(nb.token) : ''; } catch { /* below */ }
      say(`Thank you: the GSF-E Terms (version ${oneLine(t.version)}) and the Privacy Notice are accepted, recorded by GSF-E with the time of your answer.`);
      if (claim !== t.version) say('This computer\'s sign-in does not show the acceptance yet: sign in once more (start the sign-in again, with --again), so it does. Nothing else is needed.');
      else sayReconnect();
      return 0;
    }
    if (t && t.status === 'closed') return closedHere(address, GONE);
    // (an answer from before the page opened is not this one)
    const fresh = t && t.answeredAt && (seen === undefined ? true : t.answeredAt !== seen);
    if (t && fresh && t.status === 'declined') {
      dropPending();
      say(`You said no to the GSF-E Terms (version ${oneLine(t.version)}). Your GSF-E account and projects are kept, and this computer stays signed in, but GSF-E takes no new steps for you${!t.counts ? ' from now on' : t.until ? ` after ${t.until}` : ''} until you accept them. Say "accept the GSF-E Terms" when you are ready, or "close my GSF-E account" to close it.`);
      return 1;
    }
    if (t && fresh && t.status === 'refused') {
      dropPending();
      // (renewed now: the token then carries no Terms, as the service has it)
      try { await store.bearer(address, { force: true }); } catch { /* as it is */ }
      say(`${refusedWords(t.reason)}, so GSF-E takes no new steps for this account. Your GSF-E account is kept, and this computer stays signed in, so you can close it any time: say "close my GSF-E account".`);
      return 1;
    }
    if (Date.now() >= deadline) {
      dropPending();
      say(`GSF-E: there was no answer on the GSF-E Terms page for ${TERMS_MINUTES} minutes, so nothing changed. Say "accept the GSF-E Terms" when you are ready, and it opens again.`);
      return 1;
    }
    if (Date.now() + 3000 >= until) {
      say(misses || (t && t.busy) ? 'Couldn\'t reach the GSF-E service just now; still waiting for your answer on the GSF-E Terms page. Wait again (the same command) in a minute.' : 'Still waiting for the person\'s answer on the GSF-E Terms page. When they have answered, wait again (the same command).');
      return 3;
    }
    await new Promise((res) => setTimeout(res, 3000));
  }
}

async function status(address) {
  const s = await signInOf(address, 'nothing was checked');
  if (!s) { say(`The GSF-E service at ${address} is the local simulation: it has no sign-in. Nothing to do.`); return 0; }
  let b;
  try { b = await store.bearer(address); } catch (e) {
    if (e instanceof store.SignInNeeded) { say(`Not signed in to GSF-E on this computer (service ${address}): ${e.message.replace(/^GSF-E: /, '')}`); return 0; }
    if (e instanceof store.StoreUnread || e instanceof store.LockLost) throw e;
    throw SIGN_IN_DOWN('nothing was checked');
  }
  if (!b) { say(`Not signed in to GSF-E on this computer (service ${address}). The sign-in comes first: before anything else, give the person the link to GSF-E's Privacy Notice, ${await privacyOf(address)}, and say that ${PRIVACY_WHY.replace(/\byour\b/g, 'their').replace(/\byou\b/g, 'they')}; then ask them for a display name, and start it.`); return 0; }
  say(`Signed in to GSF-E as ${oneLine(b.name || b.account)} (service ${address}).`);
  let t;
  try { t = await termsOf(address); } catch (e) { say(e.message); return 1; }
  if (t.busy) { say(`The GSF-E service is busy right now, so the GSF-E Terms were not checked. Please try again ${t.retry}.`); return 1; }
  if (t.signedOut) { say(`The GSF-E service did not take this computer's sign-in. ${t.error ? `${t.error.replace(/^GSF-E: /, '')} ` : ''}The sign-in comes first: ask the person for a display name, then start it with --again.`); return 0; }
  if (t.refusedCall) { say(`GSF-E: ${t.error.replace(/^GSF-E: /, '')}`); return 1; }
  const v = oneLine(t.version);
  const said = {
    accepted: `The GSF-E Terms (version ${v}) are accepted. Nothing more to do.`,
    update: `Updated GSF-E Terms (version ${v}) need the person's OK${t.until ? ` by ${t.until}` : ''}: their page comes next, in the browser.`,
    needed: `Not signed up yet: the GSF-E Terms page comes next, in the browser (version ${v}).`,
    declined: `The person said no to the GSF-E Terms (version ${v}): their account is kept, and GSF-E takes no new steps for them until they accept. If they want to accept now, their page comes next, in the browser.`,
    refused: `${refusedWords(t.reason)}, so GSF-E takes no new steps for this account. Nothing more to do here; the person can close the account (the close routine).`,
    closed: 'This computer\'s GSF-E account no longer exists (it was closed). The sign-in comes first: ask the person for a display name, then start it with --again.',
  };
  say(said[t.status] || said.needed);
  return 0;
}

function whoami(address) {
  const e = store.entryFor(address);
  if (!e) { say(`This computer is not signed in to GSF-E (service ${address}).`); return 0; }
  say(`This computer is signed in to GSF-E (service ${address}) as ${oneLine(e.name || '(no display name)')}. Your GSF-E id is ${e.account}${e.signedIn ? `, signed in on ${oneLine(e.signedIn).slice(0, 10)}` : ''}. Teammates add you to a project with this id.`);
  return 0;
}
async function rename(address, args) {
  const i = args.indexOf('name');
  const n = args[i + 1];
  if (!nameOk(n)) { say('GSF-E: a display name is 1 to 60 characters on one line, with no special characters (and not "a closed account"), so nothing was changed.'); return 1; }
  const e = store.entryFor(address);
  if (!e) { say('GSF-E: this computer is not signed in to GSF-E, so there is no display name to change: sign in first.'); return 1; }
  await store.save(address, { ...e, name: n.trim() });
  say(`Your GSF-E display name on this computer is now "${oneLine(n)}". Teammates see it in each project's record from your next GSF-E action there; earlier commits keep the name they have.`);
  return 0;
}
async function signOut(address) {
  dropPending();
  const was = await store.signOut(address);
  say(was ? 'Signed out of GSF-E on this computer: its sign-in was deleted here, and GSF-E does nothing for you here until you sign in again. Your account and projects stay as they are.' : `This computer was not signed in to GSF-E (service ${address}): nothing to do.`);
  return 0;
}
// Closes the account from outside a project (inside one, the project's helper closes it, so its record changes too:
// node .gsf-e/gsf.js close-account). Each project it owns goes to its tech lead, or closes, when it is next used
async function closeAccount(address) {
  const e = store.entryFor(address);
  const s = await signInOf(address, 'nothing was closed or deleted');
  if (s && !e) { say('GSF-E: this computer is not signed in to GSF-E, so it cannot close the account: sign in to it first.'); return 1; }
  const r = await call(address, 'POST', '/kit/account/close', {}, { what: 'nothing was closed or deleted' });
  if (r.status === 200 && r.body.closed === true) {
    dropPending();
    const out = await store.signOut(address).catch(() => false);
    say(`Your GSF-E account is closed${r.body.deleted === false ? ', but its sign-in account at WorkOS could not be deleted just now (GSF-E tries again; nothing of yours is used meanwhile)' : ''}. ${out ? 'This computer is signed out.' : 'This computer\'s sign-in could not be removed here just now: say "sign out of GSF-E".'} Each project you owned goes to its tech lead, or closes when nobody else is on it, as it is next used. Your code, documents and records stay as they are, and the record of your acceptance of the Terms is kept for 3 years, as the Privacy Notice says.`);
    return 0;
  }
  if (r.status === 503 || r.status === 429) { say(`GSF-E: nothing was closed or deleted: ${said(r, 'the GSF-E service is busy right now.').replace(/^GSF-E: /, '')} Please try again ${later(r)}.`); return 1; }
  say(`GSF-E: the account was not closed: ${said(r, `HTTP ${r.status}`).replace(/^GSF-E: /, '')}`);
  return 1;
}

module.exports = { addressFor, PRODUCTION, pageOk, nameOk, resourceFits };

if (require.main === module) {
  const args = process.argv.slice(2);
  const cmd = args[0];
  (async () => {
    const { address, named } = addressFor({ args });
    if (!address) { say(`GSF-E: "${oneLine(String(named)).slice(0, 200)}" is not a GSF-E service address GSF-E signs in to (https, or http on this computer only).`); return 1; }
    if (cmd === 'status') return status(address);
    if (cmd === 'start') return startSignIn(address, args);
    if (cmd === 'wait') return waitSignIn();
    if (cmd === 'terms') return terms(address, args);
    if (cmd === 'whoami') return whoami(address);
    if (cmd === 'name') return rename(address, args);
    if (cmd === 'sign-out') return signOut(address);
    if (cmd === 'close-account') return closeAccount(address);
    say('usage: node signin.js status | start --name "<name>" [--again] | wait | terms [--wait] | whoami | name "<name>" | sign-out | close-account, each with --server <address> for a service the person named');
    return 1;
  })().then((code) => { process.exitCode = code; }, (e) => {
    // (plain words, never a programmer's: "fetch failed" and the like are said as what could not be reached)
    const m = String((e && e.message) || e);
    say(e instanceof store.SignInNeeded || e instanceof Unreachable ? m
      : e instanceof store.StoreUnread || e instanceof store.LockLost ? `GSF-E: ${m}`
        : /fetch failed|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|TimeoutError|aborted|socket|network/i.test(`${m} ${e && e.name} ${e && e.cause && e.cause.code}`) ? 'Couldn\'t reach the GSF-E service or its sign-in service, so nothing was done. Please try again in a minute.'
          : `GSF-E: ${m.replace(/^GSF-E: /, '')}`);
    process.exitCode = 1;
  });
}
