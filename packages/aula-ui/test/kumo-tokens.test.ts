// The Kumo tokens that src/app.css changes have the same value on the body of each page (ADR 37).
import { readdirSync, readFileSync } from "node:fs";
import { findPackageJSON } from "node:module";
import path from "node:path";

import { expect, test } from "vitest";

import { KUMO_BODY } from "../src/kumo.ts";

test("each Kumo token of the @theme that Kumo's code reads with var() has the same value on the body (ADR 37)", () => {
  // `@layer base` of Kumo's stylesheet sets these tokens on `:root` and wins over `@theme`.
  const bound = [
    ...readFileSync(new URL("../src/app.css", import.meta.url), "utf8").matchAll(
      /^\s*(--[\w-]*kumo-[\w-]+):\s*([^;]+);/gm,
    ),
  ];
  expect(bound.length).toBeGreaterThan(0);
  const dist = path.join(path.dirname(findPackageJSON("@cloudflare/kumo", import.meta.url) ?? ""), "dist");
  const code = readdirSync(dist, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".js"))
    .map((file) => readFileSync(path.join(dist, file), "utf8"))
    .join("\n");
  const read = bound.filter(([, token]) => code.includes(`var(${token})`));
  expect(read.map(([, token]) => token)).toEqual(expect.arrayContaining(["--color-kumo-brand", "--color-kumo-danger"]));
  const body = KUMO_BODY.split(" ");
  expect(read.filter(([, token, value]) => !body.includes(`[${token}:${value}]`)).map(([line]) => line.trim())).toEqual(
    [],
  );
});
