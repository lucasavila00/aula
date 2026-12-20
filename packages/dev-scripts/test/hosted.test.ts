// aula's host is in one place (docs/adr/38-asset-host.md): its origin is the Rust constant of
// crates/aula-site/src/hosted.rs, which the engine gives (`hosted-origin`), and each of its files is
// a row of crates/aula-site/hosted.tsv, which the registry files name by SHA-256. The test reads
// every tracked file (`git ls-files`, with no CHANGELOG.md): no other file has the host name, a
// SHA-256 of the manifest or a key of it. No network.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { nodeEngine } from "@beff/aula/node";
import { getEngine } from "aula-engine";
import { expect, test } from "vitest";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const MANIFEST = "crates/aula-site/hosted.tsv";

/** The files that may name the host: the constant, a snapshot that the engine writes, and the
 * links to the website of the videos (each one is `<origin>/en/`, `/pt-br/` or `/es/`). */
const MAY_NAME_THE_HOST = [
  "crates/aula-site/src/hosted.rs",
  "packages/aula-player/test/fixtures/catalog.json",
  "packages/aula-method/METHOD.md",
];

/** The files that may name a file of the manifest: the manifest, the registry files and the
 * snapshot that the engine writes. */
const MAY_NAME_A_FILE = [
  MANIFEST,
  "crates/aula-site/src/voices.rs",
  "crates/aula-site/src/taggers.rs",
  "crates/aula-site/src/stems.rs",
  "packages/aula-player/test/fixtures/catalog.json",
];

/** The text of each tracked file, with no CHANGELOG.md and no binary file. */
function trackedTexts(): Map<string, string> {
  const listed = spawnSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 26 });
  const texts = new Map<string, string>();
  for (const file of listed.stdout.split("\0")) {
    if (file === "" || path.basename(file) === "CHANGELOG.md") continue;
    const bytes = readFileSync(path.join(ROOT, file));
    if (bytes.includes(0)) continue;
    texts.set(file, bytes.toString("utf8"));
  }
  return texts;
}

const texts = trackedTexts();

test("only the constant, the engine's snapshot and the website links name aula's host", async () => {
  expect(MAY_NAME_THE_HOST).toHaveLength(3);
  const origin = getEngine(await nodeEngine()).site.hostedOrigin();
  const host = new URL(origin).host;
  const naming = [...texts].filter(([, text]) => text.includes(host)).map(([file]) => file);
  expect(naming.filter((file) => !MAY_NAME_THE_HOST.includes(file))).toEqual([]);
  const method = texts.get("packages/aula-method/METHOD.md") ?? "";
  const links = method.split(host).slice(1);
  expect(links.every((rest) => /^\/(en|pt-br|es)\//.test(rest))).toBe(true);
});

test("only the manifest and the registry files name a file of aula's host", () => {
  const rows = (texts.get(MANIFEST) ?? "")
    .split("\n")
    .slice(1)
    .filter((line) => line !== "")
    .map((line) => line.split("\t"));
  const shas = new Set(rows.map(([, sha256]) => sha256));
  const keys = rows.map(([key]) => key ?? "").filter((key) => !/[0-9a-f]{64}/.test(key));
  const naming = [...texts]
    .filter(([file]) => !MAY_NAME_A_FILE.includes(file))
    .filter(
      ([, text]) =>
        (text.match(/[0-9a-f]{64}/g) ?? []).some((hex) => shas.has(hex)) || keys.some((key) => text.includes(key)),
    )
    .map(([file]) => file);
  expect(naming).toEqual([]);
});
