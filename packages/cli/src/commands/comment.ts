import { spawnSync } from "child_process";
import { randomUUID } from "crypto";
import * as fs from "fs";
import * as path from "path";
import {
  addComment,
  ANCHOR_CONTEXT,
  Comment,
  DecisionOption,
  DEFAULT_KIND,
  getComment,
  hashText,
  isCommentKind,
  nextSeq,
  resolveRepo,
  storeFile,
  updateComment,
} from "@inline/shared";
import { asList, ParsedArgs } from "../args";
import { runDecisionDialog } from "../dialog";

/** Default time the agent will block waiting on a decision (seconds). */
const DEFAULT_TIMEOUT_S = 600;

/** Parse a `<file>:<line>` shorthand positional, if present. */
function parseTarget(positionals: string[]): { file?: string; line?: number } {
  const first = positionals[0];
  if (!first) return {};
  const m = first.match(/^(.*):(\d+)$/);
  if (m) return { file: m[1], line: Number(m[2]) };
  return { file: first };
}

export function runComment(args: ParsedArgs): void {
  const target = parseTarget(args.positionals);

  const fileArg = (args.flags.file as string) || target.file;
  const lineArg = args.flags.line !== undefined ? Number(args.flags.line) : target.line;
  const author = (args.flags.author as string) || "agent";

  // Body: the last positional after the target, or --body.
  const bodyPositional = target.file ? args.positionals.slice(1) : args.positionals;
  const body = (args.flags.body as string) || bodyPositional.join(" ");

  if (!fileArg || !lineArg || !body) {
    fail(
      'Usage: inline comment <file>:<line> "message" [--kind note|risk|done|decision]\n' +
        "  (need a file, a line number, and a message)\n"
    );
  }

  const kindArg = typeof args.flags.kind === "string" ? args.flags.kind : DEFAULT_KIND;
  if (!isCommentKind(kindArg)) {
    fail(`Unknown --kind "${kindArg}" (expected: decision, risk, note, done)\n`);
  }
  const kind = kindArg;

  const abs = path.resolve(process.cwd(), fileArg as string);
  if (!fs.existsSync(abs)) fail(`File not found: ${abs}\n`);

  const repo = resolveRepo(path.dirname(abs));
  const relFile = path.relative(repo.repoPath, abs).split(path.sep).join("/");

  // Capture the anchored line plus a window of surrounding context, so the
  // renderer can relocate the comment even if the anchor line itself changes.
  const lines = fs.readFileSync(abs, "utf8").split("\n");
  const idx = (lineArg as number) - 1;
  const anchorText = lines[idx] ?? "";
  const contextBefore = lines.slice(Math.max(0, idx - ANCHOR_CONTEXT), idx);
  const contextAfter = lines.slice(idx + 1, idx + 1 + ANCHOR_CONTEXT);

  const seq =
    args.flags.seq !== undefined ? Number(args.flags.seq) : nextSeq(repo.repoPath, repo.branch);

  const comment: Comment = {
    id: randomUUID(),
    file: relFile,
    line: lineArg as number,
    anchorText,
    anchorHash: hashText(anchorText),
    contextBefore,
    contextAfter,
    body: body as string,
    author,
    createdAt: new Date().toISOString(),
    branch: repo.branch,
    kind,
    seq,
  };

  if (kind === "decision") {
    const options = parseOptions(asList(args.flags.option), args.flags.recommend);
    if (options.length < 2) {
      fail(
        "A decision needs at least two --option choices, e.g.\n" +
          '  --option "optimistic::fewer locks;-must retry" --option "pessimistic::simplest"\n'
      );
    }
    comment.decision = { options, status: "pending" };
    addComment(repo.repoPath, repo.branch, comment);
    handleDecision(comment, repo.repoPath, repo.branch, abs, decisionTimeoutMs(args));
    return;
  }

  addComment(repo.repoPath, repo.branch, comment);
  process.stderr.write(
    `✓ ${kind} on ${relFile}:${lineArg} #${seq} (${repo.branch})\n` +
      `  ${storeFile(repo.repoPath, repo.branch)}\n`
  );
}

/* ----------------------------- decisions ------------------------------ */

/**
 * Block until the decision is resolved, then print the chosen label to stdout
 * (the value the agent reads). Resolution can come from the native popup or,
 * via the "Open in VS Code" escape hatch, from the editor.
 */
function handleDecision(
  comment: Comment,
  repoPath: string,
  branch: string,
  abs: string,
  timeoutMs: number
): void {
  const snippet = buildSnippet(comment);
  const outcome = runDecisionDialog({
    title: `inline · decision${comment.seq ? ` · #${comment.seq}` : ""}`,
    question: comment.body,
    location: `${comment.file}:${comment.line}`,
    snippet,
    options: comment.decision!.options,
  });

  if (outcome.kind === "chosen") {
    resolve(repoPath, branch, comment.id, outcome.label, "popup");
    return;
  }

  // Defer to the editor: focus the line in VS Code, then wait for a resolution
  // written there. `unavailable` (no swiftDialog / headless) lands here too.
  if (outcome.kind === "vscode" || outcome.kind === "unavailable") {
    revealInEditor(abs, comment.line);
    if (outcome.kind === "unavailable") {
      process.stderr.write("swiftDialog unavailable — resolve this decision in VS Code.\n");
    }
    const choice = pollUntilResolved(repoPath, branch, comment.id, timeoutMs);
    if (choice) {
      process.stdout.write(`${choice}\n`);
      return;
    }
    process.stderr.write("inline: decision timed out, still pending.\n");
    process.exit(3);
  }

  // Cancelled / closed: leave it pending for later, signal the agent.
  process.stderr.write("inline: decision dismissed without a choice (still pending).\n");
  process.exit(3);
}

function resolve(
  repoPath: string,
  branch: string,
  id: string,
  choice: string,
  by: "popup" | "vscode"
): void {
  updateComment(repoPath, branch, id, (c) => {
    if (c.decision) {
      c.decision.status = "resolved";
      c.decision.choice = choice;
      c.decision.resolvedAt = new Date().toISOString();
      c.decision.resolvedBy = by;
    }
  });
  process.stdout.write(`${choice}\n`);
}

/** Block (synchronously) polling the store until the decision resolves. */
function pollUntilResolved(
  repoPath: string,
  branch: string,
  id: string,
  timeoutMs: number
): string | undefined {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const c = getComment(repoPath, branch, id);
    if (!c) return undefined; // dismissed out from under us
    if (c.decision?.status === "resolved" && c.decision.choice) return c.decision.choice;
    sleepSync(500);
  }
  return undefined;
}

/** A blocking sleep, so the poll loop doesn't busy-spin. */
function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function revealInEditor(abs: string, line: number): void {
  try {
    spawnSync("code", ["-g", `${abs}:${line}`], { stdio: "ignore" });
  } catch {
    // `code` not on PATH — the watcher will still surface it in VS Code.
  }
}

function decisionTimeoutMs(args: ParsedArgs): number {
  const t = args.flags.timeout !== undefined ? Number(args.flags.timeout) : DEFAULT_TIMEOUT_S;
  return (Number.isFinite(t) && t > 0 ? t : DEFAULT_TIMEOUT_S) * 1000;
}

/** Parse `--option "label::c1;c2"` repeated flags into DecisionOptions. */
function parseOptions(raw: string[], recommend: unknown): DecisionOption[] {
  const rec = typeof recommend === "string" ? recommend.trim() : undefined;
  return raw.map((entry) => {
    const sep = entry.indexOf("::");
    const label = (sep === -1 ? entry : entry.slice(0, sep)).trim();
    const rest = sep === -1 ? "" : entry.slice(sep + 2);
    const considerations = rest
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean);
    return { label, considerations, recommended: rec !== undefined && rec === label };
  });
}

/** A gutter-numbered code snippet with the anchor line marked. */
function buildSnippet(c: Comment): string {
  const before = c.contextBefore ?? [];
  const after = c.contextAfter ?? [];
  const startLine = c.line - before.length;
  const rows: { n: number; text: string; hit: boolean }[] = [
    ...before.map((text, i) => ({ n: startLine + i, text, hit: false })),
    { n: c.line, text: c.anchorText, hit: true },
    ...after.map((text, i) => ({ n: c.line + 1 + i, text, hit: false })),
  ];
  const width = String(rows[rows.length - 1].n).length;
  return rows
    .map((r) => `${r.hit ? "›" : " "} ${String(r.n).padStart(width)}  ${r.text}`)
    .join("\n");
}

function fail(msg: string): never {
  process.stderr.write(msg);
  process.exit(1);
}
