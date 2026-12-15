// aula's mark (#1532): its one source, mark.svg, and the forms that mark.ts derives from it.
import { readFileSync } from "node:fs";

import { expect, test } from "vitest";

import { faviconHref, faviconLink, inlineMark } from "../src/mark.ts";
import { PAGE_TOKENS } from "../src/page-tokens.ts";

const SOURCE = readFileSync(new URL("../src/mark.svg", import.meta.url), "utf8");

test("the source is one <svg> of 32 by 32 in one colour, currentColor, with no gradient", () => {
  expect(SOURCE.trim()).toMatch(/^<svg [^>]*viewBox="0 0 32 32"[^>]*fill="currentColor"/);
  expect(SOURCE).not.toMatch(/gradient|opacity/i);
  const colours = [...SOURCE.replace(/<style[\s\S]*?<\/style>/, "").matchAll(/(?:fill|stroke)="([^"]+)"/g)].map(
    (m) => m[1],
  );
  expect(new Set(colours)).toEqual(new Set(["currentColor", "none"]));
});

test("alone, the source has the page text colour of each mode (--aula-page-fg)", () => {
  const style = /<style>([\s\S]*?)<\/style>/.exec(SOURCE)?.[1] ?? "";
  expect(style).toBe(
    `:root{color:${PAGE_TOKENS.light["--aula-page-fg"]}}@media (prefers-color-scheme:dark){:root{color:${PAGE_TOKENS.dark["--aula-page-fg"]}}}`,
  );
});

test("the inline mark is the source without its <style>, with its class, hidden from assistive technology", () => {
  const inline = inlineMark(SOURCE, "aula-mark");
  expect(inline).not.toContain("<style");
  expect(inline).toMatch(/^<svg class="aula-mark" aria-hidden="true" focusable="false" [^>]*viewBox="0 0 32 32"/);
  expect(inline.match(/<svg\b/g)).toHaveLength(1);
  expect(inline.match(/<path\b/g)).toHaveLength(2);
  expect(inline.endsWith("</svg>")).toBe(true);
});

test("the favicon is the source itself, as a data URL in a <link rel=icon>", () => {
  const href = faviconHref(SOURCE);
  expect(href.startsWith("data:image/svg+xml,")).toBe(true);
  expect(decodeURIComponent(href.slice("data:image/svg+xml,".length))).toBe(SOURCE.trim());
  expect(href).not.toContain('"');
  expect(faviconLink(SOURCE)).toBe(`<link rel="icon" type="image/svg+xml" href="${href}" />`);
});
