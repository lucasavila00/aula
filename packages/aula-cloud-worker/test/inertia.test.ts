// The JSON body of an action of the web app is read once: a Publish carries its action, commit
// and title, and any missing or non-string field is empty.

import { expect, test } from "vitest";

import { actionFields } from "../src/inertia.ts";

test("an action reads its JSON body once and gives each named string field, or an empty string", async () => {
  const commit = "a".repeat(40);
  const request = new Request("https://videos.example.com/projects/finance/drafts/broken", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "publish", commit, title: "Fix the voice", count: 1 }),
  });
  const fields = await actionFields(request, ["action", "commit", "title", "missing", "count"]);
  expect([...fields]).toEqual([
    ["action", "publish"],
    ["commit", commit],
    ["title", "Fix the voice"],
    ["missing", ""],
    ["count", ""],
  ]);
});
