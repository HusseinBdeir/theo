"""Run from the workspace root. Read UTF-8 files or summarize a trusted command."""
import argparse
import codecs
from collections import deque
from contextlib import nullcontext
import os
from pathlib import Path
import re
import signal
import subprocess
import sys

SKIP = set("node_modules vendor dist build out target coverage __pycache__ generated "
           "venv cache secrets secret credentials keys artifacts logs".split())
FAIL = re.compile(r"fail|error|exception|traceback|fatal|panic|not ok|assert|✗|✖|❌", re.I)


def local(name, log=False):
    path = Path(name)
    if (not path.parts or path.anchor or '..' in path.parts or ':' in name
            or path.is_reserved() or any(p.endswith((' ', '.')) for p in path.parts)):
        raise ValueError("expected a workspace-relative file")
    current = Path.cwd()
    for part in path.parts:
        key = part.casefold()
        if (key.startswith('.') or key in SKIP or
                key.startswith(('secret.', 'credentials.', 'id_rsa', 'id_ed25519')) or
                key.endswith(('.pem', '.key', '.p12', '.pfx', '.env', '.min.js', '.map'))):
            if log:
                raise ValueError("excluded log path")
            return None
        current /= part
        if current.is_symlink() or getattr(current, 'is_junction', lambda: False)():
            raise ValueError("links are refused")
    if not current.resolve().is_relative_to(Path.cwd().resolve()):
        raise ValueError("outside workspace")
    if not log and not current.is_file():
        raise ValueError("expected an existing regular file")
    return path


def rows(stream, width, pattern=None, column=0, log=None):
    """Keep a bounded preview per line, moving it to the first hit when searching."""
    decoder = codecs.getincrementaldecoder('utf-8')('replace' if pattern is FAIL else 'strict')
    number = 1
    size = 0
    preview = carry = ''
    pending_cr = False
    hit = None
    while True:
        raw = stream.readline(65536)
        if raw and log:
            log.write(raw)
        part = ('\r' if pending_cr else '') + decoder.decode(raw, final=not raw)
        pending_cr = bool(raw) and part.endswith('\r')
        if pending_cr:
            part = part[:-1]
        else:
            part = part.removesuffix('\r\n').removesuffix('\n')
        if not raw and not size and not part:
            break
        if pattern is not FAIL and '\0' in part:
            raise ValueError("binary input")
        begin = max(0, column - size) if hit is None else 0
        preview += part[begin:begin + width - len(preview)]
        if hit is None and pattern:
            window = carry + part
            match = pattern.search(window)
            if match:
                context = max(0, width - len(match[0])) // 3
                start = max(0, min(match.start() - context, len(window) - width))
                hit = size - len(carry) + start
                preview = window[start:start + width]
            carry = window[-max(width, 32):]
        size += len(part)
        if raw and not raw.endswith(b'\n'):
            continue
        pos = min(size, column if hit is None else hit)
        preview = preview[:size - pos]
        left = f'[-{pos}]' if pos else ''
        right = size - pos - len(preview)
        yield number, hit is not None, left + preview + (f'[+{right}]' if right else '')
        number += 1
        size = 0
        preview = carry = ''
        hit = None


def clean(value):
    return ''.join(c if c.isprintable() else ascii(c)[1:-1] for c in value)


def read(a):
    search = a.mode == 'search'
    if search and (not a.literal or len(a.literal) > a.width or '\n' in a.literal):
        raise ValueError("use a nonempty single-line literal no longer than --width")
    if not search and a.end < a.start:
        raise ValueError("end precedes start")
    pattern = re.compile(re.escape(a.literal)) if search else None
    offset = a.offset if search else a.start - 1
    count = skipped = 0
    for name in a.paths:
        path = local(name)
        if path is None:
            skipped += 1
            continue
        label = clean(str(path))
        if len(label) > 160:
            label = '...' + label[-157:]
        with path.open('rb') as stream:
            for n, hit, text in rows(stream, a.width, pattern, 0 if search else a.column - 1):
                if search and not hit:
                    continue
                count += 1
                if offset < count <= offset + a.limit:
                    print(f'{label}:{n}: {clean(text)}')
                if not search and n == a.end:
                    break
    remaining = max(0, count - offset - a.limit)
    option = f'--offset {offset + a.limit}' if search else f'--start {a.start + a.limit}'
    print(f'lines={count} before={min(count, offset)} omitted={remaining} skipped={skipped}'
          + (f' | repeat with {option}' if remaining else ''))


def run(a):
    cmd = a.command
    if cmd[:1] == ['--']:
        cmd = cmd[1:]
    if not cmd:
        raise ValueError("missing command")
    head, errors, tail = {}, {}, deque(maxlen=a.limit)
    total = 0
    with local(a.log, True).open('xb') if a.log else nullcontext() as log:
        with subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                              shell=False) as proc:
            with proc.stdout:
                for total, hit, text in rows(proc.stdout, a.width, FAIL, log=log):
                    if hit and len(errors) < (a.limit + 1) // 2:
                        errors[total] = text
                    if total <= a.limit // 4:
                        head[total] = text
                    tail.append((total, text))
    shown = errors | head
    for n, text in reversed(tail):
        if len(shown) == a.limit:
            break
        shown[n] = text
    for n in sorted(shown):
        print(f'{n}: {clean(shown[n])}')
    print(f'exit={proc.returncode} lines={total} omitted={total - len(shown)}', flush=True)
    if proc.returncode < 0 and os.name == 'posix':
        if -proc.returncode not in (signal.SIGKILL, signal.SIGSTOP):
            signal.signal(-proc.returncode, signal.SIG_DFL)
        os.kill(os.getpid(), -proc.returncode)
    if os.name == 'nt' and proc.returncode >= 2**31:
        return proc.returncode - 2**32
    return proc.returncode


def main():
    sys.stdout.reconfigure(encoding='utf-8')
    parser = argparse.ArgumentParser(description=__doc__, epilog=
        '[-N] and [+N] count clipped characters. Repeat with the indicated option changed.')
    modes = parser.add_subparsers(dest='mode', required=True)
    search = modes.add_parser('search', help='first literal hit per line')
    search.add_argument('literal')
    search.add_argument('paths', nargs='+')
    search.add_argument('--offset', type=int, default=0, help='matching lines to skip')
    excerpt = modes.add_parser('excerpt', help='numbered inclusive range')
    excerpt.add_argument('paths', nargs=1)
    excerpt.add_argument('--start', type=int, default=1)
    excerpt.add_argument('--end', type=int, default=sys.maxsize)
    excerpt.add_argument('--column', type=int, default=1, help='first character, one-based')
    command = modes.add_parser('run', help='merge stdout and stderr, use -- before executable')
    command.add_argument('--log', help='new relative file for exact merged bytes')
    command.add_argument('command', nargs=argparse.REMAINDER)
    for mode in (search, excerpt, command):
        mode.add_argument('--limit', type=int, default=20, help='lines, 1..200')
        mode.add_argument('--width', type=int, default=160, help='characters, 1..1000')
    a = parser.parse_args()
    if not 1 <= a.limit <= 200 or not 1 <= a.width <= 1000:
        parser.error('limit must be 1..200 and width 1..1000')
    if getattr(a, 'offset', 0) < 0 or min(getattr(a, 'start', 1), getattr(a, 'column', 1)) < 1:
        parser.error('invalid starting position')
    try:
        return run(a) if a.mode == 'run' else read(a)
    except (OSError, UnicodeError) as exc:
        parser.error(f'cannot read, write or launch ({type(exc).__name__})')
    except ValueError as exc:
        parser.error(str(exc))


if __name__ == '__main__':
    sys.exit(main())
