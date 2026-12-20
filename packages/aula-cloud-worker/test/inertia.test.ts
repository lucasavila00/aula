// The JSON body of an action of the web app is read once: a rename carries its action and name,
// and any missing or non-string field is empty. A page carries the version of
// @beff/aula-cloud, and a visit from a tab of another version gets 409 with the URL to load again.

import { expect, test } from "vitest";

import { actionFields, page } from "../src/inertia.ts";

test("an action reads its JSON body once and gives each named string field, or an empty string", async () => {
  const request = new Request("https://videos.example.com/projects/finance/drafts/broken", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "rename", name: "Fix the voice", count: 1 }),
  });
  const fields = await actionFields(request, ["action", "commit", "name", "missing", "count"]);
  expect([...fields]).toEqual([
    ["action", "rename"],
    ["commit", ""],
    ["name", "Fix the voice"],
    ["missing", ""],
    ["count", ""],
  ]);
});

test("a page carries the version of @beff/aula-cloud, and a visit of another version gets 409 to load the URL again", async () => {
  const url = "https://videos.example.com/projects/finance?state=open";
  const props = { client: "Claude", redirectHost: "claude.ai", local: false, handle: "h" };
  const visit = (headers: Record<string, string>) => page(new Request(url, { headers }), "0.43.3", "Authorize", props);

  const first = visit({});
  expect(first.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
  expect(await first.text()).toContain('"version":"0.43.3"');

  const same = visit({ "X-Inertia": "true", "X-Inertia-Version": "0.43.3" });
  expect(same.status).toBe(200);
  expect(await same.json()).toMatchObject({
    component: "Authorize",
    version: "0.43.3",
    url: "/projects/finance?state=open",
  });

  for (const old of [{ "X-Inertia-Version": "0.43.2" }, {}]) {
    const stale = visit({ "X-Inertia": "true", ...old });
    expect(stale.status).toBe(409);
    expect(stale.headers.get("X-Inertia-Location")).toBe(url);
  }
});
