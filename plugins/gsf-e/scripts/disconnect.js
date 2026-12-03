#!/usr/bin/env node
// Disconnects the current folder from the GSF-E service, for someone who stopped using it: the connection files go and
// a note says the folder was disconnected (.gsf-e/disconnected), so the safety kit's locks switch off and the AI no
// longer reaches the service.
// The person's code and documents stay exactly as they are; the kit's house rules and GitHub checks stay too, and are
// theirs to keep under the Safety Kit License. Only two lines set-up added to the person's own files go: the rule that
// kept the AI out of .gsf-e/, and the service note in AGENTS.md, each only as set-up wrote it. Works without the service, so nobody is ever left locked. Saved in git
// after Claude Code's confirmation (scripts/confirm.js). Run from the project folder.
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = process.cwd();
const say = (m) => console.log(m);
const cfgFile = path.join(root, '.gsf-e', 'project.json');
// the note that this folder was disconnected on purpose: the kit's locks then lock nothing. A connection file that
// is simply gone (deleted by mistake, or by the AI) keeps code locked instead.
const offFile = path.join(root, '.gsf-e', 'disconnected');
if (!fs.existsSync(path.join(root, '.gsf-e')) || (!fs.existsSync(cfgFile) && fs.existsSync(offFile))) { say('This folder is not connected to GSF-E, so nothing is locked by it.'); process.exit(0); }

const changed = ['.gsf-e/project.json', '.gsf-e/disconnected'];
fs.rmSync(cfgFile, { force: true });
fs.writeFileSync(offFile, `This folder was disconnected from the GSF-E service on ${((d) => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'))(new Date())}, so GSF-E's locks lock nothing here.\nTo use GSF-E again, say "set up this project with GSF-E".\n`);
// the AI's connection to the service: only GSF-E's entry goes, other connections stay
const mcp = path.join(root, '.mcp.json');
if (fs.existsSync(mcp)) {
  try {
    const m = JSON.parse(fs.readFileSync(mcp, 'utf8'));
    if (m.mcpServers && m.mcpServers['gsf-e']) {
      delete m.mcpServers['gsf-e'];
      if (Object.keys(m.mcpServers).length) fs.writeFileSync(mcp, JSON.stringify(m, null, 2) + '\n'); else fs.rmSync(mcp);
      changed.push('.mcp.json');
    }
  } catch { /* not readable: left as it is */ }
}

const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
// The two lines set-up added to files that are otherwise the person's (R02 NEW-V8): the rule in .claude/settings.json
// that keeps the AI's file tools out of .gsf-e/, and the note about the service at the top of AGENTS.md. Each goes only
// as set-up wrote it; one the person changed stays, and is named. A file with changes of the person's own not saved in
// git yet is changed but not saved, so their own changes are never saved for them.
const DENY = 'Edit(/.gsf-e/**)';
// (as set-up writes it now, and as earlier set-ups wrote it, before the project's record lived in the project)
const NOTES = [
  '> This project uses the **GSF-E service**: steps come from it one at a time, and the project\'s record lives here, signed by the service (`.sdlc/`). The connection is in `.mcp.json`, the project id in `.gsf-e/project.json`. Every GSF-E action runs through the project\'s helper, from the project folder: `node .gsf-e/gsf.js engine <command>` (for example `engine next`), which sends the service the record and the outline of each document (its label and headings), never a document\'s content, and saves the signed record it gets back.',
  '> This project uses the **GSF-E service**: steps come from it one at a time, and it keeps the project\'s progress. The connection is in `.mcp.json`, the project id in `.gsf-e/project.json`. Pass that id as `project_id` to every GSF-E tool. Before recording a step or checking a gate, run `node .gsf-e/gsf.js sync`, which sends the service only the outline of each document (its label and headings), never its content.',
];
const removed = [];
const left = [];
const unsaved = new Set();
const isUnsaved = (rel) => { try { return git('status', '--porcelain', '--', rel).trim() !== ''; } catch { return false; } };
function dropDeny() {
  const rel = '.claude/settings.json';
  const abs = path.join(root, '.claude', 'settings.json');
  if (!fs.existsSync(abs)) return;
  const text = fs.readFileSync(abs, 'utf8');
  const bom = text.charCodeAt(0) === 0xfeff ? text[0] : '';
  let s;
  try { s = JSON.parse(text.slice(bom.length)); } catch { if (text.includes(DENY)) left.push(`${rel}: GSF-E's rule (${DENY}), because the file could not be read as plain JSON`); return; }
  const deny = s && s.permissions && Array.isArray(s.permissions.deny) ? s.permissions.deny : null;
  if (!deny) return;
  if (!deny.includes(DENY)) {
    const like = deny.filter((r) => typeof r === 'string' && r.includes('.gsf-e'));
    if (like.length) left.push(`${rel}: ${like.map((r) => `"${r}"`).join(', ')} (not the rule GSF-E added, so it stays)`);
    return;
  }
  const want = { ...s, permissions: { ...s.permissions, deny: deny.filter((r) => r !== DENY) } };
  const same = (t) => { try { return JSON.stringify(JSON.parse(t.slice(bom.length))) === JSON.stringify(want); } catch { return false; } };
  // only the rule's own line goes, with its comma; the rest of the file stays exactly as it is
  const q = DENY.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  const tries = [
    (t) => t.replace(new RegExp(`\\r?\\n[ \\t]*"${q}"[ \\t]*,`), ''),
    (t) => t.replace(new RegExp(`,[ \\t]*\\r?\\n[ \\t]*"${q}"(?=[ \\t]*\\r?\\n[ \\t]*\\])`), ''),
    (t) => t.replace(new RegExp(`"${q}"[ \\t]*,[ \\t]*`), ''),
    (t) => t.replace(new RegExp(`,[ \\t]*"${q}"`), ''),
    (t) => t.replace(new RegExp(`\\[\\s*"${q}"\\s*\\]`), '[]'),
  ];
  let out = tries.map((f) => f(text)).find((t) => t !== text && same(t));
  // laid out some other way: written again in set-up's own layout, with the file's own line endings
  if (!out) out = bom + JSON.stringify(want, null, 2).replace(/\n/g, /\r\n/.test(text) ? '\r\n' : '\n') + (/\r\n/.test(text) ? '\r\n' : '\n');
  if (isUnsaved(rel)) unsaved.add(rel);
  fs.writeFileSync(abs, out);
  removed.push(`${rel}: the rule that kept the AI's file tools out of .gsf-e/ (${DENY})`);
}
function dropNote() {
  const rel = 'AGENTS.md';
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) return;
  const text = fs.readFileSync(abs, 'utf8');
  const lines = text.split(/(?<=\n)/);
  const i = lines.findIndex((l) => NOTES.includes(l.replace(/\r?\n$/, '')));
  if (i < 0) {
    const j = lines.findIndex((l) => /^>.*\*\*GSF-E service\*\*/.test(l));
    if (j >= 0) left.push(`${rel} line ${j + 1}: the note about the GSF-E service (changed here, so it stays)`);
    return;
  }
  // the blank line set-up put before it goes with it, so the file is as it was
  const from = i > 0 && /^\r?\n$/.test(lines[i - 1]) ? i - 1 : i;
  lines.splice(from, i - from + 1);
  if (isUnsaved(rel)) unsaved.add(rel);
  fs.writeFileSync(abs, lines.join(''));
  removed.push(`${rel}: the note about the GSF-E service at its top`);
}
for (const [step, rel] of [[dropDeny, '.claude/settings.json'], [dropNote, 'AGENTS.md']]) {
  const before = removed.length;
  try { step(); } catch (e) { left.push(`${rel}: GSF-E's line could not be taken out (${e.message})`); }
  if (removed.length > before && !unsaved.has(rel)) changed.push(rel);
}

let saved = '';
try {
  git('rev-parse', '--git-dir');
  // a connection file git never had, and that is gone now, has nothing to save
  const tracked = (p) => { try { git('ls-files', '--error-unmatch', '--', p); return true; } catch { return false; } };
  const paths = changed.filter((p) => fs.existsSync(path.join(root, p)) || tracked(p));
  git('add', '-A', '--', ...paths);
  if (git('diff', '--cached', '--name-only', '--', ...paths).trim()) {
    git('commit', '-q', '-m', 'chore: disconnect from the GSF-E service', '--', ...paths);
    saved = ` Saved in git as commit ${git('rev-parse', '--short', 'HEAD').trim()}, so teammates are disconnected too.`;
  }
} catch (e) {
  const why = String(e.stderr || e.message);
  saved = /user\.(name|email)|Please tell me who you are/i.test(why)
    ? ' Not saved in git yet: git does not know who you are on this computer. Tell the AI your name and email for git, and it saves this.'
    : /not a git repository/i.test(why) ? '' : ` Not saved in git: ${why.trim().split('\n')[0]}`;
}
say(`Disconnected from GSF-E: its locks are off, and your code and documents are as they were.${saved}`);
if (removed.length) say(`Removed the lines GSF-E added: ${removed.join('; ')}.`);
if (unsaved.size) say(`Not saved in git with the disconnect, because they have changes of yours not saved yet: ${[...unsaved].join(', ')}. GSF-E's line is out of them; they are saved with your next save.`);
if (left.length) say(`Left as they are: ${left.join('; ')}.`);
say('The safety kit\'s house rules and GitHub checks stay in the project and are yours to keep or remove. To come back later, say "set up this project with GSF-E".');
