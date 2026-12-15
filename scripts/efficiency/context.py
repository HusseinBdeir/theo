#!/usr/bin/env python3
"""THEO selective memory loader for THEO PWA work (stdlib only, read-only).

Builds a deterministic context bundle from the four routing files in ~/bhfirms/memory
(THEO.md, memory/MEMORY.md, PWA.md, memory/theo-remote.md) instead of reading them whole.

Safety contract:
  * Rule sections are always kept whole: THEO.md title, How memory loads, Core identifiers,
    Hard rules and Maintenance protocol; memory/MEMORY.md sections 1-2; PWA.md section 1
    release bullets; theo-remote.md section 4 (standing rules; level "tight" filters it).
  * An item anywhere that carries a rule marker (a hard-rule citation, "all current & future"
    PWAs, a bold "Direction" or "...rule:" lead) is always kept, even in an omitted section.
  * Other sections are kept when a task facet matches. Each omitted part leaves a one-line
    stub: what was cut, its size, when to read it, and how to fetch it (--get FILE#KEY).
  * Unknown tasks fall back broad: THEO scope with no facet -> all four files whole;
    no THEO scope -> THEO.md + memory/MEMORY.md whole (follow the normal router).
  * A required rule section that cannot be found -> that file is returned whole (fail open).
    A section the config does not know is kept.
  * Only the four allowlisted files are ever read; nothing is written.

Usage:
  python context.py "task text" [--repo theo] [--level safe|tight] [--json]
  python context.py --get PWA.md#3     one section verbatim (lazy fetch of an omitted part)
  python context.py --report           byte savings on the benchmark tasks
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
from dataclasses import dataclass, field
from pathlib import Path

BUNDLE_MARK = "theo-context v1"
ALWAYS = "always"
NEVER: frozenset = frozenset()
THEO_REPOS = frozenset({"theo"})

FACETS = {k: re.compile(r"(?<![\w-])(?:" + v + r")(?![\w-])") for k, v in {
    "ui": r"css|layout|styles?|sidebar|toasts?|buttons?|chips?|pills?|badges?|cards?|panels?|modals?|sheets?"
          r"|themes?|palettes?|tokens?|fonts?|icons?|keyboard|phones?|mobile|ios|iphone|ipad|android|desktop"
          r"|responsive|scroll\w*|visual|screens?|ui|ux|split view|outline|rail|bell|picker|menus?|viewport"
          r"|landscape|animations?|overflow\w*|align\w*|spacing|colou?rs?|dark mode|light mode",
    "session": r"sessions?|tabs?|drafts?|composer|questions?|approvals?|permissions?|grouping|phase plans?"
               r"|models?|providers?|codex|claude|antigravity|chats?|repl(?:y|ies)|stream\w*|history"
               r"|transcripts?|inbox|prompts?|steer|queue next|mentions?|search|threads?",
    "deploy": r"deploy\w*|releases?|release line|versions?|bump|ship\w*|sw|service worker|caches?|precache"
              r"|render-200|speed|bundle|rollback|reset\.html",
    "test": r"tests?|checks?|gates?|verify\w*|verification|cdp|headless|suites?|smoke|playwright"
            r"|screenshots?|previews?|regressions?",
    "sync": r"sync\w*|relay|store|edge|durable objects?|offline|outbox|snapshots?|merge\w*|lww|fleet"
            r"|device_states|cloud",
    "push": r"push\w*|notifications?|notify|vapid|alerts?|reminders?|push_delay|prayer",
    "service": r"hosts?|service|bridge|keepalive|4318|theo-hub|direct-runner|daemon|pcs?|engine"
               r"|install_local|vs ?code|extension",
    "device": r"camera|audio|microphone|mic|voice|whisper|dictation|timers?|countdown|wake ?lock|printer"
              r"|face ?id|biometric|haptic\w*|vibrat\w*",
    "auth": r"auth\w*|pin|keypad|totp|sign-?in|log-?in|accounts?|pair\w*|passkey|lock screen|otp",
}.items()}

THEO_TEXT_RE = re.compile(
    r"(?i)\btheo (?:pwa|remote|app|phone app)\b|bhfirms[\\/]theo(?![\w-])|\btheo\.[\w-]+\.workers\.dev"
    r"|verify_theo_pwa|pwa_checks|\bjs/(?:chat|views|sidebar|models|transport|app|outline|dom-patch)\.js\b")
# Other apps named in a THEO task: keep their PWA.md fleet row (keyed by repo folder) and router rows.
APPS = {
    "pos": (r"\bpos\b|\btill\b", ("POS.md", "Kiosk.md")),
    "attendance": (r"\battendance\b", ("Attendance.md",)),
    "fitness": (r"\bfitness\b|apple health", ()),
    "command": (r"\bplanner\b", ()),
    "cloudflare-memory": (r"memory vault|cloudflare-memory", ()),
    "auth": (r"\bauthenticator\b|bhfirms[\\/]auth\b", ("Authenticator.md",)),
    "isabi-site": (r"\bshowcase\b|isabi-site", ("ISABIShowcase.md",)),
    "isabi": (r"\bisabi\b|command center|isabi-app", ("ISABICommand.md", "ISABIPipeline.md")),
}
ROUTER_KEEP = frozenset({"PWA.md", "PWAReference.md", "memory/MEMORY.md", "HISTORY.md"})

MARKER_RE = re.compile(r"(?i)\bhard rule \d+|\ball current (?:&|and) future\b|\bevery current and future\b")
LEAD_RULE_RE = re.compile(r"(?i)^\s*(?:[-*]|\d+\.)\s+\*\*(?:direction\b|[^*]*\brules?\b)")
TIGHT_KEEP_RE = re.compile(r"(?i)before hand-off|peer may be editing|parity tags|provider name is read"
                           r"|test fixtures|load-sensitive")
HEAD_RE = re.compile(r"^(#{1,6})\s+(.*?)\s*$")
ITEM_RE = re.compile(r"^(?:[-*] |\d+\. |\|)")


@dataclass(frozen=True)
class Rule:
    key: str                      # regex matched (re.match) against the section key
    facets: object = ALWAYS       # ALWAYS or a frozenset of facets that select the section
    hint: str = ""                # stub text "read before ..."; empty = drop silently (metadata)
    rows: str = ""                # "router" | "fleet": row filter inside a kept section
    tight: bool = False           # item-level filter at level "tight"
    required: bool = False        # missing -> whole file (fail open)


def _f(*names: str) -> frozenset:
    return frozenset(names)


SOURCES: dict[str, list[Rule]] = {
    "THEO.md": [
        Rule("title$", required=True),
        Rule("how-memory-loads", required=True),
        Rule("topic-files", rows="router", hint="the task leaves THEO PWA"),
        Rule("core-identifiers"),
        Rule("hard-rules", required=True),
        Rule("maintenance-protocol", required=True),
    ],
    "memory/MEMORY.md": [
        Rule("title$", required=True), Rule("1$", required=True), Rule("2$", required=True),
        Rule("3$", NEVER, hint="consulting, domain or personal notes (not THEO PWA)"),
    ],
    "PWA.md": [
        Rule("pre$"), Rule("title$", required=True),
        Rule("1$", rows="fleet", required=True),
        Rule("2$", _f("deploy"), hint="Service Worker, cache, shell or deploy changes"),
        Rule("3$", _f("ui", "auth"), hint="CSS, layout, iOS standalone, keyboard or touch work"),
        Rule("4$", _f("device"), hint="camera, audio, timers, wake lock or printer work"),
        Rule("5$", _f("sync", "push"), hint="offline sync, relay merge or Web Push work"),
        Rule("6$", _f("test", "ui"), hint="writing headless/CDP checks or visual previews"),
    ],
    "memory/theo-remote.md": [
        Rule("frontmatter$", NEVER),
        Rule("title$", required=True),
        Rule("1$", _f("ui", "session", "sync", "push", "service"),
             hint="as-built PWA features, loopback bridge, keepalive or push internals"),
        Rule("2$", _f("sync", "service", "auth"), hint="store ops, keys, equal hosts, pairing or Edge relay"),
        Rule("4$", tight=True, required=True),
        Rule("4b$", _f("deploy"), hint="release history or the latest version numbers"),
    ],
}
ROUTER_FILES = ("THEO.md", "memory/MEMORY.md")


# ---------- parsing ----------

@dataclass
class Item:
    lines: list[str]

    @property
    def text(self) -> str:
        return "".join(self.lines)

    @property
    def lead(self) -> str:
        m = re.search(r"\*\*(.+?)\*\*", self.lines[0])
        s = m.group(1) if m else self.lines[0][:160]
        for _ in range(2):
            s = re.sub(r"\([^()]*\)", " ", s)
        return re.sub(r"\s+", " ", s).strip(" :.-*")


@dataclass
class Section:
    key: str
    title: str
    head: list[str] = field(default_factory=list)
    pre: list[str] = field(default_factory=list)
    items: list[Item] = field(default_factory=list)

    @property
    def text(self) -> str:
        return "".join(self.head + self.pre) + "".join(i.text for i in self.items)


def section_key(level: int, title: str) -> str:
    m = re.match(r"(\d+(?:\.\d+)*[a-z]?)(?:\.|\s)", title)
    if m:
        return m.group(1)
    if level == 1:
        return "title"
    return re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")[:40]


def parse(text: str) -> list[Section]:
    lines = text.splitlines(keepends=True)
    out: list[Section] = []
    start = 0
    if lines and lines[0].strip() == "---":
        end = next((j for j in range(1, len(lines)) if lines[j].strip() == "---"), None)
        if end is not None:
            out.append(Section("frontmatter", "frontmatter", head=lines[: end + 1]))
            start = end + 1
    cur = Section("pre", "preamble")
    fence = False
    for ln in lines[start:]:
        if ln.lstrip().startswith("```"):
            fence = not fence
        m = None if fence else HEAD_RE.match(ln)
        if m:
            out.append(cur)
            cur = Section(section_key(len(m.group(1)), m.group(2)), m.group(2), head=[ln])
        elif not fence and ITEM_RE.match(ln):
            cur.items.append(Item([ln]))
        else:
            (cur.items[-1].lines if cur.items else cur.pre).append(ln)
    out.append(cur)
    return [s for s in out if s.head or s.pre or s.items]


def facets_of(text: str) -> frozenset:
    low = text.lower()
    return frozenset(k for k, rx in FACETS.items() if rx.search(low))


def is_pinned(item: Item) -> bool:
    return bool(LEAD_RULE_RE.match(item.lines[0]) or MARKER_RE.search(item.text))


# ---------- io ----------

def memory_root(root: str | Path | None = None) -> Path:
    c = Path(root or os.environ.get("THEO_MEMORY_ROOT") or Path.home() / "bhfirms" / "memory")
    if (c / "THEO.md").is_file():
        return c
    raise FileNotFoundError("THEO memory folder not found (set THEO_MEMORY_ROOT)")


def read_source(root: Path, rel: str) -> str:
    """Read one allowlisted routing file. Anything else (private notes included) is refused."""
    if rel not in SOURCES or rel.lower().startswith("private/"):
        raise PermissionError(f"not an allowlisted source: {rel}")
    path = (root / rel).resolve()
    if root.resolve() / rel != path:
        raise PermissionError(f"outside the memory folder: {rel}")
    return path.read_bytes().decode("utf-8")


# ---------- selection ----------

@dataclass
class FileSel:
    rel: str
    sha: str
    total: int
    body: str
    omitted: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)


@dataclass
class Selection:
    text: str
    scope: str
    level: str
    facets: list[str]
    fallback: str
    baseline: int
    files: list[FileSel]
    notes: list[str]

    @property
    def bytes(self) -> int:
        return len(self.text.encode("utf-8"))

    @property
    def saved_pct(self) -> float:
        return round(100.0 * (1 - self.bytes / self.baseline), 1) if self.baseline else 0.0

    def as_dict(self) -> dict:
        return {"scope": self.scope, "level": self.level, "facets": self.facets, "fallback": self.fallback,
                "bytes": self.bytes, "baseline": self.baseline, "saved_pct": self.saved_pct, "notes": self.notes,
                "files": [{"rel": f.rel, "sha": f.sha, "total": f.total, "kept": len(f.body.encode("utf-8")),
                           "omitted": f.omitted, "warnings": f.warnings} for f in self.files]}


def _b(s: str) -> int:
    return len(s.encode("utf-8"))


def _short(title: str, n: int = 60) -> str:
    t = re.sub(r"[`*]", "", title).strip()
    return t if len(t) <= n else t[: n - 1].rstrip() + "~"


def _rule_for(rules: list[Rule], key: str) -> Rule | None:
    return next((r for r in rules if re.match(r.key, key)), None)


def _row_header_ids(items: list[Item]) -> set[int]:
    ids: set[int] = set()
    for i, it in enumerate(items):
        if re.match(r"^\|\s*:?-{3}", it.lines[0]):
            ids |= {i, i - 1}
    return ids


def _filter_rows(rel: str, sec: Section, rule: Rule, apps: set[str]) -> tuple[list[Item], list[Item]]:
    keep_files = set(ROUTER_KEEP).union(*(APPS[a][1] for a in apps)) if apps else set(ROUTER_KEEP)
    keep_repos = set(THEO_REPOS) | apps
    heads = _row_header_ids(sec.items)
    kept, dropped = [], []
    for i, it in enumerate(sec.items):
        line = it.lines[0]
        if not line.startswith("|") or i in heads:
            kept.append(it)
            continue
        if rule.rows == "router":
            cell = line.split("|")[1]
            m = re.search(r"\]\(([^)]+)\)", cell) or re.search(r"`([^`]+)`", cell)
            ok = bool(m) and m.group(1) in keep_files
        else:
            m = re.search(r"bhfirms\\([A-Za-z0-9_-]+)", line)
            ok = bool(m) and m.group(1) in keep_repos
        (kept if ok else dropped).append(it)
    return kept, dropped


def _row_name(rule: Rule, it: Item) -> str:
    line = it.lines[0]
    if rule.rows == "router":
        m = re.search(r"\]\(([^)]+)\)", line.split("|")[1]) or re.search(r"`([^`]+)`", line)
    else:
        m = re.search(r"bhfirms\\([A-Za-z0-9_-]+)", line)
    return m.group(1) if m else "?"


def select_file(rel: str, text: str, facets: frozenset, level: str, apps: set[str]) -> FileSel:
    sha = hashlib.sha256(text.encode("utf-8")).hexdigest()[:12]
    fs = FileSel(rel, sha, _b(text), text)
    rules = SOURCES[rel]
    secs = parse(text)
    keys = [s.key for s in secs]
    missing = [r.key for r in rules if r.required and not any(re.match(r.key, k) for k in keys)]
    if missing:
        fs.warnings.append(f"required section(s) not found {missing}: file kept whole")
        return fs
    out: list[str] = []
    for s in secs:
        rule = _rule_for(rules, s.key)
        stext = s.text
        ref = f"get {rel}#{s.key}"
        if rule is None:
            out.append(stext)
            if s.key not in ("pre",):
                fs.warnings.append(f"unconfigured section kept: {s.key}")
            continue
        if rule.facets == ALWAYS or (rule.facets & facets):
            body = s.head + s.pre
            items, notes = s.items, []
            if rule.rows:
                items, dropped = _filter_rows(rel, s, rule, apps)
                if dropped:
                    names = ", ".join(_row_name(rule, d) for d in dropped)
                    why = f" | read before: {rule.hint}" if rule.hint else ""
                    notes.append(f"[omitted {len(dropped)} rows ({names}) | {sum(_b(d.text) for d in dropped):,} B"
                                 f"{why} | {ref}]\n")
            if rule.tight and level == "tight":
                kept, dropped = [], []
                for it in items:
                    lf = facets_of(it.lead)
                    ok = is_pinned(it) or TIGHT_KEEP_RE.search(it.lead) or not lf or (lf & facets)
                    (kept if ok else dropped).append(it)
                items = kept
                if dropped:
                    leads = "; ".join(_short(d.lead, 48) for d in dropped)
                    notes.append(f"[tight: omitted {len(dropped)} standing rules ({sum(_b(d.text) for d in dropped):,}"
                                 f" B): {leads} | {ref}]\n")
            for n in notes:
                fs.omitted.append(n.strip())
            rendered = "".join(body) + "".join(i.text for i in items) + "".join(notes)
            if stext.endswith("\n\n") and not rendered.endswith("\n\n"):
                rendered += "\n"
            out.append(rendered)
            continue
        pinned = [i for i in s.items if is_pinned(i)]
        if not rule.hint and not pinned:
            continue  # metadata (frontmatter): dropped silently
        why = f" | read before: {rule.hint or 'details'} | {ref}]\n"
        if pinned:
            rest = _b(stext) - sum(_b(i.text) for i in pinned) - _b("".join(s.head))
            stub = f"[omitted rest of {rel} §{s.key} ({len(s.items) - len(pinned)} items, {rest:,} B; rule items kept){why}"
            out.append("".join(s.head) + "".join(i.text for i in pinned) + stub + "\n")
        else:
            stub = f"[omitted {rel} §{s.key} {_short(s.title)} | {_b(stext):,} B{why}"
            out.append(stub + "\n")
        fs.omitted.append(stub.strip())
    fs.body = "".join(out)
    return fs


def _repo_name(repo: str | None) -> str:
    return re.split(r"[\\/]", (repo or "").strip().rstrip("\\/"))[-1].lower()


def select(task: str, repo: str | None = None, level: str = "safe", root: str | Path | None = None) -> Selection:
    if level not in ("safe", "tight"):
        raise ValueError("level must be safe or tight")
    base = memory_root(root)
    low = task.lower()
    in_scope = _repo_name(repo) in THEO_REPOS or bool(THEO_TEXT_RE.search(task))
    facets = facets_of(task) if in_scope else frozenset()
    apps = {a for a, (rx, _) in APPS.items() if re.search(rx, low)} if in_scope else set()
    rels = list(SOURCES) if in_scope else list(ROUTER_FILES)
    texts = {r: read_source(base, r) for r in rels}
    baseline = sum(_b(t) for t in texts.values())
    notes: list[str] = []
    if not in_scope:
        fallback = "router"
        notes.append("no THEO PWA scope: files whole; follow the normal THEO.md routing")
    elif not facets:
        fallback = "theo-broad"
        notes.append("THEO PWA task with no known facet: all four files whole")
    else:
        fallback = "no"
    files = []
    for r in rels:
        if fallback != "no":
            files.append(FileSel(r, hashlib.sha256(texts[r].encode("utf-8")).hexdigest()[:12], _b(texts[r]), texts[r]))
        else:
            files.append(select_file(r, texts[r], facets, level, apps))
    for a in sorted(apps):
        extra = ", ".join(APPS[a][1]) or "its memory/MEMORY.md entry"
        notes.append(f"task names {a}: read {extra} per the router (not in this bundle)")
    fl = sorted(facets)
    head = (f"<!-- {BUNDLE_MARK} | scope={'theo-pwa' if in_scope else 'unknown'} | level={level} | "
            f"facets={','.join(fl) or '-'} | fallback={fallback} -->\n"
            "<!-- Kept whole: THEO.md hard rules, memory rules and router entry; theo-remote.md standing rules"
            f"{' (tight: filtered)' if level == 'tight' else ''}; PWA.md release rules and universal PWA rules. "
            "Each [omitted ...] line says when to read the part; fetch it with: python context.py --get FILE#KEY -->\n")
    for n in notes:
        head += f"<!-- note: {n} -->\n"
    parts = [head]
    for f in files:
        f_kept = _b(f.body)
        parts.append(f"\n===== {f.rel} | sha256 {f.sha} | {f_kept:,} of {f.total:,} B =====\n")
        for w in f.warnings:
            parts.append(f"<!-- warning: {w} -->\n")
        parts.append(f.body if f.body.endswith("\n") else f.body + "\n")
    return Selection("".join(parts), "theo-pwa" if in_scope else "unknown", level, fl, fallback, baseline, files, notes)


def get_section(ref: str, root: str | Path | None = None) -> str:
    rel, _, key = ref.partition("#")
    secs = parse(read_source(memory_root(root), rel))
    for s in secs:
        if s.key == key:
            return s.text
    raise KeyError(f"{rel}: no section {key!r}; keys: {', '.join(s.key for s in secs)}")


BENCHMARK = [
    ("Fix the sidebar badge overlapping the session card on phone", "theo"),
    ("Push notification arrives twice after a reply finishes", "theo"),
    ("Composer draft is lost when switching sessions", "theo"),
    ("Add a CDP check for the release line pill and deploy", "theo"),
    ("Relay store merge drops another PC's entries", "theo"),
    ("Codex session should resume after a usage limit", "theo"),
    ("commence phase 3", "theo"),
    ("Update the payroll overtime rule", None),
]


def report(root: str | Path | None = None) -> str:
    rows = ["| task | facets | safe B (saved) | tight B (saved) | fallback |", "|---|---|---|---|---|"]
    base = None
    for task, repo in BENCHMARK:
        s, t = select(task, repo, "safe", root), select(task, repo, "tight", root)
        base = base or (s.baseline if s.scope == "theo-pwa" else None)
        rows.append(f"| {task} | {','.join(s.facets) or '-'} | {s.bytes:,} ({s.saved_pct}%) | "
                    f"{t.bytes:,} ({t.saved_pct}%) | {s.fallback} |")
    return f"THEO PWA baseline (4 files whole): {base:,} B\n" + "\n".join(rows)


def topics(selection: Selection, known=()) -> str:
    """After reading THEO.md, reuse only complete selections still in this conversation."""
    if selection.scope != "theo-pwa" or selection.level != "safe":
        raise ValueError("topics requires --repo theo and the safe level")
    chunks = [*selection.notes]
    for f in selection.files:
        if f.rel == "THEO.md":
            continue
        digest = hashlib.sha256(f.body.encode("utf-8")).hexdigest()[:16]
        chunks.extend(f.warnings)
        chunks.append(f"===== {f.rel} {digest} =====")
        chunks.append("[unchanged selection already read]" if digest in known else f.body)
    return "\n".join(chunks) + "\n"


def page(text: str, number: int, limit: int = 16000) -> str:
    """Page at line boundaries and label the snapshot so changes are visible across calls."""
    pages = [""]
    for line in text.splitlines(keepends=True):
        if pages[-1] and len(pages[-1]) + len(line) > limit:
            pages.append("")
        pages[-1] += line
    if not 1 <= number <= len(pages):
        raise ValueError(f"expected page 1 to {len(pages)}")
    digest = hashlib.sha256(text.encode()).hexdigest()[:16]
    return f"Snapshot {digest} page {number}/{len(pages)}\n" + pages[number - 1]


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="THEO selective memory loader (THEO PWA scope)")
    ap.add_argument("task", nargs="?", default="")
    ap.add_argument("--repo", help="session workspace folder or repo name (theo = THEO PWA)")
    ap.add_argument("--level", default="safe", choices=("safe", "tight"))
    ap.add_argument("--root", help="memory folder (default: THEO_MEMORY_ROOT or ~/bhfirms/memory)")
    ap.add_argument("--json", action="store_true", help="print the selection report as JSON, not the bundle")
    ap.add_argument("--get", metavar="FILE#KEY", help="print one section verbatim")
    ap.add_argument("--report", action="store_true", help="byte savings on the benchmark tasks")
    ap.add_argument("--topics", action="store_true", help="THEO PWA topics after reading THEO.md")
    ap.add_argument("--known", action="append", default=[], help="reuse a --topics digest already read in this context")
    ap.add_argument("--page", type=int, help="read one numbered page of the same selection")
    a = ap.parse_args(argv)
    if a.known and not a.topics:
        ap.error("--known requires --topics")
    if a.page is not None and (a.json or a.report):
        ap.error("--page is for memory text only")
    if a.topics and (a.level != "safe" or a.json or a.get or a.report or _repo_name(a.repo) != "theo"):
        ap.error("--topics requires --repo theo and safe text output")
    out = sys.stdout
    if hasattr(out, "reconfigure"):
        out.reconfigure(encoding="utf-8")
    if a.get:
        text = get_section(a.get, a.root)
    elif a.report:
        text = report(a.root) + "\n"
    else:
        s = select(a.task, a.repo, a.level, a.root)
        text = topics(s, a.known) if a.topics else s.text
        if a.json:
            text = json.dumps(s.as_dict(), indent=2) + "\n"
    try:
        out.write(page(text, a.page) if a.page is not None else text)
    except ValueError as exc:
        ap.error(str(exc))
    return 0


if __name__ == "__main__":
    sys.exit(main())
