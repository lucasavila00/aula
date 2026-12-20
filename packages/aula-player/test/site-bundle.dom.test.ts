import { uiStrings } from "../src/ui-catalog/index.ts";
import { expect, test } from "vitest";

import { showStale } from "../src/crash.ts";
import { siteFiles, StaleListError } from "../src/site-bundle.ts";
import { next, start } from "../src/workspace.ts";

// A stale site list after a deploy (#1314): a new entry script reads an old list from the
// browser's cache, whose rows have no `views`. The loader rejects it as stale (never the
// TypeError `n.views is undefined`), the workspace stops with the stale effect, and the page
// shows "this page changed" with a reload button — not the crash screen.

test("an old list with no views: the loader is stale, and the screen is the reload screen", async () => {
  const old = JSON.stringify({
    _tag: "Right",
    right: {
      name: "videos",
      code: "export default [];\n",
      map: "{}",
      title: "Videos",
      videos: [{ id: "a", title: "A", sections: [] }],
      media: [],
    },
  });
  const files = siteFiles(
    () => Promise.resolve(new TextEncoder().encode(old)),
    () => undefined,
    "site-0123abcd.json",
    "0.34.0",
    new URL("https://example.org/"),
    Promise.resolve(null),
  );

  await expect(files.listing()).rejects.toBeInstanceOf(StaleListError);

  // The app's path for it (app.ts): the stale event, its effect, and the screen it shows.
  const step = next(start(null, "video"), { type: "stale" }, (view) => uiStrings("en").views[view]);
  expect(step).toEqual({ state: { kind: "stale" }, effects: [{ kind: "stale" }] });

  let reloads = 0;
  showStale(
    document,
    {
      reload: () => {
        reloads += 1;
      },
    },
    uiStrings("en"),
  );
  expect(document.body.textContent).toContain("This page changed.");
  expect(document.body.textContent).not.toContain("The app stopped because of an error.");
  expect(document.body.textContent).not.toContain("TypeError");
  expect(document.body.textContent).not.toContain("views is undefined");

  const button = document.querySelector<HTMLButtonElement>("button.reload");
  expect(button?.textContent).toBe("Reload");
  button?.click();
  expect(reloads).toBe(1);
});
