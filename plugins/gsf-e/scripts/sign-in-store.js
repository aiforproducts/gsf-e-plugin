#!/usr/bin/env node
// GSF-E's sign-in on this computer: its store, and the reader the kit's hooks, the kit's helper and the plugin share.
// One sign-in per computer for each GSF-E service address, kept in <GSF_E_SIGN_IN_DIR, else ~/.gsf-e>/sign-in.json: in
// the person's own folder, never in a project, readable by them only, written whole to a new file and then renamed over
// the old one (so a reader never sees half a file). A refresh happens under sign-in.lock (made exclusively, stale after
// 15 seconds), and the store is read again once the lock is taken, so two helpers refreshing at once refresh once. It
// keeps no id token and no email.
//   { "version": 1, "services": { "<service address>": { "issuer", "clientId", "audience", "account", "name",
//     "accessToken", "accessExpires", "refreshToken", "signedIn" } } }
// (nothing else: no sign-up answers, such as a country, which the service's own sign-up page takes; a field an earlier
// plugin kept goes at the next write)
// A token goes only to the address it was issued for (the store's key), and only when its aud names that address (a
// service on this computer, a loopback address, may run under a resource indicator of another name: then the aud
// must be the one that service named at sign-in). A token for GSF-E's own service (its aud is
// https://gsfe.aiforproducts.in) goes to that address and nowhere else, this computer included.
// A read of the store that fails for any reason but "no such file", while the lock is held, stops the change: the store
// is never written over from a read that failed. The lock is checked to be this process's own again before each write.
// This file is the same, byte for byte, in the kit (.gsf-e/sign-in.js) and in the plugin (scripts/sign-in-store.js); a
// test keeps the two the same. CommonJS, and nothing outside Node itself.
//   node sign-in-store.js headers    the headersHelper of the plugin's own "gsf-e" connection (the plugin's .mcp.json):
//                                    {"Authorization":"Bearer ..."} for the plugin's configured service, or {}; JSON
//                                    only, within 10 seconds. It answers only as the plugin's own helper (Claude Code
//                                    runs it from the plugin as installed, in <home>/.claude/plugins): the kit's copy in
//                                    a project, or any connection a repository names, gets {}. It prints a token, so
//                                    the AI never runs it.
//   node .gsf-e/sign-in.js whoami    who this computer is signed in as, for this project's service, as JSON (no token)
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const STALE_MS = 15000;
// GSF-E's own service: the address, the resource indicator and the aud of its tokens
const PRODUCTION = 'https://gsfe.aiforproducts.in';
const FIELDS = ['issuer', 'clientId', 'audience', 'account', 'name', 'accessToken', 'accessExpires', 'refreshToken', 'signedIn'];
const nowS = () => Math.floor(Date.now() / 1000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sleepSync = (ms) => { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch { /* no wait */ } };
const has = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);

// where the store lives (a test points it elsewhere: GSF_E_SIGN_IN_DIR)
const home = () => { try { return os.homedir(); } catch { return process.env.USERPROFILE || process.env.HOME || '.'; } };
const dirOf = () => path.resolve(process.env.GSF_E_SIGN_IN_DIR || path.join(home(), '.gsf-e'));
const storeFile = () => path.join(dirOf(), 'sign-in.json');
const lockFile = () => path.join(dirOf(), 'sign-in.lock');

class SignInNeeded extends Error { constructor(message) { super(message); this.name = 'SignInNeeded'; } }
const AGAIN = 'Say "sign in to GSF-E" to sign in again.';

// A service's (or sign-in service's) address, as the store keys it: scheme, host, port and path, no trailing slash;
// https, or http on this computer only; never a user name, a password, a query or a fragment. null otherwise
const LOOPBACK = /^(localhost|127(?:\.\d{1,3}){3}|\[::1\])$/i;
function addressOf(url) {
  let u;
  try { u = new URL(String(url)); } catch { return null; }
  if (u.username || u.password || u.search || u.hash) return null;
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && LOOPBACK.test(u.hostname))) return null;
  return `${u.protocol}//${u.host}${u.pathname.replace(/\/+$/, '')}`;
}
const isLoopback = (addr) => { try { return LOOPBACK.test(new URL(addr).hostname); } catch { return false; } };
// the service address an MCP connection's URL belongs to (<address>/mcp), or null
function serviceOfMcp(url) {
  let u;
  try { u = new URL(String(url)); } catch { return null; }
  const p = u.pathname.replace(/\/+$/, '');
  if (!/\/mcp$/.test(p)) return null;
  u.pathname = p.slice(0, -4) || '/';
  return addressOf(u.href);
}

// a token's claims, read without checking its signature (the service checks it): only to know where it may go
function claimsOf(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  try { const c = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')); return c && typeof c === 'object' && !Array.isArray(c) ? c : null; } catch { return null; }
}
// whether this token may go to this address, for this entry: its aud names the address (on this computer: the
// audience the service named at sign-in), and it is the entry's account's. A token for GSF-E's own service goes only
// to GSF-E's own address: never to another, and never to one on this computer, whatever audience it named
function goesTo(token, addr, entry) {
  const c = claimsOf(token);
  if (!c || !entry || c.sub !== entry.account) return false;
  const aud = [].concat(c.aud).filter((x) => typeof x === 'string').map(addressOf).filter(Boolean);
  if (aud.includes(PRODUCTION)) return addr === PRODUCTION;
  if (aud.includes(addr)) return true;
  return isLoopback(addr) && !!addressOf(entry.audience) && addressOf(entry.audience) !== PRODUCTION && aud.includes(addressOf(entry.audience));
}
// whether a service at this address may ask for a sign-in for this resource (its tokens' aud): its own address; a
// service on this computer may name another (a WorkOS Staging set-up), but never GSF-E's own
const resourceFits = (resource, address) => {
  const r = addressOf(resource), a = addressOf(address);
  if (!r || !a) return false;
  if (r === PRODUCTION) return a === PRODUCTION;
  return r === a || isLoopback(a);
};

// ---------- the store ----------
// The store as it is: { version: 1, services }. A store that is not there holds no sign-in. Read to be written over
// (strict, under the lock): a read that fails for another reason (the file busy, or not readable), or a store of
// another version (a newer plugin's), stops the change, so it is never written over from a read that failed. Read
// only to look: it then holds no sign-in. A damaged store (not JSON) holds none either way; the next one written
// replaces it
class StoreUnread extends Error { constructor(message) { super(message); this.name = 'StoreUnread'; } }
function readStore({ strict = false } = {}) {
  let text;
  try { text = fs.readFileSync(storeFile(), 'utf8'); } catch (e) {
    if (strict && !(e && e.code === 'ENOENT')) throw new StoreUnread(`this computer's GSF-E sign-in file could not be read just now (${(e && e.code) || 'an error'}), so nothing was changed in it. Try again in a moment.`);
    return { version: 1, services: {} };
  }
  let s = null;
  try { s = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { s = null; }
  if (s && s.version === 1 && s.services && typeof s.services === 'object' && !Array.isArray(s.services)) return { version: 1, services: s.services };
  if (strict && s && typeof s === 'object' && !Array.isArray(s) && s.version !== undefined && s.version !== 1) throw new StoreUnread('this computer\'s GSF-E sign-in file was written by a newer GSF-E plugin, so this one changed nothing in it. Say "update the GSF-E plugin".');
  return { version: 1, services: {} };
}
const good = (e) => !!e && typeof e === 'object' && ['issuer', 'clientId', 'audience', 'account', 'accessToken'].every((k) => typeof e[k] === 'string' && e[k])
  && Number.isFinite(e.accessExpires) && !!addressOf(e.issuer);
const keep = (e) => Object.fromEntries(FIELDS.filter((k) => e[k] !== undefined && e[k] !== null).map((k) => [k, e[k]]));
// written whole to a new file, then renamed over the store (on Windows a reader holding it open can make the rename
// wait). Under the lock (id): only while the lock is still this process's own, checked just before the rename and
// again after it (a lock taken over meanwhile, its holder thought gone, is said, so the caller stops there)
function writeStore(services, id) {
  const dir = dirOf();
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tmp = path.join(dir, `sign-in.json.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`);
  // (each entry with the agreed fields only: anything else an earlier plugin kept, such as a country, goes)
  const clean = Object.fromEntries(Object.entries(services).filter(([, v]) => v && typeof v === 'object' && !Array.isArray(v)).map(([k, v]) => [k, keep(v)]));
  fs.writeFileSync(tmp, JSON.stringify({ version: 1, services: clean }, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
  if (id && !holds(id)) { try { fs.unlinkSync(tmp); } catch { /* gone */ } throw new LockLost(); }
  for (let i = 0; ; i++) {
    try { fs.renameSync(tmp, storeFile()); break; } catch (e) {
      if (i >= 80 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) { try { fs.unlinkSync(tmp); } catch { /* gone */ } throw e; }
      sleepSync(25);
    }
  }
  if (process.platform !== 'win32') { try { fs.chmodSync(storeFile(), 0o600); } catch { /* as written */ } }
  if (id && !holds(id)) throw new LockLost();
}

// ---------- the lock ----------
class LockLost extends Error { constructor() { super('another GSF-E sign-in on this computer took over the sign-in file while this one was changing it. Try again in a moment.'); this.name = 'LockLost'; } }
const idOf = (raw) => { try { const c = JSON.parse(raw); return c && typeof c.id === 'string' ? c.id : null; } catch { return null; } };
// whether the lock is (still) this one's
function holds(id) { try { return !!id && idOf(fs.readFileSync(lockFile(), 'utf8')) === id; } catch { return false; } }
function lockNow() {
  try { const st = fs.statSync(lockFile()); let raw = ''; try { raw = fs.readFileSync(lockFile(), 'utf8'); } catch { /* being written */ } return { st, raw }; } catch { return null; }
}
function stale(l) {
  if (!l) return false;
  if (Date.now() - l.st.mtimeMs > STALE_MS) return true;
  // (its maker has stopped: a process that is gone holds nothing)
  let c = null;
  try { c = JSON.parse(l.raw); } catch { return false; }
  if (!c || !Number.isInteger(c.pid) || c.pid === process.pid || c.pid <= 0) return false;
  try { process.kill(c.pid, 0); return false; } catch (e) { return e.code === 'ESRCH'; }
}
// a stale lock is set aside by a rename (one process wins it); what was renamed is checked again after the rename (its
// text and its id), and a lock taken meanwhile by another process goes back
function setAside(l) {
  const aside = `${lockFile()}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.stale`;
  try { fs.renameSync(lockFile(), aside); } catch { return; }
  let raw = null;
  try { raw = fs.readFileSync(aside, 'utf8'); } catch { /* gone */ }
  if (raw !== null && (raw !== l.raw || idOf(raw) !== idOf(l.raw))) { try { fs.linkSync(aside, lockFile()); } catch { /* another is there now */ } }
  try { fs.unlinkSync(aside); } catch { /* gone */ }
}
// the lock, or null when it could not be had by `until` (a time in milliseconds)
async function takeLock(until) {
  fs.mkdirSync(dirOf(), { recursive: true, mode: 0o700 });
  const id = `${process.pid}.${crypto.randomBytes(8).toString('hex')}`;
  for (;;) {
    try {
      const fd = fs.openSync(lockFile(), 'wx', 0o600);
      try { fs.writeSync(fd, JSON.stringify({ pid: process.pid, id, at: new Date().toISOString() })); } finally { fs.closeSync(fd); }
      return id;
    } catch (e) { if (!['EEXIST', 'EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e; }
    const l = lockNow();
    if (stale(l)) { setAside(l); continue; }
    if (Date.now() >= until) return null;
    await sleep(15 + Math.floor(Math.random() * 35));
  }
}
function releaseLock(id) {
  if (!id) return;
  try { const c = JSON.parse(fs.readFileSync(lockFile(), 'utf8')); if (c && c.id === id) fs.unlinkSync(lockFile()); } catch { /* not ours, or gone */ }
}
// fn(id) runs while this process holds the lock: it reads the store with { strict: true }, and writes it with the id
async function underLock(fn, until = Date.now() + 10000) {
  const id = await takeLock(until);
  if (!id) throw new Error('another GSF-E sign-in on this computer is busy right now. Try again in a moment.');
  try { return await fn(id); } finally { releaseLock(id); }
}

// ---------- the reader ----------
// this computer's sign-in for the service at this address (its tokens included), or null
function entryFor(url) {
  const addr = addressOf(url);
  if (!addr) return null;
  const s = readStore().services;
  return has(s, addr) && good(s[addr]) ? keep(s[addr]) : null;
}
// who this computer is signed in as for that service, with no network: { account, name } or null (the hooks use it)
function accountFor(url) {
  const e = entryFor(url);
  return e ? { account: e.account, name: typeof e.name === 'string' && e.name ? e.name : null } : null;
}
async function save(url, entry) {
  const addr = addressOf(url);
  if (!addr || !good(entry)) throw new Error('GSF-E: that is not a sign-in GSF-E can keep.');
  return underLock((id) => { const s = readStore({ strict: true }).services; s[addr] = keep(entry); writeStore(s, id); });
}
async function remove(url) {
  const addr = addressOf(url);
  if (!addr) return false;
  return underLock((id) => { const s = readStore({ strict: true }).services; if (!has(s, addr)) return false; delete s[addr]; writeStore(s, id); return true; });
}

// the sign-in service's token endpoint, on its own address
const endpoint = (issuer, p) => `${addressOf(issuer)}${p}`;
// the refresh grant: the new tokens, or SignInNeeded when the sign-in has ended (refused for good)
// (10 seconds at most, so the lock is always let go well before another helper would take it as stale)
async function refreshGrant(e, until) {
  const ms = Math.min(until - Date.now(), 10000);
  if (ms < 300) throw new Error('there was no time left to renew the sign-in');
  let r;
  try {
    r = await fetch(endpoint(e.issuer, '/oauth2/token'), { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(ms),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      // (the service it is for, each time: WorkOS gives a renewed token that aud only when it is named; RFC 8707)
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: e.refreshToken, client_id: e.clientId, ...(typeof e.audience === 'string' && e.audience ? { resource: e.audience } : {}) }).toString() });
  } catch (err) { throw new Error(`the GSF-E sign-in service could not be reached (${err && err.name === 'TimeoutError' ? 'it took too long to answer' : 'no connection'})`); }
  let b = null;
  try { b = await r.json(); } catch { /* below */ }
  if (r.ok && b && typeof b.access_token === 'string') return b;
  if (b && ['invalid_grant', 'invalid_client', 'unauthorized_client'].includes(b.error)) throw new SignInNeeded(`GSF-E: this computer's sign-in to GSF-E has ended (it was signed out, the account was closed, or it was not used for a long time). ${AGAIN}`);
  throw new Error(`the GSF-E sign-in service did not renew it just now (HTTP ${r.status})`);
}
const expiresOf = (t) => { const c = claimsOf(t.access_token); return c && Number.isFinite(c.exp) ? c.exp : nowS() + (Number.isFinite(t.expires_in) ? t.expires_in : 300); };
// A token for the service at this address: { token, account, name }, or null when this computer is not signed in to it.
// Renewed when under 60 seconds are left (force: renewed now, to take up a change such as an acceptance of the Terms).
// Throws SignInNeeded, in plain words, when the sign-in has ended; another Error when it could not be renewed and the
// token has run out. `until`: when to give up, in milliseconds (the headers helper has 10 seconds in all).
async function bearer(url, { force = false, until = Date.now() + 15000 } = {}) {
  const addr = addressOf(url);
  if (!addr) return null;
  let e = entryFor(addr);
  if (!e) return null;
  const usable = (x, left = 5) => !!x && goesTo(x.accessToken, addr, x) && x.accessExpires - nowS() > left;
  const out = (x) => ({ token: x.accessToken, account: x.account, name: x.name || null });
  if (!force && usable(e, 60)) return out(e);
  if (!e.refreshToken) {
    if (usable(e)) return out(e);
    throw new SignInNeeded(`GSF-E: this computer's sign-in to GSF-E has run out. ${AGAIN}`);
  }
  const before = e.accessToken;
  const id = await takeLock(Math.max(Date.now() + 200, until - 2500));
  if (!id) { e = entryFor(addr); if (usable(e)) return out(e); throw new Error('another GSF-E sign-in on this computer is busy renewing it'); }
  try {
    // read again under the lock: another helper may have renewed it meanwhile (a read that fails changes nothing)
    const now = readStore({ strict: true }).services;
    e = has(now, addr) && good(now[addr]) ? keep(now[addr]) : null;
    if (!e) return null;
    if (e.accessToken !== before ? usable(e, 60) : !force && usable(e, 60)) return out(e);
    // (a refresh token is used once: only while the lock is still this process's own)
    if (!holds(id)) { if (!force && usable(e)) return out(e); throw new LockLost(); }
    let t;
    try { t = await refreshGrant(e, until); } catch (err) {
      if (err instanceof SignInNeeded) { try { const s = readStore({ strict: true }).services; delete s[addr]; writeStore(s, id); } catch { /* left as it is; the sign-in has ended all the same */ } throw err; }
      if (!force && usable(e)) return out(e);
      throw err;
    }
    const next = { ...e, accessToken: t.access_token, accessExpires: expiresOf(t), refreshToken: typeof t.refresh_token === 'string' && t.refresh_token ? t.refresh_token : e.refreshToken };
    const s = readStore({ strict: true }).services;
    // a token for another service or another account is never kept, nor sent
    if (!goesTo(next.accessToken, addr, next)) { delete s[addr]; writeStore(s, id); throw new SignInNeeded(`GSF-E: the renewed sign-in was not for this GSF-E service, so it was not kept. ${AGAIN}`); }
    s[addr] = keep(next);
    writeStore(s, id);
    return out(next);
  } finally { releaseLock(id); }
}
// Signs this computer out of that service: its refresh token revoked at the sign-in service (when it can be reached,
// within a few seconds), and its entry removed. True when there was one
async function signOut(url, { revoke = true } = {}) {
  const e = entryFor(url);
  if (!e) return false;
  if (revoke && e.refreshToken) {
    try {
      await fetch(endpoint(e.issuer, '/oauth2/revoke'), { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: e.refreshToken, token_type_hint: 'refresh_token', client_id: e.clientId }).toString() });
    } catch { /* removed here all the same */ }
  }
  return remove(url);
}

module.exports = { entryFor, accountFor, bearer, save, remove, signOut, SignInNeeded, StoreUnread, LockLost, addressOf, serviceOfMcp, isLoopback, claimsOf, goesTo, resourceFits, PRODUCTION, storeFile, dirOf, underLock, readStore, writeStore, holds, helperAddress };

// ---------- the command line ----------
const realOf = (p) => { try { return fs.realpathSync.native(path.resolve(p)); } catch { return path.resolve(p); } };
const samePath = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
// The address the headers helper gives a token for: the plugin's own configured service, and nothing else. It answers
// only as the plugin's own helper, which Claude Code runs for the plugin's "gsf-e" connection (the plugin's .mcp.json)
// with the plugin's folder, the one this file is in, named by --plugin (Claude Code puts the folder in the command, from
// ${CLAUDE_PLUGIN_ROOT} in the plugin's .mcp.json) or by CLAUDE_PLUGIN_ROOT. A plugin's helper cannot read the
// plugin's settings, so the address it is run for (CLAUDE_CODE_MCP_SERVER_URL) is the one Claude Code made from the
// plugin's own .mcp.json and its service_url setting (kept in the person's own settings, never a project's). Only this
// file as the plugin ships it: named sign-in-store.js, in a plugin named gsf-e, inside Claude Code's own plugins folder
// (<home>/.claude/plugins, where Claude Code installs every plugin; real paths, links followed). The kit's copy in a
// project, a project's connection that names either copy, a copy a project brings with a plugin.json of its own, or one
// run by hand: null, so {}. A token then goes only where the store allows (goesTo): GSF-E's own tokens to GSF-E's own
// address only.
const inside = (dir, p) => { const fold = (x) => (process.platform === 'win32' ? x.toLowerCase() : x); const r = path.relative(fold(dir), fold(p)); return !!r && !r.startsWith('..') && !path.isAbsolute(r); };
function helperAddress(env = process.env, here = __dirname, args = process.argv.slice(2), file = __filename) {
  if (path.basename(file) !== 'sign-in-store.js') return null;
  const i = args.indexOf('--plugin');
  const root = i >= 0 && i + 1 < args.length ? args[i + 1] : env.CLAUDE_PLUGIN_ROOT;
  const mine = realOf(path.dirname(here));
  if (!root || !samePath(realOf(root), mine)) return null;
  try { if (JSON.parse(fs.readFileSync(path.join(path.dirname(here), '.claude-plugin', 'plugin.json'), 'utf8')).name !== 'gsf-e') return null; } catch { return null; }
  if (!inside(realOf(path.join(home(), '.claude', 'plugins')), mine)) return null;
  return env.CLAUDE_CODE_MCP_SERVER_URL ? serviceOfMcp(env.CLAUDE_CODE_MCP_SERVER_URL) : null;
}
// this project's address (.gsf-e/project.json beside the kit's copy), for whoami only: it prints no token
function addressHere() {
  try { const c = JSON.parse(fs.readFileSync(path.join(__dirname, 'project.json'), 'utf8')); return typeof c.server === 'string' ? addressOf(c.server) : null; } catch { return null; }
}
if (require.main === module) {
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === 'headers') {
    let done = false;
    // (and ends at once: nothing left open keeps Claude Code waiting)
    const answer = (o) => { if (done) return; done = true; process.stdout.write(JSON.stringify(o) + '\n', () => process.exit(0)); };
    // never more than 10 seconds, whatever happens: Claude Code gives up on the helper then
    setTimeout(() => answer({}), 9000).unref();
    (async () => {
      const addr = helperAddress();
      if (!addr) return answer({});
      const b = await bearer(addr, { until: Date.now() + 8000 });
      if (b) return answer({ Authorization: `Bearer ${b.token}` });
      // (the local simulation, on this computer, with no sign-in: the account GSF_E_ACCOUNT names, as its connection
      // always sent it; a service with a real sign-in never reads it)
      const acct = String(process.env.GSF_E_ACCOUNT || 'demo');
      return answer(isLoopback(addr) && /^[A-Za-z0-9_.@-]{1,100}$/.test(acct) ? { 'X-GSF-E-Account': acct } : {});
    })().catch((e) => {
      // (a plain line for Claude Code's log, never a token)
      process.stderr.write(`GSF-E: ${e instanceof SignInNeeded ? e.message.replace(/^GSF-E: /, '') : `this computer's GSF-E sign-in could not be renewed: ${String(e.message).slice(0, 200)}`}\n`, () => answer({}));
    });
  } else if (cmd === 'whoami') {
    const addr = arg ? addressOf(arg) : addressHere();
    const e = addr ? accountFor(addr) : null;
    const full = addr ? entryFor(addr) : null;
    process.stdout.write(JSON.stringify(e ? { service: addr, signedIn: true, account: e.account, name: e.name, since: full.signedIn || null } : { service: addr, signedIn: false }) + '\n');
  } else {
    process.stdout.write('usage: node sign-in-store.js headers (Claude Code runs it for the plugin\'s own connection) | whoami [<service address>]\n');
    process.exitCode = 1;
  }
}
