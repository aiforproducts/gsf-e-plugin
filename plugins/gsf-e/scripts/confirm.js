#!/usr/bin/env node
// PreToolUse hook: set-up, the kit upgrade and its undo, and disconnect write GSF-E's rules and locks into the project and
// save them in git. The AI is never allowed to approve changes to its own rules, so Claude Code always asks the person
// to confirm, in every permission mode; that Yes is their sign-off, and they never have to save anything by hand.
// The upgrade preview (--plan), run plainly, changes nothing and is not asked.
// The sign-in (signin.js) asks too: signing out, changing the display name and closing the account; and a sign-in to a
// service at an address that is not GSF-E's own (nor one this computer is signed in to already), which would get the
// person's sign-in. Its status, the GSF-E id, the waits, and opening the Terms page (the person answers there, in the
// browser) are not asked. Any other command that names ".gsf-e" or "sign-in" (a pattern such as sign-in.* too, and
// node -e or -p code that names them) asks, readers included: this computer's GSF-E sign-in (its tokens) is kept under
// those names. Only GSF-E's own runs are not asked for that: the project's helper (node .gsf-e/gsf.js ...) and the
// plugin's own scripts through the plugin's folder. This is best effort: a command that reaches the sign-in without
// naming it (a script file of its own, words built at run time) is not seen; the AI's file tools are refused on the
// sign-in's folder (Read, Edit, Write and the like, when this hook runs on them), and a GSF-E project's settings deny
// reading it too.
// The line is read with GSF-E's command reader (reader.js, a copy of the one GSF-E's hooks share): only a script this
// plugin ships, run by node (its path through ${CLAUDE_PLUGIN_ROOT}, the plugin's own folder however it is written, or
// a folder the line cd's into), is asked about, in its words. A project's own scripts/setup.js is not the plugin's. A
// line that names these scripts and cannot be read plainly (piped into a shell, a script name built in node -e or with a
// $ in its name) asks once. The helper's commands (node .gsf-e/gsf.js ...) are the project kit's to ask about.
'use strict';
const fs = require('fs');
const path = require('path');
// (the reader is this plugin's own copy, beside this file; were it missing, a line naming these scripts asks, R10-K11)
let reader = null;
try { reader = require(path.join(__dirname, 'reader.js')); } catch { reader = null; }
const read = (line) => reader.read(line), commandOf = (input) => reader.commandOf(input);

const NAMES = ['setup', 'upgrade', 'disconnect', 'signin'];
const slash = (p) => String(p).replace(/\\/g, '/').replace(/\/(\.\/)+/g, '/').replace(/\/{2,}/g, '/').replace(/\/+$/, '').toLowerCase();
const homes = [process.env.CLAUDE_PLUGIN_ROOT, path.dirname(__dirname)].filter(Boolean).map(slash);
const MENTIONS = /claude_plugin_root|[\\/]plugins[\\/]|(^|[^a-z0-9_-])(setup|upgrade|disconnect|signin)(\.js)?([^a-z0-9_-]|$)/i;
// the plugin's script a path names: setup, upgrade, disconnect or signin, or null
function pluginScript(word, dir) {
  const named = String(word).replace(/\$\{?CLAUDE_PLUGIN_ROOT\}?/g, homes[0] || '');
  const full = slash(/^([\\/]|[A-Za-z]:|~)/.test(named) ? named : `${dir}/${named}`).split('/').reduce((out, x) => (x === '..' ? out.slice(0, -1) : x === '.' ? out : [...out, x]), []).join('/');
  const m = /\/scripts\/(setup|upgrade|disconnect|signin)(\.js)?$/.exec(full);
  if (!m) return null;
  const folder = full.slice(0, -m[0].length);
  const ours = homes.includes(folder) || /\/plugins\/(.*\/)?gsf-e[^/]*(\/.*)?$/.test(folder) || (() => { try { return JSON.parse(fs.readFileSync(path.join(folder, '.claude-plugin', 'plugin.json'), 'utf8')).name === 'gsf-e'; } catch { return false; } })();
  return ours ? m[1] : null;
}
function question(line, cwd, raw = line) {
  const r = read(line);
  let dir = slash(cwd), found = null, odd = false;
  // (the folder as the disk names it, where the sign-in finds a project's .gsf-e/project.json)
  let here = String(cwd);
  const signins = [];
  let setupAt = null; // (the address a set-up names with --server, when it is not GSF-E's own)
  for (const n of r.cmds) {
    if (['cd', 'pushd', 'chdir', 'set-location', 'sl'].includes(n.prog)) { const to = n.args.find((x) => !x.startsWith('-')); if (to) { dir = slash(/^([\\/]|[A-Za-z]:)/.test(to) || /CLAUDE_PLUGIN_ROOT/.test(to) ? to.replace(/\$\{?CLAUDE_PLUGIN_ROOT\}?/g, homes[0] || '') : `${dir}/${to}`); here = path.resolve(here, to); } continue; }
    const node = ['node', 'bun', 'deno', 'tsx'].includes(n.prog);
    if (node && n.args.some((x, i) => /^(-e|-p|--eval|--print)$/.test(x) && MENTIONS.test(n.args[i + 1] || ''))) odd = true;
    let k = 0; while (node && k < n.args.length && n.args[k].startsWith('-')) k += /^(-r|--require|--import|--loader)$/.test(n.args[k]) ? 2 : 1;
    const word = node ? n.args[k] : n.word;
    if (word === undefined) continue;
    const base = word.split(/[\\/]/).pop(), stem = base.replace(/\.js$/i, '').toLowerCase();
    // (a folder named by a variable may be the plugin's: node "$P/disconnect.js")
    const which = pluginScript(word, dir) || (node && /[$`]/.test(word.slice(0, -base.length || undefined)) && NAMES.includes(stem) ? stem : null);
    if (which === 'signin') { signins.push({ rest: n.args.slice(k + 1), env: n.env, dir: here }); continue; }
    if (which) {
      const rest = n.args.slice(k + 1);
      // the preview: --plan (with a release named by --to), run plainly
      const preview = which === 'upgrade' && rest.includes('--plan') && !rest.includes('--undo') && !Object.keys(n.env).length && k === 0 && rest.every((x, i) => x === '--plan' || x === '--to' || rest[i - 1] === '--to');
      if (which === 'setup' && rest.includes('--server')) setupAt = rest[rest.indexOf('--server') + 1] || '(none)';
      if (!preview) found = found === 'disconnect' || which === 'disconnect' ? 'disconnect' : found === 'setup' || which === 'setup' ? 'setup' : { which, rest };
    } else if (node && /[$`…*?[]/.test(base) && MENTIONS.test(r.line)) odd = true;
  }
  if (!found && !odd && r.unclear.length && MENTIONS.test(r.line)) odd = true;
  // (the sign-in's own questions beside any other the line raises: the person sees everything it does)
  const also = [...new Set([...signins.map(signInQuestion), ...r.cmds.map(pluginsQuestion)].filter(Boolean))];
  const at = found === 'setup' && setupAt !== null && (!signinLib || storeLib && storeLib.addressOf(setupAt) !== signinLib.PRODUCTION) ? ` It connects this folder to the GSF-E service at ${shown(setupAt, 200)}, not GSF-E's own address${signinLib ? ` (${signinLib.PRODUCTION})` : ''}: say yes only if you know it and trust it.` : '';
  const main = mainQuestion(found, odd);
  return [main && at ? main.replace(/ Your Yes is your sign-off.$/, `${at} Your Yes is your sign-off.`) : main, ...also, storeQuestion(r, raw, cwd), encodedQuestion(r)].filter(Boolean).join(' Also: ') || null;
}
// PowerShell given its code in a coded form (-EncodedCommand, -enc, -ec, -e, or any other short form of it): nobody can
// read what it runs before it runs, so it always asks
const encodedFlag = (x) => { const m = /^[-/]([a-z]+)$/i.exec(String(x)); if (!m) return false; const w = m[1].toLowerCase(); return w === 'e' || w === 'ec' || (w.length >= 2 && ['encodedcommand', 'encodedarguments'].some((f) => f.startsWith(w))); };
function encodedQuestion(r) {
  const coded = r.cmds.some((n) => /^(pwsh|powershell|powershell_ise)$/.test(n.prog) && (n.args || []).some(encodedFlag));
  return coded ? 'GSF-E: this command runs PowerShell code written in a coded form (-EncodedCommand), which cannot be read before it runs, so GSF-E cannot tell what it does: it could read this computer\'s GSF-E sign-in (its tokens), or change GSF-E\'s rules or Claude Code\'s plugins. Say yes only if you know exactly what it runs.' : null;
}
function mainQuestion(found, odd) {
  if (found === 'disconnect') return 'GSF-E: disconnect this folder from the GSF-E service, saved in git. GSF-E\'s locks come off; your code and documents stay as they are. Your Yes is your sign-off.';
  if (found === 'setup') return 'GSF-E: connect this folder and add GSF-E\'s safety kit (house rules for the AI, locks, GitHub checks), saved in git. Your own files are not touched; if the project already has Claude Code settings, GSF-E\'s locks and rules are added to them and yours are kept. Your Yes is your sign-off.';
  if (found && found.rest.includes('--undo')) return 'GSF-E: undo the kit upgrade. This puts back the earlier rules, locks and document places (and, if the upgrade moved the project to another GSF-E release, moves it back to the one before, while that one is still served), and saves that in git. Your Yes is your sign-off.';
  if (found) {
    const to = found.rest[found.rest.indexOf('--to') + 1];
    const release = found.rest.includes('--to') && /^[0-9A-Za-z][0-9A-Za-z.+-]{0,63}$/.test(to || '') ? to : null;
    return `GSF-E: upgrade this project's kit${release ? ` and move the project to GSF-E ${release} (the service signs its record for that release)` : ' (and, when the service has a newer GSF-E release, move the project to it: the service signs its record for that release)'}. This saves your current work in git, moves documents into docs/, updates GSF-E's rules and locks, and saves the upgrade in git. Your Yes is your sign-off; say "undo the GSF-E upgrade" to reverse it.`;
  }
  return odd ? 'GSF-E: this command runs one of GSF-E\'s own scripts, or builds a command that could (set-up, upgrade, disconnect or the sign-in). They change GSF-E\'s rules and locks in this project and save that in git, or this computer\'s GSF-E sign-in. Say yes only if you asked for that. Your Yes is your sign-off.' : null;
}

// ---------- Claude Code's own plugins (the update-plugin routine) ----------
// A command that changes this computer's Claude Code plugins or marketplaces (claude plugin install, update, uninstall,
// enable, disable, configure, prune; claude plugin marketplace add, remove, update) asks, in plain words: it changes
// what the AI itself runs, which the AI never decides alone. Listing them, and the help, are not asked. Claude Code is
// found however it is started: claude (claude.exe), npx @anthropic-ai/claude-code, a program named by a variable or
// $(...) that is given plugin words ($C plugin install, "$(which claude)" plugin configure), and PowerShell's
// Start-Process (or cmd's start) starting it
const CLAUDE_PROGS = new Set(['claude', 'claude-code']);
const progName = (w) => String(w).split(/[\\/]/).pop().replace(/\.(exe|cmd|bat|ps1)$/i, '').replace(/(.)@[^@/]*$/, '$1').toLowerCase();
function claudeArgs(n) {
  const a = n.args || [];
  if (CLAUDE_PROGS.has(n.prog)) return a;
  if (n.progDyn && ['plugin', 'plugins'].includes(a.find((x) => !x.startsWith('-')))) return a;
  if (['start-process', 'saps', 'start'].includes(n.prog)) {
    const words = [];
    for (let i = 0; i < a.length; i++) {
      const x = a[i];
      if (/^-(filepath|argumentlist|args|wait|nonewwindow|passthru|usenewenvironment|loaduserprofile)$/i.test(x)) continue;
      if (/^-(workingdirectory|windowstyle|verb|redirectstandard\w*|credential)$/i.test(x)) { i++; continue; }
      words.push(...x.split(/[\s,]+/).filter(Boolean));
    }
    const k = words.findIndex((x) => CLAUDE_PROGS.has(progName(x)));
    if (k >= 0) return words.slice(k + 1);
  }
  return null;
}
function pluginsQuestion(n) {
  const args = claudeArgs(n);
  if (!args) return null;
  const a = args.filter((x, i, all) => !x.startsWith('-') && !/^(-s|--scope|--config|-c)$/.test(all[i - 1] || ''));
  if (!['plugin', 'plugins'].includes(a[0])) return null;
  const what = shown(a.slice(3).length ? `${a[2]} ${a.slice(3).join(' ')}` : a[2] || '', 120);
  if (a[1] === 'marketplace') {
    if (!a[2] || ['list', 'help'].includes(a[2])) return null;
    if (a[2] === 'add') return `GSF-E: add the plugin marketplace ${shown(a[3] || '(none named)', 120)} to Claude Code on this computer, so its plugins can be installed. Say yes only if you asked for that.`;
    if (['remove', 'rm'].includes(a[2])) return `GSF-E: remove the plugin marketplace ${shown(a[3] || '(none named)', 120)} from Claude Code on this computer; the plugins installed from it go too. Your projects and files are not touched. Say yes only if you asked for that.`;
    return `GSF-E: change Claude Code's plugin marketplaces on this computer (${what}). Say yes only if you asked for that.`;
  }
  if (!a[1] || ['list', 'details', 'help', 'validate', 'tag', 'eval', 'test'].includes(a[1])) return null;
  const p = shown(a[2] || '(none named)', 120);
  if (a[1] === 'update') return `GSF-E: update the plugin ${p} on this computer to its newest release. It changes what the AI runs here, and takes effect when Claude Code is opened again. Your projects and files are not touched. Say yes only if you asked for that.`;
  if (['install', 'i'].includes(a[1])) return `GSF-E: install the plugin ${p} in Claude Code on this computer. It changes what the AI runs here, and takes effect when Claude Code is opened again. Say yes only if you asked for that.`;
  if (['uninstall', 'remove'].includes(a[1])) return `GSF-E: remove the plugin ${p} from Claude Code on this computer. Your projects and files are not touched. Say yes only if you asked for that.`;
  if (a[1] === 'configure') {
    // (showing a plugin's settings changes nothing; saving them, from stdin, does. The values are named when the line
    // gives them in plain view, from echo or printf; the GSF-E service address is said in plain words)
    if (!args.includes('--values-stdin')) return null;
    const given = n.from && ['echo', 'printf', 'write-output'].includes(n.from.prog) ? n.from.args.filter((x) => !/^-[neE]+$/.test(x)).join(' ') : n.doc || n.here || null;
    let values = null;
    try { values = given ? JSON.parse(given) : null; } catch { values = null; }
    const url = values && typeof values.service_url === 'string' ? values.service_url : null;
    if (url !== null && /^gsf-e@/.test(a[2] || '')) {
      const own = signinLib && storeLib && storeLib.addressOf(url) === signinLib.PRODUCTION;
      return own ? `GSF-E: point the GSF-E plugin on this computer at GSF-E's own service (${signinLib.PRODUCTION}) again. It takes effect when Claude Code is opened again. Say yes only if you asked for that.`
        : `GSF-E: point the GSF-E plugin's connection on this computer at ${shown(url, 200)}, not GSF-E's own service${signinLib ? ` (${signinLib.PRODUCTION})` : ''}. Use it only to test GSF-E on this computer; it takes effect when Claude Code is opened again. Say yes only if you know that address and trust it.`;
    }
    return `GSF-E: change the settings of the plugin ${p} on this computer${given ? ` to ${shown(given, 200)}` : ''}. Say yes only if you asked for that.`;
  }
  return `GSF-E: change Claude Code's plugins on this computer (${shown(a.slice(1).join(' '), 120)}). Say yes only if you asked for that.`;
}

// ---------- the sign-in (signin.js) ----------
let signinLib = null, storeLib = null;
try { signinLib = require(path.join(__dirname, 'signin.js')); } catch { signinLib = null; }
try { storeLib = require(path.join(__dirname, 'sign-in-store.js')); } catch { storeLib = null; }
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g;
const shown = (t, n = 200) => String(t).replace(CONTROL, ' ').trim().slice(0, n);
// The question a sign-in command raises, in plain words, or null (its status, the GSF-E id, the waits, opening the
// Terms page, a sign-in to GSF-E's own address or to one this computer is signed in to already)
function signInQuestion({ rest, env, dir }) {
  void env; void dir;
  const cmd = rest.find((x) => !x.startsWith('-'));
  if (!signinLib) return 'GSF-E: this runs GSF-E\'s sign-in, which may change this computer\'s GSF-E sign-in. Say yes only if you asked for that.';
  if (['status', 'wait', 'terms', 'whoami'].includes(cmd)) return null;
  const { address, named } = signinLib.addressFor({ args: rest });
  const where = address || shown(named);
  const notOurs = address !== signinLib.PRODUCTION ? ` (the GSF-E service at ${where}, not GSF-E's own address ${signinLib.PRODUCTION})` : '';
  if (cmd === 'start') {
    let known = address === signinLib.PRODUCTION;
    try { known = known || (!!address && !!storeLib && !!storeLib.entryFor(address)); } catch { /* as unknown */ }
    return known ? null : `GSF-E: sign in to the GSF-E service at ${where}. This is not GSF-E's own address (${signinLib.PRODUCTION}), so your GSF-E sign-in (your GSF-E id and its sign-in tokens) would go to that address. Say yes only if you know it and trust it.`;
  }
  if (cmd === 'name') { const i = rest.indexOf('name'); return `GSF-E: change your GSF-E display name on this computer to "${shown(rest[i + 1] || '', 60)}"${notOurs}. Teammates see it in each project's record from your next GSF-E action there; earlier commits keep the name they have.`; }
  if (cmd === 'sign-out') return `GSF-E: sign out of GSF-E on this computer${notOurs}: its sign-in is deleted here, and GSF-E does nothing for you on this computer until you sign in again. Your account and projects stay as they are.`;
  if (cmd === 'close-account') return `GSF-E: close your GSF-E account${notOurs}, for good. GSF-E deletes your account at its sign-in service (WorkOS: your email, names and sign-in links), closes your projects that have nobody else on them when this folder is one of them, and signs this computer out. Your code, documents and records stay as they are, and the record of your acceptance of the Terms is kept for 3 years. This cannot be undone.`;
  // (a command this plugin does not know: asked, as it may change this computer's sign-in)
  return cmd ? `GSF-E: this runs GSF-E's sign-in (${shown(cmd, 40)})${notOurs}, which may change this computer's GSF-E sign-in. Say yes only if you asked for that.` : null;
}
// this computer's sign-in files: the store, its lock, a sign-in waiting, and their temporary copies
const SIGN_IN_FILE = /^sign-in(\.json|\.lock|-pending\.json)(\..*)?$/i;
const storeDir = () => { try { return storeLib ? storeLib.dirOf() : null; } catch { return null; } };
const homeOf = () => { try { return require('os').homedir(); } catch { return ''; } };
// (the part that exists made real, links followed and Windows' short names such as RUNNER~1 made long, the rest kept:
// a file that is not there yet is named by its folder's real path too)
const real = (x) => {
  const p = path.resolve(x);
  try { return fs.realpathSync.native(p); } catch { /* below */ }
  const up = path.dirname(p);
  return up === p ? p : path.join(real(up), path.basename(p));
};
const samePath = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
const full = (p) => path.resolve(String(p).replace(/^~(?=$|[\\/])/, homeOf()));
// whether a path is one of them (~ is the home folder; links followed for the part that exists)
function isSignInPath(p) {
  const dir = storeDir();
  if (!dir || typeof p !== 'string' || !p) return false;
  const f = full(p);
  return SIGN_IN_FILE.test(path.basename(f)) && samePath(real(path.dirname(f)), real(dir));
}
const isSignInDir = (p) => { const dir = storeDir(); return !!dir && typeof p === 'string' && !!p && samePath(real(full(p)), real(dir)); };
// whether a path is in this computer's sign-in folder (the folder itself, or anything in it)
const inSignInDir = (p) => {
  const dir = storeDir();
  if (!dir || typeof p !== 'string' || !p) return false;
  const f = real(full(p)), d0 = real(dir);
  const rel = path.relative(d0, f);
  return samePath(f, d0) || (!!rel && !rel.startsWith('..') && !path.isAbsolute(rel));
};
// whether a folder holds this computer's sign-in folder (a search there may reach it)
const aboveSignInDir = (p) => {
  const dir = storeDir();
  if (!dir) return false;
  const f = real(full(typeof p === 'string' && p ? p : process.cwd())), d0 = real(dir);
  const rel = path.relative(f, d0);
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
};
// A command that names ".gsf-e" or "sign-in" asks, whatever runs it (readers too: cat, grep, Get-Content, tar, cp, a
// node -e or -p): this computer's GSF-E sign-in is kept under those names (<home>/.gsf-e/sign-in.json). A pattern that
// could name them asks too (~/.gsf-e/*, sign-in.*, ~/.gsf?e/*). Only GSF-E's own runs are not asked for it: the
// project's helper, run plainly (node .gsf-e/gsf.js ..., its words naming neither), and the plugin's own scripts
// through the plugin's folder. Every place the line names them counts, a redirection or a here-document too: what the
// reader does not see as one of those runs asks. The project's helper named as the project's (.gsf-e/gsf.js,
// ./.gsf-e/gsf.js, $CLAUDE_PROJECT_DIR/.gsf-e/gsf.js) is not a mention: it is GSF-E's own file, holds no sign-in, and the
// kit's own hook asks about its calls (one question, never two); a run of it from the sign-in's folder asks. Best effort:
// a command that reaches the sign-in without naming it is not seen
// (and their short Windows names: GSF-E~1 for .gsf-e, SIGN-I~1.JSO for sign-in.json, which Windows still opens)
const STORE_WORDS = /\.gsf-e|sign-in|gsf-e~\d+|sign-i~\d+/gi;
const PROJECT_HELPER = /(^|[\s'"`=(;&|]|\.[\\/]|\$\{?CLAUDE_PROJECT_DIR\}?[\\/])\.gsf-e[\\/]+gsf\.js(?![\\/\w.-])/gi;
const hits = (t) => (String(t || '').replace(PROJECT_HELPER, '$1').match(STORE_WORDS) || []).length;
const NAMES_OF_STORE = ['.gsf-e', 'sign-in.json', 'sign-in.lock', 'sign-in-pending.json', 'gsf-e~1', 'sign-i~1.jso'];
// A word as bash expands its braces ({a,b} and {1..3}, nested too): every form, at most 64. More than that (or nesting
// too deep, or a word over 2,000 characters, which is never read this way, so no word can keep the check busy): { forms
// so far, whole: false }, and the word is read by its letters instead (below)
const BRACE_MAX = 64;
function braceForms(word) {
  const out = [];
  if (String(word).length > 2000) return { forms: out, whole: false };
  const seq = (m) => {
    const num = /^-?\d+$/.test(m[1]) && /^-?\d+$/.test(m[2]);
    if (!num && !(/^[A-Za-z]$/.test(m[1]) && /^[A-Za-z]$/.test(m[2]))) return null;
    const a = num ? Number(m[1]) : m[1].charCodeAt(0), b = num ? Number(m[2]) : m[2].charCodeAt(0);
    const step = Math.max(1, Math.abs(Number(m[3]) || 1)) * (a <= b ? 1 : -1);
    const list = [];
    for (let x = a; (step > 0 ? x <= b : x >= b) && list.length <= BRACE_MAX; x += step) list.push(num ? String(x) : String.fromCharCode(x));
    return list;
  };
  const go = (s, depth) => {
    if (out.length >= BRACE_MAX || depth > 8) return false;
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '\\') { i++; continue; }
      if (s[i] !== '{') continue;
      let level = 0, j = i, from = i + 1;
      const parts = [];
      for (; j < s.length; j++) {
        if (s[j] === '\\') { j++; continue; }
        if (s[j] === '{') level++;
        else if (s[j] === '}' && --level === 0) break;
        else if (s[j] === ',' && level === 1) { parts.push(s.slice(from, j)); from = j + 1; }
      }
      if (j >= s.length) break; // (a { never closed is a plain letter)
      parts.push(s.slice(from, j));
      const range = parts.length === 1 ? /^(-?\d+|[A-Za-z])\.\.(-?\d+|[A-Za-z])(?:\.\.(-?\d+))?$/.exec(parts[0]) : null;
      const alts = parts.length > 1 ? parts : range ? seq(range) : null;
      if (!alts) continue; // ({x} alone is a plain word: look further in)
      if (alts.length > BRACE_MAX) return false;
      for (const x of alts) if (!go(s.slice(0, i) + x + s.slice(j + 1), depth + 1)) return false;
      return true;
    }
    out.push(s);
    return true;
  };
  return { forms: out, whole: go(String(word), 0) };
}
// a word with a pattern in it (* ? [) whose part could name the sign-in's folder or a file of it
function patternNamesStore(w) {
  if (!/[*?[]/.test(w)) return false;
  return String(w).split(/[\\/]/).some((part) => {
    if (!/[*?[]/.test(part) || !/[^*?[\]]/.test(part.replace(/\[[^\]]*\]/g, ''))) return false; // (a part of patterns only, such as *, names everything: not this)
    let re = '';
    for (let i = 0; i < part.length; i++) {
      const ch = part[i];
      if (ch === '*') re += '.*';
      else if (ch === '?') re += '.';
      else if (ch === '[') { const j = part.indexOf(']', i + 1); if (j < 0) { re += '\\['; continue; } re += `[${part.slice(i + 1, j).replace(/^!/, '^').replace(/\\/g, '\\\\')}]`; i = j; }
      else re += ch.replace(/[.+^${}()|\\]/g, '\\$&');
    }
    try { const r = new RegExp(`^${re}$`, 'i'); return NAMES_OF_STORE.some((n) => r.test(n)); } catch { return true; }
  });
}
const wordsOf = (n) => [n.word, ...(n.args || []), ...Object.values(n.env || {}), n.input, n.doc, n.here].filter((x) => typeof x === 'string');
// a word that names the store or a file of it, as written, as a pattern, or once its braces are expanded
// (~/.{gsf-e,x}/*); one with too many forms to expand counts when its letters, braces taken out, could name it
const namesStoreAsIs = (w) => hits(w) > 0 || patternNamesStore(w);
function namesStore(w) {
  if (namesStoreAsIs(w)) return true;
  if (!/[{]/.test(String(w))) return false;
  const b = braceForms(w);
  if (b.forms.some(namesStoreAsIs)) return true;
  return !b.whole && /gsf|sign/i.test(String(w).replace(/[{},]/g, ''));
}
// GSF-E's own runs: the project's helper (node .gsf-e/gsf.js from a project folder, run plainly, its words naming
// neither; the mention it covers: its own path), and the plugin's own scripts through the plugin's folder (all their
// words: they never show the sign-in's tokens). The helper's path is the project's own, never one in or beside the
// sign-in's folder
function ownRun(n, dir, where) {
  if (!['node', 'bun', 'deno', 'tsx'].includes(n.prog)) return null;
  if (Object.keys(n.env || {}).some((k) => /^(NODE_OPTIONS|NODE_PATH|BUN_OPTIONS|DENO_.*)$/i.test(k))) return null;
  const first = (n.args || [])[0];
  if (typeof first !== 'string' || first.startsWith('-')) return null;
  const [w, ...rest] = n.args;
  if (n.prog === 'node' && /(^|[\\/])\.gsf-e[\\/]gsf\.js$/i.test(w) && !rest.some(namesStore) && !Object.values(n.env || {}).some(namesStore)) {
    // (its .gsf-e folder, as the disk names it: from this folder, from the project's ($CLAUDE_PROJECT_DIR), or as
    // written; never the sign-in's own folder, and nothing named by another variable)
    const p = String(w).replace(/^\$\{?CLAUDE_PROJECT_DIR\}?(?=[\\/])/, process.env.CLAUDE_PROJECT_DIR || where).replace(/^~(?=[\\/])/, homeOf());
    const dirOfHelper = /[$`%]/.test(p) ? null : path.dirname(path.resolve(where, p));
    const store = storeDir();
    const signInDirs = [store, path.join(homeOf(), '.gsf-e')].filter(Boolean).map(real);
    if (dirOfHelper && !signInDirs.some((d) => samePath(real(dirOfHelper), d))) return { covered: hits(w) };
    // (a helper in the sign-in's own folder is no project's)
    if (dirOfHelper) return { named: true };
  }
  if (pluginScript(w, dir)) return { covered: wordsOf(n).reduce((t, x) => t + hits(x), 0) };
  return null;
}
// ---------- a recursive read or search of the home folder, or a folder above it ----------
// grep -r refreshToken ~, rg, find, tar or cp -r of the home folder read the sign-in's folder without naming it, so a
// command that reads or searches a whole folder tree asks when the tree holds the home folder or the sign-in's folder:
// the folder a word names (~, $HOME, %USERPROFILE%, /, C:\, .. as the case may be), or, when no word names a folder, the
// one it runs in. Searching the project's own folders asks nothing
const ALWAYS_RECURSIVE = new Set(['rg', 'ag', 'ack', 'ack-grep', 'pt', 'sift', 'ugrep', 'ug', 'find', 'fd', 'fdfind', 'tree', 'robocopy', 'compress-archive', 'gsutil', 'rclone']);
// cmd's own programs take /s and the like as switches; elsewhere /c is a folder (Git Bash's C: drive)
const CMD_STYLE = /^(findstr|xcopy|dir|robocopy)$/;
function recursive(n) {
  const a = n.args || [];
  const p = n.prog;
  const short = (re) => a.some((x) => /^-[A-Za-z]+$/.test(x) && re.test(x.slice(1)));
  const long = (re) => a.some((x) => re.test(x));
  if (ALWAYS_RECURSIVE.has(p)) return true;
  if (/^(grep|egrep|fgrep|zgrep|ggrep)$/.test(p)) return short(/[rR]/) || long(/^--(recursive|dereference-recursive|directories=recurse)$/) || a.some((x, i) => x === '-d' && a[i + 1] === 'recurse');
  // (PowerShell's ls, dir and gci take -r, -rec... for -Recurse; bash's ls takes -R)
  if (/^(ls|dir|gci|get-childitem|copy-item|cpi|cp|copy|scp)$/.test(p)) return short(/R/) || long(/^(--recursive|--archive|-r|-re|-rec\w*)$/i) || (/^(cp|scp)$/.test(p) && short(/[ra]/)) || (p === 'dir' && long(/^\/s$/i));
  if (/^(xcopy|findstr)$/.test(p)) return long(/^\/[se]$/i);
  if (p === 'rsync') return short(/[ra]/) || long(/^--(recursive|archive)$/);
  if (p === 'zip') return short(/r/) || long(/^--recurse-paths$/);
  if (/^(7z|7za|7zz)$/.test(p)) return ['a', 'u'].includes(a.find((x) => !x.startsWith('-')));
  // tar making or adding to an archive: -c, -r, -u (or czf, the old way, as its first word), --create, --append, --update
  if (p === 'tar') return long(/^--(create|append|update)$/) || a.some((x, i) => /^-?[A-Za-z]+$/.test(x) && (x.startsWith('-') || i === 0) && !x.startsWith('--') && /[cru]/.test(x.replace(/^-/, '')));
  return false;
}
const HOME_VARS = /^(\$\{?(HOME|USERPROFILE|HOMEPATH)\}?|~)(?=$|[\\/])/i;
// the folder a word names, read from `where` (~ and the home folder's variables as this computer's home folder; on
// Windows, Git Bash's /c/... as C:\...), or null when it names one only known when it runs
function folderOf(word, where) {
  let w = String(word).replace(HOME_VARS, () => homeOf());
  if (/[$`%]/.test(w)) return null;
  if (process.platform === 'win32') w = w.replace(/^\/([A-Za-z])(?=$|\/)/, '$1:\\');
  try { return path.resolve(where, w); } catch { return null; }
}
// whether a folder tree from `f` holds the home folder or the sign-in's folder (or is in the sign-in's folder)
function holdsStore(f) {
  if (!f) return false;
  const rf = real(f);
  const fold = (x) => (process.platform === 'win32' ? x.toLowerCase() : x);
  const under = (dir) => { const rel = path.relative(fold(rf), fold(real(dir))); return !rel || (!rel.startsWith('..') && !path.isAbsolute(rel)); };
  return [homeOf(), storeDir()].filter(Boolean).some(under) || inSignInDir(f);
}
function readsHomeTree(n, where) {
  if (!recursive(n)) return false;
  const words = (n.args || []).filter((x) => !x.startsWith('-') && !(CMD_STYLE.test(n.prog) && /^\/[a-z]{1,3}$/i.test(x)));
  const folders = words.map((x) => folderOf(x, where));
  if (folders.some(holdsStore)) return true;
  // (no word names a folder there: it reads the folder it runs in)
  const isDir = (f) => { try { return !!f && fs.statSync(f).isDirectory(); } catch { return false; } };
  return !folders.some(isDir) && holdsStore(where);
}

function storeQuestion(r, raw, cwd) {
  let dir = slash(cwd || process.cwd());
  let where = path.resolve(String(cwd || process.cwd())); // (the folder as the disk names it; ~ is the home folder)
  let named = false, covered = 0, tree = false;
  for (const n of r.cmds) {
    if (['cd', 'pushd', 'chdir', 'set-location', 'sl'].includes(n.prog)) {
      const to = (n.args || []).find((x) => !x.startsWith('-'));
      if (to) { dir = slash(/^([\\/]|[A-Za-z]:)/.test(to) || /CLAUDE_PLUGIN_ROOT/.test(to) ? to.replace(/\$\{?CLAUDE_PLUGIN_ROOT\}?/g, homes[0] || '') : `${dir}/${to}`); where = path.resolve(where, String(to).replace(HOME_VARS, () => homeOf())); }
    }
    if (readsHomeTree(n, where)) tree = true;
    // (a shell given a line to run is read again one level down: its own words are the inner commands'. Its other words
    // still count: find ~ -name 'sign*' -exec cat {} \; names the files by its pattern, outside what it runs)
    if (n.inner && n.inner.length) {
      const texts = new Set(n.inner.map((t) => t.text).filter((t) => typeof t === 'string'));
      if (wordsOf(n).filter((x) => !texts.has(x)).some(namesStore)) named = true;
      continue;
    }
    const own = ownRun(n, dir, where);
    if (own && own.named) { named = true; continue; }
    if (own) { covered += own.covered; continue; }
    if (wordsOf(n).some(namesStore)) named = true;
  }
  const said = Math.max(hits(raw), hits(r.line));
  if (named || said > covered || (r.unclear.length && said)) return 'GSF-E: this command names ".gsf-e" or "sign-in". This computer\'s GSF-E sign-in, which holds your GSF-E sign-in tokens (the keys to your GSF-E account), is kept under those names, and nothing needs it but GSF-E itself. Say yes if it is about your project\'s own files, or you asked for exactly this; say no if you did not expect it to touch your GSF-E sign-in.';
  if (tree) return 'GSF-E: this command reads or searches a whole folder tree that holds your home folder, where this computer\'s GSF-E sign-in is kept (your GSF-E sign-in tokens, the keys to your GSF-E account). Say yes if you asked for exactly this; say no if it should only look in your project.';
  return null;
}

module.exports = { question, isSignInPath, inSignInDir };

if (require.main === module) {
  let input = {};
  try { input = JSON.parse(fs.readFileSync(0, 'utf8')); } catch { process.exit(0); }
  // the AI's file tools never read or change this computer's sign-in (its tokens), when this hook runs on them
  if (input && /^(Read|Edit|Write|MultiEdit|NotebookEdit|NotebookRead|Grep|Glob)$/.test(String(input.tool_name || ''))) {
    const ti = input.tool_input || {};
    let deny = false;
    try {
      deny = [ti.file_path, ti.notebook_path, ti.path].some((p) => isSignInPath(p) || inSignInDir(p))
        // (a search from a folder that holds the sign-in's folder, whose pattern names it)
        || (/^(Grep|Glob)$/.test(input.tool_name) && aboveSignInDir(ti.path || input.cwd) && [ti.pattern, ti.glob].some((x) => typeof x === 'string' && namesStore(x)));
    } catch { deny = false; }
    if (deny) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'GSF-E: this file holds this computer\'s GSF-E sign-in (its tokens), which only GSF-E\'s sign-in reads or changes. To see who is signed in, the person can ask "what\'s my GSF-E id?".' } }));
    // (a search of the files' text in a folder tree that holds the home folder, or the sign-in's folder, reads the
    // sign-in too, whatever its pattern: asked, as the shell's grep -r is)
    else {
      let wide = false;
      try { wide = input.tool_name === 'Grep' && holdsStore(folderOf(ti.path || input.cwd || process.cwd(), String(input.cwd || process.cwd()))); } catch { wide = false; }
      if (wide) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: 'GSF-E: this searches the text of every file in a folder tree that holds your home folder, where this computer\'s GSF-E sign-in is kept (your GSF-E sign-in tokens, the keys to your GSF-E account). Say yes if you asked for exactly this; say no if it should only look in your project.' } }));
    }
    process.exit(0);
  }
  // a check that fails asks when the line names these scripts, never lets them run unasked (R10-K9)
  let why;
  const rawLine = String(((input && input.tool_input) || {}).command || '');
  try { why = question(commandOf(input), (input && input.cwd) || process.cwd(), rawLine); } catch (e) {
    why = MENTIONS.test(rawLine) || hits(rawLine) ? `GSF-E: this command may run one of GSF-E's own scripts (set-up, upgrade, disconnect or the sign-in), or name this computer's GSF-E sign-in, and the check could not read it (${String((e && e.message) || e).slice(0, 80)}). Say yes only if you asked for that. Your Yes is your sign-off.` : null;
  }
  if (why) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: why } }));
}
