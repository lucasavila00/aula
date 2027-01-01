import { runInNewContext } from "node:vm";

import { expect, test } from "vitest";

import { memory } from "../fixtures/settings.ts";
import { keepChoice, type SettingStore, viewer } from "../../src/settings.ts";
import { SCREEN_STYLE, splashScript } from "../../src/splash/markup.ts";
import { skeletonStyle } from "../../src/splash/skeleton.ts";

test("the splash has no colour of its own: it uses the page tokens (#1270)", () => {
  for (const style of [SCREEN_STYLE, skeletonStyle("")]) {
    expect(style).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(style).toContain("background:var(--aula-page-bg)");
  }
});

/** The mode that the splash script sets on a page with the origin's `localStorage` `store` (none when
 * the page keeps no settings), in a browser whose own mode is light. `name` is
 * the name of its window. */
const splashMode = (
  store: SettingStore,
  kept: boolean,
  name?: string | null | undefined,
): string | null | undefined => {
  let mode: string | null | undefined;
  runInNewContext(splashScript(kept), {
    window: { name: name ?? "" },
    localStorage: store,
    matchMedia: () => ({ matches: false }),
    addEventListener: () => undefined,
    document: {
      getElementById: () => null,
      documentElement: {
        setAttribute: (attribute: string, value: string) => {
          if (attribute === "data-mode") mode = value;
        },
      },
    },
  });
  return mode;
};

test("the splash script reads the mode under the key that the app keeps it under", () => {
  const origin = memory();
  expect(splashMode(origin, true)).toBe("light");
  keepChoice(origin, "mode", viewer("dark"));
  expect(splashMode(origin, true)).toBe("dark");
  // In the frame of aula-cloud, the mode of the web app wins over the kept one.
  expect(splashMode(origin, true, "aula-mode-light")).toBe("light");
});

test("the splash script of the player lite sets the browser's mode: the card has no `localStorage`", () => {
  const store: SettingStore = {
    getItem: () => '{"mode":"dark"}',
    setItem: () => undefined,
    removeItem: () => undefined,
  };
  expect(splashMode(store, false)).toBe("light");
});
