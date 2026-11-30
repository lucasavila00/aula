// Two structural rules of the public packages:
// - nothing in packages/lonim, packages/lonim-narration or packages/lonim-cli imports a userspace package (`example-*`) or
//   a path outside its own package;
// - no hand-written TypeScript type or interface mirrors a WIT type: the engine-facing types
//   come only from the jco output of crates/lonim-wasm/wit/engine.wit.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

const PACKAGES = fileURLToPath(new URL("../..", import.meta.url));
const PUBLIC = ["lonim", "lonim-narration", "lonim-cli"].map((name) => path.join(PACKAGES, name));
const WIT = path.join(PACKAGES, "../crates/lonim-wasm/wit/engine.wit");

function sources(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile() && e.name.endsWith(".ts"))
    .map((e) => path.join(e.parentPath, e.name))
    .filter((f) => !["node_modules", "generated", "dist"].some((skip) => f.includes(`${path.sep}${skip}${path.sep}`)));
}

function pascal(kebab: string): string {
  return kebab
    .split("-")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join("");
}

test("the public packages import nothing from userspace or outside themselves", () => {
  const bad: string[] = [];
  for (const [pkg, file] of PUBLIC.flatMap((p) => sources(p).map((f) => [p, f] as const))) {
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)) {
      const spec = m[1] ?? "";
      const outside = spec.startsWith(".") && !path.resolve(path.dirname(file), spec).startsWith(pkg);
      if (spec.startsWith("example-") || outside) bad.push(`${path.relative(PACKAGES, file)}: ${spec}`);
    }
  }
  expect(bad).toEqual([]);
});

test("no hand-written type mirrors a WIT type", () => {
  const wit = readFileSync(WIT, "utf8");
  const names = new Set(
    [...wit.matchAll(/^\s*(?:record|variant|enum|flags|resource)\s+([a-z0-9-]+)/gm)].map((m) => pascal(m[1] ?? "")),
  );
  const bad: string[] = [];
  for (const file of sources(PACKAGES)) {
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(
      /^\s*(?:export\s+)?(?:declare\s+)?(?:type\s+([A-Z][A-Za-z0-9]*)\s*(?:<[^>]*>)?\s*=|interface\s+([A-Z][A-Za-z0-9]*)\b)/gm,
    )) {
      const name = m[1] ?? m[2] ?? "";
      if (names.has(name)) bad.push(`${path.relative(PACKAGES, file)}: ${name}`);
    }
  }
  expect(bad).toEqual([]);
});
