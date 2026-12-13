<p align="center">
  <img src="logo.png" alt="inline" width="60%" />
</p>

# inline

Coding agents narrate into the terminal, where the commentary is ephemeral and
disconnected from the code it describes. **inline** moves that commentary to
where it belongs: anchored to the exact line it's about, rendered inside VS Code.

- **`inline` CLI** — an agent leaves a note on a file/line:
  `inline comment src/foo.ts:42 "adding retry here, upstream flakes"`
- **VS Code extension** — watches the comment store and renders each note as a
  real inline `CommentThread` on the line it points at.

Every note carries a **kind** (🔴 decision · 🟠 risk · 🔵 note · 🟢 done) so you
can tell at a glance what needs your attention, and a **sequence number** so a
run reads as a story. A **decision** is special: it *blocks* the agent and pops
a native chooser until you pick — see [Kinds & decisions](#kinds--decisions).

## Setup

Prerequisites: Node 18+ and VS Code with the `code` CLI on your `PATH`
(in VS Code: `Cmd+Shift+P` → "Shell Command: Install 'code' command in PATH").
Blocking **decisions** also need [swiftDialog](https://github.com/swiftDialog/swiftDialog)
on your `PATH` as `dialog` (macOS only; everything else works without it —
decisions just fall back to the in-editor resolver).

```bash
# 1. Install deps and build all three packages
npm install
npm run build

# 2. Install the VS Code extension (builds, packages, and installs the .vsix)
npm run install-local --workspace inline-vscode
#    then reload VS Code: Cmd+Shift+P → "Developer: Reload Window"

# 3. Make the `inline` CLI available globally
cd packages/cli && npm link && cd ../..
```

Verify:

```bash
inline help                  # CLI is on your PATH
code --list-extensions | grep inline   # extension is installed
```

### Try it

```bash
# Leave a comment on a line of any file in a git repo
inline comment src/app.js:42 "retry wraps the flaky upstream"

# See what's on this branch (each row starts with a short id)
inline list

# Dismiss it once addressed — by id prefix, by location, or all at once
inline dismiss 63ac0e4f
inline dismiss src/app.js:42
inline dismiss --all
```

In VS Code, open that file — the note renders inline on line 42. Edits, branch
switches, and dismissals all update the rendered comments live. You can also
dismiss a comment straight from the editor with the ✓ button on the thread,
which removes it from the store (so the agent sees it's been handled).

Try it against the playground at `examples/demo/app.js`:

```bash
inline comment examples/demo/app.js:4 "retry wraps the flaky upstream"
inline comment examples/demo/app.js:18 "throws the last error after retries"
```

## Kinds & decisions

Tag a comment with `--kind` so the reader knows how much it matters:

```bash
inline comment src/db.js:88 "N+1 query on the hot path" --kind risk
inline comment src/db.js:90 "standard pagination, nothing to see" --kind done
```

| kind | meaning |
| --- | --- |
| 🔴 `decision` | needs your call — **blocks the agent** until resolved |
| 🟠 `risk` | a potential issue worth a look |
| 🔵 `note` | FYI / explanation / narration (default) |
| 🟢 `done` | routine, the agent is confident, no action needed |

Each comment also gets a `--seq` number (auto-incremented when omitted), so
`inline list` and the editor present the run in narrative order — a story, not
scattered dots.

To read the run in order, open the **inline** sidebar from the VS Code activity
bar. It lists every comment by `--seq` across files; click one to jump to its
line, or step through with **inline: Next comment** and **inline: Previous
comment** (also the arrows at the top of the sidebar).

### Decisions block until you choose

When an agent hits a fork it shouldn't guess on, it asks:

```bash
choice=$(inline comment src/save.js:4 "Locking strategy?" --kind decision \
  --option "optimistic::fewer locks, higher throughput;-must retry on conflict" \
  --option "pessimistic::simplest correctness;-holds row locks" \
  --recommend optimistic)
# ...the agent blocks here until you pick, then $choice is "optimistic" / "pessimistic"
```

The call **does not return** until you answer. On macOS a native
[swiftDialog](https://github.com/swiftDialog/swiftDialog) popup appears with the
code snippet and each option's considerations; your pick is printed to stdout
for the agent to read. Each `--option` is `label::consideration;…`, where a
leading `+`/`-` on a consideration marks a pro/con. Two options render as
buttons, three or more as a dropdown.

Prefer to decide with full context? The popup's **Open in VS Code →** button
(or any headless/non-mac environment) leaves the decision *pending* in the
store and waits; open the file, hit **Resolve decision** on the thread, and the
blocked agent unblocks. `--timeout <seconds>` (default 600) caps the wait.

### Updating after code changes

```bash
npm run build                                  # rebuild all packages
npm run install-local --workspace inline-vscode  # reinstall the extension
# the linked `inline` CLI picks up rebuilds automatically (it's symlinked)
```

Bump the extension's `version` in `packages/extension/package.json` when you
want VS Code to show it as an update.

## Layout

```
packages/
  shared/      # comment schema + storage-path resolver (used by both sides)
  cli/         # the `inline` command
  extension/   # the VS Code extension
```

## Storage

Comments live outside the repo, in a per-project, per-branch store:

```
~/.inline/
  index.json                 # repoHash -> { repoPath, lastSeen }
  projects/<repoHash>/<branchSlug>/comments.json
```

Switching git branches swaps the active comment set automatically.
