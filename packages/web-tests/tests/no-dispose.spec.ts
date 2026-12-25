import type { Page, Route } from "@playwright/test";

import { openPlaylist, playlistItems, test } from "../test.ts";
import { expect } from "@playwright/test";
import { controlledNarrator } from "../controlled-narrator.ts";
import { fakeNarrator } from "../narrator-swap.ts";
import { playerChunk } from "../site-names.ts";

// Safari has no `Symbol.dispose` and no `Symbol.asyncDispose` (#1047). The build lowers each
// `using` to a helper that reads `Symbol.dispose`, and the code makes its disposable objects with
// `[Symbol.dispose]`. Playwright's WebKit has the symbols, so this test takes them away, as Safari
// has it: in the page, and in each worker of the pool, before any code of the app runs. Then it
// builds one video of the site of the fixtures. The simulation is the same in each engine, so it
// runs in WebKit only (Safari's engine): the other browsers would repeat it.

const VIDEO = "Equity Formula";

/** Takes away `Symbol.dispose` and `Symbol.asyncDispose`: a global `Symbol` with the other
 * properties of the real one. The real properties cannot be deleted. Playwright serializes the
 * function into the page and into the worker: it uses nothing from this module. */
function withoutDisposeSymbols(): void {
  const real = Symbol;
  // A distinct callable that delegates to the real Symbol: copying the real one's properties
  // onto it leaves out `dispose`/`asyncDispose` (and `prototype`, set below), as in Safari.
  const copy = function Symbol(...args: [description?: string | number | null | undefined]): symbol {
    return real(args[0] == null ? undefined : args[0]);
  };
  for (const key of Reflect.ownKeys(real)) {
    if (key === "dispose" || key === "asyncDispose" || key === "prototype") continue;
    const property = Object.getOwnPropertyDescriptor(real, key);
    if (property) Object.defineProperty(copy, key, property);
  }
  Object.defineProperty(copy, "prototype", { value: real.prototype });
  Object.defineProperty(self, "Symbol", { value: copy, writable: true, configurable: true });
}

/** The worker of the pool, with `withoutDisposeSymbols` before its code. The function is a module that the entry chunk
 * imports first: the modules run in the order of the imports, so this is the first code of the worker. */
const workerWithoutSymbols = async (route: Route): Promise<void> => {
  const response = await route.fetch();
  const first = `data:text/javascript,${encodeURIComponent(`(${withoutDisposeSymbols.toString()})();`)}`;
  const body = `import ${JSON.stringify(first)};\n${await response.text()}`;
  await route.fulfill({ response, body });
};

const open = async (page: Page): Promise<void> => {
  await page.exposeFunction("narrate", (words: string[]) => {
    const times = words.map((_, i) => Math.round(24_000 * 0.3 * i));
    return { words: times, samples: Math.round(24_000 * 0.3 * Math.max(1, words.length)) };
  });
  await fakeNarrator(page, controlledNarrator, 0);
  await page.addInitScript(withoutDisposeSymbols);
  await page.route(`**/${playerChunk("pool-worker")}`, workerWithoutSymbols);
  await page.goto("/bank-funding-and-solvency/");
};

test("with no Symbol.dispose, as in Safari, the page builds a video", async ({ browser }) => {
  await using page = await browser.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await open(page);
  await openPlaylist(page);
  await playlistItems(page).filter({ hasText: VIDEO }).click();
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  await expect(page.getByRole("alert")).toBeHidden();
  expect(errors).toEqual([]);
});
