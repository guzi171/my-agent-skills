#!/usr/bin/env python3
"""Cross-agent session handoff — read Codex and ZCode local session history.

Usage:
  python handoff.py list [--source codex|zcode] [--project SUBSTR] [--limit N]
  python handoff.py read <session.jsonl> [--tail N] [--max-chars K] [--all]

Only the Python standard library is used. Session files are opened read-only.
"""
import argparse
import glob
import json
import os
import re
import sys
import time
from collections import Counter

HOME = os.path.expanduser("~")
CODEX_INDEX = os.path.join(HOME, ".codex", "session_index.jsonl")
CODEX_GLOB = os.path.join(HOME, ".codex", "sessions", "*", "*", "*", "rollout-*.jsonl")
ZCODE_GLOB = os.path.join(HOME, ".zcode", "cli", "rollout", "model-io-sess_*.jsonl")

# Injected boilerplate in Codex user messages that is not the user's own words.
NOISE_PREFIXES = (
    "# AGENTS.md instructions",
    "<environment_context",
    "<user_instructions",
    "<turn_context",
)


def trunc(s, n):
    s = re.sub(r"\s+", " ", (s or "")).strip()
    return s if len(s) <= n else s[:n] + " …"


def head_objs(path, n=1):
    """Parse only the first n JSONL lines (session files can be large)."""
    out = []
    with open(path, encoding="utf-8", errors="replace") as f:
        for i, line in enumerate(f):
            if i >= n:
                break
            if line.strip():
                try:
                    out.append(json.loads(line))
                except Exception:
                    pass
    return out


def stream_objs(path):
    with open(path, encoding="utf-8", errors="replace") as f:
        for line in f:
            if line.strip():
                try:
                    yield json.loads(line)
                except Exception:
                    pass


def source_of(path):
    b = os.path.basename(path)
    if "rollout-" in b:
        return "codex"
    if "model-io" in b:
        return "zcode"
    return None


def codex_titles():
    titles = {}
    if os.path.exists(CODEX_INDEX):
        for o in stream_objs(CODEX_INDEX):
            if isinstance(o, dict) and o.get("id"):
                titles[o["id"]] = o.get("thread_name", "") or ""
    return titles


def codex_meta(path):
    for o in head_objs(path, 1):
        if isinstance(o, dict) and o.get("type") == "session_meta":
            p = o.get("payload") or {}
            return (p.get("id") or p.get("session_id") or "",
                    p.get("cwd") or "",
                    o.get("timestamp") or "")
    return "", "", ""


def unescape_json(s):
    try:
        return json.loads(f'"{s}"')
    except Exception:
        return s


def zcode_guess_project(path):
    # ZCode embeds "Primary working directory: <path>" in the system prompt
    # (the capture is raw JSON-escaped text, so unescape it).
    with open(path, encoding="utf-8", errors="replace") as f:
        head = f.read(400_000)
    m = re.search(r"Primary working directory: (.+?)(?:\\n|\n|\"|$)", head)
    return unescape_json(m.group(1)).strip() if m else ""


def zcode_messages(o):
    # The conversation lives in request.messages, NOT inside request.body.
    return (o.get("request") or {}).get("messages") or []


def zcode_title(path):
    for o in head_objs(path, 1):
        if not isinstance(o, dict):
            continue
        for msg in zcode_messages(o):
            if msg.get("role") != "user":
                continue
            content = msg.get("content")
            blocks = content if isinstance(content, list) else [{"type": "text", "text": content}]
            for blk in blocks:
                if isinstance(blk, dict) and blk.get("type") == "text":
                    t = (blk.get("text") or "").strip()
                    if t and not t.startswith(("<system-reminder", "<command-", "Caveat:")):
                        return t
    return ""


def cmd_list(args):
    rows = []
    if args.source in ("codex", None):
        titles = codex_titles()
        for path in glob.glob(CODEX_GLOB):
            sid, cwd, _ts = codex_meta(path)
            rows.append({"source": "codex", "mtime": os.path.getmtime(path), "path": path,
                         "id": sid, "project": cwd, "title": titles.get(sid, "")})
    if args.source in ("zcode", None):
        for path in glob.glob(ZCODE_GLOB):
            m = re.search(r"(sess_[0-9a-f-]+)", path)
            rows.append({"source": "zcode", "mtime": os.path.getmtime(path), "path": path,
                         "id": m.group(1) if m else "", "project": zcode_guess_project(path),
                         "title": zcode_title(path)})
    rows.sort(key=lambda r: r["mtime"], reverse=True)
    if args.project:
        needle = args.project.lower()
        rows = [r for r in rows
                if needle in (r["project"] or "").lower() or needle in (r["title"] or "").lower()]
    if not rows:
        print("no sessions found" + (f" for project filter '{args.project}'" if args.project else ""))
        return
    for r in rows[:args.limit]:
        when = time.strftime("%Y-%m-%d %H:%M", time.localtime(r["mtime"]))
        print(f'[{r["source"]}] {when}  {r["id"][:13]}  {trunc(r["project"], 55)}')
        print(f'    title: {trunc(r["title"], 80) or "(untitled)"}')
        print(f'    file:  {r["path"]}')


def render_codex(path, args):
    items = []
    sid, cwd, ts = codex_meta(path)
    items.append(("meta", f"session {sid}  cwd {cwd}  started {ts}"))
    for o in stream_objs(path):
        if not (isinstance(o, dict) and o.get("type") == "response_item"):
            continue
        p = o.get("payload") or {}
        pt = (p.get("type") or "").lower()
        if pt == "message":
            role = p.get("role", "?")
            text = "\n".join((c.get("text") or "") for c in (p.get("content") or [])
                             if isinstance(c, dict)).strip()
            if not text:
                continue
            if role == "user" and text.startswith(NOISE_PREFIXES):
                if args.all:
                    items.append(("context", text))
                continue
            items.append((role, text))
        elif pt in ("commandexecution", "command_execution"):
            items.append(("tool", f"$ {trunc(p.get('command', ''), args.max_chars)}"))
        elif pt in ("functioncall", "custom_tool_call"):
            arg = p.get("arguments") or p.get("input") or ""
            items.append(("tool", f"[{p.get('name', 'tool')}] {trunc(str(arg), args.max_chars)}"))
        elif pt in ("functioncalloutput", "custom_tool_call_output"):
            res = p.get("output")
            if isinstance(res, dict):
                res = json.dumps(res, ensure_ascii=False)
            items.append(("tool", f"[result] {trunc(str(res), args.max_chars)}"))
        # reasoning items: skipped, they are the other agent's scratch thinking
    return items


def render_zcode(path, args):
    last = None
    with open(path, encoding="utf-8", errors="replace") as f:
        for line in f:
            if line.strip():
                last = line
    if not last:
        return []
    try:
        o = json.loads(last)
    except Exception:
        return []
    items = []
    model = (o.get("model") or {}).get("modelId")
    items.append(("meta", f"session {o.get('sessionId')}  model {model}  last record {o.get('completedAt')}"))
    msgs = zcode_messages(o)
    off, cnt = o.get("request", {}).get("messageOffset"), o.get("request", {}).get("messageCount")
    if isinstance(off, int) and off > 0:
        items.append(("meta", f"(history windowed: this request starts at message offset {off} of {cnt})"))
    saw_system = False
    for msg in msgs:
        role = msg.get("role")
        content = msg.get("content")
        if role == "system":
            text = content if isinstance(content, str) else "\n".join(
                (b.get("text") or "") for b in content if isinstance(b, dict) and b.get("type") == "text").strip()
            if not saw_system:
                items.append(("meta", "[initial system prompt omitted]"))
                saw_system = True
            elif text:
                items.append(("context", trunc(text, args.max_chars)))
            continue
        blocks = content if isinstance(content, list) else [{"type": "text", "text": str(content or "")}]
        for blk in blocks:
            if not isinstance(blk, dict):
                continue
            bt = blk.get("type")
            if bt == "text":
                t = (blk.get("text") or "").strip()
                if not t:
                    continue
                if role == "user" and t.startswith("<system-reminder"):
                    if args.all:
                        items.append(("context", trunc(t, args.max_chars)))
                    continue
                if role == "tool":
                    items.append(("tool", trunc(t, args.max_chars)))
                else:
                    items.append((role, t))
            elif bt in ("tool_use", "toolCall", "tool_call"):
                inp = blk.get("input", blk.get("arguments", {}))
                name = blk.get("name", "tool")
                items.append(("tool", f"[{name}] {trunc(json.dumps(inp, ensure_ascii=False), args.max_chars)}"))
            elif bt == "tool_result":
                res = blk.get("content")
                if isinstance(res, list):
                    res = " ".join(x.get("text", "") for x in res if isinstance(x, dict))
                items.append(("tool", f"[result] {trunc(str(res), args.max_chars)}"))
    resp = o.get("response") or {}
    final = (resp.get("text") or "").strip()
    if final:
        items.append(("assistant", "(final reply of the session)\n" + final))
    return items


def cmd_read(args):
    if not os.path.exists(args.file):
        sys.exit(f"file not found: {args.file}")
    src = source_of(args.file)
    if src == "codex":
        items = render_codex(args.file, args)
    elif src == "zcode":
        items = render_zcode(args.file, args)
    else:
        sys.exit("unrecognized session file (want a codex rollout-*.jsonl or zcode model-io-sess_*.jsonl)")
    if args.tail:
        items = items[-args.tail:]
    for kind, text in items:
        if "\n" in text or len(text) > 120:
            print(f"--- {kind} ---\n{text}\n")
        else:
            print(f"[{kind}] {text}")


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(prog="handoff.py", description="Read Codex/ZCode session history for handoff.")
    sub = ap.add_subparsers(dest="cmd", required=True)
    lp = sub.add_parser("list", help="list recent sessions of both agents")
    lp.add_argument("--source", choices=["codex", "zcode"])
    lp.add_argument("--project", help="substring filter on project dir or title")
    lp.add_argument("--limit", type=int, default=10)
    rp = sub.add_parser("read", help="print a readable transcript of one session")
    rp.add_argument("file")
    rp.add_argument("--tail", type=int, help="only show the last N items")
    rp.add_argument("--max-chars", type=int, default=400)
    rp.add_argument("--all", action="store_true", help="include injected context messages too")
    args = ap.parse_args()
    if args.cmd == "list":
        cmd_list(args)
    else:
        cmd_read(args)


if __name__ == "__main__":
    main()
