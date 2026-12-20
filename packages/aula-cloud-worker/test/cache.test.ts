// The state of a draft from its refs: the newest archive ref at its head says published or closed,
// and a newer push opens it again.

import { expect, test } from "vitest";

import { draftState } from "../src/cache.ts";

const head = (commit: string) => ({ name: "broken", commit, pushed: "2026-12-19T12:00:00Z" });

test("a closed draft is closed, and a push of a new commit opens it again", () => {
  const refs = { heads: [head("a")], archives: [{ draft: "broken", kind: "closed" as const, at: 1_000, commit: "a" }] };
  expect(draftState(head("a"), refs, [])).toBe("closed");
  expect(draftState(head("b"), { ...refs, heads: [head("b")] }, [])).toBe("open");
  expect(draftState(head("a"), { heads: [head("a")], archives: [] }, [])).toBe("open");
});
