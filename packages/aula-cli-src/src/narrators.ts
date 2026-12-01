// The narrators of the CLI: the narrator that a project names (its model and its voice), on the
// backend of this machine. Each narrator is made once, on its first use.
// - Kokoro v1.0: MLX on Apple Silicon, else ONNX Runtime on the CPU, for `speak`. Its `time` is
//   the duration predictor on the CPU, on every machine (src/kokoro.ts).
// - tiny-voca: ONNX Runtime on the CPU, for `speak` and `time` (src/tiny-voca.ts).

import type { Capabilities } from "@beff/diy";
import type { NarratorName } from "@beff/aula";
import { type Narrator, narratorLabel } from "@beff/aula-narration";

import type { FsCapability, LogCapability, SpawnCapability } from "./capabilities.ts";
import { type Backend, createKokoro } from "./kokoro.ts";
import type { Fetch } from "./models.ts";
import { createTinyVoca } from "./tiny-voca.ts";

/** The narrator of each name, with its model files in `models/`. Kokoro speaks on `kokoro`. */
export function createNarrators(
  capabilities: Capabilities<FsCapability | LogCapability | SpawnCapability>,
  fetch: Fetch,
  models: string,
  kokoro: Backend,
): (name: NarratorName) => Narrator {
  const made = new Map<string, Narrator>();
  return (name) => {
    const key = narratorLabel(name);
    const known = made.get(key);
    if (known) return known;
    const narrator =
      name.model === "kokoro-v1.0"
        ? createKokoro(capabilities, fetch, models, kokoro)
        : createTinyVoca(capabilities, fetch, models, name.voice);
    made.set(key, narrator);
    return narrator;
  };
}
