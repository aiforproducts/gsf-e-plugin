'use strict';
// The GSF-E kit is code this project will run (hooks, scripts, rules, GitHub checks), so set-up and a kit upgrade write
// none of it unless GSF-E signed it. GSF-E signs the kit when it packs a release, on its maintainer's computer, with a
// key the GSF-E service never has; the service only passes it on. This checks that signature with the kit keys pinned in
// this plugin (kit-keys.json, a list, so a key can be replaced), then every file against the signed manifest: its place
// (a plain path inside the project, never in git's own folder), its kind and its SHA-256, with none missing and none
// added; and for an upgrade, the upgrade's data (where documents move, which blank forms go, how paths are rewritten).
// Anything else is refused whole, before anything is written.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PREFIX = 'GSF-E kit manifest v1\n';
// the upgrade's data, in the order the service hashes it (service.mjs, UPGRADE_PARTS)
const UPGRADE_PARTS = ['moves', 'blank', 'retired', 'labels', 'refRules', 'byLabel', 'past', 'gitignore'];
// a plain name: no "..", no drive, nothing Windows reads as another name (a trailing dot, a "~" short name)
const NAME = /^\.?[A-Za-z0-9_](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?$/;
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const sha256 = (t) => crypto.createHash('sha256').update(t, 'utf8').digest('hex');
const plainPath = (p) => typeof p === 'string' && p.length > 0 && p.length <= 300 && p.split('/').every((x) => NAME.test(x) && x.toLowerCase() !== '.git');
const short = (v) => String(v).slice(0, 120);

// the kit keys this plugin trusts
function pinned() {
  let j = null;
  try { j = JSON.parse(fs.readFileSync(path.join(__dirname, 'kit-keys.json'), 'utf8')); } catch { /* none */ }
  return (isObj(j) && Array.isArray(j.keys) ? j.keys : []).filter((k) => isObj(k) && k.alg === 'ed25519' && typeof k.id === 'string' && typeof k.spki === 'string');
}

// A kit release ("1.0.0-rc.8+kit.1a2b3c4d", a development one "1.0.0-rc.8-dev+kit...") against another: -1 older, 0 the
// same release, 1 newer; null when either cannot be read. A development kit counts as its release. (The kit's helper,
// .gsf-e/gsf.js, compares them the same way when it says a newer kit is available.)
function kitOrder(a, b) {
  const parse = (v) => {
    const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(String(v == null ? '' : v).split('+')[0].replace(/-dev$/, ''));
    return m ? { n: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] ? m[4].split('.') : [] } : null;
  };
  const x = parse(a), y = parse(b);
  if (!x || !y) return null;
  for (let i = 0; i < 3; i++) if (x.n[i] !== y.n[i]) return x.n[i] < y.n[i] ? -1 : 1;
  if (!x.pre.length || !y.pre.length) return x.pre.length === y.pre.length ? 0 : x.pre.length ? -1 : 1;
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i], q = y.pre[i];
    if (p === undefined || q === undefined) return p === undefined ? -1 : 1;
    if (p === q) continue;
    const pn = /^\d+$/.test(p), qn = /^\d+$/.test(q);
    if (pn && qn && Number(p) === Number(q)) continue; // ("08" is 8)
    if (pn && qn) return Number(p) < Number(q) ? -1 : 1;
    if (pn !== qn) return pn ? -1 : 1;
    return p < q ? -1 : 1;
  }
  return 0;
}

// Whether a signed kit (its release and when it was packed) is taken over the one a project has (have, havePacked, from
// .gsf-e/project.json): never an older one. By release first (kitOrder); for the same release, by when it was packed
// (UTC, signed in its manifest), so an older pack of that release is refused and the same pack again is taken. A
// project release that cannot be read is nothing to compare against; a kit release that cannot be read is not taken over
// one that can. A packing time that cannot be read counts as none: a pack with none (packed before packs carried one)
// is older than one with a time, and a project that remembers none takes the kit, then remembers its time. (The kit's
// helper, .gsf-e/gsf.js, decides the same way before it says a newer kit is available.)
function kitTaken(version, packed, have, havePacked) {
  if (kitOrder(have, have) !== 0) return true;
  const order = kitOrder(version, have);
  if (order !== 0) return order === 1;
  const time = (t) => (typeof t === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(t) && Number.isFinite(Date.parse(t)) ? Date.parse(t) : null);
  const ours = time(havePacked), theirs = time(packed);
  return ours === null || (theirs !== null && theirs >= ours);
}

class KitError extends Error {}
// answer: what the service sent ({ version, files, kit, and for an upgrade its data }). upgrade: a kit upgrade, which gets
// the tooling only. have, havePacked: the kit release the project already has and when that kit was packed
// (.gsf-e/project.json), when it has them: a signed kit older than it is refused (kitTaken; the same pack again is
// fine); a new project has none. Returns the signed manifest (its packed: when this kit was packed, for the project to
// remember); throws a KitError, in plain words, for anything else (older: true when the kit is older than the project's).
function verifyKit(answer, { upgrade = false, have = null, havePacked = null } = {}) {
  const no = (why) => { throw new KitError(why); };
  const k = isObj(answer) ? answer.kit : null;
  if (!isObj(k) || typeof k.manifest !== 'string' || typeof k.key !== 'string' || typeof k.sig !== 'string') no('it carries no GSF-E signature');
  const key = pinned().find((x) => x.id === k.key) || no('it is signed with a key this plugin does not trust');
  let good = false;
  try { good = crypto.verify(null, Buffer.from(PREFIX + k.manifest, 'utf8'), crypto.createPublicKey({ key: Buffer.from(key.spki, 'base64'), format: 'der', type: 'spki' }), Buffer.from(k.sig, 'base64')); } catch { good = false; }
  if (!good) no('its signature does not match it');
  let m = null;
  try { m = JSON.parse(k.manifest); } catch { /* below */ }
  if (!isObj(m) || m.kit !== 1 || typeof m.version !== 'string' || !Array.isArray(m.files)) no('its signed list of files cannot be read');
  if (answer.version !== m.version) no('it names another kit release than the one signed');
  const listed = new Map();
  const folded = new Set(); // Windows and macOS read A and a as one file
  for (const e of m.files) {
    if (!isObj(e) || !plainPath(e.path)) no(`it names a place outside this project or inside git's own folder (${short(isObj(e) ? e.path : e)})`);
    if (typeof e.kind !== 'string' || !/^[0-9a-f]{64}$/.test(String(e.sha256)) || folded.has(e.path.toLowerCase())) no(`its signed list of files names ${short(e.path)} wrongly or twice`);
    folded.add(e.path.toLowerCase());
    listed.set(e.path, e);
  }
  const want = m.files.filter((e) => !upgrade || e.kind === 'tooling');
  const files = Array.isArray(answer.files) ? answer.files : no('it has no files');
  const seen = new Set();
  for (const f of files) {
    const e = isObj(f) && typeof f.path === 'string' ? listed.get(f.path) : null;
    if (!e || seen.has(f.path) || !want.includes(e)) no(`it has a file GSF-E did not sign (${short(isObj(f) ? f.path : f)})`);
    if (f.kind !== e.kind || typeof f.content !== 'string' || sha256(f.content) !== e.sha256) no(`${short(f.path)} is not the file GSF-E signed`);
    seen.add(f.path);
  }
  const missing = want.filter((e) => !seen.has(e.path));
  if (missing.length) no(`files GSF-E signed are missing (${missing.slice(0, 5).map((e) => e.path).join(', ')}${missing.length > 5 ? ', …' : ''})`);
  if (upgrade) {
    const changed = 'its upgrade data (where documents move, what is removed, how paths change) is not what GSF-E signed';
    // (a number JSON cannot hold, such as 1e999, which reads as Infinity, would be hashed as the null GSF-E signed)
    const data = JSON.stringify(Object.fromEntries(UPGRADE_PARTS.map((p) => [p, answer[p] === undefined ? null : answer[p]])), (key, v) => (typeof v === 'number' && !Number.isFinite(v) ? no(changed) : v));
    if (typeof m.upgrade !== 'string' || sha256(data) !== m.upgrade) no(changed);
  }
  // never back to an older kit: its rules and locks may be ones GSF-E has since fixed
  if (have != null && !kitTaken(m.version, m.packed, have, havePacked)) {
    const at = (t) => (typeof t === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/.test(t) ? `packed ${t.slice(0, 10)} ${t.slice(11, 19)} UTC` : 'packed at a time it does not say');
    throw Object.assign(new KitError(kitOrder(m.version, have) === 0
      ? `the GSF-E service sent an older copy of GSF-E kit release ${short(String(m.version).split('+')[0])} (${short(m.version)}, ${at(m.packed)}) than the one this project already has (${short(have)}, ${at(havePacked)}), and GSF-E never goes back to an older kit`
      : `the GSF-E service sent an older GSF-E kit (${short(m.version)}) than the one this project already has (${short(have)}), and GSF-E never goes back to an older kit`), { older: true });
  }
  return m;
}

// AGENTS.md comes with the project's name left out ([PROJECT_NAME]); set-up writes the folder's name there, on one line
// (a line break or another control character, a terminal escape included, becomes a space)
const CONTROL = /(?:\u001b\[[0-?]*[ -\/]*[@-~]?|\u001b[@-_]?|\u009b[0-?]*[ -\/]*[@-~]?|[\u0000-\u001f\u007f-\u009f\u2028\u2029])+/g;
function fillName(text, name) {
  const n = String(name).replace(CONTROL, ' ').slice(0, 80);
  return text.replace(/^# \[PROJECT_NAME\]$/m, () => `# ${n}`).replace(/\| \[PROJECT_NAME\] (?=— TBD, set in phase 1)/, () => `| ${n} `);
}

module.exports = { verifyKit, KitError, fillName, pinned, UPGRADE_PARTS, kitOrder, kitTaken };
