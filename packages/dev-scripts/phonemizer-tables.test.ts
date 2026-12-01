// The phonemizer file (packages/dizione/phonemizer.gguf) is the extraction of the pinned source,
// and dizione gives the same phonemes from it as from the source: for each cue of the real videos
// of projects/, and for each word of each cue alone (the narrator phonemizes both).
// The source (8 MB) downloads from Hugging Face into aula's user cache on first use. Outside CI
// the test skips when the source is not there: `pnpm phonemizer-tables` does not keep it, so run
// the test with CI=1 one time to download it.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { isProjectDefinition, readChapter } from "@beff/aula";
import { narrationScript } from "@beff/aula/text";
import { phonemizerOf } from "dizione";
import { PHONEMIZER_BYTES, PHONEMIZER_SHA256, phonemizerTables, SOURCE } from "dizione/tables";
import { expect, test } from "vitest";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const TABLES = path.join(ROOT, "packages/dizione/phonemizer.gguf");
const CACHED = path.join(os.homedir(), ".cache/aula/models/tiny-voca", `${SOURCE.sha256}.gguf`);

const sha256 = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
const arrayBuffer = (bytes: Uint8Array): ArrayBuffer => new Uint8Array(bytes).buffer;

/** The bytes of the pinned source, from the cache or from Hugging Face, checked. */
async function source(): Promise<Uint8Array> {
  if (!existsSync(CACHED)) {
    const response = await fetch(SOURCE.url);
    if (!response.ok) throw new Error(`${SOURCE.url}: HTTP ${String(response.status)}`);
    mkdirSync(path.dirname(CACHED), { recursive: true });
    writeFileSync(CACHED, new Uint8Array(await response.arrayBuffer()));
  }
  const bytes = new Uint8Array(readFileSync(CACHED));
  expect(sha256(bytes)).toBe(SOURCE.sha256);
  return bytes;
}

/** The text of each cue of each real video of projects/. */
async function cues(): Promise<string[]> {
  const folders = readdirSync(path.join(ROOT, "projects"), { withFileTypes: true }).filter(
    (entry) => entry.isDirectory() && existsSync(path.join(ROOT, "projects", entry.name, "index.ts")),
  );
  const texts: string[] = [];
  for (const folder of folders) {
    const module: { default: unknown } = await import(path.join(ROOT, "projects", folder.name, "index.ts"));
    const project = module.default;
    if (!isProjectDefinition(project)) throw new Error(`projects/${folder.name}: no project`);
    const chapters = project.chapters.map((_, i) => {
      const read = readChapter(project, i + 1);
      if (read.value === undefined) throw new Error(`projects/${folder.name}: chapter ${String(i + 1)} did not read`);
      return read.value;
    });
    texts.push(...narrationScript(project.title, chapters).flatMap((list) => list.map((cue) => cue.text)));
  }
  return texts;
}

test("the committed phonemizer file has its pinned size and SHA-256", () => {
  const file = new Uint8Array(readFileSync(TABLES));
  expect(file.byteLength).toBe(PHONEMIZER_BYTES);
  expect(sha256(file)).toBe(PHONEMIZER_SHA256);
});

test.skipIf(!existsSync(CACHED) && process.env["CI"] === undefined)(
  "the phonemizer file is the extraction of the source, and gives the same phonemes",
  { timeout: 300_000 },
  async () => {
    const full = await source();
    const tables = new Uint8Array(readFileSync(TABLES));
    expect(sha256(phonemizerTables(arrayBuffer(full)))).toBe(sha256(tables));

    const before = await phonemizerOf(arrayBuffer(full));
    const after = await phonemizerOf(arrayBuffer(tables));
    const texts = await cues();
    const words = [...new Set(texts.flatMap((text) => text.split(/\s+/).filter(Boolean)))];
    expect(texts.length).toBeGreaterThan(50);
    for (const text of [...texts, ...words])
      expect({ text, phonemes: after(text) }).toEqual({ text, phonemes: before(text) });
  },
);
