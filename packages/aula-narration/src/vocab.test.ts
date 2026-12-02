// The token table in the code is Kokoro v1.0's `tokenizer.json` at its pinned revision. The test
// downloads the file (about 4 KB), so it runs in CI; outside CI it skips.
import { expect, test } from "vitest";

import { KOKORO_VOCAB, TOKEN_TABLE } from "./vocab.ts";

test.skipIf(process.env["CI"] === undefined)("the token table is the pinned tokenizer.json", async () => {
  const response = await fetch(TOKEN_TABLE.url);
  expect(response.ok).toBe(true);
  // The file is Hugging Face's: only its vocabulary is read, as the tokenizer reads it.
  const json = (await response.json()) as { model: { vocab: Record<string, number> } };
  expect(Object.fromEntries(KOKORO_VOCAB)).toEqual(json.model.vocab);
});
