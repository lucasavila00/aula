import { describe, expect, test } from "vitest";

import { pathParts } from "./server.ts";

describe("lonim web", () => {
  test("workspace paths stay inside the workspace and skip hidden files", () => {
    expect(pathParts("packages/kit/index.ts")).toEqual(["packages", "kit", "index.ts"]);
    expect(pathParts("a%20b/c.ts")).toEqual(["a b", "c.ts"]);
    expect(pathParts("../secret")).toBeNull();
    expect(pathParts("a/../../b")).toBeNull();
    expect(pathParts(".git/config")).toBeNull();
    expect(pathParts("a//b")).toBeNull();
  });
});
