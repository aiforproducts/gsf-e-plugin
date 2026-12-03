#!/usr/bin/env node
// Connects the current folder to the GSF-E service: makes it a project (its first record, signed, is saved here), adds
// the GSF-E safety kit
// (never overwriting a file that is already there; a project's own Claude Code settings gain GSF-E's locks and rules
// beside its own; in a folder of a bigger repository, the kit's .github/ goes to the repository's top folder, where
// GitHub reads it), and writes the connection file (.gsf-e/project.json). Run from the project folder.
// With a real sign-in, every call carries this computer's GSF-E sign-in for the service (sign-in-store.js). The project's
// .mcp.json is not written: the AI's connection to GSF-E comes with the plugin itself (its own .mcp.json, which signs
// itself in with this computer's GSF-E sign-in). The service is --server <address> (an address the person named), else
// GSF_E_SERVER (the local simulation and the tests), else GSF-E's own address.
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const store = require('./sign-in-store.js');
const ARGS = process.argv.slice(2);
const NAMED = (() => { const i = ARGS.indexOf('--server'); return i >= 0 ? (i + 1 < ARGS.length ? ARGS[i + 1] : '') : undefined; })();
const SERVER = NAMED !== undefined ? store.addressOf(NAMED) : (process.env.GSF_E_SERVER || store.PRODUCTION).replace(/\/+$/, '');
if (!SERVER) { console.log(`Set-up changed nothing: "${String(NAMED).replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').slice(0, 200)}" is not a GSF-E service address (https, or http on this computer only).`); process.exit(1); }
const account = process.env.GSF_E_ACCOUNT || 'demo';
const root = process.cwd();
const WIN = process.platform === 'win32';
const PLUGIN = (() => { try { return String(JSON.parse(fs.readFileSync(path.join(__dirname, '..', '.claude-plugin', 'plugin.json'), 'utf8')).version || ''); } catch { return ''; } })();
// who calls: this computer's GSF-E sign-in for that service (its token, its display name), else, in the simulation, the
// account GSF_E_ACCOUNT names
async function headersFor(server) {
  const h = { 'Content-Type': 'application/json', ...(PLUGIN ? { 'X-GSF-E-Plugin': PLUGIN } : {}) };
  const b = await store.bearer(server);
  if (!b) return { ...h, 'X-GSF-E-Account': account };
  return { ...h, Authorization: `Bearer ${b.token}`, ...(b.name ? { 'X-GSF-E-Name': encodeURIComponent(b.name) } : {}) };
}
// (a call with a token never follows a redirect: the token goes to that service only)
async function call(method, url, body, server = SERVER) {
  const headers = await headersFor(server);
  const r = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined, redirect: headers.Authorization ? 'error' : 'follow', signal: AbortSignal.timeout(10000) });
  let data;
  try { data = JSON.parse(await r.text()); } catch { throw new Error(`the GSF-E service sent an answer set-up could not read (HTTP ${r.status})`); }
  if (r.status === 401 && data && data.signIn === true) { const e = new Error(headers.Authorization ? 'it did not take this computer\'s GSF-E sign-in. Sign in to GSF-E again (say "sign in to GSF-E"), then set up again.' : 'this computer is not signed in to GSF-E yet. Sign in first (say "sign in to GSF-E"), then set up again.'); e.signIn = true; throw e; }
  if (r.status === 403 && data && data.terms === true) { const e = new Error(`${String(data.error || 'the GSF-E Terms are not accepted yet.').replace(/^GSF-E: /, '')}${/accept the GSF-E Terms|sign (up|in) to GSF-E/i.test(String(data.error)) ? '' : ' Say "accept the GSF-E Terms".'}`); e.signIn = true; throw e; }
  if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
  return data;
}
// A kit file goes only inside this folder, and never into git's own folder (a file in .git/hooks would run on the
// next commit), whatever the service sends: plain names joined by "/", no "..", no drive or leading slash, nothing
// Windows reads as another name (a trailing dot, a "~" short name). The folders on the way that exist already, links
// followed, stay inside too.
const NAME = /^\.?[A-Za-z0-9_](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?$/;
function resolveExisting(p) {
  const tail = [];
  let head = path.resolve(p);
  for (;;) {
    try { const real = WIN ? fs.realpathSync.native(head) : fs.realpathSync(head); return tail.length ? path.join(real, ...tail) : real; } catch { /* not there yet */ }
    const up = path.dirname(head);
    if (up === head) return path.resolve(p);
    tail.unshift(path.basename(head));
    head = up;
  }
}
function kitPath(rel, base = root) {
  if (typeof rel !== 'string' || !rel) return null;
  const parts = rel.split('/');
  if (parts.some((x) => !NAME.test(x) || x.toLowerCase() === '.git')) return null;
  const abs = path.join(base, ...parts);
  const inside = path.relative(resolveExisting(base), resolveExisting(abs));
  if (!inside || inside.startsWith('..') || path.isAbsolute(inside) || inside.split(path.sep)[0].toLowerCase() === '.git') return null;
  return abs;
}
// A project in a folder of a bigger git repository (a monorepo): GitHub reads workflows only in the repository's top
// folder, so the kit's .github/ goes there, joined with what is there, as GSF-E's own install does (R09-D5). The top
// folder, or null when this folder is the top or not in git
function repoTop() {
  try {
    const t = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 10000 }).trim();
    if (!t) return null;
    const top = resolveExisting(t);
    return path.relative(top, resolveExisting(root)) === '' ? null : top;
  } catch { return null; }
}
const sameText = (a, b) => String(a).replace(/\r\n/g, '\n') === String(b).replace(/\r\n/g, '\n');
const toPosix = (p) => p.split(path.sep).join('/');

// A project's own Claude Code settings keep their lines, and GSF-E's locks and rules join them (settings-merge.js)
const { mergeSettings, readSettings, hooksOff, settingsSecret } = require('./settings-merge.js');
// The kit is written only when GSF-E signed it (kit-verify.js): checked whole before anything is written
const { verifyKit, KitError, fillName, kitOrder } = require('./kit-verify.js');
const notSigned = (e) => `the GSF-E kit the service sent is not GSF-E's own: ${e.message}. Tell the GSF-E service team.`;
// settings that hold a secret are joined only when git has them as they are now, or ignores them: set-up saves the
// joined file in git, and must never save a secret
function settingsUnsafe(abs) {
  if (!settingsSecret(fs.readFileSync(abs, 'utf8'))) return false;
  const rel = '.claude/settings.json';
  try {
    execFileSync('git', ['ls-files', '--error-unmatch', '--', rel], { cwd: root, stdio: 'ignore' });
    if (execFileSync('git', ['status', '--porcelain', '--', rel], { cwd: root, encoding: 'utf8' }).trim() === '') return false;
  } catch { /* not in git */ }
  try { execFileSync('git', ['check-ignore', '-q', '--', rel], { cwd: root, stdio: 'ignore' }); return false; } catch { return true; }
}
const SECRET_NOTE = 'WARNING: .claude/settings.json looks like it holds a secret (a key or password) that git does not have as it is now, so GSF-E\'s locks and rules were NOT added to it: set-up saves them in git, and would save the secret too. Move the secret to .claude/settings.local.json (this computer only, never saved) or .env, then say "set up this project with GSF-E" again.';
const settingsNote = (m) => (m
  ? `Your own .claude/settings.json was kept, and GSF-E's locks and rules were added to it.${m.kept.length ? ` Where GSF-E sets something your file already sets, yours was kept: ${m.kept.join(', ')}.` : ''}${m.replaced.length ? ` These parts of it were not in a form Claude Code can use, so GSF-E's replaced them: ${m.replaced.join(', ')}.` : ''}${m.hooksWereOff ? ' It switched off every hook (disableAllHooks), which would switch off GSF-E\'s locks too: that setting is now off.' : ''}${hooksOff(root).includes('.claude/settings.local.json') ? ' WARNING: .claude/settings.local.json (this computer only) switches off every hook, so none of GSF-E\'s locks run here; GSF-E never changes that file: remove the setting to turn them on.' : ''}`
  : 'WARNING: .claude/settings.json could not be read as Claude Code settings (plain JSON, between { and }), so GSF-E\'s locks and rules could NOT be added to it: GSF-E\'s write and deploy locks and its confirmation pop-ups are not active in this project. Fix that file (the AI can), then say "set up this project with GSF-E" again to add them.');

// Save the kit in git, so its rules and locks have a starting point the AI's later commits never include. The
// person approved this in Claude Code's confirmation; the AI may not commit GSF-E's rules on its own.
const KIT = ['.claude', '.codex', '.github', '.gsf-e', '.gitignore', 'AGENTS.md', 'CLAUDE.md', 'evals'];
// The project's record lives in the project, signed by the service (the kit's .gsf-e/record.js reads it): written as the
// service signed it; a part that is not there yet is no file. Returns true when it replaced an earlier project's record.
const RECORD = { record: '.sdlc/state.json', accounts: '.sdlc/accounts.json', checks: '.sdlc/checks.json', sig: '.sdlc/state.sig' };
function saveRecord(bundle, written) {
  if (!bundle || typeof bundle !== 'object' || !bundle.sig) throw new Error('the GSF-E service sent no signed record for the new project');
  let replaced = false;
  for (const [k, rel] of Object.entries(RECORD)) {
    const f = path.join(root, ...rel.split('/'));
    if (bundle[k] == null) { if (fs.existsSync(f)) { fs.rmSync(f); written.push(rel); replaced = replaced || k === 'record'; } continue; }
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, k === 'sig' ? JSON.stringify(bundle.sig) + '\n' : JSON.stringify(bundle[k], null, 2) + '\n');
    written.push(rel);
  }
  return replaced;
}
// This folder's GitHub repositories (its git remotes: upstream first, then origin, then the others; owner/name, at most
// 10) and the project's folder in the repository, as the kit's helper sends them with every call (.gsf-e/gsf.js,
// repoHere): the service binds the new project's record to them from the start (R08-S4). Null when the folder is not in
// git, none of its remotes is on GitHub, or the folder is not one GSF-E can name: the first call that names one binds it.
function repoHere() {
  const tryGit = (...a) => { try { return execFileSync('git', a, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 10000 }); } catch { return null; } };
  const remotes = (tryGit('remote') || '').split('\n').map((r) => r.trim()).filter(Boolean);
  const order = [...remotes.filter((r) => r === 'upstream'), ...remotes.filter((r) => r === 'origin'), ...remotes.filter((r) => r !== 'upstream' && r !== 'origin')];
  const names = [];
  for (const r of order.slice(0, 10)) {
    const m = /github[^/:]*[/:]+([A-Za-z0-9_.-]{1,100})\/([A-Za-z0-9_.-]{1,100}?)(?:\.git)?\/?$/i.exec((tryGit('remote', 'get-url', r) || '').trim());
    if (m) names.push(`${m[1]}/${m[2]}`.toLowerCase());
  }
  const prefix = tryGit('rev-parse', '--show-prefix');
  if (prefix === null || !names.length) return null;
  const folder = prefix.trim().replace(/\/$/, '');
  const FOLDER = /^(?!(.*\/)?\.{1,2}(\/|$))[^/\\:*?"<>|\u0000-\u001f\u007f]+(\/[^/\\:*?"<>|\u0000-\u001f\u007f]+)*$/;
  return folder.length <= 400 && (folder === '' || FOLDER.test(folder)) ? { names: [...new Set(names)], folder } : null;
}
function saveKit(written) {
  const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    try { git('rev-parse', '--git-dir'); } catch { git('init', '-q', '-b', 'main'); }
    const ignored = (p) => { try { git('check-ignore', '-q', '--', p); return true; } catch { return false; } };
    const tracked = (p) => { try { git('ls-files', '--error-unmatch', '--', p); return true; } catch { return false; } };
    // what set-up wrote, and a file it removed (the note that the folder was disconnected)
    const paths = written.filter((p) => (fs.existsSync(path.join(root, p)) || tracked(p)) && !ignored(p));
    git('add', '-A', '--', ...paths);
    if (!git('diff', '--cached', '--name-only', '--', ...paths).trim()) return;
    git('commit', '-q', '-m', 'chore: set up GSF-E', '--', ...paths);
    console.log(`Saved in git as commit ${git('rev-parse', '--short', 'HEAD').trim()} (only the safety kit and the connection; your own files are untouched).`);
  } catch (e) {
    const why = String(e.stderr || e.message);
    console.log(/user\.(name|email)|Please tell me who you are/i.test(why)
      ? 'Not saved in git yet: git does not know who you are on this computer. Tell the AI your name and email for git, then set up again to save it.'
      : `Not saved in git: ${why.trim().split('\n')[0]}`);
  }
}

(async () => {
  const cfgFile = path.join(root, '.gsf-e', 'project.json');
  const offFile = path.join(root, '.gsf-e', 'disconnected');
  const settingsFile = path.join(root, '.claude', 'settings.json');
  if (fs.existsSync(cfgFile)) {
    let cfg = null;
    try { cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8')); } catch { /* below */ }
    if (!cfg || typeof cfg.id !== 'string' || typeof cfg.server !== 'string') {
      console.log('This folder\'s connection to GSF-E (.gsf-e/project.json) is damaged, so set-up changed nothing. If it was changed by mistake, the AI can put it back from git. If this folder should become a new GSF-E project instead, that file has to go first; then set up again.');
      process.exit(1);
    }
    console.log(`This folder is already connected to GSF-E as project "${cfg.name}" (id ${cfg.id}).`);
    // settings that did not get GSF-E's locks at set-up (they were not plain JSON then) get them now
    const added = [];
    if (fs.existsSync(settingsFile) && !fs.readFileSync(settingsFile, 'utf8').includes('guard-write-service.js') && settingsUnsafe(settingsFile)) console.log(SECRET_NOTE);
    else if (fs.existsSync(settingsFile) && !fs.readFileSync(settingsFile, 'utf8').includes('guard-write-service.js')) {
      try {
        const answer = await call('GET', `${cfg.server}/kit/files`, undefined, cfg.server);
        // (never an older kit than the one this project has, nor an older pack of its release)
        verifyKit(answer, { have: cfg.kit == null ? null : String(cfg.kit), havePacked: cfg.kitPacked });
        const kit = answer.files.find((f) => f.path === '.claude/settings.json');
        const m = kit && mergeSettings(fs.readFileSync(settingsFile, 'utf8'), kit.content);
        if (m) { fs.writeFileSync(settingsFile, m.text); added.push('.claude/settings.json'); }
        console.log(settingsNote(m));
      } catch (e) {
        if (e instanceof KitError) { console.log(`GSF-E's locks were not added to .claude/settings.json, because ${e.older ? `${e.message}. Nothing was changed; tell the GSF-E service team.` : notSigned(e)}`); process.exitCode = 1; return; }
        if (e.signIn || e.name === 'SignInNeeded') console.log(`GSF-E's locks are not in .claude/settings.json yet: ${String(e.message).replace(/^GSF-E: /, '')}`);
        else console.log(`GSF-E's locks are not in .claude/settings.json yet, and the GSF-E service could not be reached to add them (${e.message}). Set up again when it is back.`);
      }
    }
    // (in a monorepo, the kit's GitHub files an earlier set-up put at the repository's top too, while git has none there)
    const top = repoTop();
    const topGithub = top && fs.existsSync(path.join(top, '.github')) && (() => {
      try { return execFileSync('git', ['ls-files', '--', path.join(top, '.github')], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() === ''; } catch { return false; }
    })() ? [toPosix(path.relative(resolveExisting(root), path.join(top, '.github')))] : [];
    saveKit([...KIT, ...topGithub, ...added]); // an earlier set-up that was never saved is saved now
    return;
  }
  const name = path.basename(root);
  let id, bundle;
  const repo = repoHere();
  try { ({ id, bundle } = await call('POST', `${SERVER}/kit/projects`, { name, ...(repo ? { repo } : {}) })); } catch (e) {
    // the service answered and said no (an account that was closed, one with too many projects): said as it is
    // (an exit code, not process.exit: on Windows, ending at once while the connection closes can crash Node)
    process.exitCode = 1;
    if (e.signIn || e.name === 'SignInNeeded') { console.log(`Set-up changed nothing: ${String(e.message).replace(/^GSF-E: /, '')}`); return; }
    if (!e.cause && e.name !== 'TimeoutError' && !/could not read/.test(e.message)) { console.log(`The GSF-E service did not set this folder up: ${e.message} Nothing was changed.`); return; }
    console.log(`Couldn't reach the GSF-E service${SERVER === store.PRODUCTION ? '' : ` at ${SERVER}`}, so nothing was set up. Please try again in a minute.`);
    return;
  }
  const answer = await call('GET', `${SERVER}/kit/files`);
  let signed;
  try { signed = verifyKit(answer); } catch (e) {
    if (!(e instanceof KitError)) throw e;
    console.log(`Set-up stopped and wrote nothing in this folder: ${notSigned(e)}`);
    process.exitCode = 1;
    return;
  }
  const { version } = answer;
  // a new project takes the newest release the service serves (R08-S8): a signed kit of an older release (an old pack
  // sent again) is refused, and nothing is written. (A development pack counts as its release; a service that does not
  // say its newest release is not asked again.)
  let current = null;
  // (the release a new project starts on: the newest final when the service names one, R09-V3; else the newest)
  try { const r = await call('GET', `${SERVER}/kit/releases`); const want = r && typeof r.final === 'string' ? r.final : r && typeof r.current === 'string' ? r.current : null; current = want ? want.replace(/-dev(\.[0-9A-Za-z-]+)?$/, '') : null; } catch { current = null; }
  if (current && kitOrder(version, current) === -1) {
    console.log(`Set-up stopped and wrote nothing in this folder: the GSF-E kit the service sent (${String(version).slice(0, 80)}) is older than the newest GSF-E release it serves (${current.slice(0, 80)}), so it is not taken. Try again in a moment; if it keeps happening, tell the GSF-E service team.`);
    process.exitCode = 1;
    return;
  }
  // when this kit was packed, as signed: the project remembers it beside the kit release, so no later set-up or upgrade
  // takes an older pack of the same release
  const kitPacked = typeof signed.packed === 'string' ? signed.packed : undefined;
  const files = answer.files.map((f) => (f.path === 'AGENTS.md' ? { ...f, content: fillName(f.content, name) } : f));
  let added = 0, kept = 0, gitignore = false, settings = '';
  const refused = [];
  const written = []; // what set-up wrote, and nothing else, is saved in git below
  // in a monorepo, the kit's GitHub files go to the repository's top folder: a file there already is never replaced
  // (the same one is kept as it is; one that differs, the team's own or another GSF-E release's, is kept and named)
  const top = repoTop(), githubKept = [];
  for (const f of files) {
    if (top && typeof f.path === 'string' && f.path.startsWith('.github/')) {
      const at = kitPath(f.path, top);
      if (!at || typeof f.content !== 'string') { refused.push(String(f.path).slice(0, 120)); continue; }
      // (GitHub reads the first code-owners file it finds: none is added beside the repository's own)
      if (f.path === '.github/CODEOWNERS' && ['CODEOWNERS', 'docs/CODEOWNERS', '.github/CODEOWNERS'].some((x) => fs.existsSync(path.join(top, x)))) { kept++; continue; }
      if (fs.existsSync(at)) { kept++; if (!sameText(fs.readFileSync(at, 'utf8'), f.content)) githubKept.push(f.path); continue; }
      fs.mkdirSync(path.dirname(at), { recursive: true });
      fs.writeFileSync(at, f.content);
      // (from this folder as the disk names it, as the top is: a folder reached by another name, such as a Windows short
      // name like RUNNER~1, would otherwise give a path git calls outside the repository, and the files would stay unsaved)
      written.push(toPosix(path.relative(resolveExisting(root), at)));
      added++;
      continue;
    }
    const abs = kitPath(f.path);
    if (!abs || typeof f.content !== 'string') { refused.push(String(f.path).slice(0, 120)); continue; }
    if (f.path === '.gitignore' && fs.existsSync(abs)) {
      // merge: add only the kit's secret and per-person lines the project lacks; its own choices (a tracked build/
      // folder) are left alone
      const have = new Set(fs.readFileSync(abs, 'utf8').split(/\r?\n/).map((l) => l.trim()));
      const missing = [];
      let take = false;
      for (const raw of f.content.split(/\r?\n/)) {
        const l = raw.trim();
        if (!l) { take = false; continue; }
        if (l.startsWith('#')) { take = /secret/i.test(l) || /GSF/.test(l); continue; }
        if (take && !have.has(l)) missing.push(l);
      }
      if (missing.length) { fs.appendFileSync(abs, `\n# Added by GSF-E set-up\n${missing.join('\n')}\n`); gitignore = true; written.push(f.path); }
      continue;
    }
    if (f.path === '.claude/settings.json' && fs.existsSync(abs)) {
      if (settingsUnsafe(abs)) { settings = SECRET_NOTE; kept++; continue; }
      const before = fs.readFileSync(abs, 'utf8');
      const m = mergeSettings(before, f.content);
      if (m && JSON.stringify(readSettings(before)) === JSON.stringify(JSON.parse(m.text))) { kept++; continue; } // GSF-E's already
      if (m) { fs.writeFileSync(abs, m.text); written.push(f.path); }
      settings = settingsNote(m);
      continue;
    }
    if (fs.existsSync(abs)) { kept++; continue; }
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, f.content);
    written.push(f.path);
    added++;
  }
  // a folder disconnected earlier is connected again (as a new project): the note that it was disconnected goes, and so
  // does the earlier project's solo mark (the new project's helper writes its own once it starts)
  if (fs.existsSync(offFile)) { fs.rmSync(offFile); written.push('.gsf-e/disconnected'); }
  const soloFile = path.join(root, '.gsf-e', 'solo');
  if (fs.existsSync(soloFile)) { fs.rmSync(soloFile); written.push('.gsf-e/solo'); }
  fs.mkdirSync(path.dirname(cfgFile), { recursive: true });
  fs.writeFileSync(cfgFile, JSON.stringify({ id, name, server: SERVER, kit: version, kitPacked, connected: ((d) => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'))(new Date()) }, null, 2) + '\n');
  written.push('.gsf-e/project.json');
  // the project's first record, signed by the service: no progress yet, and who set it up. A record left here by a
  // project this folder had before is replaced (git keeps it)
  const before = saveRecord(bundle, written);
  // the AI's connection to GSF-E comes with the plugin: a project's own .mcp.json is never written. One that has a
  // connection named "gsf-e" already (an earlier set-up's, or the project's own) is said, so two by one name are seen
  let mcpNote = '';
  try {
    const m = JSON.parse(fs.readFileSync(path.join(root, '.mcp.json'), 'utf8').replace(/^\uFEFF/, ''));
    if (m && m.mcpServers && typeof m.mcpServers === 'object' && Object.prototype.hasOwnProperty.call(m.mcpServers, 'gsf-e')) mcpNote = ' The project\'s own .mcp.json has a connection named "gsf-e" too; GSF-E\'s connection now comes with the GSF-E plugin itself, so the AI can look at that one with you, and take it out if it is an old GSF-E one.';
  } catch { /* none, or not plain JSON: not GSF-E's to read */ }
  const signedIn = !!store.entryFor(SERVER);
  console.log(`Connected to GSF-E as project "${name}" (id ${id}).`);
  if (before) console.log('The record of the GSF-E project this folder had before (.sdlc/state.json) was replaced by the new project\'s; git keeps the old one.');
  console.log(`Safety kit: ${added} files added, ${kept} already there and kept${gitignore ? ', .gitignore extended' : ''}.${mcpNote}`);
  if (top) console.log(`This project is in a folder of a bigger git repository, and GitHub reads workflows only from the repository's top folder, so the kit's GitHub files (CI, the production deploy, the watchdog) went to ${path.join(top, '.github')}.${githubKept.length ? ` These were there already and differ from the kit's, so they were kept as they are, and GitHub runs them, not GSF-E's: ${githubKept.join(', ')}. Whether to replace them is the person's decision.` : ''}`);
  if (settings) console.log(settings);
  if (refused.length) console.log(`Not written, because they would land outside this folder or inside git's own folder: ${refused.join(', ')}. Tell the GSF-E service team.`);
  saveKit(written);
  console.log('Next: close this Claude Code session and open a new one in this folder, so the safety kit loads.');
  console.log(signedIn
    ? `Claude Code will ask once whether to trust this folder: say yes. GSF-E's connection comes with the GSF-E plugin and signs itself in with this computer's GSF-E sign-in (${store.accountFor(SERVER).name || store.accountFor(SERVER).account}). Then say "let's start a project".`
    : 'Claude Code will ask once whether to trust this folder: say yes. Then say "let\'s start a project".');
})().catch((e) => {
  const m = String((e && e.message) || e);
  console.log(/fetch failed|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|aborted|socket/i.test(`${m} ${e && e.name} ${e && e.cause && e.cause.code}`)
    ? `Couldn't reach the GSF-E service${SERVER === store.PRODUCTION ? '' : ` at ${SERVER}`}, so set-up did not finish. Please try again in a minute.`
    : `GSF-E set-up failed: ${m}`);
  process.exitCode = 1;
});
