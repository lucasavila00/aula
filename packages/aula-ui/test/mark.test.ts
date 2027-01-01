// aula's mark (#1532): its one source, mark.svg, and the forms that mark.ts derives from it.
import { readFileSync } from "node:fs";

import { expect, test } from "vitest";

import { inlineMark } from "../src/mark.ts";
import { pageTokens } from "./page-tokens.ts";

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
  const [light = "", dark = ""] = (["light", "dark"] as const).map((mode) => pageTokens(mode).get("--aula-page-fg"));
  expect(style).toBe(`:root{color:${light}}@media (prefers-color-scheme:dark){:root{color:${dark}}}`);
});

test("the inline mark is the source without its <style>, with its class, hidden from assistive technology", () => {
  const inline = inlineMark(SOURCE, "aula-mark");
  expect(inline).not.toContain("<style");
  expect(inline).toMatch(/^<svg class="aula-mark" aria-hidden="true" focusable="false" [^>]*viewBox="0 0 32 32"/);
  expect(inline.match(/<svg\b/g)).toHaveLength(1);
  expect(inline.endsWith("</svg>")).toBe(true);
});
