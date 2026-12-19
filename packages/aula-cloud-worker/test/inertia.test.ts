// The JSON body of an action of the web app is read once: a verdict carries its branch, commit
// and verdict, and any missing or non-string field is empty.

import { expect, test } from "vitest";

import { actionFields } from "../src/inertia.ts";

test("an action reads its JSON body once and gives each named string field, or an empty string", async () => {
  const commit = "a".repeat(40);
  const request = new Request("https://videos.example.com/repositories/finance/verdict", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ branch: "broken", commit, verdict: "approved", count: 1 }),
  });
  const fields = await actionFields(request, ["branch", "commit", "verdict", "missing", "count"]);
  expect([...fields]).toEqual([
    ["branch", "broken"],
    ["commit", commit],
    ["verdict", "approved"],
    ["missing", ""],
    ["count", ""],
  ]);
});
