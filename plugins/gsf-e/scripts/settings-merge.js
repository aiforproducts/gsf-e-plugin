// A project that already uses Claude Code keeps its own settings, and GSF-E's locks and rules join them: its own allow,
// ask and deny lines stay and GSF-E's are added; GSF-E's hooks go beside its own; a setting GSF-E also sets keeps the
// project's own value, which is named. Settings that are not plain JSON cannot be joined: said plainly.
// Used by set-up (joining the kit to a project's own settings) and the kit upgrade (bringing GSF-E's part up to date).
// GSF-E's engine has the same code (engine/lib/settings.js); a test keeps the two the same.
'use strict';

// a byte-order mark (some Windows editors add one) is not part of the settings
const noMark = (t) => (String(t).charCodeAt(0) === 0xfeff ? String(t).slice(1) : String(t));
const readSettings = (t) => (noMark(t).trim() === '' ? {} : JSON.parse(noMark(t))); // an empty file is no settings yet
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

function mergeSettings(ownText, kitText) {
  let own;
  try { own = readSettings(ownText); } catch { return null; }
  if (!isObj(own)) return null;
  const kit = JSON.parse(kitText);
  const out = { ...own };
  const kept = [];
  const replaced = []; // a part of the person's file Claude Code could not use anyway (a list that is not a list)
  const obj = (v, label) => { if (v === undefined || isObj(v)) return { ...(v || {}) }; replaced.push(label); return {}; };
  const add = (into, key, value, label) => {
    if (into[key] === undefined) into[key] = value;
    else if (JSON.stringify(into[key]) !== JSON.stringify(value)) kept.push(label);
  };
  for (const [k, v] of Object.entries(kit)) {
    if (k === 'permissions' || k === 'hooks') continue;
    if (isObj(v)) {
      out[k] = obj(own[k], k);
      for (const [kk, vv] of Object.entries(v)) add(out[k], kk, vv, `${k} ${kk}`);
    } else add(out, k, v, k);
  }
  const p = obj(own.permissions, 'permissions');
  for (const [k, v] of Object.entries(kit.permissions || {})) {
    if (!Array.isArray(v)) { add(p, k, v, `permissions ${k}`); continue; }
    if (p[k] !== undefined && !Array.isArray(p[k])) replaced.push(`permissions ${k}`);
    p[k] = [...new Set([...(Array.isArray(p[k]) ? p[k] : []), ...v])];
  }
  out.permissions = p;
  const h = obj(own.hooks, 'hooks');
  for (const [event, groups] of Object.entries(kit.hooks || {})) {
    if (h[event] !== undefined && !Array.isArray(h[event])) replaced.push(`hooks ${event}`);
    const have = Array.isArray(h[event]) ? [...h[event]] : [];
    const seen = new Set(have.map((g) => JSON.stringify(g)));
    for (const g of groups) if (!seen.has(JSON.stringify(g))) have.push(g);
    h[event] = have;
  }
  out.hooks = h;
  // a setting that switches off every hook switches off GSF-E's locks too: it is turned back on, and said
  const hooksWereOff = switchedOn(out.disableAllHooks);
  if (hooksWereOff) out.disableAllHooks = false;
  return { text: JSON.stringify(out, null, 2) + '\n', kept, replaced, hooksWereOff };
}
// Whether settings hold a secret: a value under a key that names one (an API key in env, a token, a password) that is
// a real value, not a placeholder or a reference, or a value in a well-known token format. Settings that do are
// joined only when git already has them as they are (or ignores them), so the join never saves a secret.
const TOKEN = /\b(sk-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|AKIA[0-9A-Z]{16}|xox[abprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{30,}|glpat-[A-Za-z0-9_-]{20,}|hf_[A-Za-z0-9]{30,}|npm_[A-Za-z0-9]{30,})/;
const SECRET_KEY = /(key|token|secret|passw(or)?d|pwd|credential|auth)/i;
const PLACEHOLDER = /^(\$\{.*\}|<.*>|x+|\*+|changeme|example|your[-_ ].*|todo|tbd|none|null|true|false)$/i;
function settingsSecret(text) {
  let s;
  try { s = readSettings(text); } catch { return TOKEN.test(String(text)); }
  let found = false;
  (function walk(v, k) {
    if (found) return;
    // (Claude Code's apiKeyHelper, awsAuthRefresh and awsCredentialExport hold a command that fetches a key, not a key)
    if (typeof v === 'string') { if (TOKEN.test(v) || (k && SECRET_KEY.test(k) && !/(Helper|Refresh|Export)$/.test(k) && v.length >= 8 && !PLACEHOLDER.test(v.trim()) && !/\s/.test(v.trim()))) found = true; return; }
    if (v && typeof v === 'object') for (const [kk, vv] of Object.entries(v)) walk(vv, Array.isArray(v) ? k : kk);
  })(s, null);
  return found;
}
// Claude Code settings files that switch off every hook (disableAllHooks), and so every GSF-E lock: the project's
// shared settings and the person's own on this computer (settings.local.json, which GSF-E never changes)
// (also the person's own settings for every project, and the company's managed settings, where allowManagedHooksOnly
// switches off every project hook)
const switchedOn = (v) => v !== undefined && v !== null && v !== false && v !== 'false' && v !== 0 && v !== '0';
function hooksOff(root) {
  const fs = require('fs'), path = require('path'), os = require('os');
  const read = (f) => { try { const s = readSettings(fs.readFileSync(f, 'utf8')); return isObj(s) ? s : null; } catch { return null; } };
  const out = ['.claude/settings.json', '.claude/settings.local.json'].filter((rel) => { const s = read(path.join(root, ...rel.split('/'))); return !!s && switchedOn(s.disableAllHooks); });
  const user = read(path.join(os.homedir(), '.claude', 'settings.json'));
  if (user && switchedOn(user.disableAllHooks)) out.push('~/.claude/settings.json (the person\'s own, for every project)');
  const managed = process.platform === 'win32' ? path.join(process.env.ProgramData || 'C:/ProgramData', 'ClaudeCode', 'managed-settings.json')
    : process.platform === 'darwin' ? '/Library/Application Support/ClaudeCode/managed-settings.json' : '/etc/claude-code/managed-settings.json';
  const m = read(managed);
  if (m && (switchedOn(m.disableAllHooks) || m.allowManagedHooksOnly === true)) out.push(`the company's managed settings (${managed})`);
  return out;
}

// the script a hook's command runs, when it is in one of GSF-E's places: .claude/scripts/hooks/, .gsf-e/, the engine
const GSF_SCRIPT = /(\.claude[\\/]scripts[\\/]hooks[\\/][\w.-]+|\.gsf-e[\\/][\w.-]+|\.claude[\\/]sdlc\.js)/;
// The permission rules GSF-E once wrote and no longer ships, taken out at an upgrade: the Read denies that refused a
// public key (.pub), ~/.ssh/config, known_hosts and ~/.aws/config, and a .pem or .key file, which now asks (R09-K16's
// follow-up); the wide credential denies that refused the reads the hook lets run (R10-K10), now narrower. Only these
// exact lines; a project's own rules stay
const RETIRED_RULES = { deny: ['Read(/**/id_rsa*)', 'Read(/**/id_ed25519*)', 'Read(~/.ssh/**)', 'Read(//c/Users/*/.ssh/**)', 'Read(~/.aws/**)', 'Read(//c/Users/*/.aws/**)', 'Read(/**/*.pem)', 'Read(/**/*.key)',
  'Bash(git config --global:*)', 'Bash(git config --system:*)', 'Bash(gh auth:*)', 'Bash(npm config get:*)'] };
// The kit upgrade: the project's own lines stay; GSF-E's hooks are replaced by the newest kit's (so a hook GSF-E
// changed or retired does not run twice, or point at a script that is gone), and its rules are joined as at set-up.
// isGsf(path) says whether a script is GSF-E's (one it ships or shipped): a project's own hook there is kept.
// null when the file is not plain JSON settings.
function refreshSettings(currentText, kitText, isGsf = () => true) {
  const gsfHook = (x) => { const m = String((x && x.command) || '').match(GSF_SCRIPT); return !!m && isGsf(m[1].split('\\').join('/')); };
  let cur;
  try { cur = readSettings(currentText); } catch { return null; }
  if (!isObj(cur)) return null;
  if (isObj(cur.hooks)) {
    const hooks = {};
    for (const [event, groups] of Object.entries(cur.hooks)) {
      if (!Array.isArray(groups)) { hooks[event] = groups; continue; }
      const own = groups.map((g) => (isObj(g) && Array.isArray(g.hooks) ? { ...g, hooks: g.hooks.filter((x) => !gsfHook(x)) } : g))
        .filter((g) => !(isObj(g) && Array.isArray(g.hooks) && g.hooks.length === 0));
      if (own.length) hooks[event] = own;
    }
    cur.hooks = hooks;
  }
  // (GSF-E's own rules it no longer ships go too, so a narrower rule is not refused by the old wider one)
  if (isObj(cur.permissions)) {
    for (const [k, gone] of Object.entries(RETIRED_RULES)) if (Array.isArray(cur.permissions[k])) cur.permissions = { ...cur.permissions, [k]: cur.permissions[k].filter((r) => !gone.includes(r)) };
  }
  return mergeSettings(JSON.stringify(cur), kitText);
}

module.exports = { mergeSettings, refreshSettings, readSettings, hooksOff, settingsSecret };
