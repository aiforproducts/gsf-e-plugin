// GSF-E's command reader: an exact copy of the one GSF-E's hooks share (harness/.claude/scripts/hooks/production-gate.js,
// between its "shared command reader" lines). A test keeps the two the same. The plugin ships its own copy, so its hook
// reads a command line as GSF-E's hooks do in any project, before GSF-E's kit is there.
'use strict';

// ---------- the shared command reader (begin) ----------
// GSF-E's shell hooks read a command line with this one reader; the plugin keeps an exact copy (scripts/reader.js), and a
// test keeps the two the same. It reads a line plainly, as bash does: quotes, escapes, # comments, ; && || | & and new
// lines, ( ) groups, $(...) and backticks (read as commands of their own), here-documents and here-strings (kept as the
// text a command is given; in a here-document whose end marker is not quoted, its $(...) and backticks are commands too,
// as bash runs them), redirections. Each command's program is found past NAME=value settings and the usual wrappers
// (env, sudo, time, timeout, nice, xargs, npx and its kin, doppler run --, uv run ...), in any letter case, with or
// without .exe. A line PowerShell or cmd runs is first written out in bash's quoting, by its own rules (fromPs,
// fromCmd). What a shell, eval, cmd /c, pwsh -c, Invoke-Expression or ssh is given in plain view is read once more, one
// level down. It never reads code in another language (node -e, python -c, a .NET call in PowerShell), never expands a
// function or an alias, and never guesses a value known only when the command runs. What it cannot read plainly it names
// in `unclear`, and the hooks ask once: a program named by a variable, a $(...) or a pattern ($X, $(which rm), r*m); a
// shell or eval running text known only when it runs (curl ... | bash, bash -c "$X", eval "$X", source <(...), ... | iex);
// a quote or a $( left open; more than two levels
// of nesting; a line over 100,000 characters, or more than 200 ms of reading.
const CAP = 100000;
const BUDGET_MS = 200;
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh', 'ash']);
const KEYWORDS = new Set(['if', 'then', 'else', 'elif', 'do', 'while', 'until', '!', '{', '}', 'fi', 'done', 'esac']);
// wrappers that run the rest of the line, with their options that take a value; some also take one word (a time, a file)
const WRAPS = { nice: /^-n$/, ionice: /^-[cnt]$/, timeout: /^-[sk]$/, stdbuf: /^-[ioe]$/, watch: /^-[nd]$/, strace: /^-[oepsuE]$/, ltrace: /^-[oepsu]$/,
  chrt: null, taskset: null, flock: /^-[wE]$/, chroot: /^--userspec$/, sudo: /^-[ugpCDhrtUT]$|^--(user|group|host|prompt|chdir|role|type)$/, doas: /^-[uC]$/,
  command: null, 'cross-env': null, 'cross-env-shell': null, arch: null, busybox: null, time: null, nohup: null, builtin: null, exec: /^-a$/, coproc: null, setsid: null,
  unbuffer: null, caffeinate: null, 'env-cmd': /^(-f|--file|-e|--environments|-r|--rc-file)$/, wsl: /^(-d|--distribution|-u|--user|--cd)$/ };
const ONE_WORD = new Set(['timeout', 'taskset', 'chrt', 'flock', 'chroot']);
const DASHDASH = new Set(['dotenv', 'dotenvx', 'doppler', 'op', 'infisical', 'chamber', 'teller', 'with-env', 'envchain']);
const ALIAS = { vc: 'vercel', flyctl: 'fly', ntl: 'netlify', 'netlify-cli': 'netlify', 'firebase-tools': 'firebase', 'aws-cdk': 'cdk', nodejs: 'node',
  'docker-compose': 'docker-compose' };
// a program's name: the last part of its path, without .exe, .cmd or .bat, in lower case (Git Bash runs RM, Git and GIT alike)
const PROG = (w) => String(w).split(/[\\/]/).pop().replace(/\.(exe|cmd|bat)$/i, '').toLowerCase();
const isSet = (w) => /^[A-Za-z_][A-Za-z0-9_]*=/.test(w);
// bash's $'...' from just past its opening quote, its escapes as bash reads them: \a \b \e \E \f \n \r \t \v \\ \' \" \?,
// \nnn (octal, one to three digits), \xHH (one or two hex digits), \uHHHH and \UHHHHHHHH (one to four, one to eight),
// \cX (a control character); any other is the letter itself. -> { text, end: the closing quote's place }
const ANSI_C = { a: '\x07', b: '\b', e: '\x1b', E: '\x1b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v', '\\': '\\', "'": "'", '"': '"', '?': '?' };
function ansiC(s, from) {
  let text = '', j = from;
  for (; j < s.length && s[j] !== "'"; j++) {
    if (s[j] !== '\\') { text += s[j]; continue; }
    const e = s[++j];
    if (e === undefined) break;
    let m;
    if (Object.prototype.hasOwnProperty.call(ANSI_C, e)) text += ANSI_C[e];
    else if ((m = /^[0-7]{1,3}/.exec(s.slice(j, j + 3)))) { text += String.fromCharCode(parseInt(m[0], 8) & 0xff); j += m[0].length - 1; }
    else if (e === 'x' && (m = /^[0-9A-Fa-f]{1,2}/.exec(s.slice(j + 1, j + 3)))) { text += String.fromCharCode(parseInt(m[0], 16)); j += m[0].length; }
    else if ((e === 'u' || e === 'U') && (m = (e === 'u' ? /^[0-9A-Fa-f]{1,4}/ : /^[0-9A-Fa-f]{1,8}/).exec(s.slice(j + 1, j + 9)))) { const cp = parseInt(m[0], 16); text += cp <= 0x10ffff ? String.fromCodePoint(cp) : ''; j += m[0].length; }
    else if (e === 'c' && j + 1 < s.length && s[j + 1] !== "'") { j++; text += String.fromCharCode(s[j].toUpperCase().charCodeAt(0) ^ 0x40); }
    else text += e;
  }
  return { text, end: j };
}

// A line's simple commands, in order: { words, kinds (0 plain, 1 a variable, 2 a command run for it), doc, here, input,
// from (the command piped into it), sub (run inside $(...)) }
function lex(s, at, close, ctx, sub) {
  const list = [], subs = [], docs = [];
  const fresh = () => ({ words: [], kinds: [], doc: null, docDyn: false, here: null, input: null, from: null, sub });
  let cmd = fresh(), w = null, kind = 0, quoted = false, to = null, strip = false, groups = 0, piped = false, i = at;
  const add = (t, k = 0) => { w = (w === null ? '' : w) + t; if (k > kind) kind = k; };
  const flush = () => {
    if (w !== null) {
      if (to === 'doc') docs.push({ delim: w, quoted, strip, cmd });
      else if (to === 'here') cmd.here = w;
      else if (to === 'in') cmd.input = w;
      else if (to !== 'file') { cmd.words.push(w); cmd.kinds.push(kind); }
      to = null;
    }
    w = null; kind = 0; quoted = false;
  };
  const end = (pipe) => { flush(); to = null; if (cmd.words.length) { if (piped) cmd.from = list[list.length - 1] || null; list.push(cmd); } piped = pipe; cmd = fresh(); };
  const nested = (j, end2) => {
    if (ctx.nest >= 20) { ctx.unclear.add('it nests too deep'); return s.length; }
    ctx.nest++; const r = lex(s, j, end2, ctx, true); ctx.nest--; subs.push(...r.list); return r.i;
  };
  const dollar = (j) => {
    const n = s[j + 1];
    if (n === '(' && s[j + 2] === '(') { let d = 0, k = j + 1; for (; k < s.length; k++) { if (s[k] === '(') d++; else if (s[k] === ')' && --d === 0) break; } add('$((…))', 2); return k; }
    if (n === '(') { const k = nested(j + 2, ')'); add('$(…)', 2); return k; }
    if (n === '{') { const k = s.indexOf('}', j); add(s.slice(j, k < 0 ? s.length : k + 1), 1); return k < 0 ? s.length : k; }
    const m = /^([A-Za-z_][A-Za-z0-9_]*|[0-9@*#?$!-])/.exec(s.slice(j + 1, j + 80));
    if (m) { add(`$${m[0]}`, 1); return j + m[0].length; }
    add('$'); return j;
  };
  const tick = (j) => {
    let k = j + 1, t = '';
    for (; k < s.length && s[k] !== '`'; k++) { if (s[k] === '\\' && '$`\\'.includes(s[k + 1])) k++; t += s[k]; }
    // (a backquoted command that leaves a quote open is a syntax error, and bash runs none of it: in PowerShell, `" is
    // an escaped quote, git commit -m "Fix `"x`" bug")
    const inner = { unclear: new Set(), until: ctx.until, nest: ctx.nest + 1 };
    const got = k < s.length && ctx.nest < 20 ? lex(t, 0, null, inner, true) : null;
    if (k >= s.length) ctx.unclear.add('a backquote is left open');
    else if (!got || inner.unclear.size) ctx.unclear.add('a backquoted command is not complete');
    else subs.push(...got.list);
    add('`…`', 2); return k;
  };
  const bodies = (j) => {
    while (docs.length) {
      const d = docs.shift(), body = [], from = j + 1;
      let k = from, stop = s.length;
      while (k < s.length) {
        let e = s.indexOf('\n', k); if (e < 0) e = s.length;
        const l = s.slice(k, e).replace(/\r$/, '');
        if ((d.strip ? l.replace(/^\t+/, '') : l) === d.delim) { stop = k; k = e; break; }
        body.push(l); k = e + 1;
      }
      d.cmd.doc = body.join('\n');
      d.cmd.docDyn = !d.quoted && /\$\(|`/.test(d.cmd.doc);
      // with its end marker not quoted (<<EOF, not <<'EOF'), its $(...) and backticks run, as in "...": read as commands
      if (d.cmd.docDyn) {
        for (let q = from; q < stop; q++) {
          if (s[q] === '\\') q++;
          else if (s[q] === '$' || s[q] === '`') { q = s[q] === '$' ? dollar(q) : tick(q); if (q >= stop) ctx.unclear.add('a $( or a backquote is left open'); }
        }
        w = null; kind = 0; quoted = false;
      }
      j = Math.min(k, s.length);
    }
    return j;
  };
  for (; i < s.length; i++) {
    if ((i & 1023) === 0 && Date.now() > ctx.until) { ctx.unclear.add('it took too long to read'); i = s.length; break; }
    const c = s[i], n = s[i + 1];
    if (c === ' ' || c === '\t' || c === '\r') { flush(); continue; }
    if (c === '\n') { end(false); i = bodies(i); continue; }
    if (c === '#' && w === null) { while (i + 1 < s.length && s[i + 1] !== '\n') i++; continue; }
    if (c === "'") { const j = s.indexOf("'", i + 1); if (j < 0) ctx.unclear.add('a quote is left open'); add(s.slice(i + 1, j < 0 ? s.length : j)); i = j < 0 ? s.length : j; quoted = true; continue; }
    if (c === '$' && n === "'") { const q = ansiC(s, i + 2); add(q.text); i = q.end; quoted = true; continue; }
    if (c === '"') {
      let j = i + 1; add('');
      for (; j < s.length && s[j] !== '"'; j++) {
        if (s[j] === '\\' && '$`"\\\n'.includes(s[j + 1])) { if (s[j + 1] !== '\n') add(s[j + 1]); j++; } else if (s[j] === '$') j = dollar(j); else if (s[j] === '`') j = tick(j); else add(s[j]);
      }
      if (j >= s.length) ctx.unclear.add('a quote is left open');
      i = j; quoted = true; continue;
    }
    // a backslash escapes the next character, except in a Windows path (C:\tools, .\scripts\x.ps1)
    if (c === '\\') { if (n === '\n') { i++; continue; } if (n !== undefined) add(/^([A-Za-z]:|\.{1,2})/.test(w || '') && /[\w.-]/.test(n) ? `\\${n}` : n); i++; quoted = true; continue; }
    if (c === '$') { i = dollar(i); continue; }
    if (c === '`') { i = tick(i); continue; }
    if ((c === '<' || c === '>') && n === '(') { i = nested(i + 2, ')'); add(`${c}(…)`, 2); continue; }
    if (c === '<' || c === '>' || (c === '&' && n === '>')) {
      if (w !== null && /^\d+$/.test(w) && !quoted) { w = null; kind = 0; } else flush();
      if (c === '<' && n === '<' && s[i + 2] === '<') { to = 'here'; i += 2; } else if (c === '<' && n === '<') { strip = s[i + 2] === '-'; to = 'doc'; i += strip ? 2 : 1; }
      else if (c === '&') { to = 'file'; i += s[i + 2] === '>' ? 2 : 1; } else if (n === '&' || n === '>' || n === '|') { to = 'file'; i++; } else to = c === '<' ? 'in' : 'file';
      continue;
    }
    if (c === ';' || c === '&' || c === '|') { end(c === '|' && n !== '|'); if (n === c || (c === '|' && n === '&')) i++; continue; }
    if (c === '(') { end(false); groups++; continue; }
    if (c === ')') { if (groups > 0) { groups--; end(false); continue; } if (close === ')') break; end(false); continue; }
    add(c);
  }
  end(false);
  if (close === ')' && i >= s.length) ctx.unclear.add('a $( is left open');
  for (const d of docs) d.cmd.doc = '';
  return { list: list.concat(subs), i };
}

// One command with its wrappers set aside: { prog, word (as written), args, dyn (each arg's kind), progDyn, env, wrappers,
// fed (its words come from its input: xargs, find -exec), far (run on another computer, through ssh), host, doc, here,
// input, from, sub }, and the texts it runs one level down (inner)
function norm(c, ctx, far, fed0) {
  const w = c.words.slice(), k = c.kinds.slice(), env = {}, wrappers = [], inner = [], pkgs = [];
  let fed = !!fed0;
  const drop = (n = 1) => { w.splice(0, n); k.splice(0, n); };
  const opts = (valued) => { while (w.length && w[0].startsWith('-') && w[0] !== '--') { const o = w[0]; drop(); if (valued && valued.test(o) && w.length) drop(); } if (w[0] === '--') drop(); };
  for (let g = 0; g < 40 && w.length; g++) {
    const p = PROG(w[0]);
    if (isSet(w[0])) { const e = w[0].indexOf('='); env[w[0].slice(0, e)] = w[0].slice(e + 1); drop(); continue; }
    if (KEYWORDS.has(w[0])) { drop(); continue; }
    if (w[0] === 'function') { drop(2); continue; }
    if (p === 'env') {
      drop();
      while (w.length && (w[0].startsWith('-') || isSet(w[0]))) {
        const o = w[0]; drop();
        if (/^(-S|--split-string)$/.test(o) && w.length) { inner.push({ text: w[0] }); drop(); } else if (/^(-u|-C|-P|--unset|--chdir)$/.test(o)) drop();
        else if (isSet(o)) env[o.slice(0, o.indexOf('='))] = o.slice(o.indexOf('=') + 1);
      }
      continue;
    }
    if (p === 'command' && /^-[vV]$/.test(w[1] || '')) break;
    if (Object.prototype.hasOwnProperty.call(WRAPS, p)) { wrappers.push(p); drop(); opts(WRAPS[p]); if (ONE_WORD.has(p) && w.length) drop(); continue; }
    if (p === 'xargs' || p === 'parallel') { fed = true; drop(); opts(/^(-[IdnLPsEaj]|--(max-args|max-lines|max-procs|replace|arg-file|delimiter|eof|jobs))$/); continue; }
    if (DASHDASH.has(p)) { const d = w.indexOf('--'); if (d < 0) break; drop(d + 1); continue; }
    if (p === 'aws-vault' && w[1] === 'exec') { const d = w.indexOf('--'); drop(d < 0 ? 3 : d + 1); continue; }
    if (['npx', 'bunx', 'pnpx'].includes(p) || (p === 'bun' && w[1] === 'x') || (['pnpm', 'yarn'].includes(p) && /^(dlx|exec)$/.test(w[1] || '')) || (p === 'npm' && /^(exec|x)$/.test(w[1] || ''))) {
      wrappers.push('npx'); drop(['npx', 'bunx', 'pnpx'].includes(p) ? 1 : 2);
      while (w.length && w[0].startsWith('-') && w[0] !== '--') { const o = w[0]; drop(); if (/^(-p|--package)$/.test(o) && w.length) { pkgs.push(w[0]); drop(); } else if (o.startsWith('--package=')) pkgs.push(o.slice(10)); else if (/^(-c|--call)$/.test(o)) drop(); }
      if (w[0] === '--') drop();
      continue;
    }
    if ((['uv', 'poetry', 'pipenv', 'pdm', 'hatch', 'rye'].includes(p) && w[1] === 'run') || (p === 'bundle' && w[1] === 'exec')) { drop(2); opts(/^--(with|python|project|directory|env-file|group|extra|package|from)$/); continue; }
    break;
  }
  const p0 = PROG(w[0] || '').replace(/(.)@[^@/]*$/, '$1');
  const n = { prog: Object.prototype.hasOwnProperty.call(ALIAS, p0) ? ALIAS[p0] : p0, word: w[0] || '', args: w.slice(1), dyn: k.slice(1), progDyn: (k[0] || 0) > 0 || (/[*?]|\[.*\]/.test(w[0] || '') && !/^\[\[?$/.test(w[0])), env, wrappers, pkgs,
    fed, far, host: null, doc: c.doc, here: c.here, input: c.input, from: c.from && c.from.n, sub: c.sub, inner };
  c.n = n;
  const a = n.args;
  // what runs one level down: a shell's -c text, or the script it reads from a here-document or a here-string; eval;
  // cmd /c; pwsh -c; ssh's command; env -S; find -exec and fd -x (each found file's command)
  if (SHELLS.has(n.prog)) {
    // (-o and -O take a value; -s reads the script from its input, and the words after it are the script's own)
    let j = 0, cflag = false, noexec = false, stdin = false;
    for (; j < a.length && /^[-+]./.test(a[j]) && a[j] !== '--'; j++) { if (/^[-+][a-zA-Z]*[oO]$|^--(rcfile|init-file)$/.test(a[j])) j++; else if (/^-[a-zA-Z]*c/.test(a[j])) cflag = true; else if (/^-[a-zA-Z]*n/.test(a[j])) noexec = true; else if (/^-[a-zA-Z]*s/.test(a[j])) stdin = true; }
    if (a[j] === '--') j++;
    if (noexec) n.noexec = true;
    else if (n.fed) ctx.unclear.add('a shell runs words fed from its input');
    else if (cflag) inner.push({ text: a[j] || '' });
    else if (!stdin && j < a.length && a[j] !== '-' && n.dyn[j] === 2) ctx.unclear.add('a shell runs a script known only when it runs');
    else if (stdin || j >= a.length || a[j] === '-') {
      n.stdin = true;
      if (c.doc !== null) inner.push({ text: c.docDyn ? '$(…)' : c.doc }); else if (c.here !== null) inner.push({ text: c.here });
      else if (c.from) ctx.unclear.add('a shell runs a script given on its input');
    }
  }
  if (n.prog === 'eval') inner.push({ text: a.join(' ') });
  if ((n.prog === 'alias' && a.some((x) => x.includes('='))) || /^(set-alias|sal|new-alias|nal)$/.test(n.prog)) ctx.unclear.add('it defines an alias, and what the alias runs is not read');
  // what git runs for an alias set on the line (git -c alias.x='!cmd' x), and a search's own program (rg --pre, git grep -O)
  for (let j = 0; j < a.length; j++) {
    const alias = n.prog === 'git' && a[j] === '-c' && /^alias\.[^=]+=!([\s\S]*)$/.exec(a[j + 1] || '');
    const pre = ['rg', 'git'].includes(n.prog) && /^(--pre|-O|--open-files-in-pager)(=?)([\s\S]*)$/.exec(a[j]);
    if (alias) inner.push({ text: alias[1] }); else if (pre) inner.push({ text: pre[3] || a[j + 1] || '' });
  }
  if ((n.prog === 'source' || n.prog === '.') && n.dyn[0] === 2) ctx.unclear.add('a shell runs a script known only when it runs');
  // (cmd gets its words back quoted, as Git Bash hands them to it, and reads them with its own rules: fromCmd)
  if (n.prog === 'cmd') { let j = 0; while (j < a.length && /^\/\/?[a-z](:\S*)?$/i.test(a[j]) && !/^\/\/?[ck]$/i.test(a[j])) j++; if (/^\/\/?[ck]$/i.test(a[j] || '')) inner.push({ text: fromCmd(a.slice(j + 1).map((x) => (/\s/.test(x) && j + 2 < a.length ? `"${x}"` : x)).join(' ')) }); }
  // PowerShell's ForEach-Object { ... } runs its block on each thing piped to it
  if (/^(foreach-object|foreach|%)$/.test(n.prog) && a.includes('{')) { const b = a.indexOf('{'), e = a.lastIndexOf('}') > b ? a.lastIndexOf('}') : a.length; inner.push({ words: a.slice(b + 1, e), kinds: n.dyn.slice(b + 1, e) }); }
  // what PowerShell is given to run (pwsh -c, Invoke-Expression) is read with PowerShell's rules (fromPs); text with a
  // part known only when it runs is read too, and asks
  const psText = (j) => { if (n.dyn.slice(j).some((x) => x > 0)) ctx.unclear.add('PowerShell runs text known only when it runs'); inner.push({ text: fromPs(a.slice(j).join(' ')) }); };
  if (n.prog === 'pwsh' || n.prog === 'powershell') {
    const j = a.findIndex((x) => /^-(c|command)$/i.test(x));
    if (j >= 0) psText(j + 1); else if (a.some((x) => /^[-/](e|ec|en[a-z]*)$/i.test(x) && (x.length <= 3 || 'encodedcommand'.startsWith(x.slice(1).toLowerCase()) || 'encodedarguments'.startsWith(x.slice(1).toLowerCase())))) ctx.unclear.add('PowerShell runs an encoded command');
  }
  if (n.prog === 'invoke-expression' || n.prog === 'iex') { if (a.length) psText(/^-c/i.test(a[0]) ? 1 : 0); else if (c.from) ctx.unclear.add('PowerShell runs text given on its input'); }
  if (n.prog === 'ssh') {
    let j = 0; while (j < a.length && a[j].startsWith('-')) j += /^-[bcDEeFIiJLlmOopQRSWw]$/.test(a[j]) ? 2 : 1;
    n.host = a[j] || '';
    for (const t of [a.slice(j + 1).join(' '), c.doc]) if (t && t.trim()) inner.push({ text: t, far: n.host || 'another computer' });
  }
  if (['find', 'fd', 'fdfind'].includes(n.prog)) {
    for (let j = 0; j < a.length; j++) {
      if (!/^(-exec|-execdir|-ok|-okdir|-x|-X|--exec|--exec-batch)$/.test(a[j])) continue;
      let e = j + 1; while (e < a.length && a[e] !== ';' && a[e] !== '+') e++;
      inner.push({ words: a.slice(j + 1, e), kinds: n.dyn.slice(j + 1, e) }); j = e;
    }
  }
  return n;
}

// ---------- PowerShell's and cmd's reading ----------
// A line PowerShell runs (Claude Code's PowerShell tool, Codex on Windows, pwsh -c) or cmd runs (cmd /c) is written out
// again in bash's quoting, command by command, and read as above. In PowerShell, '...' is plain text ('' is a quote);
// "..." and @"..."@ expand $x and $(...); a backtick escapes the next character (in "...", `n is a new line); a backslash
// is only a path's separator (scripts\deploy.sh); ; | && || and new lines part commands; & (the call operator) and .
// run the command after them. $env:X and $HOME are read as $X; $(...), (...), @(...) and a { } block as commands of
// their own (a ForEach-Object block as the words it runs on each thing piped to it); $env:X = value as X=value before
// each later command; rm with PowerShell's options (-Force, -Recurse) as Remove-Item, which it is there. What is not a
// command (a value, $x = ..., an if's condition) runs only the commands inside it. In cmd, "..." has no escapes, ^
// escapes the next character and %X% is a variable. A quote or a bracket left open stays open, so the line asks once.
const PS_SQ = '\'‘’‚‛', PS_DQ = '"“”„';
const PS_KEYWORDS = /^(if|elseif|else|switch|foreach|for|while|do|until|try|catch|finally|trap|function|filter|workflow|param|begin|process|end|data|class|enum|using|dynamicparam|return|throw|exit|break|continue)$/i;
const PS_ESC = { 0: '\0', a: '\x07', b: '\b', e: '\x1b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v' };
const PS_SPACE = /^[ \t\r\f\v   -   　﻿]$/; // (PowerShell's spaces, the no-break space too)
const inSet = (set, c) => !!c && set.includes(c);
const bq = (t) => (/^[\w@%+=:,./~-]+$/.test(t) ? t : `'${String(t).split("'").join("'\\''")}'`);
const psVar = (name) => `\${${String(name).replace(/^env:/i, '').replace(/\W/g, '_')}}`;
function fromPs(src) {
  const s = String(src);
  if (s.length > CAP) return s;
  const envs = [], until = Date.now() + BUDGET_MS;
  let i = 0, open = '', depth = 0;
  const stop = (why) => { if (!open) open = why; i = s.length; };
  const wrapped = () => s[i] === '`' && /^`\r?\n/.test(s.slice(i, i + 3));
  const ws = () => { for (;;) { if (PS_SPACE.test(s[i] || '')) i++; else if (wrapped()) i += s[i + 1] === '\r' ? 3 : 2; else return; } };
  const skipNl = () => { for (;;) { ws(); if (s[i] === '\n') i++; else return; } };
  const ends = () => i >= s.length || '\n;|&)}'.includes(s[i]);
  const comment = () => {
    if (s[i] === '#') { while (i < s.length && s[i] !== '\n') i++; return true; }
    if (s[i] === '<' && s[i + 1] === '#') { const e = s.indexOf('#>', i + 2); i = e < 0 ? s.length : e + 2; return true; }
    return false;
  };
  const redirect = () => { const m = /^(?:\*|[1-6])?>>?(?:&[12])?|^</.exec(s.slice(i, i + 5)); if (!m) return null; i += m[0].length; return m[0].replace(/^\*/, ''); };
  // what runs inside brackets, i just past the opening one
  const nest = (close, exprOnly) => {
    if (++depth > 20) { stop(' $('); depth--; return ''; }
    const t = stmts(close, exprOnly); depth--;
    if (s[i] === close) i++; else stop(' $(');
    return `$( ${t} )`;
  };
  const sq = () => { let t = ''; for (i++; i < s.length; i++) { if (inSet(PS_SQ, s[i])) { if (!inSet(PS_SQ, s[i + 1])) { i++; return t; } i++; } t += s[i]; } stop(" '"); return t; };
  const dollar = () => {
    if (s[i + 1] === '(') { i += 2; return nest(')'); }
    if (s[i + 1] === '{') { const e = s.indexOf('}', i); if (e < 0) { stop(' $('); return ''; } const v = psVar(s.slice(i + 2, e)); i = e + 1; return v; }
    const m = /^(?:[A-Za-z_]\w*:)?\w+|^[?^$]/.exec(s.slice(i + 1, i + 200));
    if (!m) return null;
    i += 1 + m[0].length; return psVar(m[0]);
  };
  // "..." from just past its quote, or a here-string's text up to `limit`
  const dq = (limit, here) => {
    let out = '', t = '';
    const flush = () => { if (t) { out += bq(t); t = ''; } };
    while (i < limit && i < s.length) {
      const c = s[i];
      if (!here && inSet(PS_DQ, c)) { i++; if (!inSet(PS_DQ, s[i])) { flush(); return out || "''"; } t += '"'; i++; continue; }
      if (c === '`' && i + 1 < s.length) { t += PS_ESC[s[i + 1]] === undefined ? s[i + 1] : PS_ESC[s[i + 1]]; i += 2; continue; }
      if (c === '$') { const v = dollar(); if (v !== null) { flush(); out += v; continue; } }
      t += c; i++;
    }
    if (!here) stop(" '");
    flush(); return out || "''";
  };
  const word = (expr) => {
    let out = '', t = '', has = false;
    const piece = (p) => { if (t) { out += bq(t); t = ''; } out += p; has = true; };
    while (i < s.length) {
      const c = s[i];
      if ('\n;|&)}<>'.includes(c) || PS_SPACE.test(c) || (expr && c === '=') || wrapped()) break;
      if (c === '`') { t += s[i + 1] || ''; i += 2; has = true; continue; }
      if (inSet(PS_SQ, c)) { t += sq(); has = true; continue; }
      if (inSet(PS_DQ, c)) { i++; piece(dq(Infinity, false)); continue; }
      if (c === '@' && !has) {
        const h = /^@(['"‘-„])[ \t]*\r?\n/.exec(s.slice(i, i + 40));
        if (h) {
          const single = inSet(PS_SQ, h[1]), from = i + h[0].length;
          const m = (single ? /\r?\n['‘-‛]@/ : /\r?\n["“-„]@/).exec(s.slice(from)), e = m ? from + m.index : s.length;
          if (single) { t += s.slice(from, e); has = true; } else { i = from; piece(dq(e, true)); }
          if (m) i = e + m[0].length; else stop(" '");
          continue;
        }
        if (s[i + 1] === '(') { i += 2; piece(nest(')')); continue; }
        if (s[i + 1] === '{') { i += 2; piece(nest('}', true)); continue; }
        const v = /^@(\w+)(?=[\s;|&)}]|$)/.exec(s.slice(i, i + 200)); // (a splatted $x; @company/ui-kit is a word)
        if (v) { i += v[0].length; piece(psVar(v[1])); continue; }
      }
      if (c === '$') { const v = dollar(); if (v !== null) { piece(v); continue; } }
      if (c === '(') { i++; piece(nest(')')); continue; }
      if (c === '{') { i++; piece(nest('}')); continue; }
      t += !has && /[–-―]/.test(c) ? '-' : c; has = true; i++;
    }
    if (t) out += bq(t);
    return has ? out || "''" : '';
  };
  const command = (pre) => {
    const words = pre ? [pre] : [], k = words.length;
    for (;;) {
      ws();
      if (ends()) break;
      if (comment()) continue;
      const r = redirect();
      if (r !== null) { words.push(r); continue; }
      if (/^--%(\s|$)/.test(s.slice(i, i + 4))) { const m = /[\n|]/.exec(s.slice(i)); const rest = s.slice(i + 3, m ? i + m.index : s.length); i += 3 + rest.length; words.push(...rest.split(/\s+/).filter(Boolean).map(bq)); continue; }
      if (s[i] === '{' && /^(foreach-object|foreach|%)$/i.test(words[k] || '')) { i++; depth++; const t = stmts('}'); depth--; if (s[i] === '}') i++; else stop(' $('); words.push('{', t, '}'); continue; }
      const at = i, w = word(false);
      if (i === at) i++; else words.push(w);
    }
    // (rm is Remove-Item in PowerShell; given bash's letters, -rf, it is read as rm, as PowerShell on Linux runs it)
    if (/^rm$/i.test(words[k] || '') && words.slice(k + 1).some((x) => /^-[A-Za-z]+(:.*)?$/.test(x) && /[^fiIrRdv]/.test(x.slice(1).split(':')[0]))) words[k] = 'Remove-Item';
    if (words[k] === "'?'") words[k] = 'Where-Object';
    return words.length > k ? [...envs, ...words].join(' ') : '';
  };
  // a value, not a command: only the commands inside it run; after = the rest runs as a command of its own
  const expr = () => {
    const words = [':'];
    for (;;) {
      ws();
      if (ends()) break;
      if (comment()) continue;
      const r = redirect();
      if (r !== null) { words.push(r); continue; }
      const m = /^(?:[-+*/%]|\?\?)?=/.exec(s.slice(i, i + 3));
      if (m) { i += m[0].length; return `${words.join(' ')}; ${element(true)}`; }
      const at = i, w = word(true);
      if (i === at) i++; else words.push(w);
    }
    return words.join(' ');
  };
  const element = (first, exprOnly) => {
    ws();
    if (exprOnly) return expr();
    if (s[i] === '&' && s[i + 1] !== '&') { i++; return command(null); }
    if (s[i] === '.' && /[ \t]/.test(s[i + 1] || '')) { i++; return command('.'); }
    const e = first && /^\$(?:\{env:([^}]+)\}|env:([A-Za-z_]\w*))[ \t]*=(?!=)[ \t]*/i.exec(s.slice(i, i + 300));
    if (e) {
      i += e[0].length;
      const from = i, rest = element(true), v = /^('[^'\n]*'|"[^"$`\n]*"|[^\s'"$`();|&{}@<>]+)$/.exec(s.slice(from, i).trim());
      if (!v) return rest;
      const set = bq(`${e[1] || e[2]}=${v[1].replace(/^(['"])([\s\S]*)\1$/, '$2')}`);
      envs.push(set);
      return `export ${set}; ${rest}`;
    }
    const c = s[i];
    if (c === undefined || /[$@({[\-+!,–-―\d]/.test(c) || inSet(PS_SQ, c) || inSet(PS_DQ, c)) {
      // (a word that starts with a digit is a command unless it is a number: 7z x a.zip)
      if (/\d/.test(c || '') && !/^([\d.]+([eE][+-]?\d+)?([kKmMgGtTpP][bB])?[dDlL]?|0[xX][\da-fA-F]+)(?=[\s;|&)}]|$)/.test(s.slice(i, i + 40))) return command(null);
      return expr();
    }
    const kw = first && /^[A-Za-z]+(?=[\s({;]|$)/.exec(s.slice(i, i + 20));
    if (kw && PS_KEYWORDS.test(kw[0])) { if (/^(return|throw|exit)$/i.test(kw[0])) { i += kw[0].length; return element(true); } return expr(); }
    return command(null);
  };
  const pipeline = (exprOnly) => {
    let t = element(true, exprOnly);
    for (;;) {
      ws();
      const two = s.slice(i, i + 2);
      if (two === '&&' || two === '||') { i += 2; skipNl(); t += ` ${two} ${element(true, exprOnly)}`; continue; }
      if (s[i] === '|') { i++; skipNl(); t += ` | ${element(false, exprOnly)}`; continue; }
      if (s[i] === '&') { i++; t += ' &'; }
      return t;
    }
  };
  function stmts(close, exprOnly) {
    const out = [];
    while (i < s.length) {
      if (Date.now() > until) { stop(' $('); break; }
      const c = s[i];
      if (c === '\n' || c === ';' || PS_SPACE.test(c)) { i++; continue; }
      if (wrapped()) { i += 2; continue; }
      if (c === close) break;
      if (')}|'.includes(c) || s.startsWith('&&', i)) { i++; continue; }
      if (comment()) continue;
      const p = pipeline(exprOnly);
      if (p) out.push(p);
    }
    return out.join('; ');
  }
  const out = stmts(null);
  return out + open;
}
function fromCmd(src) {
  const s = String(src);
  if (s.length > CAP) return s;
  const out = [];
  let w = '', t = '', has = false, q = false;
  const flush = () => { if (t) { w += bq(t); t = ''; } };
  const word = () => { flush(); if (has) out.push(w || "''"); w = ''; has = false; };
  for (let i = 0; i < s.length; i++) {
    const c = s[i], v = c === '%' && /^%([^%\s"]+)%|^%~?[a-z]*[\d*]/i.exec(s.slice(i, i + 200));
    if (v) { flush(); w += psVar(v[1] || '1'); has = true; i += v[0].length - 1; continue; }
    if (c === '"') { q = !q; has = true; continue; }
    if (q) { t += c; continue; }
    if (c === '^') { if (i + 1 < s.length) t += s[++i]; has = true; continue; }
    if (c === ' ' || c === '\t' || c === '\r') { word(); continue; }
    const op = /^(&&|\|\||\d?>>?(&\d)?|[&|<()\n])/.exec(s.slice(i, i + 5));
    if (op) { word(); out.push(op[0] === '\n' ? ';' : op[0]); i += op[0].length - 1; continue; }
    t += c; has = true;
  }
  word();
  return out.join(' ');
}

// The command line as the hooks get it: a list of words is joined as the shell would get them (K15). A line Claude
// Code's PowerShell tool runs (its hook input names the tool PowerShell), or Codex on Windows (which runs commands in
// PowerShell), is read with PowerShell's rules (fromPs)
const commandOf = (input, env = process.env) => {
  const c = ((input && input.tool_input) || {}).command;
  if (Array.isArray(c)) return c.map((x) => `'${String(x).split("'").join("'\\''")}'`).join(' ');
  const s = String(c || '');
  return (input && input.tool_name === 'PowerShell') || (process.platform === 'win32' && env.GSF_CODEX_CWD) ? fromPs(s) : s;
};

// read(line): { cmds (each command, with what runs inside it and one level down), unclear (why it cannot be read plainly), line }
function read(line) {
  const ctx = { unclear: new Set(), until: Date.now() + BUDGET_MS, nest: 0 };
  const s = String(line);
  const cmds = [];
  if (s.length > CAP) return { cmds, unclear: ['it is too long to read'], line: s };
  const walk = (text, depth, far, fed, words) => {
    if (depth > 2) { ctx.unclear.add('it nests shells too deep'); return; }
    const list = words ? [{ words: words.words, kinds: words.kinds, doc: null, here: null, input: null, from: null, sub: false }] : lex(text, 0, null, ctx, false).list;
    for (const c of list) {
      const n = norm(c, ctx, far, fed);
      cmds.push(n);
      if (n.progDyn) ctx.unclear.add('its program is known only when it runs');
      for (const t of n.inner) t.words ? walk('', depth, far, true, t) : walk(t.text, depth + 1, far || t.far || false, n.fed);
    }
  };
  walk(s, 0, false, false);
  return { cmds, unclear: [...ctx.unclear], line: s };
}

// ---------- GSF-E's engine and helper, as the reader finds them ----------
// gsfCalls(r, names): the calls of a script named in `names` (sdlc.js, gsf.js), run by node (bun, deno, tsx, ts-node) or
// run itself, each with its words in the engine's order (inOrder); and `odd`: 'dollar' when such a call has a $ or a
// backtick in its words or path (known only when it runs), 'odd' when a script that may be one of them is not written
// plainly (a pattern such as sd*.js, a $ in its name, words fed in by xargs or find -exec, loaded with -r or NODE_OPTIONS,
// named in node -e code, read from standard input), false otherwise. A name in another letter case, with a Windows
// stream or trailing dots (SDLC.JS, sdlc.js::$DATA, sdlc.js.) is the same name: Windows runs it.
const RUNTIMES = new Set(['node', 'bun', 'deno', 'tsx', 'ts-node']);
const NODE_VALUED = /^(-r|--require|--import|--loader|--experimental-loader|-C|--conditions|--input-type|--env-file|--env-file-if-exists|--test-reporter|--test-reporter-destination|--test-name-pattern|--test-skip-pattern|--watch-path|--inspect-port|--title|--disable-warning|--redirect-warnings)$/;
const LOADS = /^(-r|--require|--import|--loader|--experimental-loader|--test-reporter)$/;
const fold = (w) => String(w).split(/[\\/]/).pop().split(':')[0].replace(/[. ]+$/, '').toLowerCase();
const globRe = (g) => { try { return new RegExp(`^${g.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.').replace(/\[!/g, '[^')}$`, 'i'); } catch { return /.*/; } };
// an engine call's words in the engine's order: the command and its words, then the options (--x value, --x=value, a switch)
const SWITCHES = new Set(['apply', 'approve', 'brief', 'json', 'stub', 'undo', 'unreleased', 'all-features', 'plan']);
function inOrder(args) {
  const words = [], opts = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (!a.startsWith('--')) words.push(a);
    else if (a.includes('=') || SWITCHES.has(a.slice(2)) || i + 1 >= args.length || args[i + 1].startsWith('--')) opts.push(a);
    else opts.push(a, args[++i]);
  }
  return [...words, ...opts];
}
function gsfCalls(r, names) {
  const plain = names.flatMap((x) => [x.toLowerCase(), x.toLowerCase().replace(/\.js$/, '')]);
  const stem = plain.filter((x) => !x.endsWith('.js'));
  const named = new RegExp(`(^|[^a-z0-9_-])(${stem.join('|')})(\\.js)?([^a-z0-9_-]|$)`, 'i');
  const mentions = (t) => named.test(String(t || ''));
  const calls = [];
  let odd = false;
  const mark = (how) => { if (odd !== 'dollar') odd = how; };
  // a script's name that may be one of them, not written plainly: a $ or a backtick in it, or a pattern the shell
  // expands (sd*.js, s?lc.js, [s]dlc.js, [[:alpha:]]dlc.js, sd{l,}c.js)
  const oddName = (x) => {
    const b = String(x).split(/[\\/]/).pop();
    const forms = /\{[^}]*,[^}]*\}/.test(b) ? /\{([^}]*)\}/.exec(b)[1].split(',').map((y) => b.replace(/\{[^}]*\}/, y)) : [b];
    return /[$`…]/.test(b) || forms.some((f) => (/\[[:=.]/.test(f) || (/[*?[]/.test(f) ? plain.some((y) => globRe(f).test(y)) : forms.length > 1 && plain.includes(fold(f)))));
  };
  for (const n of r.cmds) {
    // a program known only when it runs, given a script that may be one of them ($RUN .claude/sd*.js)
    if (n.progDyn && n.args.some((x) => !x.startsWith('-') && (oddName(x) || plain.includes(fold(x))))) mark('odd');
    if (mentions(n.env.NODE_OPTIONS) || (n.prog === 'export' && n.args.some((x) => /^NODE_OPTIONS=/.test(x) && mentions(x)))) mark('odd');
    // code in another language that names one of them (python -c "os.system('node .claude/sdlc.js release')")
    if (/^(python[\d.]*|py|ruby|perl|php)$/.test(n.prog) && n.args.some((x, i) => /^-[cer]$/.test(x) && mentions(n.args[i + 1]))) mark('odd');
    const a = n.args, d = n.dyn;
    let j = 0;
    if (!RUNTIMES.has(n.prog)) {
      if (!plain.includes(fold(n.word))) continue;
      j = -1; // the script run itself
    } else {
      if ((n.prog === 'deno' || n.prog === 'bun') && a[0] === 'run') j = 1;
      let code = false, test = false;
      for (; j < a.length && a[j].startsWith('-') && a[j] !== '-'; j++) {
        const eq = a[j].indexOf('='), o = eq > 0 ? a[j].slice(0, eq) : a[j], v = eq > 0 ? a[j].slice(eq + 1) : a[j + 1];
        if (o === '--') { j++; break; }
        if (/^(-e|-p|-pe|--eval|--print)$/.test(o)) { code = true; if (mentions(v)) mark('odd'); break; }
        if (o === '--test') test = true;
        if (LOADS.test(o) && (mentions(v) || oddName(v || ''))) mark('odd');
        if (eq < 0 && NODE_VALUED.test(o)) j++;
      }
      if (code) continue;
      // the script comes from standard input, or (xargs, find -exec) from another command
      if (j >= a.length || a[j] === '-') { if (n.fed || mentions(n.input) || (n.from && mentions([n.from.word, ...n.from.args].join(' ')))) mark('odd'); continue; }
      const scripts = test ? a.slice(j).filter((x) => !x.startsWith('-')) : [a[j]];
      for (const x of scripts) if (oddName(x) || (x === '{}' && mentions(r.line))) mark('odd');
      if (test || !plain.includes(fold(a[j]))) continue;
    }
    const at = j < 0 ? 0 : j + 1, word = j < 0 ? n.word : a[j];
    const name = names.find((x) => [x, x.replace(/\.js$/, '')].includes(fold(word))) || names[0];
    if (n.fed || (j >= 0 && d[j] > 0) || d.slice(at).some((x) => x > 0) || /[$`]/.test(word)) { mark(n.fed ? 'odd' : 'dollar'); continue; }
    calls.push({ name, words: inOrder(a.slice(at)), n });
  }
  // a line that names one of them and cannot be read plainly may be running it
  if (!odd && r.unclear.length && mentions(r.line)) odd = 'dollar';
  return { calls, odd };
}
// ---------- the shared command reader (end) ----------

module.exports = { read, commandOf, gsfCalls, inOrder };
