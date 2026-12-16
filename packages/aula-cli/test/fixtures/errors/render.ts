// Prints the rendered diagnostics of each chapter of this fixture project (reading it, then
// drawing it on its estimated narration), then of loading the broken project module, as JSON (a
// list of strings). runner.test.ts runs it under plain Node: Vitest transforms modules, so its stack
// lines and columns would not be the chapter's.
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";

import { AulaVideo, checkTitle, m, readChapter, renderChapter, say } from "@beff/aula";
import {
  estimateNarration,
  narrationScript,
  renderDiagnostic,
  type Diagnostic,
  diagnosticsOf,
  importUserModule,
  initG2p,
  loadEngine,
} from "aula-engine";
import { lazyTex } from "aula-engine/node";
import type { LogCapability } from "../../../src/capabilities.ts";
import type { FsCapability } from "aula-voice/node";
import { testFs } from "../capabilities.ts";
import { host, loadVideo } from "../../../src/video.ts";
import { printDiagnostics } from "../../../src/problems.ts";
import badTitle from "./bad-title.ts";
import errors from "./index.ts";
import { theme } from "./theme.ts";
import { resolvedVideo } from "../../test-inputs.ts";

await loadEngine();
await initG2p();
lazyTex();
const ROOT = fileURLToPath(new URL("../../../../..", import.meta.url));
let printed: string[] = [];
const capabilities = Capabilities.create<FsCapability | LogCapability>({
  fs: testFs,
  log: { out: (line) => void printed.push(line), write: () => undefined, err: () => undefined },
});
const h = host(capabilities, ROOT);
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
            narrationScript({ titleParts: alone.titleParts, theme: m.theme, language: alone.language }, [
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
const loaded = await importUserModule(() => loadVideo(capabilities, ROOT, broken));
out.push(loaded._tag === "Right" ? "loaded" : diagnosticsOf(loaded.left, h).map(renderDiagnostic).join("\n"));
// The title's pronounce problems, as `aula check` gives them for the project.
out.push(await text(checkTitle(await resolvedVideo(badTitle), { host: h })));
console.log(JSON.stringify(out));
