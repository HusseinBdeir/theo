"""Local top-level session usage, [start,end) in UTC. Only token metadata is reported."""
import argparse
from collections import Counter, defaultdict
from datetime import datetime, timezone
import json
from pathlib import Path
import re
import sqlite3
from statistics import median
from urllib.parse import unquote


def utc(value):
    dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if dt.tzinfo is None:
        raise ValueError("timezone required")
    return dt.astimezone(timezone.utc)


def pathkey(value):
    path = unquote(re.sub("^file://", "", value, flags=re.I)) if value.lower().startswith("file://") else value
    path = re.sub(r"^/?(?:\\\\\?\\)?([A-Za-z]:)", r"\1", path)
    return path.replace("\\", "/").rstrip("/").casefold()


def rows(file, gaps):
    try:
        with file.open("rb") as stream:
            for line in stream:
                try:
                    obj = json.loads(line)
                    if isinstance(obj, dict):
                        yield obj
                    else:
                        gaps["invalid_lines"] += 1
                except ValueError:
                    gaps["invalid_lines"] += 1
    except OSError:
        gaps["unreadable_files"] += 1


def tokens(data, *keys):
    if isinstance(data, dict):
        values = tuple(data.get(k) for k in keys)
        if all(type(n) is int and n >= 0 for n in values):
            return values


def codex(home, workspace, exclude, gaps):
    files = sorted((*home.glob(".theo/codex-homes/*/sessions/**/*.jsonl"),
                    *home.glob(".codex/sessions/**/*.jsonl")),
                   key=lambda p: (-p.stat().st_size, str(p)))
    if not files:
        gaps["no_files"] += 1
    seen = set()
    for file in files:
        sid = model = None
        prev = (0, 0, 0)
        for r in rows(file, gaps):
            t, p = r.get("type"), r.get("payload")
            if not isinstance(p, dict):
                continue
            if t == "session_meta":
                sid = p.get("id") or p.get("session_id") or file.stem
                source = p.get("source")
                if (pathkey(p.get("cwd") or "") != workspace or sid in seen
                        or sid in exclude or p.get("session_id") in exclude
                        or isinstance(source, dict) and "subagent" in source
                        or source == "subagent" or p.get("parent_thread_id")):
                    break
                seen.add(sid)
                model = p.get("model")
            elif t == "turn_context":
                model = p.get("model", model)
            elif sid and t == "event_msg" and p.get("type") == "token_count":
                info = p.get("info") or {}
                if not info:
                    continue
                total = tokens(info.get("total_token_usage"), "input_tokens",
                               "cached_input_tokens", "output_tokens")
                if total == prev:
                    continue
                usage = None
                if total:
                    if any(x < y for x, y in zip(total, prev)):
                        gaps["counter_restarts"] += 1
                        prev = (0, 0, 0)
                    inp, cache, out = (x - y for x, y in zip(total, prev))
                    prev = total
                    if inp >= cache:
                        usage = inp - cache, cache, out
                yield r.get("timestamp"), sid, model, usage


def claude(home, workspace, exclude, gaps):
    folder = re.sub("[^a-zA-Z0-9]", "-", workspace)
    files = [f for root in (home / ".claude/projects").glob("*")
             if root.name.casefold() == folder for f in root.glob("*.jsonl")]
    if not files:
        gaps["no_files"] += 1
    messages = {}
    for file in sorted(files):
        for r in rows(file, gaps):
            if r.get("type") != "assistant" or r.get("isSidechain") or r.get("sessionId") in exclude:
                continue
            if r.get("cwd") and pathkey(r["cwd"]) != workspace:
                continue
            m = r.get("message") or {}
            if m.get("model") == "<synthetic>":
                continue
            key = m.get("id")
            if not key:
                gaps["unkeyed_messages"] += 1
                continue
            data = m.get("usage") or {}
            usage = tokens(data, "input_tokens", "cache_creation_input_tokens",
                           "cache_read_input_tokens", "output_tokens")
            if usage:
                inp, write, cache, out = usage
                usage = inp + write, cache, out
            # Streaming blocks share a message. Keep its earliest time and final counts.
            old = messages.get(key)
            if not old or usage and (not old[3] or usage[2] >= old[3][2]):
                messages[key] = (old[0] if old else r.get("timestamp"), r.get("sessionId") or file.stem,
                                 m.get("model"), usage)
    yield from messages.values()


def gemini(home, workspace, exclude, gaps, start, end):
    roots = [home / ".gemini" / name for name in ("antigravity", "antigravity-cli")]
    matched = set()
    active = set()
    for root in roots:
        db = root / "conversation_summaries.db"
        if not db.is_file():
            gaps["missing_databases"] += 1
            continue
        try:
            conn = sqlite3.connect(db.as_uri() + "?mode=ro", uri=True)
            try:
                for sid, raw, modified in conn.execute(
                    "SELECT conversation_id, workspace_uris, last_modified_time "
                    "FROM conversation_summaries WHERE nesting_depth=0"
                ):
                    if sid in exclude or not re.fullmatch(r"[\w-]+", sid or ""):
                        continue
                    try:
                        uris = json.loads(raw or "[]")
                        if not isinstance(uris, list) or not any(pathkey(u) == workspace for u in uris):
                            continue
                        matched.add(sid)
                        if start <= utc(modified) < end:
                            active.add(sid)
                    except (ValueError, TypeError, AttributeError):
                        gaps["invalid_metadata"] += 1
            finally:
                conn.close()
        except sqlite3.Error:
            gaps["database_errors"] += 1
    for sid in sorted(matched):
        steps = {}
        found = False
        for name in ("transcript_full.jsonl", "transcript.jsonl"):
            for root in roots:
                file = root / "brain" / sid / ".system_generated/logs" / name
                if not file.is_file():
                    continue
                found = True
                for r in rows(file, gaps):
                    if not ("input_tokens" in r or r.get("model") or r.get("type") == "PLANNER_RESPONSE"):
                        continue
                    key = r.get("step_index")
                    if type(key) is not int or key < 0:
                        gaps["unkeyed_steps"] += 1
                        continue
                    stamp, _, model, usage = steps.get(key, (None, sid, None, None))
                    steps[key] = (stamp or r.get("created_at"), sid, model or r.get("model"),
                                  usage or tokens(r, "input_tokens", "cache_read_tokens", "output_tokens"))
        if sid in active and not found:
            gaps["missing_transcripts"] += 1
        elif sid in active and not steps:
            gaps["empty_transcripts"] += 1
        # Partial mirrors can supply earlier steps after later ones at the same timestamp.
        for index in sorted(steps):
            yield steps[index]


def summarize(events, start, end, limit, gaps):
    streams = defaultdict(list)
    unique = set()
    for stamp, stream, model, usage in events:
        try:
            when = utc(stamp)
        except (ValueError, AttributeError):
            gaps["invalid_times"] += 1
            continue
        if when < end:
            if (not isinstance(model, str) or not re.fullmatch(r"[\w.-]{1,80}", model)
                    or re.search(r"(?i)[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}", model)):
                model = "unknown"
            streams[model, stream].append((when, usage))
    models = {}
    total = Counter()
    for (model, stream), records in streams.items():
        prev = None
        previous_time = None
        counted = False
        for when, usage in sorted(records, key=lambda x: x[0]):
            if when >= start:
                group = models.setdefault(model, dict(counts=Counter(), spikes=[]))
                stats = group["counts"]
                if not usage:
                    gaps["missing_usage"] += 1
                    stats["missing_usage"] += 1
                else:
                    fresh, cache, out = usage
                    unique.add(stream)
                    if model == "unknown":
                        gaps["missing_model"] += 1
                    stats.update(dict(events=1, streams=int(not counted), fresh=fresh, cache=cache, output=out))
                    counted = True
                    reason = "first_observed"
                    spike = dict(utc=when.isoformat(), fresh=fresh, cache=cache)
                    if prev:
                        prior = prev[0] + prev[1]
                        growth = fresh + cache - prior
                        gap = (when - previous_time).total_seconds()
                        spike.update(previous_input=prior, previous_cache=prev[1], input_change=growth, gap_s=gap)
                        # Require a warm prior request, collapse in hits and comparable context.
                        if (prior and prev[1] >= prior * .5 and cache <= prev[1] * .5
                                and fresh + cache >= prior * .8 and growth < fresh * .8):
                            reason = "likely_reset"
                        elif growth > 0 and growth >= fresh * .8:
                            reason = "growth"
                        else:
                            reason = "mixed"
                        if prior and prev[1] >= prior * .5:
                            group.setdefault("intervals", defaultdict(list))[
                                "possible_reset" if reason == "likely_reset" else "other"
                            ].append(gap)
                    stats[reason] += 1
                    stats[reason + "_fresh"] += fresh
                    spike["signal"] = reason
                    group["spikes"].append(spike)
            if usage:
                prev = usage
                previous_time = when
    for group in models.values():
        total.update(group["counts"])
        group["median_gap_s_after_warm_input"] = {
            name: median(values) for name, values in group.pop("intervals", {}).items()
        }
        group["spikes"] = sorted(group["spikes"], key=lambda s: (-s["fresh"], s["utc"]))[:limit]
    total["streams"] = len(unique)
    return dict(totals=total, models=models, gaps=gaps)


def report(home, workspace, start, end, exclude=(), limit=3):
    result = {}
    for scan in (codex, claude, gemini):
        gaps = Counter()
        args = (start, end) if scan is gemini else ()
        events = scan(home, pathkey(str(workspace)), exclude, gaps, *args)
        result[scan.__name__] = summarize(events, start, end, limit, gaps)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workspace", default=Path.cwd(), type=Path)
    parser.add_argument("--json", action="store_true", help="include per-model details and spike timestamps")
    parser.add_argument("--start", required=True, type=utc)
    parser.add_argument("--end", required=True, type=utc)
    parser.add_argument("--exclude", action="append", default=[])
    parser.add_argument("--top", type=int, default=3)
    args = parser.parse_args()
    if args.end <= args.start or args.top < 0:
        parser.error("require end > start and top >= 0")
    result = report(Path.home(), args.workspace.expanduser().resolve(),
                    args.start, args.end, args.exclude, args.top)
    if args.json:
        print(json.dumps(result, indent=2, sort_keys=True))
    else:
        print("Provider  Sessions        Fresh       Cached      Output    Hit %   Possible resets")
        for name, group in result.items():
            t = group["totals"]
            hits = 100 * t["cache"] / max(1, t["fresh"] + t["cache"])
            print(f"{name:9} {t['streams']:8} {t['fresh']:12,} {t['cache']:12,} "
                  f"{t['output']:11,} {hits:7.2f} {t['likely_reset']:17}")
            if group["gaps"]:
                print("  Coverage notes", dict(group["gaps"]))
