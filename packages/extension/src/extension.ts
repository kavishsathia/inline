import * as vscode from "vscode";
import { getComment, removeComments, updateComment } from "@inline/shared";
import { FolderManager } from "./manager";
import { threadRefs } from "./registry";
import { Entry, SequenceView } from "./sequence";

let controller: vscode.CommentController | undefined;
let sequence: SequenceView | undefined;
const managers = new Map<string, FolderManager>();

export function activate(context: vscode.ExtensionContext): void {
  controller = vscode.comments.createCommentController("inline", "inline");
  sequence = new SequenceView(() => [...managers.values()].flatMap((m) => m.entries()));
  context.subscriptions.push(controller, sequence);

  const sync = () => syncManagers(controller!);
  sync();

  context.subscriptions.push(
    vscode.workspace.onDidChangeWorkspaceFolders(sync),
    vscode.commands.registerCommand("inline.refresh", () => {
      for (const m of managers.values()) m.reload();
    }),
    vscode.commands.registerCommand("inline.openComment", (entry: Entry) => sequence!.open(entry)),
    vscode.commands.registerCommand("inline.next", () => sequence!.go(1)),
    vscode.commands.registerCommand("inline.previous", () => sequence!.go(-1)),
    vscode.commands.registerCommand("inline.dismissThread", (thread: vscode.CommentThread) => {
      const ref = threadRefs.get(thread);
      // Remove from the store first; the store watcher will reconcile, but we
      // dispose the thread now so the editor reacts instantly.
      if (ref) removeComments(ref.repoPath, ref.branch, (c) => c.id === ref.commentId);
      thread.dispose();
    }),
    vscode.commands.registerCommand("inline.resolveDecision", (thread: vscode.CommentThread) =>
      resolveDecision(thread)
    ),
    new vscode.Disposable(() => disposeAll())
  );
}

/**
 * Resolve a pending decision from the editor: present its options as a quick
 * pick and write the chosen label back to the store. A CLI call blocked on this
 * decision (via its "Open in VS Code" escape hatch) sees the write and unblocks.
 */
async function resolveDecision(thread: vscode.CommentThread): Promise<void> {
  const ref = threadRefs.get(thread);
  if (!ref) return;

  const comment = getComment(ref.repoPath, ref.branch, ref.commentId);
  const decision = comment?.decision;
  if (!decision || decision.status !== "pending") {
    void vscode.window.showInformationMessage("inline: this decision is no longer pending.");
    return;
  }

  const items: vscode.QuickPickItem[] = decision.options.map((o) => ({
    label: o.label,
    description: o.recommended ? "recommended" : undefined,
    detail: (o.considerations ?? []).join("  ·  ") || undefined,
  }));

  const picked = await vscode.window.showQuickPick(items, {
    title: comment!.body,
    placeHolder: "Choose — the waiting agent gets this answer",
    matchOnDetail: true,
  });
  if (!picked) return;

  updateComment(ref.repoPath, ref.branch, ref.commentId, (c) => {
    if (c.decision) {
      c.decision.status = "resolved";
      c.decision.choice = picked.label;
      c.decision.resolvedAt = new Date().toISOString();
      c.decision.resolvedBy = "vscode";
    }
  });
}

/** Create a FolderManager per workspace folder; drop ones that went away. */
function syncManagers(ctrl: vscode.CommentController): void {
  const folders = vscode.workspace.workspaceFolders ?? [];
  const present = new Set(folders.map((f) => f.uri.toString()));

  for (const [key, mgr] of managers) {
    if (!present.has(key)) {
      mgr.dispose();
      managers.delete(key);
    }
  }

  for (const folder of folders) {
    const key = folder.uri.toString();
    if (!managers.has(key)) {
      managers.set(key, new FolderManager(folder, ctrl, () => sequence?.refresh()));
    }
  }

  // Managers refresh the list as they render, but not when one is added or removed.
  sequence?.refresh();
}

function disposeAll(): void {
  for (const m of managers.values()) m.dispose();
  managers.clear();
}

export function deactivate(): void {
  disposeAll();
}
