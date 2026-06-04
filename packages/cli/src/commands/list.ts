import { Comment, DEFAULT_KIND, readStore, resolveRepo } from "@inline/shared";
import { ParsedArgs } from "../args";

const KIND_TAG: Record<string, string> = {
  decision: "🔴 decision",
  risk: "🟠 risk",
  note: "🔵 note",
  done: "🟢 done",
};

/** Sort by narrative sequence, falling back to creation order. */
function byStory(a: Comment, b: Comment): number {
  const sa = a.seq ?? Number.MAX_SAFE_INTEGER;
  const sb = b.seq ?? Number.MAX_SAFE_INTEGER;
  if (sa !== sb) return sa - sb;
  return a.createdAt.localeCompare(b.createdAt);
}

export function runList(_args: ParsedArgs): void {
  const repo = resolveRepo(process.cwd());
  const store = readStore(repo.repoPath, repo.branch);

  if (store.comments.length === 0) {
    process.stdout.write(`No comments on ${repo.branch}.\n`);
    return;
  }

  process.stdout.write(`${store.comments.length} comment(s) on ${repo.branch}:\n\n`);
  for (const c of [...store.comments].sort(byStory)) {
    const firstLine = c.body.split("\n")[0];
    const shortId = c.id.slice(0, 8);
    const seq = c.seq ? `#${c.seq} ` : "";
    const tag = KIND_TAG[c.kind ?? DEFAULT_KIND] ?? c.kind ?? DEFAULT_KIND;
    let status = "";
    if (c.decision) {
      status =
        c.decision.status === "resolved" ? `  → ${c.decision.choice}` : "  (pending)";
    }
    process.stdout.write(
      `  ${seq}${shortId}  ${tag}  ${c.file}:${c.line}  [${c.author}]${status}\n    ${firstLine}\n`
    );
  }
}
