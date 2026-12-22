// The error screen of the player and of the aula-cloud web app (#2266): the message with its
// causes, the place, the stack, the report in a closed block, Reload, and Copy a bug report, which
// copies the report and then says so.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";

import { CrashScreen, type CrashStrings } from "../src/crash-screen.tsx";

const STRINGS: CrashStrings = {
  stopped: "The app stopped because of an error.",
  bugReport: "Bug report",
  reload: "Reload",
  copyBugReport: "Copy a bug report",
  copied: "Copied",
  atPlace: (place) => `at ${place}`,
};

test("the screen shows the error, the report in a closed block, and its buttons reload and copy the report", async () => {
  const box = document.createElement("div");
  document.body.append(box);
  const root = createRoot(box);
  const reloads: string[] = [];
  const copies: string[] = [];
  const copied = Promise.withResolvers<void>();
  const render = (report: string, place: string | null | undefined) => {
    flushSync(() => {
      root.render(
        createElement(CrashScreen, {
          crash: { message: "boom\ncaused by: the disk is full", place, stack: ["at draw (a.js:1:2)"] },
          report,
          strings: STRINGS,
          reload: () => {
            reloads.push("reload");
          },
          copy: async (text) => {
            copies.push(text);
            copied.resolve();
          },
        }),
      );
    });
  };
  render("the report", "a.js:1:2");
  const screen = box.querySelector(".crash[role=alert]");
  expect(screen?.querySelector("h1")?.textContent).toBe("The app stopped because of an error.");
  expect(screen?.querySelector(".message")?.textContent).toBe("boom\ncaused by: the disk is full");
  expect(screen?.querySelector(".place")?.textContent).toBe("at a.js:1:2");
  expect(screen?.querySelector(".stack")?.textContent).toBe("at draw (a.js:1:2)");
  const block = screen?.querySelector(".report");
  const opens = block?.querySelector("button");
  expect(opens?.textContent).toBe("Bug report");
  expect(opens?.getAttribute("aria-expanded")).toBe("false");
  expect(block?.querySelector("pre")).toBeNull();
  flushSync(() => {
    opens?.click();
  });
  expect(block?.querySelector("pre")?.textContent).toBe("the report");
  screen?.querySelector<HTMLButtonElement>("button.reload")?.click();
  expect(reloads).toEqual(["reload"]);
  // A later error writes the report of the block again, and Copy copies the newest report.
  render("the report with a later error", null);
  expect(screen?.querySelector(".place")).toBeNull();
  expect(block?.querySelector("pre")?.textContent).toBe("the report with a later error");
  const copy = screen?.querySelector<HTMLButtonElement>("button.copy");
  expect(copy?.textContent).toBe("Copy a bug report");
  copy?.click();
  await copied.promise;
  expect(copies).toEqual(["the report with a later error"]);
  await expect.poll(() => copy?.textContent).toBe("Copied");
  flushSync(() => {
    root.unmount();
  });
  box.remove();
});
