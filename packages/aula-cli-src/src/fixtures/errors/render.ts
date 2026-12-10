// Prints the rendered diagnostics of each chapter of this fixture project (reading it, then
// drawing it on its estimated narration), then of loading the broken project module, as JSON (a
// list of strings). runner.test.ts runs it under plain Node: Vitest transforms modules, so its stack
// lines and columns would not be the chapter's.
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";

import { checkTitle, AulaVideo, readChapter, renderChapter, say } from "@beff/aula-core";
import { estimateNarration, narrationScript, renderDiagnostic, type Diagnostic } from "@beff/aula-core/text";
import type { FsCapability, LogCapability } from "../../capabilities.ts";
import { host, loadVideo } from "../../video.ts";
import { diagnosticsOf, printDiagnostics } from "../../problems.ts";
import { importUserModule, initG2p, loadEngine, loadTex } from "@beff/aula-core/run";
import badTitle from "./bad-title.ts";
import errors from "./index.ts";
import { theme } from "./theme.ts";

await loadEngine();
await initG2p();
await loadTex();
const ROOT = fileURLToPath(new URL("../../../../..", import.meta.url));
let printed: string[] = [];
const capabilities = Capabilities.create<FsCapability | LogCapability>({
  fs: { ...fs, existsSync, statSync, readFileSync },
  log: { out: (line) => void printed.push(line), write: () => undefined, err: () => undefined },
});
const h = host(capabilities, ROOT);
/** The diagnostics as the CLI prints them, with their source lines. */
async function text(diagnostics: readonly Diagnostic[]): Promise<string> {
  printed = [];
  await printDiagnostics(capabilities, ROOT, diagnostics);
  return printed.join("\n");
}
const out: string[] = [];
for (const chapter of errors.chapters) {
  const alone = AulaVideo({ id: "errors", music: false, title: say`Errors`, theme, chapters: [chapter] });
  const read = readChapter(alone, 1, { host: h });
  const result =
    read.value === undefined
      ? read
      : renderChapter(alone, 1, {
          host: h,
          narration: estimateNarration(
            narrationScript(
              { titleParts: alone.titleParts, pauseBetweenParagraphsSeconds: 2, pauseBetweenSentencesSeconds: 1 },
              [read.value],
            )[1] ?? [],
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
out.push(await text(checkTitle(badTitle, { host: h })));
console.log(JSON.stringify(out));
