// Kokoro's token table in the code (packages/aula-narration/src/vocab.ts) is `model.vocab` of
// Kokoro v1.0's `tokenizer.json` at its pinned revision. The test downloads the file (about 4 KB),
// so it runs in CI; outside CI it skips.
import { expect, test } from "vitest";

import { KOKORO_VOCAB, TOKEN_TABLE } from "../aula-narration/src/vocab.ts";

test.skipIf(process.env["CI"] === undefined)("the token table is the pinned tokenizer.json", async () => {
  const response = await fetch(TOKEN_TABLE.url);
  expect(response.ok).toBe(true);
  const json: unknown = await response.json();
  expect(json).toHaveProperty("model.vocab", Object.fromEntries(KOKORO_VOCAB));
});
