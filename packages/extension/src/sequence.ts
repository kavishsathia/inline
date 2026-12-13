import * as path from "path";
import * as vscode from "vscode";
import { Comment, CommentKind, DEFAULT_KIND } from "@inline/shared";
import { resolveAnchor } from "./anchor";
import { compareOrder, step } from "./order";

/** A rendered comment, as listed in the sidebar. */
export interface Entry {
  comment: Comment;
  uri: vscode.Uri;
  /** Position of the owning workspace folder; keeps each repo's story together. */
  folderIndex: number;
}

const KIND_COLOR: Record<CommentKind, string> = {
  decision: "charts.red",
  risk: "charts.orange",
  note: "charts.blue",
  done: "charts.green",
};

function compareEntries(a: Entry, b: Entry): number {
  return a.folderIndex - b.folderIndex || compareOrder(a.comment, b.comment);
}

/**
 * The inline sidebar: every comment in narrative order, across files. VS Code's
 * own Comments panel always groups by file, which loses the story.
 */
export class SequenceView implements vscode.TreeDataProvider<Entry>, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.changed.event;

  private readonly view: vscode.TreeView<Entry>;
  private entries: Entry[] = [];
  /** The last comment opened from here, where next/previous step from. */
  private current?: Entry;

  constructor(private readonly load: () => Entry[]) {
    this.view = vscode.window.createTreeView("inline.sequence", { treeDataProvider: this });
  }

  refresh(): void {
    this.entries = this.load().sort(compareEntries);
    this.changed.fire();
  }

  getChildren(parent?: Entry): Entry[] {
    return parent ? [] : this.entries;
  }

  /** Required by TreeView.reveal; the list is flat. */
  getParent(): undefined {
    return undefined;
  }

  getTreeItem(entry: Entry): vscode.TreeItem {
    const { comment: c } = entry;
    const summary = c.body.trim().split("\n", 1)[0];
    const item = new vscode.TreeItem(c.seq ? `${c.seq}. ${summary}` : summary);
    item.id = `${entry.folderIndex}:${c.id}`;
    item.description = `${path.basename(c.file)}:${c.line}`;
    item.tooltip = new vscode.MarkdownString(`${c.body}\n\n\`${c.file}:${c.line}\``);
    item.iconPath = new vscode.ThemeIcon(
      "circle-filled",
      new vscode.ThemeColor(KIND_COLOR[c.kind ?? DEFAULT_KIND])
    );
    item.command = { command: "inline.openComment", title: "Open comment", arguments: [entry] };
    return item;
  }

  /** Jump to the line a comment points at now, even if the file has changed. */
  async open(entry: Entry): Promise<void> {
    this.current = entry;
    const doc = await vscode.workspace.openTextDocument(entry.uri);
    const { index } = resolveAnchor(entry.comment, doc.getText().split("\n"));
    const at = new vscode.Range(index, 0, index, 0);
    const editor = await vscode.window.showTextDocument(doc, { selection: at });
    editor.revealRange(at, vscode.TextEditorRevealType.InCenter);
  }

  /** Open the next (1) or previous (-1) comment in the story. */
  async go(direction: 1 | -1): Promise<void> {
    const target = step(this.entries, this.current, direction, compareEntries);
    if (!target) {
      const message = this.entries.length
        ? `inline: that was the ${direction === 1 ? "last" : "first"} comment.`
        : "inline: no comments on this branch.";
      vscode.window.setStatusBarMessage(message, 3000);
      return;
    }
    await this.open(target);
    // reveal() would force the sidebar open, so only follow along if it already is.
    if (this.view.visible) await this.view.reveal(target, { select: true });
  }

  dispose(): void {
    this.view.dispose();
    this.changed.dispose();
  }
}
