// tiny-voca for the CLI, where MLX is not available: the narrator of `@beff/aula-narration/node`
// (ONNX Runtime Web on WebAssembly, the model call of the browser too), with the effects of the
// CLI: the files, the download, and the line that names a download.

import type { Capabilities } from "@beff/diy";
import type { Narrator } from "@beff/aula-narration";
import { createTinyVoca as tinyVoca, type Fetch } from "@beff/aula-narration/node";

import type { FsCapability, LogCapability } from "./capabilities.ts";

/** tiny-voca on WebAssembly, with its model files in `models/`. */
export function createTinyVoca(
  capabilities: Capabilities<FsCapability | LogCapability>,
  fetch: Fetch,
  models: string,
): Narrator {
  return tinyVoca(capabilities, {
    fetch,
    models,
    downloading: (file) => {
      capabilities.log.err(`Downloading ${file} of tiny-voca`);
    },
  });
}
