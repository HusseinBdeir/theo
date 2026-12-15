#!/usr/bin/env python3
"""Tests for context.py (stdlib unittest). Run: python -I test_context.py"""

from __future__ import annotations

import hashlib
import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import context as C  # noqa: E402

THEO = """# THEO \u2014 Fixture Project Memory (Index)

Identity line.

## How memory loads

- Two tiers: read-whole and grep-only.

## Topic files \u2014 when to read which

| File | Tier | Read / Grep BEFORE |
|---|---|---|
| [ISABICommand.md](ISABICommand.md) | Read whole | ISABI work. |
| [PWA.md](PWA.md) | Read whole | Any PWA. |
| [POS.md](POS.md) | Read whole | Till. |
| [memory/MEMORY.md](memory/MEMORY.md) | Read whole | Router. |
| `HISTORY.md` | Grep only | Archive. |

## Core identifiers (constant)

- Build workspaces.

## Hard rules (non-negotiable)

1. **Rule one:** alpha.
2. **Rule two:** beta.

## Maintenance protocol

- Footer rule.
"""

MEMORY = """# Fixture Supplementary Router

Intro.

## 1. Principles

- [theo-principles.md](theo-principles.md): rules.

## 2. Interfaces

- [theo-remote.md](theo-remote.md): PWA.

## 3. Personal

- [private-note.md](private-note.md): personal.
"""

PWA = """<!-- fixture comment -->

# Shared PWA Playbook

Read before any PWA.

## 1. Fleet

| App | Repo | URL |
|---|---|---|
| **POS** | `C:\\Users\\x\\bhfirms\\pos` | u |
| **THEO** | `C:\\Users\\x\\bhfirms\\theo` | u |
| **Fitness** | `C:\\Users\\x\\bhfirms\\fitness` | u |

- **Version numbers:** use the tool.
- **Deploy only origin/main.**

## 2. Service Worker Gotchas

1. **Bump the cache.**
   - detail
2. **Reset page.**

## 3. iOS & CSS Gotchas

1. **Gate 100dvh.**
2. **Overscroll guard (all current & future standalone PWAs):** rule.
3. **Combobox (part of hard rule 11):** calm.

## 4. Camera Gotchas

1. **Camera tracks die.**

## 5. Sync & Push Gotchas

1. **Version rows with rev.**

## 6. Headless Testing Gotchas

1. **Isolated profile.**
2. **Red-team gate (hard rule 16) on PWAs:** upgrade axis.
"""

REMOTE = """---
name: theo-remote
description: fixture
---

# THEO Remote PWA (fixture)

> Family line.

## 1. PWA & Relay

- **Direction (user): PWA is primary.** keep.
- **Service worker recovery:** as built.
- **Reload rule:** reload after install.

## 2. Relay stores

- **Store ops:** as built.
- **Equal hosts (rule: principles):** no primary.

## 4. Standing rules and traps

- **Every push event must call showNotification.** push rule.
- **Toasts sit bottom-right:** ui rule.
- **Before hand-off:** run the suites.
- **Lists:** rank by frequency.
- **Relay snapshot merge:** sync rule.

## 4b. Version index

- v1 shipped.
"""

SENTINEL = "PRIVATE-SENTINEL-DO-NOT-LOAD"


def section(text: str, key: str) -> str:
    return next(s.text for s in C.parse(text) if s.key == key)


class Fixture(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.files = {"THEO.md": THEO, "memory/MEMORY.md": MEMORY, "PWA.md": PWA, "memory/theo-remote.md": REMOTE,
                      "memory/private-note.md": SENTINEL + "\n"}
        for rel, txt in self.files.items():
            p = self.root / rel
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_bytes(txt.encode("utf-8"))

    def tearDown(self):
        self.tmp.cleanup()

    def sel(self, task, repo="theo", level="safe"):
        return C.select(task, repo, level, self.root)

    def test_reuse_only_identical_topic_selections(self):
        s = self.sel("sidebar")
        digests = [hashlib.sha256(f.body.encode()).hexdigest()[:16] for f in s.files]
        self.assertNotIn("===== THEO.md", C.topics(s))
        self.assertEqual(C.topics(s, digests).count("[unchanged"), 3)
        with (self.root / "memory/theo-remote.md").open("a", encoding="utf8") as f:
            f.write("\n## New policy\nRetain this new rule.\n")
        update = C.topics(self.sel("sidebar"), digests)
        self.assertIn("Retain this new rule.", update)
        self.assertEqual(update.count("[unchanged"), 2)
        with self.assertRaises(ValueError):
            C.topics(self.sel("sidebar", level="tight"))
        with self.assertRaises(FileNotFoundError):
            C.memory_root(self.root / "absent")

    def test_roundtrip(self):
        for txt in (THEO, MEMORY, PWA, REMOTE):
            self.assertEqual("".join(s.text for s in C.parse(txt)), txt)

    def test_pages_reassemble(self):
        text = "one\n二\nthree\n"
        pages = [C.page(text, i, 6).split("\n", 1) for i in (1, 2)]
        self.assertEqual("".join(t for _, t in pages), text)
        self.assertEqual(pages[0][0].split()[1], pages[1][0].split()[1])
        with self.assertRaises(ValueError):
            C.page(text, 3, 6)

    def test_hard_rules_and_memory_rules_always_kept(self):
        for task in ("fix the sidebar toast on phone", "bump the version and deploy", "relay merge bug"):
            for level in ("safe", "tight"):
                t = self.sel(task, level=level).text
                for key in ("hard-rules-non-negotiable", "how-memory-loads", "maintenance-protocol",
                            "core-identifiers-constant"):
                    self.assertIn(section(THEO, key), t, (task, level, key))
                self.assertIn(THEO.splitlines()[0], t)  # index title: the pointer sees THEO.md as loaded
                self.assertIn(section(MEMORY, "1"), t)
                self.assertIn(section(MEMORY, "2"), t)
                self.assertIn("- **Version numbers:** use the tool.", t)

    def test_standing_rules_whole_in_safe(self):
        t = self.sel("fix the sidebar toast on phone").text
        self.assertIn(section(REMOTE, "4"), t)

    def test_tight_filters_standing_rules_by_facet(self):
        t = self.sel("fix the sidebar toast on phone", level="tight").text
        for kept in ("Toasts sit bottom-right", "Before hand-off", "**Lists:**"):
            self.assertIn(kept, t)
        self.assertNotIn("push rule.", t)
        self.assertNotIn("sync rule.", t)
        self.assertIn("[tight: omitted 2 standing rules", t)
        self.assertIn("get memory/theo-remote.md#4", t)

    def test_rule_items_survive_omitted_sections(self):
        t = self.sel("bump the version and deploy").text
        self.assertIn(section(PWA, "2"), t)                       # selected by facet
        self.assertNotIn("Gate 100dvh", t)                        # PWA 3 omitted ...
        self.assertIn("Overscroll guard (all current & future", t)  # ... but universal rule kept
        self.assertIn("Combobox (part of hard rule 11)", t)
        self.assertIn("Red-team gate (hard rule 16)", t)
        self.assertNotIn("Isolated profile", t)
        self.assertIn("Direction (user): PWA is primary.", t)    # theo-remote 1 omitted, rules kept
        self.assertIn("Reload rule:", t)
        self.assertNotIn("Service worker recovery", t)
        self.assertIn("Equal hosts (rule: principles)", t)
        self.assertNotIn("Store ops", t)
        self.assertIn("v1 shipped", t)                            # 4b selected by deploy

    def test_unknown_theo_task_falls_back_broad(self):
        s = self.sel("commence phase 3")
        self.assertEqual(s.fallback, "theo-broad")
        for rel in C.SOURCES:
            self.assertIn(self.files[rel], s.text)

    def test_out_of_scope_uses_router(self):
        s = self.sel("update the payroll overtime rule", repo=None)
        self.assertEqual((s.scope, s.fallback), ("unknown", "router"))
        self.assertIn(THEO, s.text)
        self.assertIn(MEMORY, s.text)
        self.assertNotIn("Shared PWA Playbook", s.text)
        self.assertEqual(self.sel("THEO, fix the ISABI dashboard", repo=None).fallback, "router")
        self.assertEqual(self.sel("theo-hub keepalive", repo="theo-hub").fallback, "router")

    def test_text_scope_without_repo(self):
        s = self.sel("THEO PWA sidebar toast", repo=None)
        self.assertEqual((s.scope, s.fallback), ("theo-pwa", "no"))
        self.assertEqual(self.sel("toast", repo=r"C:\x\.theo\wt\abc\theo").scope, "theo-pwa")

    def test_missing_required_section_fails_open(self):
        (self.root / "THEO.md").write_bytes(THEO.replace("## Hard rules", "## Hard limits").encode())
        s = self.sel("fix the sidebar toast on phone")
        f = next(f for f in s.files if f.rel == "THEO.md")
        self.assertEqual(f.body, THEO.replace("## Hard rules", "## Hard limits"))
        self.assertTrue(any("not found" in w for w in f.warnings))
        self.assertIn("<!-- warning:", s.text)

    def test_unconfigured_section_kept(self):
        (self.root / "PWA.md").write_bytes((PWA + "\n## 7. New gotchas\n\n1. **Brand new.**\n").encode())
        s = self.sel("relay merge bug")
        self.assertIn("Brand new.", s.text)
        self.assertTrue(any("unconfigured" in w for f in s.files for w in f.warnings))
        # a future split of the standing rules into "### 4.1 ..." keeps every subsection until configured
        split = REMOTE.replace("- **Lists:**", "### 4.1 Lists and order\n\n- **Lists:**")
        (self.root / "memory/theo-remote.md").write_bytes(split.encode())
        self.assertEqual([s.key for s in C.parse(split)][-3:], ["4", "4.1", "4b"])
        t = self.sel("bump the version and deploy", level="tight").text
        self.assertIn("**Lists:** rank by frequency.", t)
        self.assertIn("unconfigured section kept: 4.1", t)

    def test_stubs_and_lazy_get(self):
        t = self.sel("fix the sidebar toast on phone").text
        self.assertIn("[omitted PWA.md \u00a74 4. Camera Gotchas", t)
        self.assertIn("get PWA.md#4]", t)
        self.assertNotIn("Camera tracks die", t)
        self.assertEqual(C.get_section("PWA.md#4", self.root), section(PWA, "4"))
        with self.assertRaises(KeyError):
            C.get_section("PWA.md#9", self.root)

    def test_router_and_fleet_rows(self):
        t = self.sel("fix the sidebar toast on phone").text
        self.assertIn("| **THEO** |", t)
        self.assertNotIn("| **POS** |", t)
        self.assertIn("[omitted 2 rows (pos, fitness)", t)
        self.assertIn("| [PWA.md](PWA.md) |", t)
        self.assertIn("| `HISTORY.md` |", t)
        self.assertNotIn("| [POS.md](POS.md) |", t)
        self.assertIn("|---|---|---|", t)
        s = self.sel("print the pos receipt toast from THEO")
        self.assertIn("| **POS** |", s.text)
        self.assertIn("| [POS.md](POS.md) |", s.text)
        self.assertNotIn("| [ISABICommand.md](ISABICommand.md) |", s.text)
        self.assertTrue(any("task names pos" in n for n in s.notes))

    def test_frontmatter_and_private_never_loaded(self):
        for task, repo in (("fix the sidebar toast on phone", "theo"), ("commence phase 3", "theo"),
                           ("payroll", None)):
            t = self.sel(task, repo).text
            self.assertNotIn(SENTINEL, t)
        self.assertNotIn("name: theo-remote", self.sel("fix the sidebar toast").text)
        for bad in ("memory/private-note.md", "private/x.md", "../THEO.md", "HISTORY.md"):
            with self.assertRaises(PermissionError):
                C.read_source(self.root, bad)

    def test_deterministic(self):
        a = self.sel("toast on phone with relay merge", level="tight")
        b = self.sel("relay merge with toast on phone", level="tight")
        self.assertEqual(a.facets, b.facets)
        self.assertEqual(a.text, b.text)
        self.assertEqual(a.text, self.sel("toast on phone with relay merge", level="tight").text)

    def test_savings_reported(self):
        filler = "".join(f"{n}. **Camera filler {n}.** {'x' * 80}\n" for n in range(2, 60))
        self.files["PWA.md"] = PWA.replace("1. **Camera tracks die.**\n", "1. **Camera tracks die.**\n" + filler)
        (self.root / "PWA.md").write_bytes(self.files["PWA.md"].encode())
        s = self.sel("fix the sidebar toast on phone")
        self.assertLess(s.bytes, s.baseline)
        self.assertGreater(s.saved_pct, 0)
        d = s.as_dict()
        self.assertEqual(d["baseline"], sum(len(self.files[r].encode()) for r in C.SOURCES))


REAL = os.environ.get("THEO_MEMORY_ROOT") or str(Path.home() / "bhfirms" / "memory")


@unittest.skipUnless((Path(REAL) / "THEO.md").is_file(), "real memory folder not present")
class RealFiles(unittest.TestCase):
    def test_contract_on_real_files(self):
        root = Path(REAL)
        texts = {r: (root / r).read_bytes().decode("utf-8") for r in C.SOURCES}
        before = {r: hashlib.sha256(t.encode()).hexdigest() for r, t in texts.items()}
        hard = section(texts["THEO.md"], "hard-rules-non-negotiable")
        standing = section(texts["memory/theo-remote.md"], "4")
        bullets = [i.text for i in next(s for s in C.parse(texts["PWA.md"]) if s.key == "1").items
                   if not i.lines[0].startswith("|")]
        for txt in texts.values():
            self.assertEqual("".join(s.text for s in C.parse(txt)), txt)
        for task, repo in C.BENCHMARK:
            for level in ("safe", "tight"):
                s = C.select(task, repo, level, root)
                self.assertIn(hard, s.text, (task, level))
                self.assertFalse([w for f in s.files for w in f.warnings], (task, level))
                if s.scope != "theo-pwa":
                    continue
                for b in bullets:
                    self.assertIn(b, s.text)
                if level == "safe":
                    self.assertIn(standing, s.text)
                if s.fallback == "no":
                    self.assertLess(s.bytes, s.baseline)
        after = {r: hashlib.sha256((root / r).read_bytes()).hexdigest() for r in C.SOURCES}
        self.assertEqual(before, after)


if __name__ == "__main__":
    unittest.main(verbosity=1)
