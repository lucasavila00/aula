// The page tokens as CSS (#1533): PAGE_STYLE for the app, with its mode switch, and
// PAGE_STYLE_MEDIA for the homepage, with the mode of the system.
import { expect, test } from "vitest";

import { PAGE_STYLE_MEDIA, PAGE_TOKENS } from "../src/page-tokens.ts";

test("PAGE_STYLE_MEDIA has every light token on :root and every dark token under prefers-color-scheme: dark", () => {
  const [light, dark] = PAGE_STYLE_MEDIA.split("@media (prefers-color-scheme:dark)");
  expect(light).toMatch(/^:root\{color-scheme:light dark;/);
  expect(dark).toMatch(/^\{:root\{[^}]*\}\}$/);
  for (const [token, colour] of Object.entries(PAGE_TOKENS.light)) expect(light).toContain(`${token}:${colour}`);
  for (const [token, colour] of Object.entries(PAGE_TOKENS.dark)) expect(dark).toContain(`${token}:${colour}`);
});

test("PAGE_STYLE_MEDIA does not depend on data-mode", () => {
  expect(PAGE_STYLE_MEDIA).not.toContain("data-mode");
});
