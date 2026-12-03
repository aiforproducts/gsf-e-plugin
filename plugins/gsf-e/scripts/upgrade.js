#!/usr/bin/env node
// Upgrades this project's GSF-E kit to the service's current one, from the project folder:
//   - moves documents into the one filing system, docs/ (GSF-E ADR-007);
//   - removes blank forms an earlier kit created and nobody filled in;
//   - updates the kit's tooling (rules, locks, settings, GitHub checks, the helper), keeping a file edited here;
//   - updates the paths the project's documents mention.
// It first saves in git the work it could disturb (changes to files git has, and the files it moves or updates;
// other new files are left alone), then saves the upgrade as one commit, which --undo reverses. A folder not in git
// is not upgraded. --plan only shows what it would do.
// With a real sign-in, its calls carry this computer's GSF-E sign-in for the project's service (sign-in-store.js). The
// "gsf-e" connection an earlier set-up wrote in the project's .mcp.json comes out (GSF-E's connection now comes with the
// plugin itself): only when it is exactly a form set-up wrote, for GSF-E's own service, and only that connection; the
// project's other servers in the file stay as they are, and one of the project's own named "gsf-e", or one to another
// service (the local simulation), stays, said in plain words.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { refreshSettings, readSettings, hooksOff } = require('./settings-merge.js');
const { verifyKit, KitError } = require('./kit-verify.js');
const store = require('./sign-in-store.js');

const root = process.cwd();
const say = (m) => console.log(m);
let cfg;
try { cfg = JSON.parse(fs.readFileSync(path.join(root, '.gsf-e', 'project.json'), 'utf8')); } catch {
  say('This folder is not connected to GSF-E yet: nothing to upgrade. Say "set up this project with GSF-E".');
  process.exit(1);
}

// as GSF-E compares text: no byte-order mark, \n line endings, frontmatter dates blanked
const norm = (t) => String(t).replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
  .replace(/^---\n[\s\S]*?\n---(?:\n|$)/, (fm) => fm.replace(/^(created|updated):.*$/gm, '$1:'));
const hash = (t) => crypto.createHash('sha1').update(norm(t)).digest('hex');
// UTF-8 text: what the upgrade can rewrite without damaging it (a document saved as UTF-16 or Windows-1252 is left)
const UTF8 = new TextDecoder('utf-8', { fatal: true });
function textOk(buf) {
  if (buf.length >= 2 && ((buf[0] === 0xff && buf[1] === 0xfe) || (buf[0] === 0xfe && buf[1] === 0xff))) return false;
  if (buf.includes(0)) return false;
  try { UTF8.decode(buf); return true; } catch { return false; }
}

// the paths documents mention are rewritten with GSF-E's own rules, which the service sends with the upgrade. A
// mention of a document the upgrade leaves where it is (`stays`) is not changed, so no link breaks. A mention is a path
// from the project's top folder; a link's target ([text](target), or a reference [id]: target) is read from the
// document's own folder, so one the rules change is written from the folder the document ends up in (`doc`; `from` is
// where it is now). A mention inside a web address is another site's page and is left as it is. The same code as
// GSF-E's engine/lib/upgrade.js: change both together.
let REF_RULES = [];
// when the kit the service sent was packed, as signed (kit-verify.js): saved in .gsf-e/project.json with its release
let KIT_PACKED;
// The GSF-E release (cloud plan item 5). Each project runs the release its signed record names (.sdlc/accounts.json,
// gsf_release); only the service changes it. An upgrade to a newer release ("--to <version>", or the newest the service
// serves) takes that release's signed kit and asks the service, through the project's helper, to move the record to it
// (node .gsf-e/gsf.js upgrade <version>), all in the one upgrade commit; undo moves the record back the same way, while
// the release before is still served. A service from before releases serves one release: nothing to move then.
const ARGS = process.argv.slice(2);
const TO = (() => { const i = ARGS.indexOf('--to'); return i < 0 ? null : String(ARGS[i + 1] || ''); })();
const RECORD_FILES = ['.sdlc/state.json', '.sdlc/accounts.json', '.sdlc/checks.json', '.sdlc/state.sig'];
const pinHere = () => { try { const a = JSON.parse(fs.readFileSync(path.join(root, '.sdlc', 'accounts.json'), 'utf8').replace(/^﻿/, '')); return a && typeof a.gsf_release === 'string' ? a.gsf_release : null; } catch { return null; } };
let TARGET = null; // the release this upgrade moves the project to (null: the service names none)
// who calls: this computer's GSF-E sign-in for the project's service, else, in the simulation, GSF_E_ACCOUNT
const PLUGIN = (() => { try { return String(JSON.parse(fs.readFileSync(path.join(__dirname, '..', '.claude-plugin', 'plugin.json'), 'utf8')).version || ''); } catch { return ''; } })();
async function asWho() {
  const h = PLUGIN ? { 'X-GSF-E-Plugin': PLUGIN } : {};
  const b = await store.bearer(cfg.server);
  return b ? { ...h, Authorization: `Bearer ${b.token}`, ...(b.name ? { 'X-GSF-E-Name': encodeURIComponent(b.name) } : {}) } : { ...h, 'X-GSF-E-Account': process.env.GSF_E_ACCOUNT || 'demo' };
}
// (a call with a token never follows a redirect: the token goes to the project's service only)
const fetchAs = async (url) => { const headers = await asWho(); return fetch(url, { headers, redirect: headers.Authorization ? 'error' : 'follow', signal: AbortSignal.timeout(30000) }); };
// the project's helper, run here (no pop-up of its own: the upgrade's one confirmation covers it), for the record
function helper(...a) {
  const r = require('child_process').spawnSync(process.execPath, [path.join(root, '.gsf-e', 'gsf.js'), ...a], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, encoding: 'utf8', timeout: 120000, windowsHide: true });
  const out = `${r.stdout || ''}${r.stderr || ''}`.trim();
  return { ok: r.status === 0, out, last: out.split(/\r?\n/).filter(Boolean).pop() || 'the GSF-E service could not be asked' };
}
const LINK = /(\]\([ \t]*<?|^[ \t]{0,3}\[[^\]\n]+\]:[ \t]*<?)([^\s()<>#?]+)/gm;
const IN_LINK = /(?:\]\([ \t]*<?|^[ \t]{0,3}\[[^\]\n]+\]:[ \t]*<?)[^\s()<>#?]*$/;
const inUrl = (t, at) => { let i = at; while (i > 0 && at - i < 2000 && !/[\s"'<>()[\]`]/.test(t[i - 1])) i--; return t.slice(i, at).includes('://'); };
const keeps = (p, stays) => stays.has(p) || (p.endsWith('/') && [...stays].some((s) => s.startsWith(p)));
// a path from the project's top folder as the rules move it: a rule counts only from the start of the path
const movedTo = (p) => REF_RULES.reduce((s, [re, to]) => { const m = new RegExp(re.source, re.flags.replace('g', '') + 'y').exec(s); return m ? to + s.slice(m[0].length) : s; }, p);
function relink(target, doc, from, stays) {
  if (/^([A-Za-z][A-Za-z0-9+.-]*:|\/|\\|www\.)/i.test(target)) return target; // a web address, or a path from the disk's top
  const P = path.posix;
  const tries = [P.join(P.dirname(from), target)]; // from the document's own folder
  if (!/^\.\.?\//.test(target)) tries.push(P.normalize(target)); // or, written as a mention, from the project's top
  const linkTo = (now) => { const rel = P.relative(`/${P.dirname(doc)}`, `/${now}`); return now.endsWith('/') ? (rel ? `${rel}/` : './') : rel; };
  for (const was of tries) {
    if (was === '..' || was.startsWith('../')) continue; // outside the project
    const now = movedTo(was);
    if (now === was || keeps(was, stays)) continue;
    return linkTo(now);
  }
  // a document that moves keeps pointing at the same place
  return doc !== from && tries[0] !== '..' && !tries[0].startsWith('../') ? linkTo(tries[0]) : target;
}
const rewrite = (text, stays = new Set(), doc = 'README.md', from = doc) => REF_RULES.reduce((t, [re, to]) => t.replace(re, (m, ...rest) => {
  const at = rest.find((x) => typeof x === 'number');
  if (inUrl(t, at) || IN_LINK.test(t.slice(t.lastIndexOf('\n', at - 1) + 1, at))) return m; // a web address, or a link's target (done first)
  if (!stays.size) return to;
  const said = (m + (t.slice(at + m.length).match(/^[\w./-]*/) || [''])[0]).replace(/\.+$/, '');
  return keeps(said, stays) ? m : to;
}), String(text).replace(LINK, (all, lead, target) => lead + relink(target, doc, from, stays)));
// a move that only changes the letter case: Windows and macOS see one file, so git has to record the rename
const caseOnly = (m) => m.from !== m.to && m.from.toLowerCase() === m.to.toLowerCase();
// a file by exactly this name, letter case included: on Linux market-research.md and MARKET-RESEARCH.md are two files
const existsExactly = (rel) => { try { return fs.readdirSync(path.join(root, path.dirname(rel))).includes(path.basename(rel)); } catch { return false; } };
const onDisk = (rel) => { try { fs.lstatSync(path.join(root, rel)); return true; } catch { return false; } };
// a catalog path as a pattern: {feature} and {session} stand for a name, <stack> and * for any file name
const pathRe = (p) => new RegExp('^' + String(p).replace(/[.+?^$()|[\]\\]/g, '\\$&').replace('{feature}', '[A-Za-z0-9_-]+').replace('{session}', '\\d+').replace('<stack>', '[^/]+').replace(/\*/g, '[^/]*') + '$');
const fmLabel = (text) => { const fm = text.match(/^﻿?---\r?\n([\s\S]*?)\r?\n---/); const m = fm && fm[1].match(/^artifact:[ \t]*["']?([\w-]+)["']?[ \t]*$/m); return m ? m[1] : null; };
// a path the service sent: only a plain relative path inside the project, never into git's own folder
const safePath = (rel) => typeof rel === 'string' && rel.length > 0 && !/[\\\0:]/.test(rel) && !rel.startsWith('/') && rel.split('/').every((p) => p && p !== '.' && p !== '..' && p.toLowerCase() !== '.git');
// Whether a path really is in the project and not in git's own folder: a link or a Windows junction can lead
// elsewhere, and the upgrade never writes there. A path that does not exist yet is judged by the folder it goes in.
const realOf = new Map();
const real = (p) => { if (!realOf.has(p)) { try { realOf.set(p, fs.realpathSync.native(p)); } catch { realOf.set(p, null); } } return realOf.get(p); };
// a file at the repository's top (git names the top as the disk does), from this folder as the disk names it: a folder
// reached by another name, such as a Windows short name like RUNNER~1, would give a path git calls outside the repository
const fromHere = (abs) => path.relative(real(root) || root, abs).split(path.sep).join('/');
function inside(rel) {
  if (!safePath(rel)) return false;
  const top = real(root);
  if (!top) return false;
  let p = path.join(root, rel);
  for (;;) {
    let st = null;
    try { st = fs.lstatSync(p); } catch { /* not there yet */ }
    if (st) {
      let r = null;
      if (st.isSymbolicLink()) { try { r = fs.realpathSync.native(p); } catch { return false; } } else if (p === root) r = top;
      else { const dir = real(path.dirname(p)); r = dir && path.join(dir, path.basename(p)); }
      if (!r) return false;
      const up = path.relative(top, r);
      return up === '' || (up !== '..' && !up.startsWith(`..${path.sep}`) && !path.isAbsolute(up));
    }
    const parent = path.dirname(p);
    if (parent === p) return false;
    p = parent;
  }
}

// The project's files as git sees them (saved, or new and not ignored), so a monorepo's apps/web/node_modules is
// never walked; outside git (the preview, which then says the upgrade stops), a walk that skips those folders
// at any depth. A GSF-E project nested in this one is its own, and a link to outside is left alone. Packages, caches,
// Python environments and built sites are never the project's documents, in git or not. As GSF-E's
// engine/lib/upgrade.js (and its .github/doc-check.js): change them together.
const SKIP_ANYWHERE = new Set(['.git', 'node_modules', '.cache', '.venv', 'venv', '__pycache__', 'site-packages', '_site', '.next', '.nuxt', '.docusaurus', '.svelte-kit', '.tox', 'bower_components']);
const skipped = (rel) => /^\.(gsf-e|sdlc)(\/|$)/.test(rel) || rel.split('/').some((p) => SKIP_ANYWHERE.has(p));
const PROJECT_MARK = /^(.+\/)(?:\.claude\/sdlc\.js|\.gsf-e\/project\.json)$/;
const nestedIn = (list) => [...new Set(list.map((f) => (f.match(PROJECT_MARK) || [])[1]).filter(Boolean))];
const nestedProjects = () => { try { return nestedIn(git('ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', '*/.claude/sdlc.js', '*/.gsf-e/project.json').split('\0')); } catch { return []; } };
function files() {
  let all = null;
  try { all = git('ls-files', '-z', '--cached', '--others', '--exclude-standard').split('\0').filter(Boolean); } catch { /* not a git folder */ }
  if (!all) {
    all = [];
    const walk = (dir) => {
      for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
        const rel = dir ? `${dir}/${e.name}` : e.name;
        if (skipped(rel)) continue;
        if (e.isDirectory()) walk(rel); else all.push(rel);
      }
    };
    walk('');
  }
  const nested = nestedIn(all);
  return all.filter((rel) => !skipped(rel) && !nested.some((d) => rel.startsWith(d)) && (() => { try { return !fs.lstatSync(path.join(root, rel)).isDirectory(); } catch { return false; } })() && inside(rel));
}

const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
// commit subjects start in lower case, as commitlint's defaults ask; earlier kits wrote them capitalised
const SUBJECT = 'chore: upgrade GSF-E kit to ';
const SUBJECTS = [SUBJECT, 'chore: Upgrade GSF-E kit to '];
// the line an upgrade in a folder of a bigger repository adds to its commit, so its undo finds one that changed only the
// kit's files at the repository's top (R10-E2)
const TOP_LINE = 'GSF-E project folder: ';
const SETUP = 'chore: set up GSF-E';
const isGit = () => { try { git('rev-parse', '--git-dir'); return true; } catch { return false; } };
const hasCommit = () => { try { git('rev-parse', '--verify', 'HEAD'); return true; } catch { return false; } };
// git knows who is saving (a name and an email, from its settings or the environment)
const gitKnowsWho = () => { try { git('var', 'GIT_AUTHOR_IDENT'); git('var', 'GIT_COMMITTER_IDENT'); return true; } catch { return false; } };
const WHO_HINT = 'git does not know who you are on this computer yet, so it cannot save. Tell the AI your name and email for git, then try again.';
// a folder never saved in git is not upgraded, as GSF-E's own upgrade: it could not be undone
const IN_GIT_FIRST = 'The AI can put the project in git with you first, then upgrade.';
const NOT_IN_GIT = `This project is not saved in git, so an upgrade could not be undone. ${IN_GIT_FIRST}`;
// git's own reason for a refusal, without its warnings and hints, and never the raw command
function reason(e) {
  const lines = String((e && e.stderr) || '').split('\n').map((l) => l.trim()).filter((l) => l && !/^(warning|hint):/i.test(l));
  return lines.find((l) => /^(fatal|error):/i.test(l)) || lines[0] || 'git gave no reason; a git hook in this project may have stopped it';
}

// ---------- what looks like a secret ----------
// Never saved in git on the person's behalf, whatever the ignore list says. GSF-E's engine/lib/upgrade.js has the
// same check: change both together. No list catches every secret: the save names every file it saves.
// By name: files that hold keys or credentials, whatever is in them (a public key, .pub, and code never count).
const SECRET_NAMES = [/(^|\/)\.env$/, /(^|\/)\.env\.(?!example$|sample$|template$|dist$)[^/]+$/, /(^|\/)[^/]+\.env$/, /(^|\/)\.envrc$/,
  /(^|\/)env\.(prod|production|staging|stage|local|dev|development|test)$/i,
  /\.(p12|pfx|jks|keystore|kdbx|ovpn|ppk)$/i, /(^|\/)id_(rsa|ed25519|ecdsa|dsa)[^/]*$/,
  /(^|\/)([^/]*[-_.])?(credentials?|service[-_]?account|client[-_]secret|secrets?)([-_.][^/]*)?\.(json|ya?ml|toml)$/i, /adminsdk[^/]*\.json$/i, /(^|\/)[^/]*[-_.]key\.json$/i,
  /\.tfvars$/i, /\.tfstate(\.[^/]*)?$/i, /(^|\/)\.(netrc|git-credentials|pypirc|pgpass|htpasswd|dockercfg|vault-token)$/i,
  /(^|\/)\.aws\/credentials$/i, /(^|\/)\.docker\/config\.json$/i, /(^|\/)\.kube\/config$/i, /(^|\/)kubeconfig([-_.][^/]*)?$/i,
  /(^|\/)(my[-_]?)?passwords?([-_.][^/]*)?\.(txt|csv|xlsx?|ods)$/i, /\.(sqlite3?|db3|sqlitedb)$/i, /(^|\/)[^/]*(dump|backup)[^/]*\.sql(\.gz)?$/i];
const CODE_FILE = /\.(c|cc|cpp|cs|go|h|java|js|jsx|kt|md|mjs|cjs|php|py|rb|rs|scala|sh|swift|ts|tsx|vue)$/i;
const secretName = (rel) => !/\.pub$/i.test(rel) && !CODE_FILE.test(rel) && SECRET_NAMES.some((re) => re.test(rel));
// A .pem or .key file holds a private key; a certificate, a public key or a Keynote presentation (.key) does not.
const KEY_FILE = /\.(pem|key)$/i;
function keyFileSecret(buf) {
  if (!buf.length || buf.slice(0, 4).toString('latin1') === 'PK\u0003\u0004') return false; // empty, or a zip (Keynote)
  const text = buf.toString('latin1');
  if (/-----BEGIN [A-Z0-9 ]*PRIVATE KEY/.test(text)) return true;
  return !/-----BEGIN (CERTIFICATE|TRUSTED CERTIFICATE|X509 CRL|PUBLIC KEY|RSA PUBLIC KEY|SSH2 PUBLIC KEY|CERTIFICATE REQUEST|NEW CERTIFICATE REQUEST|PKCS7)/.test(text);
}
// In what a file holds: a private key (PGP and PuTTY too), a cloud service account, and well-known token formats.
const TOKENS = new RegExp([
  '-----BEGIN [A-Z0-9 ]*PRIVATE KEY( BLOCK)?-----', 'PuTTY-User-Key-File-\\d+:', '"type"\\s*:\\s*"service_account"', '"private_key"\\s*:\\s*"[^"]{8,}',
  '\\bgh[pousr]_[A-Za-z0-9]{36,}', '\\bgithub_pat_[A-Za-z0-9_]{40,}', '\\b(?:AKIA|ASIA)(?![0-9A-Z]*EXAMPLE)[0-9A-Z]{16}\\b', '\\bxox[abprs]-[A-Za-z0-9-]{10,}',
  '\\b[rs]k_(?:live|test)_[A-Za-z0-9]{20,}', '\\bAIza[0-9A-Za-z_-]{35}\\b', '\\bnpm_[A-Za-z0-9]{36}\\b', '\\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{32,}', '\\bglpat-[A-Za-z0-9_-]{20,}',
  '"auth"\\s*:\\s*"[A-Za-z0-9+/=]{20,}"', 'AccountKey=[A-Za-z0-9+/=]{40,}', '\\bSG\\.[\\w-]{20,}\\.[\\w-]{30,}', '\\bSK[0-9a-fA-F]{32}\\b', '\\bhvs\\.[A-Za-z0-9_-]{20,}',
  '\\bhf_[A-Za-z0-9]{30,}', 'hooks\\.slack\\.com/services/T[A-Z0-9]+/B[A-Z0-9]+/[A-Za-z0-9]{20,}', 'discord(?:app)?\\.com/api/webhooks/\\d+/[\\w-]{40,}',
  '\\b\\d{8,10}:AA[A-Za-z0-9_-]{30,}', '\\b[MNO][A-Za-z\\d_-]{23,30}\\.[A-Za-z\\d_-]{6}\\.[A-Za-z\\d_-]{27,}', '\\bAC[0-9a-f]{32}\\b[^\\n]{0,40}?\\b[0-9a-f]{32}\\b',
  '\\bkey-[0-9a-f]{32}\\b', '\\beyJ[A-Za-z0-9_-]{10,}\\.eyJ[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{20,}', '\\bya29\\.[\\w-]{20,}',
  // Shopify, DigitalOcean, Linear, Notion, PyPI, Docker Hub and Grafana
  '\\bshp(?:at|ca|pa|ss)_[a-fA-F0-9]{32}\\b', '\\bdo[opr]_v1_[a-f0-9]{64}\\b', '\\blin_api_[A-Za-z0-9]{40}\\b', '\\bsecret_[A-Za-z0-9]{43}\\b', '\\bntn_\\d{11}[A-Za-z0-9]{35}\\b',
  '\\bpypi-AgEIcHlwaS5vcmc[A-Za-z0-9_-]{50,}', '\\bdckr_pat_[A-Za-z0-9_-]{27,}', '\\bglsa_[A-Za-z0-9]{32}_[A-Fa-f0-9]{8}\\b', '\\bglc_[A-Za-z0-9+/]{32,}={0,2}',
].join('|'));
// A setting named like a secret, by its last word (DB_PASSWORD, dbPass, jwt_secret, BOT_TOKEN) or last two (api key,
// signing key); "key" alone counts in a settings file ({"Jwt": {"Key": "..."}}). password_hint and REQUIRE_AUTH do not.
const SECRET_LAST = new Set(['password', 'passwd', 'pass', 'passphrase', 'secret', 'token', 'apikey']);
const SECRET_PAIR = new Set(['api key', 'access key', 'private key', 'secret key', 'signing key', 'master key', 'account key', 'encryption key', 'auth key', 'app key', 'session key', 'hmac key', 'jwt key', 'license key']);
function secretKey(key, settings) {
  const w = String(key).replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const last = w[w.length - 1] || '';
  return SECRET_LAST.has(last) || (w.length > 1 && SECRET_PAIR.has(`${w[w.length - 2]} ${last}`)) || (settings && w.length === 1 && last === 'key');
}
// A value that is really set: not empty, not a placeholder (<your-key>, ${VAR}, %{VAR}, changeme, xxxx), not a
// lookup or a path, not words, and strong enough to be a real secret: a digit or a symbol, or long with mixed case
// ("Passwort_eingeben" in a translation file is a word, "hunter2!" is a password).
const PLACEHOLDER = /^(<|\$|\{\{|%[({]|\*{3})|\$\{|\{\{|<%|your|change[-_ ]?me|example|sample|dummy|placeholder|redacted|replace|_here\b|xxx|todo|fixme|fake|not[-_]?real/i;
function realValue(v, min = 8, bare = false) {
  v = String(v).trim();
  if (v.length < min || v.length > 500 || /\s/.test(v) || PLACEHOLDER.test(v) || /(.)\1{5,}/.test(v)) return false;
  if (/^(true|false|null|none|nil|undefined|yes|no|on|off)$/i.test(v) || /^[\d.,:_+-]+$/.test(v)) return false;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(v) && !/:\/\/[^/@]*:[^/@]+@/.test(v)) return false; // a web address with no password in it
  if (/^([./~]|[A-Za-z]:[\\/])/.test(v) || /\.(pem|key|crt|cer|json|ya?ml|txt|p12|pfx|jks)$/i.test(v)) return false; // a path to a key, not the key
  if (bare && /[([{]/.test(v)) return false; // a lookup or a call: ENV.fetch(...), os.environ[...]
  return /\d/.test(v) || /[!@#$%^&*+=?~|\\/]/.test(v) || (v.length >= 20 && /[a-z]/.test(v) && /[A-Z]/.test(v));
}
const LOCAL_HOST = /^(localhost|127(\.\d+){3}|0\.0\.0\.0|\[?::1\]?|host\.docker\.internal)$|(^|\.)(example(\.(com|org|net))?|test|invalid|localhost)$/i;
const URL_CRED = /\b[a-z][a-z0-9+.-]*:\/\/([^\s:/@'"]*):([^\s@/'"]+)@([^\s/'":?#]+)/gi;
// a connection string's password: ";Password=...;" (not a line of code that only names a password)
const CONN = /(?:^|[;"'])\s*(?:Password|Pwd)\s*=\s*([^;'"\s]+)\s*(?=;|["']|$)/gi;
const QUOTED = /(?:^|[^\w.$-])["']?([A-Za-z_][\w.-]*)["']?\s*(?:=>|:=|[:=])\s*(["'`])([^"'`\n]{0,300})\2/g;
const DEFINE = /\bdefine\(\s*(["'])(\w+)\1\s*,\s*(["'])([^"'\n]{0,300})\3/g;
const BARE = /^[ \t]*(?:-[ \t]+)?(?:export[ \t]+)?["']?([A-Za-z_][\w.-]*)["']?[ \t]*[:=][ \t]*([^\s"'#;,]+)/gm;
const NPM = /(?::_authToken|^_auth(?:Token)?|^_password)\s*=\s*(\S+)/gm;
// a token sent in a request ("Authorization: Bearer 9f8e..."), in code or in a document
const BEARER = /\bBearer[ \t]+([A-Za-z0-9._~+/-]{16,}=*)/g;
const SETTINGS_FILE = /(^|\/)(\.?env([-_.][^/]*)?|[^/]*\.(ya?ml|toml|ini|cfg|conf|properties|config|json|env|tfvars))$/i;
const DOC_FILE = /\.(md|mdx|markdown|rst|adoc|asciidoc|txt)$/i;
const TEST_FILE = /(^|\/)(tests?|__tests__|spec|specs|fixtures?|testdata|__mocks__)\/|\.(test|spec)\.[^/]+$|_test\.(go|py|rb)$|(^|\/)test_[^/]*\.py$/i;
const LOCK_FILE = /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock|poetry\.lock|Pipfile\.lock|Gemfile\.lock|composer\.lock|go\.sum|bun\.lockb?)$/i;
// a line of a document that says it shows an example ("for example ghp_ABC... (not real)")
const EXAMPLE_LINE = /\b(example|e\.g\.|for instance|not real|fake|sample|dummy|placeholder|looks like|such as)\b/i;
// Whether a file, by its path and what it holds, looks like it holds a secret. An example file (.env.example) holds
// sample values and a test file test data, so only well-known token formats count there; a document's line that says
// it is an example does not count at all. A "name: value" line counts in a settings file and in a document (a
// password written in a runbook). Lock files hold none.
function secretIn(rel, buf) {
  if (secretName(rel)) return true;
  if (!buf || !buf.length) return false;
  if (KEY_FILE.test(rel)) return keyFileSecret(buf);
  if (LOCK_FILE.test(rel)) return false;
  if (buf.includes(0)) return /-----BEGIN [A-Z0-9 ]*PRIVATE KEY/.test(buf.toString('latin1')); // binary: only a key inside it
  const text = buf.toString('utf8');
  const scan = DOC_FILE.test(rel) ? text.split('\n').filter((l) => !EXAMPLE_LINE.test(l)).join('\n') : text;
  if (TOKENS.test(scan)) return true;
  if (/[.-](example|sample|template|dist)([.-]|$)/i.test(rel) || TEST_FILE.test(rel)) return false;
  const settings = SETTINGS_FILE.test(rel);
  for (const m of scan.matchAll(URL_CRED)) if (!/^(password|pass|pw|pwd|secret|changeme|example|postgres|root|admin|user|username|x+|\*+)$/i.test(m[2]) && !PLACEHOLDER.test(m[2]) && !LOCAL_HOST.test(m[3])) return true;
  for (const m of scan.matchAll(CONN)) if (realValue(m[1], 6)) return true;
  if (/(^|\/)\.(npmrc|yarnrc)$/.test(rel)) for (const m of scan.matchAll(NPM)) if (realValue(m[1])) return true;
  for (const m of scan.matchAll(QUOTED)) if (secretKey(m[1], settings) && realValue(m[3])) return true;
  for (const m of scan.matchAll(DEFINE)) if (secretKey(m[2], true) && realValue(m[4])) return true;
  for (const m of scan.matchAll(BEARER)) if (realValue(m[1], 16)) return true;
  if (settings || DOC_FILE.test(rel)) for (const m of scan.matchAll(BARE)) if (secretKey(m[1], settings) && realValue(m[2], 8, true)) return true;
  return false;
}
const BIG = 5 * 1024 * 1024; // a file this large is left for the person: it is rarely meant for git
function looksSecret(rel) {
  if (secretName(rel)) return true;
  try {
    const st = fs.statSync(path.join(root, rel));
    if (!st.isFile() || st.size > BIG) return false;
    return secretIn(rel, fs.readFileSync(path.join(root, rel)));
  } catch { return false; }
}
const isBig = (rel) => { try { return fs.statSync(path.join(root, rel)).size > BIG; } catch { return false; } };
// the files git-crypt encrypts: git only ever has them encrypted, so they are saved like any other
function encrypted(list) {
  if (!list.length) return new Set();
  try {
    const out = execFileSync('git', ['check-attr', '-z', '--stdin', 'filter'], { cwd: root, input: list.join('\0'), encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] }).split('\0');
    const set = new Set();
    for (let i = 0; i + 2 < out.length; i += 3) if (out[i + 2] === 'git-crypt') set.add(out[i]);
    return set;
  } catch { return new Set(); }
}
// the files among these that git ignores here (and does not already have)
function ignoredOf(list) {
  if (!list.length) return new Set();
  let out = '';
  try { out = execFileSync('git', ['check-ignore', '-z', '--stdin'], { cwd: root, input: list.join('\0'), encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] }); } catch (e) { out = String(e.stdout || ''); }
  return new Set(out.split('\0').filter(Boolean));
}
// the project's files whose current content git does not have (changed, new, or with no commit yet); null outside git
function unsaved() {
  if (!isGit()) return null;
  const out = new Set(git('ls-files', '-z', '--others', '--exclude-standard', '--', '.').split('\0').filter(Boolean));
  const add = (s) => { for (const f of s.split('\0')) if (f) out.add(f); };
  if (hasCommit()) add(git('diff', '--name-only', '--no-renames', '--relative', '-z', 'HEAD', '--', '.'));
  else add(git('ls-files', '-z', '--cached', '--', '.'));
  return out;
}
// every name, so nothing saved goes unseen: in the message, or for a long list in a file the message names (one file
// per kind of save, named after its commit, so the save before an upgrade and the upgrade never share one)
function allNames(list, message) {
  if (list.length <= 40) return list.join(', ');
  try {
    const what = message.split('\n')[0].replace(/^chore: /, '').replace(/[^A-Za-z0-9]+/g, '-').toLowerCase();
    const f = path.resolve(root, git('rev-parse', '--git-path', `gsf-e-${what}.txt`).trim());
    fs.writeFileSync(f, list.join('\n') + '\n');
    return `every name is listed in ${f}`;
  } catch { return list.join(', '); }
}
// git with a list of paths taken literally (a name like [draft].md is not a pattern): on its input, so any number of
// files fits (Windows limits a command line's length), or in batches for a git older than 2.25
let listOnInput = null;
function gitPaths(args, list) {
  if (!list.length) return '';
  if (listOnInput === null) { try { execFileSync('git', ['add', '-h'], { stdio: 'pipe' }); listOnInput = true; } catch (e) { listOnInput = /pathspec-from-file/.test(String(e.stdout)); } }
  if (listOnInput) return execFileSync('git', ['--literal-pathspecs', ...args, '--pathspec-from-file=-', '--pathspec-file-nul'], { cwd: root, input: list.join('\0'), encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['pipe', 'pipe', 'pipe'] });
  let out = '';
  for (let i = 0; i < list.length; i += 50) out += git('--literal-pathspecs', ...args, '--', ...list.slice(i, i + 50));
  return out;
}
// the paths git can save: on disk or known to git, not ignored, and not in a GSF-E project nested in this one
function savable(paths, nested) {
  const want = [...new Set(paths)].filter((p) => p && !nested.some((d) => p.startsWith(d)));
  if (!want.length) return [];
  const known = new Set(git('ls-files', '-z', '--cached', '--', '.').split('\0'));
  const ignored = ignoredOf(want.filter((p) => !known.has(p) && onDisk(p)));
  return want.filter((p) => known.has(p) || (onDisk(p) && !ignored.has(p)));
}
// The project's .gitignore gains only the kit's secret and per-person lines it lacks: the project's own choices (a
// tracked build/ folder) are left alone.
function gitignoreAdds(kitText) {
  if (!kitText) return [];
  const gi = path.join(root, '.gitignore');
  const have = new Set((fs.existsSync(gi) ? fs.readFileSync(gi, 'utf8') : '').split(/\r?\n/).map((l) => l.trim()));
  const missing = [];
  let take = false;
  for (const raw of kitText.split(/\r?\n/)) {
    const l = raw.trim();
    if (!l) { take = false; continue; }
    if (l.startsWith('#')) { take = /secret/i.test(l) || /GSF/.test(l); continue; }
    if (take && !have.has(l)) missing.push(l);
  }
  return missing;
}
// One git commit, run only after the person's yes and Claude Code's confirmation: exactly the files in `paths` (new,
// changed or removed) and, with `tracked`, changes to files git already has in the project's folder. Other new files
// are left alone, unsaved and untouched; so are the rest of a monorepo and GSF-E projects nested in this one. A secret
// or a very large file is held back and named; every saved file is named. Returns the new commit, or null when there
// was nothing to save. If git refuses, what git had staged goes back exactly as it was. `hold: false` for the
// upgrade's own commit: what it saves was in git already, or is GSF-E's own file, so holding a moved document back
// would leave its old place saved as deleted and its new place unsaved.
function save(message, { paths = [], tracked = true, hold = true, top = [] } = {}) {
  const prefix = git('rev-parse', '--show-prefix').trim();
  const nested = nestedProjects();
  const outside = git('diff', '--cached', '--name-only', '--no-renames', '-z').split('\0').filter((x) => x && (!x.startsWith(prefix) || nested.some((d) => x.startsWith(prefix + d))));
  if (outside.length) throw new Error(`Other changes are staged elsewhere in this repository (${outside.join(', ')}). They are not this project's, so they are not saved with it: save or unstage them first, then try again.`);
  const index = git('write-tree').trim();
  const head = hasCommit() ? git('rev-parse', 'HEAD').trim() : null;
  const restore = () => {
    try { git('read-tree', index); } catch { /* as git left it */ }
    try { git('update-index', '-q', '--refresh'); } catch { /* files that differ from it */ }
  };
  let staged;
  try {
    if (tracked && git('ls-files', '-z', '--cached', '--', '.')) git('add', '-u', '--', '.', ...nested.map((d) => `:(exclude,literal)${d}`));
    gitPaths(['add', '-A'], savable(paths, nested));
    // (a file at the repository's top the upgrade changed, outside this folder: the deploy check's keys, M1-4)
    if (top.length) gitPaths(['add', '-A'], top);
    staged = git('diff', '--cached', '--name-only', '--relative', '--diff-filter=d', '-z').split('\0').filter(Boolean);
  } catch (e) { restore(); throw new Error(`The files could not be made ready to save (${reason(e)}), so nothing was saved.`); }
  const crypt = hold ? encrypted(staged.filter(looksSecret)) : new Set();
  const secrets = hold ? staged.filter((f) => !crypt.has(f) && looksSecret(f)) : [];
  const big = hold ? staged.filter((f) => !secrets.includes(f) && isBig(f)) : [];
  const held = [...secrets, ...big];
  if (held.length) { try { gitPaths(['reset', '-q'], held); } catch (e) { restore(); throw new Error(`Some files that look like secrets could not be held back from the save (${reason(e)}), so nothing was saved.`); } }
  if (secrets.length) say(`Not saved, because they look like they hold a secret: ${secrets.join(', ')}. A real secret belongs in .env (which git ignores) or the team's password manager: move it out, then save the file. If it is only an example, write it as an obvious placeholder (such as <your-key>).`);
  if (big.length) say(`Not saved, because they are over 5 MB: ${big.join(', ')}. Large files rarely belong in git; ask before saving them.`);
  const saving = [...git('diff', '--cached', '--name-only', '--relative', '--no-renames', '-z').split('\0').filter(Boolean),
    ...top.filter((p) => { try { return git('diff', '--cached', '--name-only', '--no-renames', '--', p).trim() !== ''; } catch { return false; } })];
  if (!saving.length) { restore(); return null; }
  say(`Saving ${saving.length} file(s): ${allNames(saving, message)}.`);
  try { git('commit', '-q', '-m', message); } catch (e) {
    restore();
    throw new Error(/user\.(name|email)|Please tell me who you are/i.test(String(e.stderr || '')) ? WHO_HINT : `Could not save in git: ${reason(e)}.`);
  }
  // a new commit, really made: never the one that was there before
  let now = null;
  try { now = git('rev-parse', 'HEAD').trim(); } catch { /* none */ }
  if (!now || now === head) { restore(); throw new Error('git made no new commit, so nothing was saved.'); }
  return now.slice(0, 7);
}
// a merge, rebase, cherry-pick, revert or bisect that is not finished, files in conflict, or no branch checked out:
// why the upgrade (or its undo) must wait, or null
function inProgress() {
  if (!isGit()) return null;
  const has = (p) => { try { return fs.existsSync(path.resolve(root, git('rev-parse', '--git-path', p).trim())); } catch { return false; } };
  if (has('MERGE_HEAD')) return 'A merge is in progress in this repository.';
  if (has('rebase-apply/applying')) return 'Patches from email are being applied in this repository (git am).';
  if (has('rebase-merge') || has('rebase-apply')) return 'A rebase is in progress in this repository.';
  if (has('CHERRY_PICK_HEAD')) return 'A cherry-pick is in progress in this repository.';
  if (has('REVERT_HEAD')) return 'A revert is in progress in this repository.';
  if (has('BISECT_LOG')) return 'A bisect is in progress in this repository.';
  try { if (git('diff', '--name-only', '--diff-filter=U').trim()) return 'Some files have merge conflicts.'; } catch { /* no index yet */ }
  try { git('symbolic-ref', '-q', 'HEAD'); } catch { return 'No branch is checked out (a detached HEAD): the upgrade would be lost at the next checkout. Check out a branch.'; }
  return null;
}
// after an upgrade stopped partway: every file it may have touched goes back exactly as it was before it (unsaved
// writing included), one it created is removed with the folders it made (removals first, so a rename that only
// changed letter case is put back with its old name on Windows and macOS), and what git had staged goes back too
function putBack(snapshot, index, made = []) {
  try { git('read-tree', index); } catch { try { git('reset', '-q', '--', '.'); } catch { /* nothing staged */ } }
  try { git('update-index', '-q', '--refresh'); } catch { /* files that differ from it */ }
  for (const [rel, was] of snapshot) if (was === null) { try { fs.rmSync(path.join(root, rel), { force: true }); } catch { /* keep going */ } }
  for (const [rel, was] of snapshot) {
    if (was === null) continue;
    try { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), was); } catch { /* keep going */ }
  }
  for (const d of [...made].sort((a, b) => b.length - a.length)) { try { if (!fs.readdirSync(d).length) fs.rmdirSync(d); } catch { /* not empty, or gone */ } }
}
// The upgrades made on this computer, per project folder: which commit each made, so undo never takes the person's
// own commit or an upgrade on another branch. Kept in git's own folder, never committed.
const RECORDS = 'gsf-e-kit-upgrades.json';
const keyOf = () => git('rev-parse', '--show-prefix').trim() || '.';
function records() { try { return JSON.parse(fs.readFileSync(path.resolve(root, git('rev-parse', '--git-path', RECORDS).trim()), 'utf8')) || {}; } catch { return {}; } }
function remember(key, value) {
  try {
    const all = records();
    if (value === undefined) delete all[key]; else all[key] = value;
    fs.writeFileSync(path.resolve(root, git('rev-parse', '--git-path', RECORDS).trim()), JSON.stringify(all, null, 2) + '\n');
  } catch { /* undo then goes by the history alone */ }
}

// (null when the service could not be asked, said here. An exit code, not process.exit: on Windows, ending at once while
// the connection closes can crash Node)
async function fetchInfo() {
  let r;
  try {
    // the release to move to: the one asked for, else the newest the service serves (a service from before releases
    // names none: its one kit)
    if (TO !== null && !/^[0-9A-Za-z][0-9A-Za-z.+-]{0,63}$/.test(TO)) throw new Error(`"${TO.slice(0, 64)}" is not a GSF-E release's name.`);
    if (TO) TARGET = TO;
    else {
      const l = await fetchAs(`${cfg.server}/kit/releases`);
      const list = await l.json().catch(() => null);
      // (only a service from before releases has no list; any other refusal is said as it is, and nothing changes)
      if (!l.ok && l.status !== 404) { r = l; throw new Error((list && typeof list.error === 'string' && list.error) || (l.status === 429 ? 'it is getting requests faster than it takes. Slow down, and try again in a moment.' : `HTTP ${l.status}.`)); }
      // (a project on a final release moves to the newest final: a release candidate only when the person names it, R09-V3)
      const onFinal = /^\d+\.\d+\.\d+$/.test(String(pinHere() || ''));
      TARGET = list && onFinal && typeof list.final === 'string' ? list.final : list && typeof list.current === 'string' ? list.current : null;
    }
    r = await fetchAs(`${cfg.server}/kit/upgrade${TARGET ? `?release=${encodeURIComponent(TARGET)}` : ''}`);
    const info = await r.json().catch(() => null);
    if (!r.ok) throw new Error((info && typeof info.error === 'string' && info.error) || (r.status === 429 ? 'it is getting requests faster than it takes. Slow down, and try again in a moment.' : `HTTP ${r.status}.`));
    if (!info) throw new Error('its answer could not be read');
    // the kit and the upgrade's data are used only when GSF-E signed them (kit-verify.js), checked before anything changes
    // (and never an older kit than the one this project has, nor an older pack of its release: the same one again is
    // fine). When it was packed, as signed, is saved with the kit below
    KIT_PACKED = verifyKit(info, { upgrade: true, have: cfg.kit == null ? null : String(cfg.kit), havePacked: cfg.kitPacked }).packed;
    REF_RULES = (info.refRules || []).map(([source, flags, to]) => [new RegExp(source, flags), to]);
    return info;
  } catch (e) {
    if (e instanceof KitError) {
      say(`The upgrade stopped before changing anything: ${e.older ? e.message : `the GSF-E kit the service sent is not GSF-E's own: ${e.message}`}. Nothing was changed. Tell the GSF-E service team.`);
      process.exitCode = 1;
      return null;
    }
    // this computer's sign-in has ended: said as it is
    if (e && e.name === 'SignInNeeded') { say(`The upgrade stopped before changing anything: ${String(e.message).replace(/^GSF-E: /, '')} Nothing was changed.`); process.exitCode = 1; return null; }
    // the service answered and said no (a closed account, too many requests at once): said as it is
    say(r && !r.ok ? `The GSF-E service did not upgrade this project: ${e.message} Nothing was changed.` : TO !== null && !TARGET ? `The upgrade stopped before changing anything: ${e.message} Nothing was changed.` : `The GSF-E service at ${cfg.server} is not reachable (${e.message}). Start it, then try again.`);
    process.exitCode = 1;
    return null;
  }
}

// What GSF-E itself put in this project, from git: every version of each kit file that set-up or a kit upgrade saved,
// and whether set-up was saved at all. A kit file that matches none of them was edited here (or set-up found it
// there and kept it), and is kept, as GSF-E's own upgrade keeps a file edited in the project.
function kitHistory(paths) {
  const versions = new Map();
  if (!isGit() || !hasCommit()) return { versions, recorded: false };
  const commits = git('log', '--no-merges', '--format=%H%x1f%s', '--', '.').split('\n').map((l) => l.split('\x1f'))
    .filter(([, s]) => s && (s.startsWith(SETUP) || SUBJECTS.some((u) => s.startsWith(u)))).map(([h]) => h);
  if (!commits.length) return { versions, recorded: false };
  const want = new Set(paths);
  const blobs = new Map(); // blob -> paths
  for (const c of commits) {
    const out = git('diff-tree', '-r', '--root', '--no-commit-id', '--no-renames', '--relative', '-z', c).split('\0');
    for (let i = 0; i + 1 < out.length; i += 2) {
      const m = out[i].match(/^:\d+ \d+ [0-9a-f]+ ([0-9a-f]+) [A-Z]/);
      if (!m || /^0+$/.test(m[1]) || !want.has(out[i + 1])) continue;
      if (!blobs.has(m[1])) blobs.set(m[1], new Set());
      blobs.get(m[1]).add(out[i + 1]);
    }
  }
  if (blobs.size) {
    const out = execFileSync('git', ['cat-file', '--batch'], { cwd: root, input: [...blobs.keys()].join('\n') + '\n', maxBuffer: 512 * 1024 * 1024 });
    let i = 0;
    while (i < out.length) {
      const nl = out.indexOf(10, i);
      const [id, type, size] = out.slice(i, nl).toString().split(' ');
      const end = nl + 1 + Number(size);
      if (type === 'blob') for (const p of blobs.get(id) || []) { if (!versions.has(p)) versions.set(p, new Set()); versions.get(p).add(hash(out.slice(nl + 1, end))); }
      i = end + 1;
    }
  }
  return { versions, recorded: true };
}
// GSF-E's own files, which a project never has on its own: with no record of what GSF-E put here (a set-up never
// saved in git), these are updated; the rest (CLAUDE.md, settings, workflows) may be the project's own, and are kept
const GSF_ONLY = /^(\.claude\/(scripts|rules|vendor)\/|\.gsf-e\/|\.github\/[^/]+\.js$)/;
// files a project owns: never updated; added only when missing (GitHub reads the first code-owners file it finds, so
// none is added when the project has its own at the top or in docs/)
const PROJECT_OWNED = new Set(['.github/CODEOWNERS']);
// A CLAUDE.md loads AGENTS.md with an import line (@AGENTS.md). One that does not (the project's own, kept at set-up,
// or one copied from an old template) means the AI never reads GSF-E's instructions, and the AI may not edit it (a
// lock): when the kit's CLAUDE.md loads AGENTS.md, it replaces that one, whose old text stays in git (GSF-E NEW-U6).
// A link, or a file with a second name (a hard link), is left as it is: nothing is written through it. As GSF-E's
// engine/lib/upgrade.js: change both together.
const loadsAgents = (text) => /(^|\s)@(\.\/)?AGENTS\.md(?=\s|$)/i.test(String(text));
function staleClaude(kitText) {
  if (!loadsAgents(kitText)) return false;
  let st = null;
  try { st = fs.lstatSync(path.join(root, 'CLAUDE.md')); } catch { return false; }
  if (!st.isFile() || st.nlink > 1) return false;
  try { return !loadsAgents(fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8')); } catch { return false; }
}

// What the upgrade would do, without doing it.
// the feature a document's label names, in GSF-E's style: F-001, F001 and FEAT-1 all mean F-1
function featureLabel(rel) {
  let txt = '';
  try { txt = fs.readFileSync(path.join(root, rel), 'utf8'); } catch { return null; }
  const fm = txt.match(/^﻿?---\r?\n([\s\S]*?)\r?\n---/);
  const m = fm && fm[1].match(/^feature:[ \t]*["']?([\w-]+)["']?[ \t]*$/m);
  if (!m) return null;
  const n = m[1].match(/^F(?:EAT)?-?0*(\d+)$/i);
  return n ? `F-${n[1]}` : m[1];
}
function makePlan(info) {
  const holes = /\{feature\}|\{session\}|<stack>|\*/g;
  const all = files();
  const plan = { move: [], drop: [], clash: [], retired: [], tooling: [], kept: [], refs: [], labels: [], unsafe: [] };
  // a path from the service that is not a plain path inside the project is never used
  const ok = (rel) => { if (safePath(rel)) return true; if (!plan.unsafe.includes(rel)) plan.unsafe.push(rel); return false; };
  const dirty = unsaved();
  // files the upgrade leaves exactly as they are, and why: a link to outside the project, or a secret (or a file over
  // 5 MB) that is not in git as it is now, so it could not be saved first
  const leave = new Map();
  const leaves = (rel, to) => {
    if (leave.has(rel)) return true;
    let why = null;
    if (!inside(rel) || (to && !inside(to))) why = 'link';
    else if (existsExactly(rel) && (!dirty || dirty.has(rel))) {
      if (isBig(rel)) why = 'big';
      else if (looksSecret(rel) && !encrypted([rel]).size) why = 'secret';
    }
    if (why) leave.set(rel, { why, to });
    return !!why;
  };
  const seen = new Set(Object.keys(info.retired || {})); // a retired document stays where it is, with a note
  const consider = (from, to) => {
    seen.add(from);
    if (from === to || !ok(to)) return;
    if ((info.blank[from] || []).includes(hash(fs.readFileSync(path.join(root, from), 'utf8')))) { if (!leaves(from)) plan.drop.push(from); }
    // two old documents never land on one new file: the second is kept where it is, to merge with the person
    else if ((!caseOnly({ from, to }) && fs.existsSync(path.join(root, to))) || (caseOnly({ from, to }) && existsExactly(to)) || plan.move.some((m) => m.to.toLowerCase() === to.toLowerCase())) plan.clash.push({ from, to });
    else if (!leaves(from, to)) plan.move.push({ from, to });
  };
  for (const m of info.moves) {
    const re = new RegExp('^' + m.from.replace(/[.+?^$()|[\]\\]/g, '\\$&').replace(holes, '([^/]+?)') + '$');
    for (const rel of all) {
      const x = rel.match(re);
      if (!x || seen.has(rel)) continue;
      let i = 1;
      consider(rel, m.to.replace(holes, () => x[i++]));
    }
  }
  for (const rel of all) if (rel.startsWith('docs/sdlc/') && !seen.has(rel)) consider(rel, `docs/${rel.slice('docs/sdlc/'.length)}`);
  // a per-feature document named after its own feature: label (GSF-E ISS-001): prd-auth.md labelled F-001 becomes
  // prd-F-1.md; one without a label is kept and reported, never guessed at
  plan.unlabelled = [];
  for (const b of info.byLabel || []) {
    const re = new RegExp('^' + b.path.replace(/[.+?^$()|[\]\\]/g, '\\$&').replace(holes, '([^/]+?)') + '$');
    for (const rel of all) {
      const i = plan.move.findIndex((m) => m.from === rel);
      const final = i >= 0 ? plan.move[i].to : rel;
      if (plan.drop.includes(rel) || leave.has(rel) || !re.test(final)) continue;
      const label = featureLabel(rel);
      if (!label) { if (!/-F-\d+\.md$/.test(final)) plan.unlabelled.push({ from: rel, want: b.path }); continue; }
      const want = b.path.replace('{feature}', label);
      if (want === final) continue;
      if (i >= 0) plan.move.splice(i, 1);
      consider(rel, want);
    }
  }
  if (fs.existsSync(path.join(root, 'REVIEW.md')) && (info.blank['REVIEW.md'] || []).includes(hash(fs.readFileSync(path.join(root, 'REVIEW.md'), 'utf8'))) && !leaves('REVIEW.md')) plan.drop.push('REVIEW.md');
  // notes GSF-E retired: removed when nobody wrote in them, kept otherwise so nothing written is lost
  for (const [rel, why] of Object.entries(info.retired || {})) {
    if (!ok(rel) || !fs.existsSync(path.join(root, rel))) continue;
    if ((info.blank[rel] || []).includes(hash(fs.readFileSync(path.join(root, rel), 'utf8')))) { if (!leaves(rel)) plan.drop.push(rel); } else plan.retired.push({ rel, why });
  }
  plan.retiredBlank = new Set(plan.drop.filter((r) => (info.retired || {})[r]));
  // the kit's tooling: a file is updated only if it is a version GSF-E put here; one edited here, or the project's
  // own that set-up kept, stays as it is. Line endings do not count (a Windows checkout has CRLF).
  const kit = (info.files || []).filter((f) => ok(f.path));
  const { versions, recorded } = kitHistory(kit.map((f) => f.path));
  // A project in a folder of a bigger repository (a monorepo): GitHub reads .github/ only in the repository's top folder,
  // where set-up puts the kit's (R09-D5). The upgrade leaves .github/ alone, as GSF-E's own upgrade does, and names the
  // kit's GitHub files that are missing there or differ, for the person to decide
  let inFolder = false;
  try { inFolder = git('rev-parse', '--show-prefix').trim() !== ''; } catch { inFolder = false; }
  plan.githubTop = null;
  plan.topKeys = null;
  // The kit's own GitHub files there are brought up to date with the upgrade, in its one commit (R10-E2): one missing
  // there is added, and one that is exactly a version GSF-E shipped, saved in git as it is, is updated. Any other file
  // there (the team's own, or the kit's edited) is never touched, and is named
  plan.topKit = [];
  if (inFolder && kit.some((f) => f.path.startsWith('.github/'))) {
    let top = null;
    try { top = git('rev-parse', '--show-toplevel').trim(); } catch { top = null; }
    const differ = [];
    if (top) for (const f of kit.filter((x) => x.path.startsWith('.github/') && x.path !== '.github/CODEOWNERS' && x.path !== TOP_KEYS)) {
      const abs = path.join(top, ...f.path.split('/'));
      const rel = fromHere(abs);
      let st = null;
      try { st = fs.lstatSync(abs); } catch { /* not there */ }
      if (!st) { let ignored = false; try { git('check-ignore', '-q', '--', abs); ignored = true; } catch { /* not ignored */ } if (!ignored) plan.topKit.push({ rel, abs, content: f.content, how: 'add' }); continue; }
      if (!st.isFile()) { differ.push(f.path); continue; }
      const mine = hash(fs.readFileSync(abs));
      if (mine === hash(f.content)) continue;
      if (!new Set((info.past || {})[f.path] || []).has(mine) && !(versions.get(f.path) && versions.get(f.path).has(mine))) { differ.push(f.path); continue; }
      let saved = false;
      try { git('ls-files', '--error-unmatch', '--', abs); saved = git('status', '--porcelain', '--', abs).trim() === ''; } catch { /* git does not have it */ }
      if (!saved) { differ.push(f.path); continue; }
      plan.topKit.push({ rel, abs, content: f.content, how: 'update' });
    }
    plan.githubTop = { top: top ? path.join(top, '.github') : null, differ };
    // (the keys GitHub's deploy check trusts there: only keys are added to it, said on a line of its own)
    const keysKit = kit.find((f) => f.path === TOP_KEYS);
    plan.topKeys = top ? topKeysPlan(top, keysKit) : null;
    if (top && keysKit && !plan.topKeys) {
      let there = null;
      try { there = fs.readFileSync(path.join(top, ...TOP_KEYS.split('/')), 'utf8'); } catch { /* not there */ }
      if (there === null || there.replace(/\r\n/g, '\n') !== String(keysKit.content).replace(/\r\n/g, '\n')) differ.push(TOP_KEYS);
    }
  }
  for (const f of inFolder ? kit.filter((x) => !x.path.startsWith('.github/')) : kit) {
    const abs = path.join(root, ...f.path.split('/'));
    if (!fs.existsSync(abs)) {
      if (PROJECT_OWNED.has(f.path) && ['CODEOWNERS', 'docs/CODEOWNERS'].some((x) => existsExactly(x))) continue;
      if (!leaves(f.path)) plan.tooling.push({ path: f.path, how: 'add', content: f.content });
      continue;
    }
    const mine = hash(fs.readFileSync(abs));
    if (mine === hash(f.content)) continue;
    if (PROJECT_OWNED.has(f.path)) continue;
    // the project's Claude Code settings are joined, never replaced: its own lines stay (set-up joined GSF-E's to them),
    // and GSF-E's part is brought up to date
    if (f.path === '.claude/settings.json') {
      const current = fs.readFileSync(abs, 'utf8');
      // only GSF-E's own hooks are replaced: those running a script of the kit that is GSF-E's version (or not there);
      // a team's own script, under a name like the kit's or not on disk now, keeps its hook
      const kitByPath = new Map(kit.map((x) => [x.path, x]));
      const gsfScript = (p) => {
        const k = kitByPath.get(p);
        const pastP = (info.past || {})[p] || [];
        if (!k && !pastP.length) return false; // not a script GSF-E ships or ever shipped
        const a = path.join(root, ...p.split('/'));
        if (!fs.existsSync(a)) return true;
        const h = hash(fs.readFileSync(a));
        return (!!k && h === hash(k.content)) || !!(versions.get(p) && versions.get(p).has(h)) || pastP.includes(h);
      };
      const m = refreshSettings(current, f.content, gsfScript);
      if (!m) { plan.kept.push({ path: f.path, own: true, unreadable: true }); continue; }
      if (JSON.stringify(readSettings(current)) === JSON.stringify(JSON.parse(m.text))) continue;
      if (!leaves(f.path)) plan.tooling.push({ path: f.path, how: 'update', content: m.text, merged: true, hooksWereOff: m.hooksWereOff });
      continue;
    }
    const known = versions.get(f.path);
    // GSF-E's: a version set-up or an upgrade saved here, or one GSF-E shipped (the service sends every past version), so
    // an old copy an early set-up never saved is updated (after the save first; undo brings it back), and a team's own
    // file under the same name is not
    const past = new Set((info.past || {})[f.path] || []);
    const gsfs = (known && known.has(mine)) || past.has(mine) || (!known && !recorded && GSF_ONLY.test(f.path));
    // a CLAUDE.md that does not load AGENTS.md is replaced, its old text kept in git; one git ignores here could not be
    // kept, so it stays, with a warning
    if (!gsfs && f.path === 'CLAUDE.md' && staleClaude(f.content)) {
      if (ignoredOf([f.path]).has(f.path)) plan.kept.push({ path: f.path, own: !known, claudeIgnored: true });
      else if (!leaves(f.path)) plan.tooling.push({ path: f.path, how: 'update', content: f.content, replaced: true });
      continue;
    }
    if (!gsfs) { plan.kept.push({ path: f.path, own: !known }); continue; }
    if (!leaves(f.path)) plan.tooling.push({ path: f.path, how: 'update', content: f.content, untracked: !known });
  }
  plan.gitignore = inside('.gitignore') ? gitignoreAdds(info.gitignore) : [];
  plan.mcp = mcpPlan(info, leaves);
  // paths documents mention, and labels, as they will be after the moves; a document left where it is keeps its
  // mentions, and one that is not UTF-8 text is never rewritten
  const stays = new Set([...plan.clash.map((c) => c.from), ...leave.keys()]);
  plan.stays = stays;
  plan.notText = [];
  const renamed = new Map(plan.move.map((m) => [m.from, m.to]));
  const dropped = new Set(plan.drop);
  for (const now of all) {
    const rel = renamed.get(now) || now;
    if (dropped.has(now) || leave.has(now) || !rel.endsWith('.md') || !(rel.startsWith('docs/') || ['AGENTS.md', 'REVIEW.md', 'README.md'].includes(rel))) continue;
    const buf = fs.readFileSync(path.join(root, now));
    const text = buf.toString('utf8');
    const refs = rewrite(text, stays, rel, now) !== text;
    // a document whose id changed gets its new label
    const hit = (info.labels || []).find((l) => pathRe(l.path).test(rel));
    const label = hit && fmLabel(text);
    const relabel = !!(label && hit.formerly.includes(label));
    if (!refs && !relabel) continue;
    if (!textOk(buf)) { plan.notText.push(now); continue; }
    if (leaves(now)) continue;
    if (refs) plan.refs.push(rel);
    if (relabel) plan.labels.push({ rel, from: label, to: hit.id });
  }
  plan.leave = leave;
  return plan;
}

// The "gsf-e" connection an earlier set-up wrote in the project's .mcp.json: GSF-E's connection now comes with the plugin
// itself (the plugin's own .mcp.json, for the address its service setting names, signed in with this computer's GSF-E
// sign-in), so set-up's would be a second one. It comes out only when it is exactly a form set-up wrote for this
// project's service (the simulation's, named by GSF_E_ACCOUNT; the one with no headers; the one with the kit's
// headersHelper), and only for GSF-E's own service: the plugin's connection goes there unless the person points it
// elsewhere, so a project on another service (the local simulation, http://127.0.0.1:8765; a test service) keeps its own,
// or it would lose its service; the upgrade says the plugin can be pointed there instead. The file's other servers and
// settings stay as they are, and a file with nothing else in it goes. Any other "gsf-e" entry is the project's own:
// kept, and said. { content } to write, { remove } to delete the file, { kept } or { elsewhere: <address> } to say, or null
const SET_UP_FORMS = (url) => [{ type: 'http', url, headers: { 'X-GSF-E-Account': '${GSF_E_ACCOUNT:-demo}' } }, { type: 'http', url }, { type: 'http', url, headersHelper: 'node .gsf-e/sign-in.js headers' }].map((x) => JSON.stringify(x));
function mcpPlan(info, leaves) {
  void info;
  const abs = path.join(root, '.mcp.json');
  let text;
  try { if (!fs.lstatSync(abs).isFile()) return null; text = fs.readFileSync(abs, 'utf8'); } catch { return null; }
  let m = null;
  try { m = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { m = null; }
  const servers = m && typeof m === 'object' && !Array.isArray(m) && m.mcpServers && typeof m.mcpServers === 'object' && !Array.isArray(m.mcpServers) ? m.mcpServers : null;
  if (!servers || !Object.prototype.hasOwnProperty.call(servers, 'gsf-e')) return null;
  if (!SET_UP_FORMS(`${String(cfg.server).replace(/\/+$/, '')}/mcp`).includes(JSON.stringify(servers['gsf-e']))) return { kept: true };
  const addr = store.addressOf(cfg.server);
  if (addr !== store.PRODUCTION) return { elsewhere: addr || String(cfg.server).slice(0, 200) };
  if (leaves('.mcp.json')) return null; // (a link, or a secret of another server's not saved in git: said with the others)
  const rest = Object.fromEntries(Object.entries(servers).filter(([k]) => k !== 'gsf-e'));
  if (!Object.keys(rest).length && Object.keys(m).every((k) => k === 'mcpServers')) return { remove: true };
  let out = JSON.stringify({ ...m, mcpServers: rest }, null, 2) + '\n';
  if (/\r\n/.test(text)) out = out.replace(/\n/g, '\r\n');
  if (text.charCodeAt(0) === 0xfeff) out = `\uFEFF${out}`;
  return { content: out };
}
const mcpChanges = (plan) => !!(plan.mcp && (plan.mcp.content || plan.mcp.remove));

// In a monorepo, the keys GitHub's production deploy check trusts (M1-4): .github/gsf-e-service-keys.json at the
// repository's top, shared by every GSF-E project there. After a record-key change, a record signed with the new key
// deploys only once that file has it, so the upgrade adds to it the GSF-E service's keys this kit has and it lacks (or puts
// this kit's copy there when it is missing beside GSF-E's deploy check), saved with the upgrade, which undo takes back too.
// That is the one file outside the project's folder the upgrade changes, and only by adding keys: a key there is never
// removed or changed, nor anything else in the file. A file there with changes not saved in git, one git does not have,
// a link, or one that is not plain keys is left alone, and the line says what to do; so is a key this kit marks revoked
// (after a leak) that the file still trusts. Null when there is nothing to do or say
const TOP_KEYS = '.github/gsf-e-service-keys.json';
function topKeysPlan(top, kitFile) {
  const keysOf = (t) => { try { const j = JSON.parse(String(t).replace(/^﻿/, '')); return j && typeof j === 'object' && !Array.isArray(j) && Array.isArray(j.keys) ? j : null; } catch { return null; } };
  const kitJ = kitFile ? keysOf(kitFile.content) : null;
  if (!kitJ) return null;
  const good = (k) => !!k && typeof k === 'object' && typeof k.id === 'string' && typeof k.spki === 'string';
  const revoked = (k) => k.revoked != null && k.revoked !== false;
  const abs = path.join(top, ...TOP_KEYS.split('/'));
  const rel = fromHere(abs);
  let st = null;
  try { st = fs.lstatSync(abs); } catch { /* not there */ }
  const ids = kitJ.keys.filter(good).filter((k) => !revoked(k)).map((k) => k.id);
  if (!st) return fs.existsSync(path.join(top, '.github', 'deploy-gate.js')) && ids.length ? { rel, abs, write: kitFile.content, added: ids, created: true } : null;
  const there = st.isFile() ? keysOf(fs.readFileSync(abs, 'utf8')) : null;
  const have = new Map((there ? there.keys : []).filter(good).map((k) => [k.id, k]));
  const missing = kitJ.keys.filter((k) => good(k) && !revoked(k) && !have.has(k.id));
  const stillTrusted = kitJ.keys.filter((k) => good(k) && revoked(k) && have.has(k.id) && !revoked(have.get(k.id))).map((k) => k.id);
  if (!missing.length && !stillTrusted.length) return null;
  let why = null;
  if (!st.isFile()) why = 'it is not a plain file (a link or a folder)';
  else if (!there) why = 'it is not plain JSON with a list of keys';
  else {
    let known = false, dirty = true;
    try { git('ls-files', '--error-unmatch', '--', abs); known = true; } catch { /* git does not have it */ }
    try { dirty = git('status', '--porcelain', '--', abs).trim() !== ''; } catch { /* as dirty */ }
    if (!known) why = 'git does not have it';
    else if (dirty) why = 'it has changes not saved in git';
  }
  if (why || !missing.length) return { rel, why, missing: missing.map((k) => k.id), stillTrusted };
  const text = fs.readFileSync(abs, 'utf8');
  let out = JSON.stringify({ ...there, keys: [...there.keys, ...missing] }, null, 2) + '\n';
  if (/\r\n/.test(text)) out = out.replace(/\n/g, '\r\n');
  if (text.charCodeAt(0) === 0xfeff) out = `﻿${out}`;
  return { rel, abs, write: out, added: missing.map((k) => k.id), stillTrusted };
}
function topKeysSay(plan, done) {
  const t = plan.topKeys;
  if (!t) return;
  const v = (a, b) => (done ? a : b);
  const where = 'at the repository\'s top, where GitHub\'s production deploy check reads the GSF-E service\'s keys';
  const them = (l) => (l.length > 1 ? 'them' : 'it');
  if (t.write) say(`  ${v('updated ', 'update  ')} ${t.rel} (${where}: ${t.created ? `it was missing there, so ${v('this kit\'s copy was put there', 'this kit\'s copy goes there')}` : `${v('added', 'adds')} the service's record key${t.added.length > 1 ? 's' : ''} ${t.added.join(', ')} from this kit, so the CI deploy takes records signed with ${them(t.added)}; no key there is removed or changed`}, and nothing else outside this project's folder is touched)`);
  else if (t.missing && t.missing.length) say(`  ${v('kept    ', 'keep    ')} ${t.rel} (${where}: it lacks the service's record key${t.missing.length > 1 ? 's' : ''} ${t.missing.join(', ')}, so the CI deploy refuses records signed with ${them(t.missing)} until it has ${them(t.missing)}. The upgrade leaves it, as ${t.why}: save or undo its changes in git, then upgrade again; or a person sets the repository variable GSF_E_SERVICE_KEYS to this kit's keys, as in .gsf-e/keys.json)`);
  if (t.stillTrusted.length) say(`  ! ${t.rel} (${where}) still trusts the service's key${t.stillTrusted.length > 1 ? 's' : ''} ${t.stillTrusted.join(', ')}, which this kit marks revoked (after a leak). The upgrade only adds keys there, so until a person marks ${them(t.stillTrusted)} "revoked" there too, as in .gsf-e/keys.json, or sets the repository variable GSF_E_SERVICE_KEYS to the keys the GSF-E service's notice gives, the CI deploy there still takes records signed with ${them(t.stillTrusted)}.`);
}
// in a monorepo: the kit's GitHub files at the top that are its own are brought up to date (R10-E2); the others are named
function githubSay(plan, done) {
  const g = plan.githubTop;
  if (!g) return;
  say(`  ${done ? 'kept    ' : 'keep    '} .github/ (this project is in a folder of a bigger repository, and GitHub reads workflows only from the repository's top folder${g.top ? `, ${g.top}` : ''}: the kit's GitHub files are kept there, and the upgrade touches only the kit's own files there.${g.differ.length ? ` There, these are not a version GSF-E shipped (the team's own, edited, or not saved in git), so the upgrade never touches them and GitHub does not run this kit's version of them: GSF-E's checks and release rules in them apply once the team merges them in: ${g.differ.join(', ')}. Whether to replace them is the person's decision.` : ''})`);
  for (const t of plan.topKit || []) say(`  ${done ? (t.how === 'add' ? 'added   ' : 'updated ') : (t.how === 'add' ? 'add     ' : 'update  ')} ${t.rel} (the kit's file at the repository's top${t.how === 'add' ? ', not there yet' : ', as an earlier kit shipped it'})`);
  topKeysSay(plan, done);
}
function show(plan, info, done) {
  const v = (a, b) => (done ? a : b);
  for (const m of plan.move) say(`  ${v('moved   ', 'move    ')} ${m.from} -> ${m.to}`);
  for (const r of plan.drop) say(`  ${v('removed ', 'remove  ')} ${r} (${plan.retiredBlank.has(r) ? 'a blank note GSF-E no longer uses' : 'a blank form nobody filled in; GSF-E now creates it when its step comes'})`);
  for (const c of plan.clash) say(`  ${v('kept    ', 'keep    ')} ${c.from} (${c.to} exists too, or another document moves there: nothing is overwritten; the AI can merge the two with you)`);
  for (const u of plan.unlabelled || []) say(`  ${v('kept    ', 'keep    ')} ${u.from} (one feature's document with no feature label, so its feature is unknown: the AI can label and rename it with you, as ${u.want.replace('{feature}', '<feature>')})`);
  for (const r of plan.retired) say(`  ${v('kept    ', 'keep    ')} ${r.rel} (GSF-E retired this document: ${r.why}. It has writing in it: the AI can move it there with you, then delete it)`);
  for (const t of plan.tooling.filter((x) => x.replaced)) say(`  ${v('replaced', 'replace ')} ${t.path} (${v('it did not load', 'it does not load')} AGENTS.md (no @AGENTS.md line), so the AI never ${v('read', 'reads')} GSF-E's instructions in this project: GSF-E's ${t.path} ${v('replaced', 'replaces')} it. Its old text stays in git, and undo puts it back; the AI can copy any notes of the team's in it into AGENTS.md with you)`);
  for (const k of plan.kept) {
    if (k.unreadable) { say(`  ${v('kept    ', 'keep    ')} ${k.path} (it is not plain JSON settings, so GSF-E's newest locks and rules could NOT be joined to it; the AI can fix it with you, then upgrade again)`); continue; }
    if (k.claudeIgnored) { say(`  ${v('kept    ', 'keep    ')} ${k.path} (it does not load AGENTS.md (no @AGENTS.md line), so the AI does not read GSF-E's instructions in this project; git ignores it here, so its old text could not be kept: once git no longer ignores it (the AI can change that with you), upgrade again and GSF-E's replaces it)`); continue; }
    say(`  ${v('kept    ', 'keep    ')} ${k.path} (${k.own ? 'this project\'s own, as far as git shows: GSF-E has no record of putting it here' : 'edited in this project'}, so it is not replaced; the AI can compare it with GSF-E's newest version with you)`);
  }
  for (const t of plan.tooling.filter((x) => x.merged)) say(`  ${v('joined  ', 'join    ')} ${t.path} (the project's own lines stay; GSF-E's locks and rules in it are brought up to date${t.hooksWereOff ? '; it switched off every hook (disableAllHooks), and so the locks of GSF-E too: that setting is turned off' : ''})`);
  if (plan.kept.some((k) => k.unreadable)) say('WARNING: .claude/settings.json is not plain JSON settings (comments or a trailing comma, for instance), so the newest locks and pop-ups of GSF-E could NOT be joined to it. Fix the file (the AI can), then upgrade again.');
  if (plan.leave && plan.leave.has('.claude/settings.json')) say('WARNING: .claude/settings.json looks like it holds a secret and is not saved in git, so the locks and pop-ups of GSF-E in it are NOT brought up to date. Move the secret to .claude/settings.local.json (this computer only) or .env, then upgrade again.');
  const offLocal = hooksOff(root).filter((f) => f !== '.claude/settings.json');
  if (offLocal.length) say(`WARNING: ${offLocal.join(' and ')} switches off every hook (disableAllHooks), so none of the locks or pop-ups of GSF-E run on this computer. GSF-E never changes that file: remove the setting to turn them on.`);
  for (const t of plan.tooling.filter((x) => x.untracked)) say(`  ${v('updated ', 'update  ')} ${t.path} (GSF-E's earlier version of it is not recorded in this project's git history; the one here now is saved in git first)`);
  for (const [r, { why, to }] of plan.leave) {
    const then = to ? `; move it to ${to} once that is dealt with` : '';
    say(`  ${v('kept    ', 'keep    ')} ${r} (${why === 'link' ? 'it is a link to a place outside this project, so the upgrade leaves it alone'
      : why === 'big' ? `it is over 5 MB and not saved in git, so the upgrade leaves it as it is${then}`
        : `it looks like it holds a secret and is not saved in git, so the upgrade leaves it as it is${then}`})`);
  }
  for (const r of plan.notText) say(`  ${v('kept    ', 'keep    ')} ${r} (not saved as UTF-8 text, so the upgrade does not update paths or labels in it: that would damage it)`);
  githubSay(plan, done);
  for (const r of plan.unsafe) say(`  ${v('skipped ', 'skip    ')} ${r} (the service named a place outside this project, so it is not used)`);
  if (plan.mcp && plan.mcp.content) say(`  ${v('updated ', 'update  ')} .mcp.json (the "gsf-e" connection set-up wrote ${v('was taken', 'is taken')} out: GSF-E's connection now comes with the GSF-E plugin itself, signed in with this computer's GSF-E sign-in; the file's other servers stay as they are)`);
  if (plan.mcp && plan.mcp.remove) say(`  ${v('removed ', 'remove  ')} .mcp.json (it held only the "gsf-e" connection set-up wrote: GSF-E's connection now comes with the GSF-E plugin itself, signed in with this computer's GSF-E sign-in)`);
  if (plan.mcp && plan.mcp.kept) say(`  ${v('kept    ', 'keep    ')} .mcp.json (it has a connection named "gsf-e" that set-up did not write, so the upgrade leaves it as it is. GSF-E's connection now comes with the GSF-E plugin itself, so this one is a second connection by the same name: the AI can look at it with you, and take it out if it is an old GSF-E one)`);
  if (plan.mcp && plan.mcp.elsewhere) say(`  ${v('kept    ', 'keep    ')} .mcp.json (its "gsf-e" connection, which set-up wrote, goes to the GSF-E service at ${String(plan.mcp.elsewhere).replace(/[\u0000-\u001f\u007f]/g, ' ')}, not to GSF-E's own service, so the upgrade keeps it: this project still reaches that service through it. The GSF-E plugin's own connection goes to GSF-E's own service; to have it go to that service instead, say "point GSF-E at ${String(plan.mcp.elsewhere).replace(/[\u0000-\u001f\u007f]/g, ' ')}")`);
  for (const l of plan.labels) say(`  ${v('labelled', 'label   ')} ${l.rel}: ${l.from} -> ${l.to}`);
  const upd = plan.tooling.filter((t) => t.how === 'update').length;
  const add = plan.tooling.length - upd;
  say(`${v('GSF-E kit upgraded', 'The upgrade would bring the GSF-E kit')} to ${info.version}: ${plan.move.length} document(s) ${v('moved', 'to move')} into docs/, ${plan.drop.length} blank form(s) ${v('removed', 'to remove')}, ${plan.retired.length ? `${plan.retired.length} retired document(s) kept to move with you, ` : ''}${upd} of GSF-E's rule and lock file(s) ${v('updated', 'to update')} and ${add} ${v('added', 'to add')}${plan.kept.length ? `, ${plan.kept.length} kept because they were edited here or are this project's own` : ''}, paths ${v('updated', 'to update')} in ${plan.refs.length} document(s)${plan.clash.length ? `, ${plan.clash.length} clash(es) for the AI to merge with you` : ''}.`);
}

// whether the save before the upgrade has something to take: unsaved changes to files git has in the project's
// folder, or unsaved files among `paths` (outside git, everything)
function toSaveFirst(paths) {
  const dirty = unsaved();
  if (!dirty) return true;
  const nested = nestedProjects();
  const known = new Set(git('ls-files', '-z', '--cached', '--', '.').split('\0'));
  const want = new Set(paths);
  const ignored = ignoredOf(paths.filter((p) => !known.has(p) && onDisk(p)));
  return [...dirty].some((f) => !nested.some((d) => f.startsWith(d)) && (known.has(f) || (want.has(f) && !ignored.has(f))));
}
// every file the upgrade writes, moves or removes
const touchedBy = (plan) => [...new Set([...plan.move.flatMap((m) => [m.from, m.to]), ...plan.drop, ...plan.tooling.map((x) => x.path),
  ...plan.refs.map((r) => (plan.move.find((m) => m.to === r) || { from: r }).from), ...plan.refs, ...plan.labels.map((l) => l.rel),
  ...(plan.gitignore.length ? ['.gitignore'] : []), ...(mcpChanges(plan) ? ['.mcp.json'] : []), '.gsf-e/project.json'])];

function apply(plan, info, made) {
  const mkdir = (dir) => { for (let d = dir; !fs.existsSync(d) && d !== path.dirname(d); d = path.dirname(d)) made.push(d); fs.mkdirSync(dir, { recursive: true }); };
  const prune = (rel) => {
    let dir = path.dirname(path.join(root, rel));
    while (dir.startsWith(root) && dir !== root && fs.existsSync(dir) && fs.readdirSync(dir).length === 0) { fs.rmdirSync(dir); dir = path.dirname(dir); }
  };
  if (plan.gitignore.length) fs.appendFileSync(path.join(root, '.gitignore'), `\n# Added by the GSF-E upgrade\n${plan.gitignore.join('\n')}\n`);
  for (const m of plan.move) {
    mkdir(path.dirname(path.join(root, m.to)));
    if (caseOnly(m)) {
      try { git('mv', '-f', '--', m.from, m.to); } catch {
        fs.renameSync(path.join(root, m.from), path.join(root, `${m.to}.gsf-move`));
        fs.renameSync(path.join(root, `${m.to}.gsf-move`), path.join(root, m.to));
      }
    } else fs.renameSync(path.join(root, m.from), path.join(root, m.to));
    prune(m.from);
  }
  for (const r of plan.drop) { fs.rmSync(path.join(root, r)); prune(r); }
  for (const t of plan.tooling) {
    const abs = path.join(root, ...t.path.split('/'));
    mkdir(path.dirname(abs));
    // in the file's own line endings: a Windows checkout keeps CRLF
    const crlf = fs.existsSync(abs) && /\r\n/.test(fs.readFileSync(abs, 'latin1'));
    fs.writeFileSync(abs, crlf ? t.content.replace(/\r?\n/g, '\r\n') : t.content);
  }
  // a document whose paths change gets today as its updated date, in its top frontmatter block only, so a pull request
  // with the upgrade passes the document check (as GSF-E's own upgrade does)
  const d = new Date();
  const today = [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
  const stamp = (t) => t.replace(/^(﻿?---\r?\n[\s\S]*?\r?\n---)/, (fm) => fm.replace(/^updated:[ \t]*.*?(\r?)$/m, `updated: ${today}$1`));
  for (const rel of plan.refs) {
    const abs = path.join(root, rel);
    fs.writeFileSync(abs, stamp(rewrite(fs.readFileSync(abs, 'utf8'), plan.stays, rel, (plan.move.find((m) => m.to === rel) || { from: rel }).from)));
  }
  for (const l of plan.labels) {
    const abs = path.join(root, l.rel);
    const re = new RegExp(`^artifact:[ \\t]*["']?${l.from}["']?[ \\t]*$`, 'm');
    fs.writeFileSync(abs, fs.readFileSync(abs, 'utf8').replace(/^﻿?---\r?\n[\s\S]*?\r?\n---/, (fm) => fm.replace(re, `artifact: ${l.to}`)));
  }
  if (plan.mcp && plan.mcp.content) fs.writeFileSync(path.join(root, '.mcp.json'), plan.mcp.content);
  if (plan.mcp && plan.mcp.remove) fs.rmSync(path.join(root, '.mcp.json'), { force: true });
  if (plan.topKeys && plan.topKeys.write) fs.writeFileSync(plan.topKeys.abs, plan.topKeys.write);
  // the kit's own GitHub files at the repository's top (R10-E2), in their line endings
  for (const t of plan.topKit || []) {
    mkdir(path.dirname(t.abs));
    const crlf = fs.existsSync(t.abs) && /\r\n/.test(fs.readFileSync(t.abs, 'latin1'));
    fs.writeFileSync(t.abs, crlf ? t.content.replace(/\r?\n/g, '\r\n') : t.content);
  }
  cfg.kit = info.version;
  // and when that kit was packed, so no later upgrade takes an older pack of its release (a pack that says none leaves
  // none: a time kept from another kit would not be this one's)
  if (typeof KIT_PACKED === 'string') cfg.kitPacked = KIT_PACKED; else delete cfg.kitPacked;
  fs.writeFileSync(path.join(root, '.gsf-e', 'project.json'), JSON.stringify(cfg, null, 2) + '\n');
}

// Whether an upgrade's changes are in place now: each later commit that reverts it, or reverts such a revert (a
// "Reapply"), turns it off or on again.
function inPlace(full) {
  const on = new Map([[full, true]]);
  let now = true;
  for (const rec of git('log', '--reverse', '--format=%H%x1f%B%x1e', `${full}..HEAD`).split('\x1e')) {
    const [h, body = ''] = rec.trim().split('\x1f');
    if (!h) continue;
    for (const [, t] of body.matchAll(/This reverts commit ([0-9a-f]{7,40})/g)) {
      const was = [...on.keys()].find((k) => k.startsWith(t));
      if (was === undefined) continue;
      now = !on.get(was);
      on.set(h, now);
      break;
    }
  }
  return now;
}
const contains = (a, b) => { try { git('merge-base', '--is-ancestor', a, b); return true; } catch { return false; } };
// Puts the project back as it was before its last kit upgrade, as a new commit (nothing is erased from history).
function undo() {
  const stop = (m) => { say(m); process.exit(1); };
  if (!isGit() || !hasCommit()) stop('There is no GSF-E upgrade to undo in this project.');
  // the newest commit in this project's own folder whose title is an upgrade's (never the revert of one, a
  // "Reapply", or a merge that quotes it): in a repository with several GSF-E projects, nested ones too, each undoes its own
  const nested = nestedProjects();
  // (in a monorepo, an upgrade that changed only the kit's files at the repository's top is this project's when its
  // message names this folder, R10-E2)
  const own = ['.', ...nested.map((d) => `:(exclude,literal)${d}`)];
  const upgrades = (...spec) => git('log', '--no-merges', '--format=%H%x1f%s%x1f%b%x1e', '--', ...spec).split('\x1e')
    .map((l) => l.trim().split('\x1f')).filter(([, s]) => s && SUBJECTS.some((u) => s.startsWith(u)));
  const prefix = git('rev-parse', '--show-prefix').trim();
  const inFolder = new Set(upgrades(...own).map(([h]) => h));
  const hits = !prefix ? upgrades(...own) : upgrades(...own, ':(top).github').filter(([h, , b]) => inFolder.has(h) || String(b || '').includes(`${TOP_LINE}${prefix}`));
  const head = git('rev-parse', 'HEAD').trim();
  const key = keyOf();
  const rec = records()[key];
  // the last upgrade made on this computer, if it is not on the branch checked out now: undoing an older one here
  // would be the wrong upgrade
  if (rec && rec.commit && !contains(rec.commit, head)) {
    let on = [];
    try { on = git('branch', '--format=%(refname:short)', '--contains', rec.commit).split('\n').map((b) => b.trim()).filter(Boolean); } catch { /* none */ }
    let here = '';
    try { here = git('symbolic-ref', '-q', '--short', 'HEAD').trim(); } catch { /* detached */ }
    if (on.length) stop(`The last GSF-E upgrade of this project (commit ${rec.commit.slice(0, 7)}) was saved on the branch ${on.join(', ')}, not on ${here || 'the commit checked out now'}. Nothing was changed. To undo it, switch to ${on[0]} first.`);
  }
  const hit = hits[0];
  if (rec && rec.commit === null && rec.head && contains(rec.head, head) && (!hit || contains(hit[0], rec.head))) {
    stop(`The last GSF-E upgrade of this project${rec.version ? ` (to ${rec.version})` : ''} changed only files git ignores here, so git has no copy of them as they were, and it cannot be undone. Nothing was changed.`);
  }
  if (!hit) stop('There is no GSF-E upgrade to undo in this project.');
  const full = hit[0];
  const sha = full.slice(0, 7);
  // undone already: a later commit reverts it. Undoing again would put the upgrade back.
  if (!inPlace(full)) { say(`The last GSF-E upgrade (${sha}) is already undone. Nothing was changed.`); return; }
  const busy = inProgress();
  if (busy) stop(`${busy} Finish it, or abort it, then undo the upgrade. Nothing was changed.`);
  if (!gitKnowsWho()) stop(`${WHO_HINT} Nothing was changed.`);
  // the work the undo could disturb, saved first: changes to files git has, and new files where the undo puts one back
  const back = git('diff-tree', '--no-commit-id', '--name-only', '--relative', '-r', '--no-renames', '-z', full).split('\0').filter(Boolean);
  let saved = null;
  try { saved = save('chore: save work before undoing the GSF-E upgrade', { paths: back }); } catch (e) { stop(`${e.message} Nothing was changed.`); }
  if (saved) say(`Saved your current work first: commit ${saved}.`);
  const kept = saved ? ` Your current work stays saved (commit ${saved}); nothing else was changed.` : ' Nothing was changed.';
  const was = git('rev-parse', 'HEAD').trim();
  // an upgrade that moved the project's record to another GSF-E release: the service moves it back (the record has
  // changed since, so git cannot just put the old one back), the kit goes back with git, and both are saved together
  const movedRecord = git('diff-tree', '--no-commit-id', '--name-only', '-r', '--no-renames', full, '--', '.sdlc/accounts.json').trim() !== '';
  if (movedRecord) {
    const back = helper('upgrade', '--undo', '--no-commit');
    if (!back.ok) stop(`The upgrade was not undone: ${back.last}${kept}`);
    const signedBack = RECORD_FILES.map((f) => [f, existsExactly(f) ? fs.readFileSync(path.join(root, f)) : null]);
    const inHead = (f) => { try { git('cat-file', '-e', `HEAD:./${f}`); return true; } catch { return false; } };
    for (const f of RECORD_FILES) { if (inHead(f)) git('checkout', 'HEAD', '--', f); else fs.rmSync(path.join(root, f), { force: true }); }
    const cancel = () => { try { git('revert', '--abort'); } catch { try { git('reset', '-q', '--merge'); } catch { /* as git left it */ } } };
    try { git('revert', '--no-commit', full); } catch (e) {
      // only the record clashing is expected (it changed since): the record the service signed takes its place
      let clash = [];
      try { clash = git('diff', '--name-only', '--relative', '--diff-filter=U').split('\n').filter(Boolean); } catch { /* none */ }
      if (!clash.length || clash.some((f) => !RECORD_FILES.includes(f))) {
        cancel();
        stop(`The upgrade could not be undone automatically: files it changed were changed again since, so it is still in place.${kept} (${reason(e)})`);
      }
      for (const f of clash) { if (inHead(f)) git('checkout', 'HEAD', '--', f); else git('rm', '-q', '--cached', '--ignore-unmatch', '--', f); }
    }
    for (const [f, buf] of signedBack) { if (buf === null) fs.rmSync(path.join(root, f), { force: true }); else fs.writeFileSync(path.join(root, f), buf); }
    try {
      git('add', '-A', '--', ...RECORD_FILES.filter((f) => existsExactly(f) || inHead(f)));
      const subject = git('log', '-1', '--format=%s', full).trim();
      git('commit', '-q', '-m', `Revert "${subject}"\n\nThis reverts commit ${full}.\nMoved the project's record back to the GSF-E release before the upgrade, signed by the service.`);
    } catch (e) {
      cancel();
      stop(`The upgrade could not be undone: git could not save it (${reason(e)}), so it is still in place.${kept}`);
    }
    if (back.out) say(back.out);
  } else {
    try { git('revert', '--no-edit', full); } catch (e) {
      try { git('revert', '--abort'); } catch { /* nothing to abort */ }
      stop(`The upgrade could not be undone automatically: files it changed were changed again since, so it is still in place.${kept} (${reason(e)})`);
    }
  }
  const now = git('rev-parse', 'HEAD').trim();
  if (now === was) stop(`The upgrade could not be undone: git made no new commit, so it is still in place.${kept}`);
  if (rec && rec.commit === full) remember(key, undefined);
  say(`Undone: the project is back as it was before the upgrade (commit ${now.slice(0, 7)} reverses ${sha}). Close this Claude Code session and open a new one so the earlier rules and locks load.`);
}

(async () => {
  const arg = ARGS[0] || '';
  if (arg === '--undo') return undo();
  const info = await fetchInfo();
  if (!info) return;
  const plan = makePlan(info);
  // the record moves to another release when the project's record names an older one (a project whose record names
  // none yet is pinned to the newest on its next call: only a release asked for by name moves it)
  const pin = pinHere();
  const moving = !!TARGET && (pin ? TARGET !== pin : !!TO);
  const releaseLine = (done) => `  ${done ? 'moved   ' : 'move    '} the project's GSF-E release: ${pin || '(none named yet)'} -> ${TARGET} (the GSF-E service signs the project's record for GSF-E ${TARGET}, and its calls run that release from then on${pin ? `; undo moves it back while GSF-E ${pin} is still served` : ''})`;
  const nothing = !plan.move.length && !plan.drop.length && !plan.tooling.length && !plan.refs.length && !plan.labels.length && cfg.kit === info.version && !moving && !(plan.topKeys && plan.topKeys.write) && !plan.topKit.length && !mcpChanges(plan);
  const githubNote = !!(plan.githubTop && (plan.githubTop.differ.length || plan.topKeys));
  if (ARGS.includes('--plan')) {
    if (nothing) { say(`This project already has the newest GSF-E kit (${info.version}). Nothing to upgrade.`); if (githubNote) githubSay(plan, false); return; }
    show(plan, info, false);
    if (moving) say(releaseLine(false));
    if (!isGit()) { say(`Nothing was changed. This project is not saved in git, so the upgrade would stop before changing anything: without git it could not be undone. ${IN_GIT_FIRST}`); return; }
    say(`Nothing was changed yet.${toSaveFirst(touchedBy(plan)) ? ' Your current work will be saved in git first (changes to files git already has, and the files the upgrade moves or updates; new files of yours are left as they are), so the upgrade can be undone.' : ''} The upgrade is then saved in git as one step.`);
    return;
  }
  if (nothing) { say(`This project already has the newest GSF-E kit (${info.version}). Nothing to upgrade.`); if (githubNote) githubSay(plan, true); return; }
  // never a new repository: the folder stays as the person keeps it, and an upgrade nobody could undo is not made
  if (!isGit()) { say(`${NOT_IN_GIT} Nothing was changed.`); process.exit(1); }
  // a merge, rebase, cherry-pick, revert or bisect in progress, a conflict, or no branch: saving now would put the
  // conflict in git, or the upgrade would vanish at the next checkout
  const busy = inProgress();
  if (busy) { say(`${busy} Finish it, or abort it, then upgrade. Nothing was changed.`); process.exit(1); }
  if (!gitKnowsWho()) { say(`${WHO_HINT} Nothing was changed.`); process.exit(1); }
  // 0. a starting point to come back to: the work the upgrade could disturb, saved as it is (the record too, when it
  // moves to another release)
  const touched = [...new Set([...touchedBy(plan), ...(moving ? RECORD_FILES : [])])];
  let savedFirst = null;
  try { savedFirst = save('chore: save work before the GSF-E upgrade', { paths: touched }); } catch (e) {
    say(`${e.message} Nothing was changed.`);
    process.exit(1);
  }
  if (savedFirst) say(`Saved your current work first: commit ${savedFirst}.`);
  // every file the upgrade changes is now in git as it is (or is one git ignores): undo can put each one back
  const still = unsaved() || new Set();
  const ign = ignoredOf(touched.filter(onDisk));
  const unsafe = touched.filter((r) => onDisk(r) && still.has(r) && !ign.has(r));
  if (unsafe.length) { say(`These files could not be saved in git first, so the upgrade stopped before changing anything: ${unsafe.join(', ')}.${savedFirst ? ` The work saved first stays saved (commit ${savedFirst}).` : ''}`); process.exit(1); }
  // every file the upgrade may touch, exactly as it is now: if it stops partway, each is put back to this
  const snapshot = new Map([...touched, '.gitignore'].map((rel) => [rel, existsExactly(rel) ? fs.readFileSync(path.join(root, rel)) : null]));
  // (and the keys file at the repository's top the upgrade adds keys to, M1-4: put back too if it stops partway)
  const topAbs = new Map([...(plan.topKeys && plan.topKeys.write ? [[plan.topKeys.rel, plan.topKeys.abs]] : []), ...plan.topKit.map((x) => [x.rel, x.abs])]);
  const topFiles = [...topAbs.keys()];
  for (const [rel, abs] of topAbs) snapshot.set(rel, fs.existsSync(abs) ? fs.readFileSync(abs) : null);
  const index = git('write-tree').trim();
  const head = hasCommit() ? git('rev-parse', 'HEAD').trim() : null;
  const made = [];
  let sha;
  let moved = null;
  try {
    apply(plan, info, made);
    // the record moves to the release whose kit this is: the service signs it, the new kit's helper saves it here, and
    // it is saved in git with the kit, in the one upgrade commit (refused: everything is put back, as for any stop)
    if (moving) {
      moved = helper('upgrade', TARGET, '--no-commit');
      if (!moved.ok) throw new Error(`the GSF-E service did not move the project's record to GSF-E ${TARGET}: ${moved.last}`);
    }
    // a short subject and short body lines, so the commit passes common commit-message checks (commitlint's defaults)
    sha = save([`${SUBJECT}${info.version}`, '', `Moved ${plan.move.length} document(s) into docs/ and removed ${plan.drop.length} blank form(s).`,
      ...(moving ? [`Moved the project's record to GSF-E ${TARGET}, signed by the service.`] : []),
      ...(plan.topKeys && plan.topKeys.write ? [`Added the service's record keys to ${TOP_KEYS} at the top.`] : []),
      ...(plan.topKit.length ? [`Updated ${plan.topKit.length} of the kit's GitHub file(s) at the top.`] : []),
      ...(plan.githubTop ? [`${TOP_LINE}${git('rev-parse', '--show-prefix').trim()}`] : []),
      `Updated GSF-E's rules and locks. ${process.env.CLAUDECODE ? 'Approved by the person in Claude Code.' : 'Run by the person from a terminal.'}`].join('\n'), { paths: touched, tracked: false, hold: false, top: topFiles });
  } catch (e) {
    putBack(snapshot, index, made);
    say(`The upgrade stopped partway (${String(e.message).split('\n')[0]}). Every file it touched is back exactly as it was before it, unsaved writing included.${savedFirst ? ` The work saved first stays saved (commit ${savedFirst}).` : ''}`);
    process.exit(1);
  }
  // the upgrade's own commit, for undo on this computer: never the person's, and never one on another branch
  remember(keyOf(), { commit: sha ? git('rev-parse', 'HEAD').trim() : null, head, version: info.version, ...(moving ? { release: TARGET } : {}) });
  show(plan, info, true);
  if (moving) { say(releaseLine(true)); if (moved && moved.out) say(moved.out); }
  // where the old CLAUDE.md went: git has it as it was, in the commit before the upgrade (GSF-E NEW-U6)
  const replaced = plan.tooling.filter((t) => t.replaced).map((t) => t.path);
  if (replaced.length && sha && head) say(`${replaced.join(', ')}: the old text is in git, in commit ${head.slice(0, 7)} (the one before the upgrade), and undoing the upgrade puts it back.`);
  if (sha) say(`Saved in git as commit ${sha}. To undo it, say "undo the GSF-E upgrade". Next: close this Claude Code session and open a new one, so the new rules and locks load.`);
  else say('Every file it changed is one git ignores in this project, so nothing was saved in git and it cannot be undone. Next: close this Claude Code session and open a new one, so the new rules and locks load.');
})().catch((e) => { say(`GSF-E upgrade failed: ${e.message}`); process.exitCode = 1; });
