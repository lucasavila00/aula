import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

import { expect, test } from "vitest";

import { keepChoice, type SettingStore, siteStore, viewer } from "../../src/settings.ts";
import { SPLASH_STYLE, splashScript } from "../../src/splash/markup.ts";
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
  // No colour literal in SPLASH_STYLE, and the drifted greys of #6e6e73/#8e8e93 are gone: a
  // waiting row is `--aula-page-fg-2`, in each mode.
  expect(SPLASH_STYLE).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  expect(SPLASH_STYLE).not.toContain("#6e6e73");
  expect(SPLASH_STYLE).not.toContain("#8e8e93");
  expect(SPLASH_STYLE).toContain("background:var(--aula-page-bg)");
  expect(SPLASH_STYLE).toContain("color:var(--aula-page-fg-2)");
  // PAGE_STYLE is the one copy, in the page before SPLASH_STYLE (vite.ts), for each mode.
  for (const mode of ["light", "dark"] as const) {
    for (const [token, colour] of Object.entries(PAGE_TOKENS[mode])) {
      expect(PAGE_STYLE).toContain(`${token}:${colour}`);
      expect(PAGE_TOKENS[mode]).toHaveProperty(token);
    }
  }
  expect(PAGE_STYLE).toContain(':root[data-mode="dark"]');
});

test("app.css does not declare the page tokens again (#1270)", () => {
  const css = readFileSync(new URL("../../src/app.css", import.meta.url), "utf8");
  // A declaration is a token at the start of a rule's body; a use is `var(--aula-page-…)`.
  expect(css).not.toMatch(/--aula-page-[a-z-]+:\s*#[0-9a-fA-F]/);
  expect(css).not.toMatch(/--aula-accent:\s*#[0-9a-fA-F]/);
  expect(css).not.toMatch(/--aula-error:\s*#[0-9a-fA-F]/);
  // The old splash greys have no copy left in the app.
  expect(css).not.toContain("#6e6e73");
});

/** The mode that the splash script sets on a page whose base URL is `baseURI`, with the origin's
 * `localStorage` `store`, in a browser whose own mode is light. */
const splashMode = (store: SettingStore, baseURI: string): string | null | undefined => {
  let mode: string | null | undefined;
  runInNewContext(splashScript("The app did not load. Reload the page."), {
    URL,
    localStorage: store,
    matchMedia: () => ({ matches: false }),
    addEventListener: () => undefined,
    document: {
      baseURI,
      documentElement: {
        setAttribute: (name: string, value: string) => {
          if (name === "data-mode") mode = value;
        },
      },
    },
  });
  return mode;
};

test("the splash script reads the mode under the key of the page's site, the key the app keeps it under (#1528)", () => {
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
  keepChoice(siteStore(origin, "https://example.com/aula/en/"), "mode", viewer("dark"));
  expect(splashMode(origin, "https://example.com/aula/en/")).toBe("dark");
  expect(splashMode(origin, "https://example.com/aula/en/index.html")).toBe("dark");
  // Another site of the origin: the browser's mode.
  expect(splashMode(origin, "https://example.com/aula/pt-br/")).toBe("light");
  // The old key, with no path before it, is not read.
  entries.clear();
  entries.set("aula.mode", '{"mode":"dark"}');
  expect(splashMode(origin, "https://example.com/aula/en/")).toBe("light");
});
