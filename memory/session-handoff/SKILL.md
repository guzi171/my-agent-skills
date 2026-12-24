---
name: session-handoff
description: >-
  Take over or resume work from the other coding agent's local session history —
  Codex ↔ ZCode cross-agent handoff. Use whenever the user asks to 接手 / 继续 /
  恢复 / 读取 the other tool's (Codex 或 ZCode) 会话、聊天记录、历史、上下文,
  wants to continue a task started in the other agent, mentions cross-agent
  handoff or session takeover, or asks what the other agent did on this machine —
  even if they don't use the word "handoff".
---

# Session handoff between Codex and ZCode

Both agents keep their conversation history as local JSONL files, and this skill
is installed for both of them (same copy). Whenever the user points you at work
done in the *other* tool, you can read that history, reconstruct what happened,
and continue the task.

Two storage locations (read-only — never modify or delete the other tool's files):

- **Codex sessions**: `~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl`, indexed by
  `~/.codex/session_index.jsonl` (id → thread_name).
- **ZCode sessions**: `~/.zcode/cli/rollout/model-io-sess_*.jsonl`.

## Procedure

### 1. Check for a deliberate handoff note first

If `<workspace>/.agent-handoff.md` exists, read it before anything else — it is
the other agent's intentional summary and beats anything you'd reconstruct.
(How to write one: see the end of this file.)

### 2. Find a working Python, then list sessions

On this Windows machine `python` / `python3` in the shell resolve to the
Microsoft Store stub, which only prints "Python was not found…". Use the real
interpreter instead:

```bash
PY=/c/msys64/ucrt64/bin/python.exe   # verified working; falls back below if gone
"$PY" -c "print(1)" || PY=python3    # any interpreter that prints 1 is fine
```

List recent sessions of both agents (or filter to one project by folder-name
substring — Codex sessions record `cwd`; for ZCode it is guessed from the
system prompt in the file):

```bash
"$PY" ~/.agents/skills/session-handoff/scripts/handoff.py list --project <fragment> --limit 10
```

Pick the session by title (the user's opening message), project path, and date.

### 3. Read the transcript

```bash
"$PY" .../handoff.py read <file-from-list> --tail 40
```

- `--tail N` keeps only the last N items (use a bigger N if the task's roots
  are earlier in the session; drop it to read everything).
- Tool calls and their results are truncated to `--max-chars` (default 400);
  user and assistant text is kept in full.
- Codex transcripts mark injected boilerplate (`# AGENTS.md instructions`,
  `<environment_context>`) as skipped noise; add `--all` to include it.

The output is a `[user] / [assistant] / [tool]` transcript. From it reconstruct:
the goal, decisions made, files touched (paths appear in tool calls), the state
when the session ended, and the obvious next step. Treat that reconstruction as
a hypothesis — verify key claims against the actual workspace before building
on them, since files may have changed after that session ended.

### 4. Take over

Tell the user which session you adopted (tool, date, title) and what you
understand the state to be, then continue the work. If anything is ambiguous,
ask — the transcript shows what was *said*, not necessarily what was *meant*.

## Fallbacks if no Python works

PowerShell (Codex's default shell on Windows) can parse both formats directly:

```powershell
# Codex conversation:
Get-Content <rollout.jsonl> | % { $o = $_ | ConvertFrom-Json
  if ($o.type -eq 'response_item' -and $o.payload.type -eq 'message') {
    "[$($o.payload.role)] " + (($o.payload.content | % { $_.text }) -join ' ') } }

# ZCode conversation (last line holds the most recent context):
$last = Get-Content <model-io.jsonl> -Tail 1 | ConvertFrom-Json
$last.request.messages | % { "[$($_.role)]" }
$last.response.text   # final reply
```

## Format reference (for improvising when the script fails)

- **Codex** line = `{"type": "session_meta" | "response_item" | "event_msg" | …}`.
  Conversation lives in `response_item` lines: `payload.type == "message"` has
  `payload.role` and `payload.content[] = {"type": "input_text"|"output_text",
  "text": …}`; `payload.type` may also be `CommandExecution` (field `command`),
  `custom_tool_call`/`function_call` (`name`, `input`/`arguments`) and their
  `*_output` counterparts. `session_meta.payload.cwd` ties the session to a
  project. Skip `reasoning` and `event_msg` (mirrors of the same content).
- **ZCode** line = one model request/response. The conversation lives in
  `request.messages[]` — a sibling of `request.body`, NOT inside it — as
  `{role: system|user|assistant|tool, content: [{type: "text"|"tool_use"|
  "tool_result", …}]}`; `response.text` is that turn's reply, `sessionId`/
  `completedAt` identify the record. The **last line** of the file holds the
  most recent context; if `request.messageOffset > 0` the session was long and
  early history is not in that line. The project directory appears as
  "Primary working directory: …" inside the system prompt text.

## Writing a handoff for the other tool

When the user plans to continue in the other agent (or asks you to prepare a
handoff), write `.agent-handoff.md` in the workspace root and keep it current:

```markdown
# Agent handoff — <project>
- Date / agent (Codex|ZCode) / branch
- Task: <what was asked>
- Done: <what changed, key files with paths>
- In progress / next step: <exactly where it stopped>
- Gotchas: <commands that fail, constraints, decisions taken>
```

Never include secrets or credentials in it. Mention to the user that the other
tool will pick this file up via this same skill.
