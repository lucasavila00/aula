// Kokoro's token table in the code (packages/aula-narration/src/vocab.ts) is `model.vocab` of
// Kokoro v1.0's `tokenizer.json` at its pinned revision. fixtures/kokoro-tokenizer.json is a copy of
// that file (about 4 KB, Apache-2.0, see fixtures/NOTICE), so the test needs no network. The engine
// includes `kokoro-phonemes.txt`: this file must match the keys of that table (without the pad `$`).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

import { KOKORO_PHONEMES, KOKORO_VOCAB, TOKEN_TABLE } from "../../aula-narration/src/vocab.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const PHONEMES_FILE = join(ROOT, "packages/aula-narration/src/kokoro-phonemes.txt");
const TOKENIZER_FILE = join(ROOT, "packages/dev-scripts/fixtures/kokoro-tokenizer.json");

test("the engine phoneme file is the keys of the token table", () => {
  expect(readFileSync(PHONEMES_FILE, "utf8")).toBe(KOKORO_PHONEMES);
});

test("the token table is the pinned tokenizer.json", () => {
  const bytes = readFileSync(TOKENIZER_FILE);
  expect(createHash("sha256").update(bytes).digest("hex")).toBe(TOKEN_TABLE.sha256);
  const json: unknown = JSON.parse(bytes.toString("utf8"));
  expect(json).toHaveProperty("model.vocab", Object.fromEntries(KOKORO_VOCAB));
});
