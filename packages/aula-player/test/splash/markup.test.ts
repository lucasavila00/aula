import { runInNewContext } from "node:vm";

import { expect, test } from "vitest";

import { keepChoice, type SettingStore, viewer } from "../../src/settings.ts";
import { CARD_STYLE } from "../../src/splash/card-markup.ts";
import { splashScript } from "../../src/splash/markup.ts";
import { skeletonStyle } from "../../src/splash/skeleton.ts";
import { PAGE_STYLE, PAGE_TOKENS } from "aula-engine";

/** The channels of a colour "#rrggbb", from 0 to 255. */
const channels = (hex: string): number[] => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));

/** The relative luminance of a colour "#rrggbb" (WCAG 2.2). */
const luminance = (hex: string): number => {
  const [r = 0, g = 0, b = 0] = channels(hex).map((c) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** The contrast of `fg` on `bg` (WCAG 2.2). */
const contrast = (fg: string, bg: string): number => {
  const [one, two] = [luminance(fg), luminance(bg)];
  return (Math.max(one, two) + 0.05) / (Math.min(one, two) + 0.05);
};

test("the splash text has 4.5:1 contrast in light mode and in dark mode (#1270)", () => {
  for (const mode of ["light", "dark"] as const) {
    const tokens = PAGE_TOKENS[mode];
    // The status line and the labels of the rows that load; the name and the details of the rows
    // (waiting or not) are `--aula-page-fg-2`.
    expect(contrast(tokens["--aula-page-fg"], tokens["--aula-page-bg"])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(tokens["--aula-page-fg-2"], tokens["--aula-page-bg"])).toBeGreaterThanOrEqual(4.5);
    // The failed line and the accent (a bar and a mark, not text) on the page.
    expect(contrast(tokens["--aula-error"], tokens["--aula-page-bg"])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(tokens["--aula-accent"], tokens["--aula-page-bg"])).toBeGreaterThanOrEqual(3);
  }
});

test("the splash has no colour of its own: it uses the page tokens (#1270)", () => {
  // No colour literal in the styles, and the drifted greys of #6e6e73/#8e8e93 are gone: a
  // waiting row is `--aula-page-fg-2`, in each mode.
  for (const style of [CARD_STYLE, skeletonStyle("")]) {
    expect(style).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(style).toContain("background:var(--aula-page-bg)");
  }
  expect(CARD_STYLE).toContain("color:var(--aula-page-fg-2)");
  // PAGE_STYLE is the one copy, in the page before the styles of the loading screens (vite.ts), for each mode.
  for (const mode of ["light", "dark"] as const) {
    for (const [token, colour] of Object.entries(PAGE_TOKENS[mode])) {
      expect(PAGE_STYLE).toContain(`${token}:${colour}`);
      expect(PAGE_TOKENS[mode]).toHaveProperty(token);
    }
  }
  expect(PAGE_STYLE).toContain(':root[data-mode="dark"]');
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
  const entries = new Map<string, string>();
  const origin: SettingStore = {
    getItem: (key) => {
      const value = entries.get(key);
      return value == null ? null : value;
    },
    setItem: (key, value) => {
      entries.set(key, value);
    },
    removeItem: (key) => {
      entries.delete(key);
    },
  };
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
