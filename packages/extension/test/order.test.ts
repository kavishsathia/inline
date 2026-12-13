import assert from "node:assert";
import { compareOrder, Ordered, step } from "../src/order";

function c(id: string, seq?: number, createdAt = "2026-01-01T00:00:00Z"): Ordered {
  return { id, seq, createdAt };
}
const ids = (list: Ordered[]) => list.map((x) => x.id).join("");

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

check("sorts by seq numerically, not as text", () => {
  assert.equal(ids([c("c", 10), c("b", 2), c("a", 1)].sort(compareOrder)), "abc");
});

check("comments without a seq go last, oldest first", () => {
  const list = [c("d", undefined, "2026-01-03"), c("c", undefined, "2026-01-02"), c("a", 1)];
  assert.equal(ids(list.sort(compareOrder)), "acd");
});

check("duplicate seqs fall back to creation time, then id", () => {
  const list = [c("z", 1, "2026-01-02"), c("b", 1, "2026-01-01"), c("a", 1, "2026-01-01")];
  assert.equal(ids(list.sort(compareOrder)), "abz");
});

const story = [c("a", 1), c("b", 2), c("d", 4)];
const go = (from: Ordered | undefined, dir: 1 | -1) => step(story, from, dir, compareOrder)?.id;

check("steps forward and back", () => {
  assert.equal(go(story[0], 1), "b");
  assert.equal(go(story[2], -1), "b");
});

check("stops at both ends", () => {
  assert.equal(go(story[2], 1), undefined);
  assert.equal(go(story[0], -1), undefined);
});

check("with nothing open, starts from the matching end", () => {
  assert.equal(go(undefined, 1), "a");
  assert.equal(go(undefined, -1), "d");
});

check("keeps its place after the current comment is dismissed", () => {
  assert.equal(go(c("c", 3), 1), "d");
  assert.equal(go(c("c", 3), -1), "b");
});

check("empty list → nothing to open", () => {
  assert.equal(step([], undefined, 1, compareOrder), undefined);
});

console.log(`\n${passed} order test(s) passed.`);
