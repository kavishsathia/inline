/** Current on-disk schema version for a comment store file. */
export const STORE_VERSION = 1 as const;

/** How many lines of surrounding context to capture on each side of an anchor. */
export const ANCHOR_CONTEXT = 3;

/**
 * Taxonomy for "how much should the human care about this note":
 *   - decision: the agent needs a call before it builds on an assumption.
 *               These BLOCK the agent until resolved (see Decision).
 *   - risk:     a potential issue worth a look.
 *   - note:     FYI / explanation / narration.
 *   - done:     routine, the agent is confident, no action needed.
 */
export type CommentKind = "decision" | "risk" | "note" | "done";

export const COMMENT_KINDS: readonly CommentKind[] = ["decision", "risk", "note", "done"];
export const DEFAULT_KIND: CommentKind = "note";

export function isCommentKind(s: string): s is CommentKind {
  return (COMMENT_KINDS as readonly string[]).includes(s);
}

/** One choice the human can pick for a decision. */
export interface DecisionOption {
  /** Short label, also the value handed back to the agent on stdout. */
  label: string;
  /**
   * Bullet considerations. A leading "+" marks a pro, "-" a con; anything
   * else renders as a neutral note. Markers are stripped for display.
   */
  considerations?: string[];
  /** Flagged as the agent's suggested default. */
  recommended?: boolean;
}

export type DecisionStatus = "pending" | "resolved";

/** The interactive state attached to a `kind: "decision"` comment. */
export interface Decision {
  options: DecisionOption[];
  status: DecisionStatus;
  /** Chosen option label, once resolved. */
  choice?: string;
  /** ISO-8601 timestamp of resolution. */
  resolvedAt?: string;
  /** Where the resolution came from: the native popup or the VS Code editor. */
  resolvedBy?: "popup" | "vscode";
}

/**
 * A single piece of agent commentary anchored to a line in a file.
 *
 * Anchoring is content-first: `anchorText` (and its hash) let the renderer
 * relocate the comment if the line moved, with `line` as the fallback.
 */
export interface Comment {
  /** Stable unique id (uuid v4). */
  id: string;
  /** Repo-relative POSIX path of the file the comment is on. */
  file: string;
  /** 1-based line number at creation time — fallback anchor. */
  line: number;
  /** Exact text of the anchored line at creation time. */
  anchorText: string;
  /** sha256(anchorText)[:16] — cheap equality check for relocation. */
  anchorHash: string;
  /** Up to ANCHOR_CONTEXT lines immediately above the anchor, in file order. */
  contextBefore?: string[];
  /** Up to ANCHOR_CONTEXT lines immediately below the anchor, in file order. */
  contextAfter?: string[];
  /** The comment body (markdown allowed). */
  body: string;
  /** Who left it — e.g. "agent", or a tool/model name. */
  author: string;
  /** ISO-8601 creation timestamp. */
  createdAt: string;
  /** Git branch the comment was created on (sanity / debugging). */
  branch: string;
  /** Taxonomy bucket; defaults to "note" when absent (back-compat). */
  kind?: CommentKind;
  /** 1-based narrative order, so comments read as a story across files. */
  seq?: number;
  /** Present iff kind === "decision": the options + resolution state. */
  decision?: Decision;
}

/** The contents of a single `comments.json` store file. */
export interface CommentStore {
  version: typeof STORE_VERSION;
  /** Absolute repo root this store belongs to (debugging aid). */
  repoPath: string;
  /** Branch this store is scoped to. */
  branch: string;
  comments: Comment[];
}

/** A fresh, empty store for a given repo + branch. */
export function emptyStore(repoPath: string, branch: string): CommentStore {
  return { version: STORE_VERSION, repoPath, branch, comments: [] };
}
