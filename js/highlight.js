(() => {
  'use strict';

  // Offline syntax colours for fenced code (Upgrade Plan Phase 4). One small scanner per language family, shipped in
  // the shell, no CDN: JS / TS, JSON, Python, PowerShell, shell, CSS, HTML / XML, SQL and diff. Each scanner walks the
  // code once, left to right, with indexOf and anchored (sticky) patterns that cannot backtrack, so time stays linear
  // in the size of the block whatever the model writes. Every token is escaped before it is wrapped in a span; the
  // output is only <span class="tk-*"> elements around escaped text, so the code's textContent never changes and copy,
  // wrap and find keep working on the same characters.
  //
  //   familyOf(lang)                      'js' | 'json' | 'py' | 'ps' | 'sh' | 'css' | 'html' | 'sql' | 'diff' | ''
  //   toHtml(family, code)                highlighted HTML, or '' when the family is unknown or the block is too big
  //   renderCode(lang, code, { open })    { html, family, pending }: cached colours at once, else plain + pending
  //   scheduleIdle()                      colour pending blocks in idle time (code[data-hl] in the document)
  //
  // Colours are the --syn-* tokens (theo-hub/tokens.json); blocks over MAX_LINES lines stay plain.
  window.__theoRegisterModule('highlight', (S) => {
    const MAX_LINES = 400;
    const MAX_CHARS = 64000;
    // A block that would need more coloured runs than this (pathological long lines) stays plain.
    const MAX_SPANS = 6000;
    const CACHE_CHAR_BUDGET = 1500000;
    const MAX_EMBED_DEPTH = 2;

    const FAMILY_BY_LANG = {
      javascript: 'js', js: 'js', jsx: 'js', mjs: 'js', cjs: 'js', node: 'js',
      typescript: 'js', ts: 'js', tsx: 'js', mts: 'js', cts: 'js',
      json: 'json', jsonc: 'json', json5: 'json', jsonl: 'json',
      python: 'py', py: 'py', python3: 'py', py3: 'py',
      powershell: 'ps', ps1: 'ps', pwsh: 'ps', ps: 'ps', psm1: 'ps',
      bash: 'sh', sh: 'sh', shell: 'sh', zsh: 'sh', console: 'sh', shellsession: 'sh', terminal: 'sh',
      css: 'css', scss: 'css', less: 'css',
      html: 'html', htm: 'html', xml: 'html', svg: 'html', xhtml: 'html', vue: 'html',
      sql: 'sql', mysql: 'sql', postgres: 'sql', postgresql: 'sql', psql: 'sql', sqlite: 'sql', tsql: 'sql', plsql: 'sql',
      diff: 'diff', patch: 'diff'
    };

    function familyOf(lang) {
      const key = String(lang || '').trim().toLowerCase();
      return Object.prototype.hasOwnProperty.call(FAMILY_BY_LANG, key) ? FAMILY_BY_LANG[key] : '';
    }

    const esc = (s) =>
      String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    // Collects tokens with as few nodes as it can: plain text is merged, and a token of the same colour as the open
    // span, separated from it only by spaces or tabs, joins that span (`export async function` keeps its words in
    // one keyword run). The text itself never changes.
    function makeOut() {
      const parts = [];
      let plain = '';
      let spanCls = '';
      let spanText = '';
      let spanCount = 0;
      const flushSpan = () => {
        if (spanCls) {
          parts.push(`<span class="tk-${spanCls}">${esc(spanText)}</span>`);
          spanCount++;
        }
        spanCls = '';
        spanText = '';
      };
      const isBlank = (s) => {
        for (let k = 0; k < s.length; k++) if (s[k] !== ' ' && s[k] !== '\t') return false;
        return true;
      };
      return {
        tok(cls, text) {
          if (!text) return;
          if (!cls) {
            plain += text;
            return;
          }
          if (cls === spanCls && isBlank(plain)) {
            spanText += plain + text;
            plain = '';
            return;
          }
          flushSpan();
          if (plain) {
            parts.push(esc(plain));
            plain = '';
          }
          spanCls = cls;
          spanText = text;
        },
        html() {
          flushSpan();
          if (plain) {
            parts.push(esc(plain));
            plain = '';
          }
          return spanCount > MAX_SPANS ? '' : parts.join('');
        }
      };
    }

    const isSpace = (c) => c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f' || c === '\v';
    const isDigit = (c) => c >= '0' && c <= '9';
    const isIdStart = (c) => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_' || c === '$';
    const isIdPart = (c) => isIdStart(c) || isDigit(c);
    const isUpper = (c) => c >= 'A' && c <= 'Z';

    // End index (exclusive) of a quoted string that starts at i with `quote`; backslash escapes when `escapes`,
    // a doubled quote is one literal quote when `doubled`; stops at a newline when `singleLine`.
    function scanQuoted(code, i, quote, { escapes = true, doubled = false, singleLine = true, escChar = '\\' } = {}) {
      const n = code.length;
      let j = i + 1;
      while (j < n) {
        const c = code[j];
        if (escapes && c === escChar) {
          j += 2;
          continue;
        }
        if (c === quote) {
          if (doubled && code[j + 1] === quote) {
            j += 2;
            continue;
          }
          return j + 1;
        }
        if (singleLine && c === '\n') return j;
        j++;
      }
      return n;
    }

    function lineEnd(code, i) {
      const k = code.indexOf('\n', i);
      return k < 0 ? code.length : k;
    }

    function scanUntil(code, i, closer) {
      const k = code.indexOf(closer, i);
      return k < 0 ? code.length : k + closer.length;
    }

    const NUM_RE = /0[xX][\da-fA-F_]+n?|0[bB][01_]+n?|0[oO][0-7_]+n?|(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?\d[\d_]*)?[njJlLfFdDmM]?/y;
    function scanNumber(code, i) {
      NUM_RE.lastIndex = i;
      const m = NUM_RE.exec(code);
      return m && m[0] ? i + m[0].length : i + 1;
    }

    function scanIdent(code, i, extra = '') {
      let j = i + 1;
      while (j < code.length && (isIdPart(code[j]) || (extra && extra.includes(code[j])))) j++;
      return j;
    }

    function nextNonSpace(code, j) {
      while (j < code.length && (code[j] === ' ' || code[j] === '\t')) j++;
      return code[j] || '';
    }

    const words = (s) => new Set(s.split(/\s+/).filter(Boolean));

    // ---- JavaScript / TypeScript -------------------------------------------------------------------------------
    const JS_DECL = words(
      'var let const function class extends new delete typeof instanceof void in of async static get set interface type enum implements namespace declare abstract readonly private public protected keyof infer as satisfies is'
    );
    const JS_CTL = words('if else for while do switch case default break continue return throw try catch finally import export from await yield with debugger');
    const JS_LIT = words('true false null undefined NaN Infinity this super');
    // A slash after one of these starts a regular expression, not a division.
    const JS_REGEX_AFTER = new Set(['', '(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';', '+', '-', '*', '%', '<', '>', '~', '^']);

    // A regular expression literal starting at i: its end, or -1 when the line ends first (or it runs past
    // MAX_REGEX_SCAN, far longer than any real literal). The caller stops trying literals until the line ends
    // after a miss, so a line of "(/[" repeated is scanned once, not once per slash.
    const MAX_REGEX_SCAN = 512;
    function scanJsRegex(code, i) {
      const n = Math.min(code.length, i + MAX_REGEX_SCAN);
      let j = i + 1;
      let inClass = false;
      while (j < n) {
        const c = code[j];
        if (c === '\n') return -1;
        if (c === '\\') {
          j += 2;
          continue;
        }
        if (inClass) {
          if (c === ']') inClass = false;
        } else if (c === '[') {
          inClass = true;
        } else if (c === '/') {
          j++;
          while (j < n && ((code[j] >= 'a' && code[j] <= 'z') || (code[j] >= 'A' && code[j] <= 'Z'))) j++;
          return j;
        }
        j++;
      }
      return -1;
    }

    function tokenizeJs(code, out, depth = 0) {
      const n = code.length;
      let i = 0;
      let prevSig = '';
      let prevWord = '';
      let regexBlockedUntil = -1;
      while (i < n) {
        const c = code[i];
        const c2 = code[i + 1];
        if (isSpace(c)) {
          let j = i + 1;
          while (j < n && isSpace(code[j])) j++;
          out.tok('', code.slice(i, j));
          i = j;
          continue;
        }
        if (c === '/' && c2 === '/') {
          const j = lineEnd(code, i);
          out.tok('com', code.slice(i, j));
          i = j;
          continue;
        }
        if (c === '/' && c2 === '*') {
          const j = scanUntil(code, i + 2, '*/');
          out.tok('com', code.slice(i, j));
          i = j;
          continue;
        }
        if (c === '"' || c === "'") {
          const j = scanQuoted(code, i, c);
          out.tok('str', code.slice(i, j));
          i = j;
          prevSig = 'str';
          prevWord = '';
          continue;
        }
        if (c === '`') {
          i = scanTemplate(code, i, out, depth);
          prevSig = 'str';
          prevWord = '';
          continue;
        }
        if (
          c === '/' &&
          i >= regexBlockedUntil &&
          (JS_REGEX_AFTER.has(prevSig) || JS_CTL.has(prevWord) || prevWord === 'typeof' || prevWord === 'in' || prevWord === 'of')
        ) {
          const j = scanJsRegex(code, i);
          if (j > 0) {
            out.tok('re', code.slice(i, j));
            i = j;
            prevSig = 'str';
            prevWord = '';
            continue;
          }
          regexBlockedUntil = lineEnd(code, i);
        }
        if (isDigit(c) || (c === '.' && isDigit(c2 || ''))) {
          const j = scanNumber(code, i);
          out.tok('num', code.slice(i, j));
          i = j;
          prevSig = 'num';
          prevWord = '';
          continue;
        }
        if (isIdStart(c)) {
          const j = scanIdent(code, i);
          const w = code.slice(i, j);
          // Plain identifiers and properties keep the text colour, as Monaco's colorizer (Claude Code's code blocks)
          // draws them; it also keeps a long block to far fewer nodes.
          let cls = '';
          if (prevSig === '.') {
            cls = nextNonSpace(code, j) === '(' ? 'fn' : '';
          } else if (JS_CTL.has(w)) cls = 'ctl';
          else if (JS_DECL.has(w) || JS_LIT.has(w)) cls = 'kw';
          else if (nextNonSpace(code, j) === '(' && !isUpper(c)) cls = 'fn';
          else if (isUpper(c) && /[a-z]/.test(w)) cls = 'type';
          else if (prevWord === 'function' || prevWord === 'class' || prevWord === 'interface' || prevWord === 'type' || prevWord === 'enum') {
            cls = prevWord === 'function' ? 'fn' : 'type';
          }
          out.tok(cls, w);
          i = j;
          prevSig = 'id';
          prevWord = w;
          continue;
        }
        out.tok('', c);
        prevSig = c === ')' || c === ']' ? 'id' : c;
        prevWord = '';
        i++;
      }
    }

    // A template literal: string parts are strings, ${ ... } parts are code (to a small nesting depth).
    function scanTemplate(code, i, out, depth) {
      const n = code.length;
      let j = i + 1;
      let segStart = i;
      while (j < n) {
        const c = code[j];
        if (c === '\\') {
          j += 2;
          continue;
        }
        if (c === '`') {
          out.tok('str', code.slice(segStart, j + 1));
          return j + 1;
        }
        if (c === '$' && code[j + 1] === '{' && depth < MAX_EMBED_DEPTH) {
          out.tok('str', code.slice(segStart, j));
          // Find the matching brace, skipping nested strings so a "}" inside one does not close the expression.
          let k = j + 2;
          let braces = 1;
          while (k < n && braces > 0) {
            const d = code[k];
            if (d === '"' || d === "'") k = scanQuoted(code, k, d);
            else if (d === '`') {
              const end = code.indexOf('`', k + 1);
              k = end < 0 ? n : end + 1;
            } else {
              if (d === '{') braces++;
              else if (d === '}') braces--;
              k++;
            }
          }
          out.tok('pun', '${');
          const innerEnd = braces === 0 ? k - 1 : k;
          tokenizeJs(code.slice(j + 2, innerEnd), out, depth + 1);
          if (braces === 0) out.tok('pun', '}');
          j = k;
          segStart = j;
          continue;
        }
        j++;
      }
      out.tok('str', code.slice(segStart, n));
      return n;
    }

    // ---- JSON (comments allowed: jsonc) -----------------------------------------------------------------------
    function tokenizeJson(code, out) {
      const n = code.length;
      let i = 0;
      while (i < n) {
        const c = code[i];
        if (c === '"') {
          const j = scanQuoted(code, i, '"');
          out.tok(nextNonSpace(code, j) === ':' ? 'prop' : 'str', code.slice(i, j));
          i = j;
          continue;
        }
        if (c === '/' && code[i + 1] === '/') {
          const j = lineEnd(code, i);
          out.tok('com', code.slice(i, j));
          i = j;
          continue;
        }
        if (c === '/' && code[i + 1] === '*') {
          const j = scanUntil(code, i + 2, '*/');
          out.tok('com', code.slice(i, j));
          i = j;
          continue;
        }
        if (isDigit(c) || (c === '-' && isDigit(code[i + 1] || ''))) {
          const j = scanNumber(code, c === '-' ? i + 1 : i);
          out.tok('num', code.slice(i, j));
          i = j;
          continue;
        }
        if (isIdStart(c)) {
          const j = scanIdent(code, i);
          const w = code.slice(i, j);
          out.tok(w === 'true' || w === 'false' || w === 'null' ? 'kw' : nextNonSpace(code, j) === ':' ? 'prop' : '', w);
          i = j;
          continue;
        }
        out.tok('', c);
        i++;
      }
    }

    // ---- Python -------------------------------------------------------------------------------------------------
    const PY_KW = words('def class lambda global nonlocal and or not in is async True False None self cls');
    const PY_CTL = words('if elif else for while try except finally return raise import from as with yield break continue pass assert del await match case');

    function tokenizePython(code, out) {
      const n = code.length;
      let i = 0;
      let prevWord = '';
      let prevSig = '';
      while (i < n) {
        const c = code[i];
        if (isSpace(c)) {
          let j = i + 1;
          while (j < n && isSpace(code[j])) j++;
          out.tok('', code.slice(i, j));
          i = j;
          continue;
        }
        if (c === '#') {
          const j = lineEnd(code, i);
          out.tok('com', code.slice(i, j));
          i = j;
          continue;
        }
        // String prefixes (r, b, f, u and pairs such as rb / fr) directly before a quote.
        let q = i;
        while (q < n && q - i < 2 && 'rRbBuUfF'.includes(code[q])) q++;
        if (code[q] === '"' || code[q] === "'") {
          const quote = code[q];
          const raw = /[rR]/.test(code.slice(i, q));
          let j;
          if (code[q + 1] === quote && code[q + 2] === quote) {
            const closer = quote.repeat(3);
            j = q + 3;
            while (j < n) {
              if (!raw && code[j] === '\\') {
                j += 2;
                continue;
              }
              if (code.startsWith(closer, j)) {
                j += 3;
                break;
              }
              j++;
            }
            j = Math.min(j, n);
          } else {
            j = scanQuoted(code, q, quote, { escapes: !raw });
          }
          out.tok('str', code.slice(i, j));
          i = j;
          prevWord = '';
          prevSig = 'str';
          continue;
        }
        if (c === '@' && isIdStart(code[i + 1] || '')) {
          const j = scanIdent(code, i + 1, '.');
          out.tok('fn', code.slice(i, j));
          i = j;
          continue;
        }
        if (isDigit(c) || (c === '.' && isDigit(code[i + 1] || ''))) {
          const j = scanNumber(code, i);
          out.tok('num', code.slice(i, j));
          i = j;
          prevSig = 'num';
          continue;
        }
        if (isIdStart(c) && c !== '$') {
          const j = scanIdent(code, i);
          const w = code.slice(i, j);
          let cls = '';
          if (prevWord === 'def') cls = 'fn';
          else if (prevWord === 'class') cls = 'type';
          else if (prevSig === '.') cls = nextNonSpace(code, j) === '(' ? 'fn' : '';
          else if (PY_CTL.has(w)) cls = 'ctl';
          else if (PY_KW.has(w)) cls = 'kw';
          else if (nextNonSpace(code, j) === '(') cls = isUpper(c) ? 'type' : 'fn';
          else if (isUpper(c) && /[a-z]/.test(w)) cls = 'type';
          out.tok(cls, w);
          i = j;
          prevWord = w;
          prevSig = 'id';
          continue;
        }
        out.tok('', c);
        prevSig = c;
        prevWord = '';
        i++;
      }
    }

    // ---- Shell (bash / sh / zsh / console) ----------------------------------------------------------------------
    const SH_KW = words('if then else elif fi for while until do done case esac in function select return exit export local readonly declare unset source alias time');
    const SH_WORD_STOP = ' \t\n\r;|&()<>"\'`$#';

    function tokenizeShell(code, out) {
      const n = code.length;
      let i = 0;
      let cmdPos = true;
      while (i < n) {
        const c = code[i];
        if (c === '\n') {
          out.tok('', c);
          cmdPos = true;
          i++;
          continue;
        }
        if (c === ' ' || c === '\t' || c === '\r') {
          let j = i + 1;
          while (j < n && (code[j] === ' ' || code[j] === '\t' || code[j] === '\r')) j++;
          out.tok('', code.slice(i, j));
          i = j;
          continue;
        }
        if (c === '#' && (i === 0 || SH_WORD_STOP.includes(code[i - 1]))) {
          const j = lineEnd(code, i);
          out.tok('com', code.slice(i, j));
          i = j;
          continue;
        }
        if (c === "'") {
          const j = scanQuoted(code, i, "'", { escapes: false, singleLine: false });
          out.tok('str', code.slice(i, j));
          i = j;
          cmdPos = false;
          continue;
        }
        if (c === '"') {
          const j = scanQuoted(code, i, '"', { singleLine: false });
          out.tok('str', code.slice(i, j));
          i = j;
          cmdPos = false;
          continue;
        }
        if (c === '$') {
          let j = i + 1;
          if (code[j] === '{') j = Math.min(n, scanUntil(code, j, '}'));
          else if (isIdStart(code[j] || '')) j = scanIdent(code, j);
          else if ('?@#*!$-0123456789'.includes(code[j] || '_')) j++;
          if (j > i + 1) {
            out.tok('var', code.slice(i, j));
            i = j;
            cmdPos = false;
            continue;
          }
        }
        if (';|&(`'.includes(c)) {
          out.tok('', c);
          cmdPos = true;
          i++;
          continue;
        }
        if (SH_WORD_STOP.includes(c)) {
          out.tok('', c);
          i++;
          continue;
        }
        let j = i + 1;
        while (j < n && !SH_WORD_STOP.includes(code[j])) j++;
        const w = code.slice(i, j);
        let cls = '';
        const eq = w.indexOf('=');
        if (SH_KW.has(w)) {
          cls = 'ctl';
          cmdPos = w !== 'in' && w !== 'function';
        } else if (cmdPos && eq > 0 && /^[A-Za-z_]\w*$/.test(w.slice(0, eq))) {
          out.tok('var', w.slice(0, eq));
          out.tok('', '=');
          out.tok('str', w.slice(eq + 1));
          i = j;
          continue;
        } else if (cmdPos) {
          cls = 'fn';
          cmdPos = w === 'sudo' || w === 'env' || w === 'time' || w === 'exec' || w === 'xargs';
        } else if (w[0] === '-') cls = 'attr';
        else if (/^\d+$/.test(w)) cls = 'num';
        out.tok(cls, w);
        i = j;
      }
    }

    // ---- PowerShell ---------------------------------------------------------------------------------------------
    const PS_CTL = words(
      'if elseif else switch foreach for while do until break continue return function filter param begin process end try catch finally throw trap exit in data dynamicparam class enum using'
    );
    const PS_OPS = words(
      'eq ne gt ge lt le like notlike match notmatch contains notcontains in notin replace split join and or not xor band bor bxor bnot is isnot as f ieq ine ceq cne ilike clike imatch cmatch'
    );

    function tokenizePowerShell(code, out) {
      const n = code.length;
      let i = 0;
      let cmdPos = true;
      let prevSig = '';
      while (i < n) {
        const c = code[i];
        if (c === '\n') {
          out.tok('', c);
          cmdPos = true;
          prevSig = '';
          i++;
          continue;
        }
        if (c === ' ' || c === '\t' || c === '\r') {
          let j = i + 1;
          while (j < n && (code[j] === ' ' || code[j] === '\t' || code[j] === '\r')) j++;
          out.tok('', code.slice(i, j));
          i = j;
          continue;
        }
        if (c === '<' && code[i + 1] === '#') {
          const j = scanUntil(code, i + 2, '#>');
          out.tok('com', code.slice(i, j));
          i = j;
          continue;
        }
        if (c === '#') {
          const j = lineEnd(code, i);
          out.tok('com', code.slice(i, j));
          i = j;
          continue;
        }
        if (c === '@' && (code[i + 1] === '"' || code[i + 1] === "'") && (code[i + 2] === '\n' || code[i + 2] === '\r')) {
          const closer = `\n${code[i + 1]}@`;
          const k = code.indexOf(closer, i + 2);
          const j = k < 0 ? n : k + closer.length;
          out.tok('str', code.slice(i, j));
          i = j;
          cmdPos = false;
          continue;
        }
        if (c === "'") {
          const j = scanQuoted(code, i, "'", { escapes: false, doubled: true, singleLine: false });
          out.tok('str', code.slice(i, j));
          i = j;
          cmdPos = false;
          prevSig = 'str';
          continue;
        }
        if (c === '"') {
          const j = scanQuoted(code, i, '"', { escapes: true, escChar: '`', doubled: true, singleLine: false });
          out.tok('str', code.slice(i, j));
          i = j;
          cmdPos = false;
          prevSig = 'str';
          continue;
        }
        if (c === '$') {
          let j = i + 1;
          if (code[j] === '{') j = Math.min(n, scanUntil(code, j, '}'));
          else if (isIdStart(code[j] || '')) j = scanIdent(code, j, ':');
          else if ('?$^_'.includes(code[j] || '#')) j++;
          if (j > i + 1) {
            out.tok('var', code.slice(i, j));
            i = j;
            cmdPos = false;
            prevSig = 'id';
            continue;
          }
        }
        if (c === '[' && isIdStart(code[i + 1] || '') && prevSig !== 'id') {
          let j = i + 1;
          while (j < n && (isIdPart(code[j]) || code[j] === '.')) j++;
          if (code[j] === '[' && code[j + 1] === ']') j += 2;
          if (code[j] === ']') {
            out.tok('type', code.slice(i, j + 1));
            i = j + 1;
            prevSig = 'type';
            continue;
          }
        }
        if (c === '-' && isIdStart(code[i + 1] || '') && (i === 0 || isSpace(code[i - 1]) || '(,'.includes(code[i - 1]))) {
          let j = i + 2;
          while (j < n && (isIdPart(code[j]) || code[j] === '-')) j++;
          const w = code.slice(i + 1, j);
          out.tok(PS_OPS.has(w.toLowerCase()) ? 'kw' : 'attr', code.slice(i, j));
          i = j;
          prevSig = 'op';
          continue;
        }
        if (isDigit(c)) {
          const j = scanNumber(code, i);
          out.tok('num', code.slice(i, j));
          i = j;
          cmdPos = false;
          prevSig = 'num';
          continue;
        }
        if (isIdStart(c)) {
          let j = scanIdent(code, i);
          // Verb-Noun cmdlets (Get-ChildItem, Invoke-WebRequest) keep their hyphen.
          while (code[j] === '-' && isIdStart(code[j + 1] || '')) j = scanIdent(code, j + 1);
          const w = code.slice(i, j);
          let cls = '';
          if (PS_CTL.has(w.toLowerCase())) cls = 'ctl';
          else if (prevSig === '.') cls = nextNonSpace(code, j) === '(' ? 'fn' : 'prop';
          else if (w.includes('-') || cmdPos) cls = 'fn';
          else if (w === 'true' || w === 'false' || w === 'null') cls = 'kw';
          out.tok(cls, w);
          i = j;
          cmdPos = false;
          prevSig = 'id';
          continue;
        }
        if ('|;{(=&'.includes(c)) cmdPos = true;
        out.tok('', c);
        prevSig = c === ')' || c === ']' ? 'id' : c;
        i++;
      }
    }

    // ---- CSS / SCSS / Less --------------------------------------------------------------------------------------
    const CSS_NESTED_AT = words('media supports layer container document scope starting-style keyframes -webkit-keyframes');

    // In a declaration block, "name:" opens a property unless a "{" follows on the same line first (a nested
    // selector such as `a:hover {`). Bounded lookahead keeps the scan linear.
    function opensBlockSoon(code, j) {
      const lim = Math.min(code.length, j + 160);
      for (let k = j; k < lim; k++) {
        const d = code[k];
        if (d === ';' || d === '}' || d === '\n') return false;
        if (d === '{') return true;
      }
      return false;
    }

    function tokenizeCss(code, out) {
      const n = code.length;
      let i = 0;
      const stack = [];
      let afterColon = false;
      let atRule = '';
      const inDecl = () => stack.length > 0 && stack[stack.length - 1] === 'decl';
      while (i < n) {
        const c = code[i];
        if (isSpace(c)) {
          let j = i + 1;
          while (j < n && isSpace(code[j])) j++;
          out.tok('', code.slice(i, j));
          i = j;
          continue;
        }
        if (c === '/' && code[i + 1] === '*') {
          const j = scanUntil(code, i + 2, '*/');
          out.tok('com', code.slice(i, j));
          i = j;
          continue;
        }
        if (c === '/' && code[i + 1] === '/') {
          const j = lineEnd(code, i);
          out.tok('com', code.slice(i, j));
          i = j;
          continue;
        }
        if (c === '"' || c === "'") {
          const j = scanQuoted(code, i, c);
          out.tok('str', code.slice(i, j));
          i = j;
          continue;
        }
        if (c === '{') {
          stack.push(atRule && CSS_NESTED_AT.has(atRule) ? 'rules' : 'decl');
          if (stack.length > 64) stack.shift();
          atRule = '';
          afterColon = false;
          out.tok('', c);
          i++;
          continue;
        }
        if (c === '}') {
          stack.pop();
          afterColon = false;
          out.tok('', c);
          i++;
          continue;
        }
        if (c === ';') {
          afterColon = false;
          atRule = '';
          out.tok('', c);
          i++;
          continue;
        }
        if (c === '@' && isIdStart(code[i + 1] || '')) {
          const j = scanIdent(code, i + 1, '-');
          atRule = code.slice(i + 1, j).toLowerCase();
          out.tok('ctl', code.slice(i, j));
          i = j;
          continue;
        }
        if (inDecl() && afterColon) {
          if (c === '#' && /[\da-fA-F]/.test(code[i + 1] || '')) {
            let j = i + 1;
            while (j < n && /[\da-fA-F]/.test(code[j])) j++;
            out.tok('num', code.slice(i, j));
            i = j;
            continue;
          }
          if (isDigit(c) || ((c === '.' || c === '-' || c === '+') && isDigit(code[i + 1] || ''))) {
            let j = i + 1;
            while (j < n && (isDigit(code[j]) || code[j] === '.')) j++;
            while (j < n && ((code[j] >= 'a' && code[j] <= 'z') || (code[j] >= 'A' && code[j] <= 'Z') || code[j] === '%')) j++;
            out.tok('num', code.slice(i, j));
            i = j;
            continue;
          }
          if (c === '!' && /^!important/i.test(code.slice(i, i + 10))) {
            out.tok('kw', code.slice(i, i + 10));
            i += 10;
            continue;
          }
          if (isIdStart(c) || c === '-') {
            const j = scanIdent(code, i, '-');
            const w = code.slice(i, j);
            out.tok(w.startsWith('--') ? 'var' : code[j] === '(' ? 'fn' : 'str', w);
            i = j;
            continue;
          }
          out.tok('', c);
          i++;
          continue;
        }
        if (inDecl() && (isIdStart(c) || c === '-')) {
          const j = scanIdent(code, i, '-');
          const w = code.slice(i, j);
          if (nextNonSpace(code, j) === ':' && !opensBlockSoon(code, j)) {
            out.tok(w.startsWith('--') ? 'var' : 'prop', w);
            i = j;
            // Consume the colon so the value scanner takes over.
            while (i < n && (code[i] === ' ' || code[i] === '\t')) out.tok('', code[i++]);
            if (code[i] === ':') {
              out.tok('', ':');
              i++;
              afterColon = true;
            }
            continue;
          }
          out.tok('sel', w);
          i = j;
          continue;
        }
        // Selector context (top level, inside @media, or a nested selector line).
        if (isIdStart(c) || c === '.' || c === '#' || c === ':' || c === '&' || c === '*') {
          let j = i + 1;
          while (j < n && (isIdPart(code[j]) || code[j] === '-')) j++;
          out.tok('sel', code.slice(i, j));
          i = j;
          continue;
        }
        if (isDigit(c)) {
          let j = i + 1;
          while (j < n && (isDigit(code[j]) || code[j] === '.' || code[j] === '%')) j++;
          out.tok('num', code.slice(i, j));
          i = j;
          continue;
        }
        out.tok('', c);
        i++;
      }
    }

    // ---- HTML / XML ---------------------------------------------------------------------------------------------
    function tokenizeHtml(code, out, depth = 0) {
      const n = code.length;
      const lower = code.toLowerCase();
      let i = 0;
      while (i < n) {
        const c = code[i];
        if (c === '<' && code.startsWith('<!--', i)) {
          const j = scanUntil(code, i + 4, '-->');
          out.tok('com', code.slice(i, j));
          i = j;
          continue;
        }
        if (c === '<' && (code[i + 1] === '!' || code[i + 1] === '?')) {
          const k = code.indexOf('>', i);
          const j = k < 0 ? n : k + 1;
          out.tok('kw', code.slice(i, j));
          i = j;
          continue;
        }
        if (c === '<' && (isIdStart(code[i + 1] || '') || (code[i + 1] === '/' && isIdStart(code[i + 2] || '')))) {
          const closing = code[i + 1] === '/';
          out.tok('pun', closing ? '</' : '<');
          let j = i + (closing ? 2 : 1);
          let k = j;
          while (k < n && (isIdPart(code[k]) || code[k] === '-' || code[k] === ':' || code[k] === '.')) k++;
          const tagName = code.slice(j, k).toLowerCase();
          out.tok('tag', code.slice(j, k));
          j = k;
          // Attributes until the tag closes.
          while (j < n && code[j] !== '>' && !(code[j] === '/' && code[j + 1] === '>') && code[j] !== '<') {
            const d = code[j];
            if (isSpace(d)) {
              let m = j + 1;
              while (m < n && isSpace(code[m])) m++;
              out.tok('', code.slice(j, m));
              j = m;
            } else if (d === '"' || d === "'") {
              const m = scanQuoted(code, j, d, { escapes: false, singleLine: false });
              out.tok('str', code.slice(j, m));
              j = m;
            } else if (d === '=') {
              out.tok('', '=');
              j++;
              if (j < n && code[j] !== '"' && code[j] !== "'" && !isSpace(code[j])) {
                let m = j;
                while (m < n && !isSpace(code[m]) && code[m] !== '>' && code[m] !== '<') m++;
                out.tok('str', code.slice(j, m));
                j = m;
              }
            } else {
              let m = j + 1;
              while (m < n && !isSpace(code[m]) && !'"\'=<>/'.includes(code[m])) m++;
              out.tok('attr', code.slice(j, m));
              j = m;
            }
          }
          if (code[j] === '/' && code[j + 1] === '>') {
            out.tok('pun', '/>');
            j += 2;
          } else if (code[j] === '>') {
            out.tok('pun', '>');
            j++;
            if (!closing && (tagName === 'script' || tagName === 'style') && depth < MAX_EMBED_DEPTH) {
              const endAt = lower.indexOf(`</${tagName}`, j);
              const stop = endAt < 0 ? n : endAt;
              const inner = code.slice(j, stop);
              if (tagName === 'script') tokenizeJs(inner, out, depth + 1);
              else tokenizeCss(inner, out);
              j = stop;
            }
          }
          i = j;
          continue;
        }
        if (c === '&') {
          let j = i + 1;
          while (j < n && j - i < 12 && (isIdPart(code[j]) || code[j] === '#')) j++;
          if (code[j] === ';' && j > i + 1) {
            out.tok('num', code.slice(i, j + 1));
            i = j + 1;
            continue;
          }
        }
        let j = i + 1;
        while (j < n && code[j] !== '<' && code[j] !== '&') j++;
        out.tok('', code.slice(i, j));
        i = j;
      }
    }

    // ---- SQL ----------------------------------------------------------------------------------------------------
    const SQL_KW = words(
      'select from where and or not insert into values update set delete create table index view drop alter add column primary key foreign references join inner left right full outer cross on as group by order having limit offset union all distinct case when then else end is null like ilike in between exists returning with recursive begin commit rollback transaction if replace default unique check constraint asc desc trigger function procedure declare returns language over partition window cast true false using top fetch next rows only database schema grant revoke truncate merge matched upsert conflict do nothing explain analyze vacuum pragma temp temporary materialized lateral natural except intersect collate'
    );
    const SQL_TYPES = words(
      'int integer bigint smallint tinyint text varchar nvarchar char nchar boolean bool real double float numeric decimal money date datetime datetime2 timestamp timestamptz time interval json jsonb uuid blob bytea serial bigserial'
    );

    function tokenizeSql(code, out) {
      const n = code.length;
      let i = 0;
      while (i < n) {
        const c = code[i];
        if (isSpace(c)) {
          let j = i + 1;
          while (j < n && isSpace(code[j])) j++;
          out.tok('', code.slice(i, j));
          i = j;
          continue;
        }
        if (c === '-' && code[i + 1] === '-') {
          const j = lineEnd(code, i);
          out.tok('com', code.slice(i, j));
          i = j;
          continue;
        }
        if (c === '/' && code[i + 1] === '*') {
          const j = scanUntil(code, i + 2, '*/');
          out.tok('com', code.slice(i, j));
          i = j;
          continue;
        }
        if (c === "'") {
          const j = scanQuoted(code, i, "'", { escapes: false, doubled: true, singleLine: false });
          out.tok('str', code.slice(i, j));
          i = j;
          continue;
        }
        if (c === '"' || c === '`') {
          const j = scanQuoted(code, i, c, { escapes: false, doubled: true });
          out.tok('var', code.slice(i, j));
          i = j;
          continue;
        }
        if ((c === '@' || c === ':' || c === '$') && isIdPart(code[i + 1] || '') && code[i + 1] !== '$') {
          const j = scanIdent(code, i + 1);
          out.tok('var', code.slice(i, j));
          i = j;
          continue;
        }
        if (isDigit(c)) {
          const j = scanNumber(code, i);
          out.tok('num', code.slice(i, j));
          i = j;
          continue;
        }
        if (isIdStart(c)) {
          const j = scanIdent(code, i);
          const w = code.slice(i, j);
          const lw = w.toLowerCase();
          let cls = '';
          if (SQL_TYPES.has(lw)) cls = 'type';
          else if (SQL_KW.has(lw)) cls = 'kw';
          else if (nextNonSpace(code, j) === '(') cls = 'fn';
          out.tok(cls, w);
          i = j;
          continue;
        }
        out.tok('', c);
        i++;
      }
    }

    // ---- diff / patch -------------------------------------------------------------------------------------------
    function tokenizeDiff(code, out) {
      let i = 0;
      const n = code.length;
      while (i < n) {
        const j = lineEnd(code, i);
        const line = code.slice(i, j);
        let cls = '';
        if (line.startsWith('+++') || line.startsWith('---') || line.startsWith('diff ') || line.startsWith('index ')) cls = 'meta';
        else if (line.startsWith('@@')) cls = 'hunk';
        else if (line[0] === '+') cls = 'ins';
        else if (line[0] === '-') cls = 'del';
        else if (line[0] === '\\') cls = 'com';
        out.tok(cls, line);
        if (j < n) out.tok('', '\n');
        i = j + 1;
      }
    }

    const SCANNERS = {
      js: tokenizeJs,
      json: tokenizeJson,
      py: tokenizePython,
      sh: tokenizeShell,
      ps: tokenizePowerShell,
      css: tokenizeCss,
      html: tokenizeHtml,
      sql: tokenizeSql,
      diff: tokenizeDiff
    };

    function countLines(code) {
      let lines = 1;
      for (let k = code.indexOf('\n'); k >= 0 && lines <= MAX_LINES + 1; k = code.indexOf('\n', k + 1)) lines++;
      return lines;
    }

    function isTooBig(code) {
      return code.length > MAX_CHARS || countLines(code) > MAX_LINES;
    }

    const stats = { tokenized: 0, cacheHits: 0, patched: 0, deferred: 0, plainTooBig: 0 };

    // The text a code element ends up holding: the HTML parser turns CR LF and a lone CR into LF, so keys built from
    // the source and from textContent agree.
    const normalizeCode = (code) => String(code ?? '').replace(/\r\n?/g, '\n').replace(/\x00/g, '');

    function toHtml(family, code) {
      const scan = SCANNERS[family];
      const src = normalizeCode(code);
      if (!scan || !src || isTooBig(src)) return '';
      const out = makeOut();
      try {
        scan(src, out);
      } catch {
        return '';
      }
      stats.tokenized++;
      return out.html();
    }

    // Highlighted HTML by family + code, bounded by total characters held (oldest dropped first).
    const cache = new Map();
    let cacheChars = 0;
    const cacheKey = (family, code) => `${family}\u0001${code}`;
    function cacheGet(key) {
      const v = cache.get(key);
      if (v === undefined) return undefined;
      cache.delete(key);
      cache.set(key, v);
      stats.cacheHits++;
      return v;
    }
    function cachePut(key, html) {
      if (cache.has(key)) return;
      cache.set(key, html);
      cacheChars += key.length + html.length;
      while (cacheChars > CACHE_CHAR_BUDGET && cache.size > 1) {
        const oldest = cache.keys().next().value;
        cacheChars -= oldest.length + String(cache.get(oldest) || '').length;
        cache.delete(oldest);
        recent.delete(oldest);
      }
    }

    // Blocks drawn coloured when the view is redrawn: the ones on or near the screen lately (the idle pass touches
    // them), at most RECENT_MAX. Colours of the others stay cached; a block scrolled back into view is painted from
    // the cache in idle time. This keeps a redraw's cost to what is on screen, not to how much of a long thread
    // was ever read.
    // RECENT_MAX is a floor: each idle pass raises the window to the number of blocks near the screen plus a margin,
    // so a view holding more than RECENT_MAX blocks never pushes an on-screen one out (which would flash it plain on
    // every redraw).
    const RECENT_MAX = 24;
    let recentCap = RECENT_MAX;
    const recent = new Map();
    function touchRecent(key) {
      recent.delete(key);
      recent.set(key, 1);
      while (recent.size > recentCap) recent.delete(recent.keys().next().value);
    }

    // What a fenced block shows right now: colours at once when this exact block was coloured and seen lately (a
    // redraw never flashes plain text on screen), else plain text marked pending for the idle pass. An open fence
    // (the block a live reply is still writing) and a block over the limits stay plain and are never queued.
    function renderCode(lang, code, opts = {}) {
      const src = normalizeCode(code);
      const family = familyOf(lang);
      if (!family || !src) return { html: esc(src), family: '', pending: false };
      if (isTooBig(src)) {
        stats.plainTooBig++;
        return { html: esc(src), family: '', pending: false };
      }
      if (opts.open) return { html: esc(src), family: '', pending: false };
      const key = cacheKey(family, src);
      // A block found too dense to colour is remembered as plain (cached as ''), never queued again.
      if (cache.get(key) === '') return { html: esc(src), family: '', pending: false };
      if (recent.has(key)) {
        const hit = cacheGet(key);
        if (hit !== undefined) {
          touchRecent(key);
          return { html: hit, family, pending: false };
        }
      }
      scheduleIdle();
      return { html: esc(src), family, pending: true };
    }

    let idleHandle = 0;
    let idleIsTimeout = false;
    function scheduleIdle(delayMs = 0) {
      if (idleHandle || typeof document === 'undefined') return;
      const run = (deadline) => {
        idleHandle = 0;
        runIdlePass(deadline);
      };
      if (!delayMs && typeof window.requestIdleCallback === 'function') {
        idleIsTimeout = false;
        idleHandle = window.requestIdleCallback(run, { timeout: 700 });
      } else {
        idleIsTimeout = true;
        idleHandle = setTimeout(() => run(null), Math.max(40, delayMs));
      }
    }

    // Never under a text selection, a held press or a find mark: the block is coloured on a later pass (or its
    // colours, already cached, on the next redraw once it is free).
    function isBusy(el) {
      try {
        const sel = typeof window.getSelection === 'function' ? window.getSelection() : null;
        if (sel && sel.rangeCount > 0 && !sel.isCollapsed && sel.containsNode(el, true)) return true;
      } catch {}
      // The whole block counts (a press in the <pre> padding or right of a short line targets the <pre>).
      const block = (typeof el.closest === 'function' && el.closest('.md-code-block')) || el;
      if (S.domPatch?.isPointerHeldWithin?.(block)) return true;
      return Boolean(el.querySelector('mark'));
    }

    // Only blocks on screen or within about a screen of it are coloured; the rest stay plain (and cheap to redraw)
    // until a scroll brings them near. A block in a hidden pane has no box and waits too.
    const NEAR_PX = 900;
    function isNearViewport(el) {
      const r = el.getBoundingClientRect();
      if (!r.width && !r.height) return false;
      const vh = window.innerHeight || 800;
      return r.bottom >= -NEAR_PX && r.top <= vh + NEAR_PX;
    }

    let pendingOutOfView = 0;
    let nearTimer = 0;
    function scheduleNearCheck() {
      if (!pendingOutOfView || nearTimer) return;
      nearTimer = setTimeout(() => {
        nearTimer = 0;
        scheduleIdle();
      }, 120);
    }
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('scroll', scheduleNearCheck, { capture: true, passive: true });
      // A <details> opened (a thinking card) reveals blocks that had no box: check them too.
      document.addEventListener('toggle', scheduleNearCheck, true);
      window.addEventListener('resize', scheduleNearCheck, { passive: true });
    }

    // Colour one pending block now (cache first, else tokenize); false when it is busy or cannot be coloured.
    function paintBlock(el) {
      const family = el.getAttribute('data-hl') || '';
      const code = el.textContent || '';
      const key = cacheKey(family, code);
      let html = cacheGet(key);
      if (html === undefined) {
        html = toHtml(family, code);
        cachePut(key, html || '');
      }
      if (!html) {
        el.removeAttribute('data-hl');
        return false;
      }
      if (isBusy(el)) {
        stats.deferred++;
        return null;
      }
      el.removeAttribute('data-hl');
      // morphInner, not setHtml: a surface patched by morphing can bring the plain text back under the same element,
      // and setHtml would skip on its remembered string.
      if (S.domPatch?.morphInner) S.domPatch.morphInner(el, html);
      else if (S.domPatch?.setHtml) S.domPatch.setHtml(el, html);
      el.classList.add('is-hl');
      el.setAttribute('data-hl-fam', family);
      el.__hlKey = key;
      el.__hlLen = code.length;
      touchRecent(key);
      stats.patched++;
      return true;
    }

    // A block held busy (selection, press, find mark) is retried on its own timer, so a new block drawn meanwhile
    // is not kept waiting behind it.
    let busyTimer = 0;
    let busyDelay = 900;
    // A block waits only as long as it is busy: a cleared selection or a released press wakes the pass at once.
    function wakeBusy() {
      if (!busyTimer) return;
      clearTimeout(busyTimer);
      busyTimer = 0;
      busyDelay = 900;
      scheduleIdle();
    }
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('selectionchange', () => {
        if (!busyTimer) return;
        const sel = typeof window.getSelection === 'function' ? window.getSelection() : null;
        if (!sel || sel.isCollapsed) wakeBusy();
      });
      document.addEventListener('pointerup', () => setTimeout(wakeBusy, 0), true);
      document.addEventListener('pointercancel', () => setTimeout(wakeBusy, 0), true);
    }
    const PASS_BUDGET_MS = 12;
    function runIdlePass(deadline) {
      const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
      const started = now();
      let deferred = false;
      let outOfView = 0;
      let did = 0;
      const pendingEls = document.querySelectorAll('code[data-hl]');
      const nearColoured = Array.from(document.querySelectorAll('code.is-hl[data-hl-fam]')).filter(isNearViewport);
      let nearPending = 0;
      for (const el of pendingEls) if (isNearViewport(el)) nearPending++;
      recentCap = Math.max(RECENT_MAX, nearColoured.length + nearPending + 8);
      // Blocks already coloured and near the screen stay among the recent ones, so a redraw keeps them coloured. The
      // key is kept on the element, so a long block's text is read once per drawing, not on every pass.
      for (const el of nearColoured) {
        // A morph-patched surface can reuse the element for other code: a new length means a new key.
        const text = el.textContent || '';
        if (!el.__hlKey || el.__hlLen !== text.length) {
          el.__hlKey = cacheKey(el.getAttribute('data-hl-fam') || '', text);
          el.__hlLen = text.length;
        }
        touchRecent(el.__hlKey);
      }
      for (const el of pendingEls) {
        // Yield between blocks: to the idle deadline, or after PASS_BUDGET_MS where there is no idle callback.
        if (did > 0 && ((deadline && !deadline.didTimeout && deadline.timeRemaining() < 4) || now() - started > PASS_BUDGET_MS)) {
          scheduleIdle(deadline ? 0 : 16);
          return;
        }
        if (!isNearViewport(el)) {
          outOfView++;
          continue;
        }
        const res = paintBlock(el);
        if (res === null) deferred = true;
        did++;
      }
      pendingOutOfView = outOfView;
      // A block that stays busy is retried less and less often (900 ms doubling to 8 s); free again, it restarts.
      if (!deferred) busyDelay = 900;
      if (deferred && !busyTimer) {
        busyTimer = setTimeout(() => {
          busyTimer = 0;
          scheduleIdle();
        }, busyDelay);
        busyDelay = Math.min(8000, busyDelay * 2);
      }
    }

    // Colour every pending block under `root` now, whatever its position (gates; a print or export view).
    function paintAll(root) {
      let n = 0;
      const scope = root && typeof root.querySelectorAll === 'function' ? root : document;
      for (const el of scope.querySelectorAll('code[data-hl]')) if (paintBlock(el)) n++;
      return n;
    }

    // Put a coloured block back to plain text, pending again (the find bar marks matches inside one text node;
    // the block is coloured again once its marks are gone).
    function unpaint(el) {
      const family = el && el.getAttribute ? el.getAttribute('data-hl-fam') : '';
      if (!family) return false;
      el.textContent = el.textContent || '';
      el.classList.remove('is-hl');
      el.removeAttribute('data-hl-fam');
      el.setAttribute('data-hl', family);
      return true;
    }

    S.highlight = {
      familyOf,
      toHtml,
      renderCode,
      scheduleIdle,
      paintAll,
      unpaint,
      stats,
      MAX_LINES,
      RECENT_MAX,
      _cacheSize: () => cache.size,
      _recentSize: () => recent.size,
      _idleMode: () => (idleIsTimeout ? 'timeout' : 'idle')
    };
    if (S.isHeadlessBrowser) {
      try {
        window.__theoHighlight = S.highlight;
      } catch {}
    }
  });
})();
