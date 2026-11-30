---
name: ghidrassist
description: Drive Ghidra headlessly via the ghidrassist MCP server. Use when reverse-engineering or analyzing binaries in Ghidra, when the ghidrassist MCP is unreachable and needs relaunching, when Ghidra edits vanish after a session, or when importing/processing programs in a headless Ghidra project.
---

# Ghidra headless via ghidrassist MCP

Operate Ghidra without a GUI: launch a headless session that also serves the ghidrassist
MCP server (`http://127.0.0.1:8080/mcp`, ~94 tools), edit the program over MCP, and
persist through a completion file. Everything here was learned the hard way — the
save-pitfall in particular.

## Golden rules

1. **Only the `ghidrassist` MCP server** — do not enable alternative Ghidra MCP servers
   (the other `ghidra` server needs a separate bridge). ghidrassist runs *inside* Ghidra
   (GUI or headless) and serves MCP on `http://127.0.0.1:8080/mcp`.
2. **Headless has NO save command.** `save_project`, `close_project`, `close_program`
   throw *"requires the Ghidra GUI project manager/application"*. The **only** way to
   persist edits from a headless session is the **completion file** — see
   [Save lifecycle](#save-lifecycle-critical).
3. **A headless session hosts exactly ONE program.** Launch a separate
   `analyzeHeadless -process <program>` run per program. The MCP `open_program` tool is
   GUI-only.
4. **Never trust a save you didn't watch.** After touching the completion file, grep the
   log for `Save succeeded for processed file` and confirm the JVM exited *after* your
   last edit. Reopen and spot-check (function names, a plate comment) if in doubt.
5. Project-specific details (program names, import offsets, hardware context) live in a
   notes file next to each project's `.gpr` — read it before launching.

## Launch recipe

```bash
# Kill any previous Ghidra JVM (it holds the project lock).
# NOTE: pkill -f analyzeHeadless matches your own shell too — kill by PID:
ps aux | grep -E "java.*Ghidra" | grep -v grep | awk '{print $2}' | while read p; do kill "$p"; done

rm -f /tmp/ghidra_done    # a stale completion file kills the session instantly

nohup /opt/ghidra/support/analyzeHeadless \
  <project_location> <project_name> \
  -process <program_name_in_project> -noanalysis \
  -preScript GAMCPStartServerScript.java \
  wait=true "completion_file=/tmp/ghidra_done" \
  > /tmp/gh_session.log 2>&1 &

# Server is usually up in ~10 s (curl 400 = listening, that's normal for MCP)
for i in $(seq 1 30); do sleep 5; curl -s -o /dev/null -m 3 http://127.0.0.1:8080/mcp && break; done
grep -E "Program activated" /tmp/gh_session.log | tail -1
```

Environment facts (verify per machine): Ghidra at `/opt/ghidra` (launcher
`/opt/ghidra/support/analyzeHeadless`); GhidrAssistMCP extension at
`/opt/ghidra/Ghidra/Extensions/GhidrAssistMCP` (`GhidrAssistMCP-3.1.0.jar`, ~94 MCP
tools); start script `ghidra_scripts/GAMCPStartServerScript.java`. If the extension or
script is missing, it installs as a Ghidra feature/extension and the server starts with
the GUI or headless via this pre-script.

## Argument parsing (from the class bytecode — trust this, not docs)

- `wait=true|false` — parsed with `Boolean.parseBoolean`. **`wait=/some/path` parses as
  FALSE** (any non-"true" string) → script returns instantly → save-pitfall below.
- `completion_file=/some/path` — separate arg. When the file appears, the script logs
  *"Headless MCP completion file observed; saving and closing the session"*, stops the
  server, returns, and **HeadlessAnalyzer saves the program and exits**.
- Always pass BOTH: `wait=true "completion_file=/tmp/ghidra_done"`.
- `-process <name>` takes the **bare project filename** (`prog.bin`, no leading `/`, no
  folder — anything else gives `IllegalArgumentException: invalid filename specified`).
- `-noanalysis` when importing already-analyzed programs (e.g. `.gzf`); omit only if you
  actually want auto-analysis.
- Shutdown: `touch /tmp/ghidra_done` → wait for `Save succeeded for processed file` in
  the log → JVM exits (~10–20 s). Remove the completion file before each launch.
- The MCP adapter must be reconnected after every server restart:
  `await tools.mcp({ connect: "ghidrassist" })`.

## Save lifecycle (CRITICAL)

What happens with **wrong** args (`wait=<path>` or missing `wait=true`):

1. The pre-script returns immediately → HeadlessAnalyzer finishes processing →
   **saves the program as it was at launch** → tries to exit.
2. The MCP server's Jetty threads are **non-daemon** → the JVM survives. Main thread
   becomes `DestroyJavaVM` (check with `jstack <pid>`).
3. The server still answers MCP calls and the still-open in-memory `Program` object
   accepts edits — **but the project file is already closed. Every edit you make is
   silently lost when the JVM dies.**

Symptoms: renames "succeed", but after restart `list_functions` shows only the old
names. Diagnose with `jstack` (main thread = `DestroyJavaVM` ⇒ doomed session).

Correct sequence:

1. Launch with `wait=true completion_file=...`.
2. Do all edits via MCP.
3. `touch /tmp/ghidra_done`.
4. Wait for log lines `completion file observed` **and** `Save succeeded for processed file`.
5. Confirm the JVM process count drops to 0.

If you discover a doomed session: replay the edits in a properly-launched session (keep
a scratch list of applied renames, or re-derive them). Renames are cheap; losing them
twice is embarrassing.

## Creating a project / importing files (headless)

```bash
# create + import: multiple files after ONE -import flag land flat at project root
/opt/ghidra/support/analyzeHeadless <project_location> <project_name> \
  -import <file1> <file2> ... -noanalysis
```

- **Do not `-import <directory>`**: it mirrors the directory layout into project folders
  and tries to import the project's own lock/`.gpr` files.
- Prefer explicit file lists so programs land at project root — then `-process <name>`
  works without folder qualifications.
- Importing existing analyzed programs (`.gzf`, Ghidra zip exports — Java-serialized, not
  zip files) with `-noanalysis` preserves their analysis. Program content cannot be
  identified from the .gzf bytes on disk; import and read memory instead.
- To host the MCP server for an already-imported project without re-processing anything,
  use `-process <program>` with the server pre-script (see recipe above).

## ghidrassist tool notes

- **`get_pseudocode` is ASYNC** — returns a `task_id`; poll `get_task_status` until it
  contains `Decompiled function`. **`get_pseudocode_batch` is SYNCHRONOUS** — prefer it
  (up to ~8 functions per call keeps responses manageable).
- **`rename_symbols_batch`** item format:
  ```json
  {"identifier": "FUN_08004c44", "target_type": "function", "new_name": "main"}
  ```
  `target_type` ∈ function|data|variable; `variable_name` required for variables.
  Data renames by address create labels even in RAM. ~50+ renames per call work fine.
  Already-renamed functions must be addressed by their *new name* (the old FUN_ name
  404s). Idempotent same-name renames succeed.
- **Responses have a text preamble** (`[Context] Operating on: ...`) before the JSON —
  parse with `JSON.parse(s.slice(s.indexOf('{')))`, never `JSON.parse(s)` directly.
- `list_functions` pagination: fetch successive offsets with `limit:100`; match rows
  with a regex like `- (\S+) @ ([0-9a-f]{8})`. Named vs FUN_ counts come from
  `get_program_function_statistics`.
- `list_strings` only shows *defined* strings; raw firmwares may have almost none. Use
  `search_strings` / `search_bytes` (`??` wildcards supported) instead.
- `get_disassembly` is function-scoped; for unmapped bytes use `disassemble_bytes` /
  `create_function` to fix boundaries. Per operator convention: **never hand-decode from
  hexdumps when Ghidra can disassemble**.
- `set_comment` types: `plate` (function header — survives save), `pre`/`eol`/`repeatable`.
- Project tools (`save_project`, `open_project`, `create_project`, `close_*`) are
  **GUI-only**. `list_project_files` may also fail in headless ("No Ghidra project is
  open") — use `list_open_programs` (shows the one active program) instead.
- After every server restart, call `tools.mcp({ connect: "ghidrassist" })` once.
- Codemode sandbox has **no timers** (`setTimeout` undefined) — busy-poll task status in
  a loop instead (each status call has ~100 ms natural latency). Globals do NOT persist
  between codemode calls; redefine helpers each time.

## Gotchas that cost time

- `pkill -f analyzeHeadless` kills **your own shell** (the pattern matches your command
  line). Kill by PID from `ps aux | grep -E "java.*Ghidra"` instead — the real JVM pid
  differs from the bash wrapper pids.
- Shell word-splitting breaks on filenames with spaces — always quote file paths.
- Ghidra JVM startup ≈ 30–40 s; MCP server up ≈ 10 s after that. Don't panic-kill.
- A bare GET on the MCP endpoint returning HTTP 400 means the server is UP.
- Log files are your friend: tool executions, `Program activated`, `Save succeeded for
  processed file` and errors all land in the nohup log — grep it before guessing.
- `analyzeHeadless` terminates unless invoked with a script — the `-preScript ... wait=true
  "completion_file=..."` pair is what keeps the session alive.

## Verification checklist (after any save)

1. Log contains `completion file observed` **and** `Save succeeded for processed file`.
2. JVM process count is 0.
3. Relaunch, reconnect, `list_functions`: named-function count matches what you applied;
   spot-check one `get_comment` plate and one RAM data label.
