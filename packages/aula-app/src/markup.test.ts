import { describe, expect, test } from "vitest";

import { MARKUP } from "./markup.ts";

describe("page markup", () => {
  test("has no timing-warnings box: those go to aula check and aula preview", () => {
    expect(MARKUP).not.toMatch(/class="warnings"/);
    expect(MARKUP).toMatch(/class="error"/);
  });
});
