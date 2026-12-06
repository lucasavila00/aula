// Kokoro's token table in the code (packages/aula-narration/src/vocab.ts) is `model.vocab` of
// Kokoro v1.0's `tokenizer.json` at its pinned revision. The test downloads the file (about 4 KB),
// so it runs in CI; outside CI it skips. The engine includes `kokoro-phonemes.txt`: this file must
// match the keys of that table (without the pad `$`).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

import { KOKORO_PHONEMES, KOKORO_VOCAB, TOKEN_TABLE } from "../aula-narration/src/vocab.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const PHONEMES_FILE = join(ROOT, "packages/aula-narration/src/kokoro-phonemes.txt");

test("the engine phoneme file is the keys of the token table", () => {
  expect(readFileSync(PHONEMES_FILE, "utf8")).toBe(KOKORO_PHONEMES);
});

test.skipIf(process.env["CI"] === undefined)("the token table is the pinned tokenizer.json", async () => {
  const response = await fetch(TOKEN_TABLE.url);
  expect(response.ok).toBe(true);
  const json: unknown = await response.json();
  expect(json).toHaveProperty("model.vocab", Object.fromEntries(KOKORO_VOCAB));
});
