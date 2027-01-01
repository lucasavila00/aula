// The page tokens as CSS (#1533): PAGE_STYLE for the app, with its mode switch, and
// PAGE_STYLE_MEDIA for the homepage, with the mode of the system.
import { expect, test } from "vitest";

import { PAGE_STYLE_MEDIA } from "../src/page-tokens.ts";
import { pageTokens } from "./page-tokens.ts";

test("PAGE_STYLE_MEDIA has every light token on :root and every dark token under prefers-color-scheme: dark", () => {
  const [light, dark] = PAGE_STYLE_MEDIA.split("@media (prefers-color-scheme:dark)");
  expect(light).toMatch(/^:root\{color-scheme:light dark;/);
  expect(dark).toMatch(/^\{:root\{[^}]*\}\}$/);
  for (const [token, colour] of pageTokens("light")) expect(light).toContain(`${token}:${colour}`);
  for (const [token, colour] of pageTokens("dark")) expect(dark).toContain(`${token}:${colour}`);
});

test("PAGE_STYLE_MEDIA does not depend on data-mode", () => {
  expect(PAGE_STYLE_MEDIA).not.toContain("data-mode");
});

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

test("the text of a page has 4.5:1 contrast in light mode and in dark mode (#1270)", () => {
  for (const mode of ["light", "dark"] as const) {
    const tokens = pageTokens(mode);
    const onPage = (token: string): number => contrast(tokens.get(token) ?? "", tokens.get("--aula-page-bg") ?? "");
    expect(onPage("--aula-page-fg")).toBeGreaterThanOrEqual(4.5);
    expect(onPage("--aula-page-fg-2")).toBeGreaterThanOrEqual(4.5);
    // The failed line and the accent (a bar and a mark, not text) on the page.
    expect(onPage("--aula-error")).toBeGreaterThanOrEqual(4.5);
    expect(onPage("--aula-accent")).toBeGreaterThanOrEqual(3);
  }
});
