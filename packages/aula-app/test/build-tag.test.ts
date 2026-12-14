import { describe, expect, test } from "vitest";

import { buildTag, shortCommit } from "../src/build-tag.ts";

describe("buildTag", () => {
  test("formats aula and aula-voice versions for the webapp footer", () => {
    expect(buildTag("0.10.0", "v0.2.4")).toBe("aula v0.10.0 · aula-voice v0.2.4");
    expect(buildTag("1.2.3", "0.1.0")).toBe("aula v1.2.3 · aula-voice v0.1.0");
  });
});

describe("commit footer", () => {
  test("shortens a SHA", () => {
    expect(shortCommit("abcdef0123456789")).toBe("abcdef0");
  });
});
