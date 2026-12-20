// The core wasm modules of the engine, as imports of a Cloudflare Worker: Wrangler compiles each
// `.wasm` file to a `WebAssembly.Module` with its CompiledWasm rule. A Worker gives the map to
// `engineClient`, which needs no file system and no assets capability (aula-cloud-worker's diff of
// two snapshots). The files are the same ones that `CORE` of capability.ts names.
import { CORE } from "./capability.ts";
import core from "./generated/aula.core.wasm";
import core2 from "./generated/aula.core2.wasm";
import core3 from "./generated/aula.core3.wasm";
import core4 from "./generated/aula.core4.wasm";
import core5 from "./generated/aula.core5.wasm";
import core6 from "./generated/aula.core6.wasm";
import core7 from "./generated/aula.core7.wasm";
import core8 from "./generated/aula.core8.wasm";
import type { EngineModules } from "./load.ts";

/** The compiled core modules of the engine, by the href of each URL of `CORE`. */
export function workerEngineModules(): EngineModules {
  return {
    [CORE["aula.core.wasm"]?.href ?? "aula.core.wasm"]: core,
    [CORE["aula.core2.wasm"]?.href ?? "aula.core2.wasm"]: core2,
    [CORE["aula.core3.wasm"]?.href ?? "aula.core3.wasm"]: core3,
    [CORE["aula.core4.wasm"]?.href ?? "aula.core4.wasm"]: core4,
    [CORE["aula.core5.wasm"]?.href ?? "aula.core5.wasm"]: core5,
    [CORE["aula.core6.wasm"]?.href ?? "aula.core6.wasm"]: core6,
    [CORE["aula.core7.wasm"]?.href ?? "aula.core7.wasm"]: core7,
    [CORE["aula.core8.wasm"]?.href ?? "aula.core8.wasm"]: core8,
  };
}
