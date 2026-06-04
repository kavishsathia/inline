import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import { Comment, CommentKind, DecisionOption, DEFAULT_KIND } from "@inline/shared";
import { resolveAnchor } from "./anchor";

/** Emoji marker per taxonomy bucket — the at-a-glance "how much do I care". */
const KIND_ICON: Record<CommentKind, string> = {
  decision: "🔴",
  risk: "🟠",
  note: "🔵",
  done: "🟢",
};

/** Read a file's lines, preferring an open (possibly unsaved) document. */
function currentLines(absPath: string): string[] | null {
  const open = vscode.workspace.textDocuments.find(
    (d) => d.uri.scheme === "file" && d.uri.fsPath === absPath
  );
  if (open) return open.getText().split("\n");
  try {
    return fs.readFileSync(absPath, "utf8").split("\n");
  } catch {
    return null;
  }
}

/** Render one option's considerations as a markdown sub-list. */
function considerationLines(o: DecisionOption): string {
  return (o.considerations ?? [])
    .map((raw) => {
      const s = raw.trim();
      if (s.startsWith("+")) return `  - ✓ ${s.slice(1).trim()}`;
      if (s.startsWith("-")) return `  - ✗ ${s.slice(1).trim()}`;
      return `  - ${s}`;
    })
    .join("\n");
}

/** Build the markdown body, folding in decision options/status when present. */
function renderBody(c: Comment): vscode.MarkdownString {
  let text = c.body;

  if (c.kind === "decision" && c.decision) {
    const d = c.decision;
    if (d.status === "resolved" && d.choice) {
      text += `\n\n---\n**Decision** — chose \`${d.choice}\``;
    } else {
      const opts = d.options
        .map((o) => {
          const head = o.recommended ? `**${o.label}** _(recommended)_` : `**${o.label}**`;
          const cons = considerationLines(o);
          return `- ${head}${cons ? "\n" + cons : ""}`;
        })
        .join("\n");
      text += `\n\n---\n**Decision — pending** · pick one:\n${opts}`;
    }
  }

  const md = new vscode.MarkdownString(text);
  md.supportHtml = false;
  return md;
}

/** Build a vscode.Comment view object from a stored comment. */
function toThreadComment(c: Comment): vscode.Comment {
  const seq = c.seq ? `#${c.seq} · ` : "";
  return {
    body: renderBody(c),
    mode: vscode.CommentMode.Preview,
    author: { name: c.author },
    label: `${seq}${new Date(c.createdAt).toLocaleString()}`,
  };
}

/**
 * Create a CommentThread for one stored comment, relocating it to the line it
 * points at now. Returns undefined if the file no longer exists.
 */
export function renderComment(
  controller: vscode.CommentController,
  repoPath: string,
  c: Comment
): vscode.CommentThread | undefined {
  const abs = path.join(repoPath, c.file);
  const lines = currentLines(abs);
  if (lines === null) return undefined;

  const anchor = resolveAnchor(c, lines);
  const uri = vscode.Uri.file(abs);
  const range = new vscode.Range(anchor.index, 0, anchor.index, 0);

  const kind = c.kind ?? DEFAULT_KIND;
  const thread = controller.createCommentThread(uri, range, [toThreadComment(c)]);
  thread.canReply = false;
  thread.collapsibleState = vscode.CommentThreadCollapsibleState.Expanded;

  const seq = c.seq ? ` · #${c.seq}` : "";
  const moved = anchor.drifted ? " · line may have moved" : "";
  thread.label = `inline · ${KIND_ICON[kind]} ${kind}${seq}${moved}`;

  // Pending decisions get a contextValue so the "Resolve" menu item appears.
  if (kind === "decision" && c.decision?.status === "pending") {
    thread.contextValue = "pendingDecision";
  }

  return thread;
}
