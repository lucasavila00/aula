// Prints the rendered diagnostics of each chapter of this fixture project (reading it, then
// drawing it on its estimated narration), then of loading the broken project module, as JSON (a
// list of strings). runner.test.ts runs it under plain Node: Vitest transforms modules, so its stack
// lines and columns would not be the chapter's.
import { fileURLToPath } from "node:url";

import { AulaVideo, checkTitle, m, readChapter, renderChapter, say, videoRun } from "@beff/aula";
import {
  estimateNarration,
  narrationScript,
  renderDiagnostic,
  type Diagnostic,
  diagnosticsOf,
  importUserModule,
  Lazy,
  type LaziesCapability,
  type EngineCapability,
  type G2pCapability,
  type TaggerCapability,
} from "aula-engine";
import { Capabilities } from "@beff/diy";
import { nodeEngine } from "@beff/aula/node";
import type { LogCapability } from "../../../src/capabilities.ts";
import { nodeCapabilities } from "../../../src/node-capabilities.ts";
import { host, loadVideo } from "../../../src/video.ts";
import { printDiagnostics } from "../../../src/problems.ts";
import badTitle from "./bad-title.ts";
import errors from "./index.ts";
import { theme } from "./theme.ts";
import { resolvedVideo } from "../../test-inputs.ts";
import { userCode } from "../../user-code.ts";

let printed: string[] = [];
await using lazies = Lazy.scope();
// The engine of the test helpers (`resolvedVideo`): one engine for the whole run.
const entryBag = Capabilities.create<LaziesCapability | LogCapability>({
  lazies,
  log: {
    out: (line) => void printed.push(line),
    write: () => undefined,
    err: () => undefined,
  },
});
const capabilities = Capabilities.extend(
  Capabilities.extend(entryBag, nodeCapabilities(entryBag)),
  Capabilities.create<EngineCapability | G2pCapability | TaggerCapability>(nodeEngine()),
);
const engine = await capabilities.getEngine();
await using run = await videoRun(capabilities);
const ROOT = fileURLToPath(new URL("../../../../..", import.meta.url));
const h = host(capabilities, engine, ROOT);
/** The diagnostics as the CLI prints them, with their source lines. */
async function text(diagnostics: readonly Diagnostic[]): Promise<string> {
  printed = [];
  await printDiagnostics(capabilities, ROOT, diagnostics, (line) => capabilities.log.out(line));
  return printed.join("\n");
}
const out: string[] = [];
for (const chapter of errors.chapters) {
  const alone = await resolvedVideo(
    AulaVideo({
      thumbnail: () => import("./thumbnail.ts"),
      id: "errors",
      music: false,
      title: say`Errors`,
      theme,
      chapters: [chapter],
    }),
  );
  const read = readChapter(alone, 1, { host: h });
  const result =
    read.value == null
      ? read
      : renderChapter(alone, 1, {
          host: h,
          narration: estimateNarration(
            engine,
            narrationScript(engine, { titleParts: alone.titleParts, theme: m.theme, language: alone.language }, [
              read.value,
            ])[1] ?? [],
            "en",
          ),
          lint: true,
        });
  out.push(await text(result.diagnostics));
}
// A project module with a wrong default export names the module.
const broken = fileURLToPath(new URL("../broken", import.meta.url));
// The CLI entry reports it as this does.
const loaded = await importUserModule(() => loadVideo(Capabilities.extend(capabilities, userCode()), ROOT, broken));
out.push(
  loaded._tag === "Right"
    ? "loaded"
    : diagnosticsOf(engine, loaded.left, h)
        .map((d) => renderDiagnostic(engine, d))
        .join("\n"),
);
// The title's pronounce problems, as `aula check` gives them for the project.
out.push(await text(checkTitle(await resolvedVideo(badTitle), { host: h })));
console.log(JSON.stringify(out));
