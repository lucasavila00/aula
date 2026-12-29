// The root of the web app (#2266): an error in a page component, an `error` event and an
// unhandled rejection of the window each put the error screen of aula-ui in place of the page, with
// the bug report of the web app (the aula-cloud version, the page URL, the browser). The first error
// shows the screen; each later error goes into its report.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { expect, test } from "vitest";

import { appRoot } from "../src/root.tsx";

/** A page component whose render throws. */
function Broken(): never {
  throw new TypeError("props.drafts is undefined");
}

/** The error of a file that did not load, while the server did not answer. */
const MISSING = new TypeError("Failed to fetch dynamically imported module");
/** A page component whose file did not load. */
function NoFile(): never {
  throw MISSING;
}

/** A page with the `#app` element of the server's HTML, and its root. */
const page = () => {
  document.body.innerHTML = '<div id="app"></div>';
  let url = "http://localhost:8787/acme/projects/finance";
  const reloads: string[] = [];
  const root = appRoot(document, {
    version: "0.43.2",
    url: () => url,
    browser: "a browser",
    reload: () => {
      reloads.push(url);
    },
    copy: async () => undefined,
    waits: (error) => error === MISSING,
  });
  return {
    root,
    reloads,
    go: (to: string) => {
      url = to;
    },
  };
};

const screen = () => document.querySelector("#app .crash[role=alert]");
/** The text of the bug report: a click opens its block. */
const report = (): string => {
  const block = screen()?.querySelector(".report");
  if (block?.querySelector("pre") == null) flushSync(() => block?.querySelector("button")?.click());
  return block?.querySelector("pre")?.textContent ?? "";
};

/** Runs `change`, then waits until React has painted: the root renders as in the browser. */
const settle = async (change: () => void): Promise<void> => {
  change();
  await new Promise((resolve) => setTimeout(resolve, 20));
};

test("a component whose file did not load shows no error while the server did not answer", async () => {
  const { root } = page();
  await settle(() => {
    root.show(createElement(NoFile));
  });
  expect(screen()).toBeNull();
  await settle(() => {
    root.rejection(MISSING);
  });
  expect(screen()?.querySelector(".message")?.textContent).toBe(`TypeError: ${MISSING.message}`);
});

test("the page shows until an error; an error in a page component shows the screen with the app's report", async () => {
  const { root, reloads, go } = page();
  await settle(() => {
    root.show(createElement("main", null, "the drafts"));
  });
  expect(document.querySelector("#app main")?.textContent).toBe("the drafts");
  expect(screen()).toBeNull();
  go("http://localhost:8787/acme/projects/finance/drafts");
  await settle(() => {
    root.show(createElement(Broken));
  });
  expect(document.querySelector("#app main")).toBeNull();
  expect(screen()?.querySelector(".message")?.textContent).toBe("TypeError: props.drafts is undefined");
  expect(screen()?.querySelector(".stack")?.textContent).toContain("Broken");
  expect(report()).toContain(
    [
      "## aula bug report",
      "",
      "- aula-cloud: 0.43.2",
      "- page: http://localhost:8787/acme/projects/finance/drafts",
      "- browser: a browser",
      "",
      "### Error",
      "",
      "```text",
      "TypeError: props.drafts is undefined",
    ].join("\n"),
  );
  // The page of a later visit does not come back over the screen.
  await settle(() => {
    root.show(createElement("main", null, "another page"));
  });
  expect(document.querySelector("#app main")).toBeNull();
  screen()?.querySelector<HTMLButtonElement>("button.reload")?.click();
  expect(reloads).toEqual(["http://localhost:8787/acme/projects/finance/drafts"]);
});

test("an error event and an unhandled rejection of the window show the screen; later errors go into the report", async () => {
  const { root } = page();
  await settle(() => {
    root.show(createElement("main", null, "the drafts"));
  });
  // An error event with no Error (a script of another origin): its message and place.
  await settle(() => {
    root.error({ error: null, message: "Script error.", filename: "https://cdn.test/x.js", lineno: 3, colno: 9 });
  });
  expect(screen()?.querySelector(".message")?.textContent).toBe("Script error.");
  expect(screen()?.querySelector(".place")?.textContent).toBe("at https://cdn.test/x.js:3:9");
  expect(screen()?.querySelector(".stack")?.textContent).toBe("at https://cdn.test/x.js:3:9");
  await settle(() => {
    root.rejection(new Error("the visit failed", { cause: new Error("HTTP 500") }));
  });
  // The first error stays on the screen; the later one is in the report.
  expect(screen()?.querySelector(".message")?.textContent).toBe("Script error.");
  expect(report()).toContain("### Errors after the first one\n\n- the visit failed / caused by: HTTP 500\n");
});

test("an unhandled rejection before the first page shows the screen, and the page does not come over it", async () => {
  const { root } = page();
  await settle(() => {
    root.rejection(new Error("the web app has no page Nope"));
  });
  expect(screen()?.querySelector(".message")?.textContent).toBe("the web app has no page Nope");
  await settle(() => {
    root.show(createElement("main", null, "the drafts"));
  });
  expect(document.querySelector("#app main")).toBeNull();
});
