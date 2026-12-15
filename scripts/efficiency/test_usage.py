import json
from pathlib import Path
import sqlite3
import tempfile
import unittest

import sys
sys.path.insert(0, str(Path(__file__).resolve().parent))
import usage

START, END = "2026-12-12T22:00Z", "2026-12-13T00:00Z"
WORK = r"C:\Work\My Project"


def write(file, *records):
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_text("".join(json.dumps(r) + "\n" for r in records), encoding="utf8")


class UsageTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name)

    def read(self, provider):
        result = usage.report(self.home, WORK, usage.utc(START), usage.utc(END), {"excluded"})
        for private in ("hidden", "excluded", "My Project", "private"):
            self.assertNotIn(private, json.dumps(result))
        return result[provider]

    def test_codex(self):
        root = self.home / ".theo/codex-homes/h/sessions/day"
        def count(time, inp, cache, out):
            total = dict(input_tokens=inp, cached_input_tokens=cache, output_tokens=out)
            return dict(type="event_msg", timestamp=time,
                        payload=dict(type="token_count", info=dict(total_token_usage=total)))
        for sid, cwd, source in [("private", WORK.lower(), "cli"), ("wrong", WORK+"2", "cli"),
                                 ("excluded", WORK, "cli"), ("child", WORK, {"subagent": {}})]:
            write(root / (sid+".jsonl"),
                  dict(type="session_meta", payload=dict(id=sid, cwd=cwd, source=source)),
                  dict(type="turn_context", payload=dict(model="test")),
                  count("2026-12-12T21:59Z", 100, 90, 10),
                  count(START, 202, 90, 15), count(START, 202, 90, 15),
                  count("2026-12-13T01:00+02:00", 332, 192, 18),
                  count(END, 400, 210, 20))
        result = self.read("codex")
        self.assertEqual(result["gaps"], {})
        stats = result["totals"]
        self.assertEqual((stats["events"], stats["fresh"], stats["cache"], stats["output"]),
                         (2, 130, 102, 8))
        self.assertEqual(stats["growth"], 1)
        self.assertEqual(result["models"]["test"]["spikes"][0]["signal"], "likely_reset")
        self.assertEqual(result["models"]["test"]["median_gap_s_after_warm_input"]["possible_reset"], 60)

    def test_missing_usage_preserves_previous_sample(self):
        events = [(START, "s", "model", u) for u in ((10, 90, 1), None, (100, 0, 1))]
        result = usage.summarize(events, usage.utc(START), usage.utc(END), 3, usage.Counter())
        self.assertEqual(result["totals"]["likely_reset"], 1)
        self.assertEqual(result["gaps"]["missing_usage"], 1)

    def test_claude(self):
        root = self.home / ".claude/projects/C--Work-My-Project"
        data = dict(input_tokens=3, cache_creation_input_tokens=9,
                    cache_read_input_tokens=21, output_tokens=4)
        msg = dict(type="assistant", timestamp=START, sessionId="private",
                   message=dict(id="private", model="test", usage=data, content="hidden"))
        write(root / "a.jsonl", msg, dict(msg, message=dict(id="missing", model="test")),
              dict(msg, message=dict(msg["message"], usage=dict(data, output_tokens=6))),
              dict(msg, isSidechain=True, message=dict(msg["message"], id="side")))
        write(root / "a/subagents/b.jsonl", dict(msg, message=dict(msg["message"], id="nested")))
        result = self.read("claude")
        stats = result["totals"]
        self.assertEqual((stats["events"], stats["fresh"], stats["cache"], stats["output"]),
                         (1, 12, 21, 6))
        self.assertEqual(result["gaps"], {"missing_usage": 1})

    def test_gemini(self):
        for name in ("antigravity", "antigravity-cli"):
            root = self.home / ".gemini" / name
            root.mkdir(parents=True)
            db = sqlite3.connect(root / "conversation_summaries.db")
            db.execute("CREATE TABLE conversation_summaries "
                       "(conversation_id,workspace_uris,nesting_depth,last_modified_time)")
            for sid in ("private", "child", "wrong", "absent"):
                uri = "file:///c%3A/Work/My%20Project" + ("2" if sid == "wrong" else "/")
                db.execute("INSERT INTO conversation_summaries VALUES (?,?,?,?)",
                           (sid, json.dumps([uri]), int(sid == "child"), START))
                if sid != "absent":
                    log = root / "brain" / sid / ".system_generated/logs"
                    step = dict(created_at=START, step_index=0, model="test", content="hidden",
                                input_tokens=10, cache_read_tokens=40, output_tokens=8)
                    write(log / "transcript.jsonl", step, dict(step, step_index=1))
                    write(log / "transcript_full.jsonl", step, dict(step, step_index=2, model=None))
            db.commit()
            db.close()
        result = self.read("gemini")
        stats = result["totals"]
        self.assertEqual((stats["events"], stats["fresh"], stats["cache"], stats["output"]),
                         (3, 30, 120, 24))
        self.assertEqual(result["gaps"], {"missing_transcripts": 1, "missing_model": 1})
        # Same-second steps must retain step order even when only the shorter mirror has #1.
        for name in ("antigravity", "antigravity-cli"):
            log = self.home / ".gemini" / name / "brain/private/.system_generated/logs"
            cold = dict(step, input_tokens=100, cache_read_tokens=0)
            write(log / "transcript_full.jsonl", cold, dict(cold, step_index=2))
            write(log / "transcript.jsonl", dict(step, step_index=1, cache_read_tokens=90))
        self.assertEqual(self.read("gemini")["totals"]["likely_reset"], 1)


if __name__ == "__main__":
    unittest.main()
