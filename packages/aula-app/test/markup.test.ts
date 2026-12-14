import { describe, expect, test } from "vitest";

import { uiStrings } from "@beff/aula-video";

import { markup } from "../src/markup.ts";

const MARKUP = markup(uiStrings("en"));

describe("page markup", () => {
  test("has no timing-warnings box: those go to aula check and aula preview", () => {
    expect(MARKUP).not.toMatch(/class="warnings"/);
  });
});
