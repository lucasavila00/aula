import { describe, expect, test } from "vitest";

import { uiStrings } from "aula-site";

import { markup } from "../src/markup.ts";

const MARKUP = markup(uiStrings("en"));

describe("page markup", () => {
  test("has no timing-warnings box: those go to aula check and aula preview", () => {
    expect(MARKUP).not.toMatch(/class="warnings"/);
  });
});
