// Prints the rendered diagnostics of each chapter of this fixture project (reading it, then
// drawing it on its estimated narration), then of loading the broken project module, as JSON (a
// list of strings). runner.test.ts runs it under plain Node: Vitest transforms modules, so its stack
// lines and columns would not be the chapter's.
import type { LogCapability } from "aula-engine/capability";
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { AulaVideo, checkTitle, m, readChapter, renderChapter, say, videoRun } from "@beff/aula";
import {
  getEngineMemoized,
  estimateNarration,
  narrationScript,
  type Diagnostic,
  diagnosticsOf,
  importUserModule,
  type RunStorageCapability,
  type AssetsCapability,
  type TexCapability,
} from "aula-engine";
import { Capabilities } from "@beff/diy";
import { nodeEngine } from "@beff/aula/node";
import type { FsCapability } from "aula-voice/node";
import { host } from "../../../src/video.ts";
import { pickVideo } from "../../../src/workspace-load.ts";
import badTitle from "./bad-title.ts";
import errors from "./index.ts";
import { theme } from "./theme.ts";
import { resolvedVideo } from "../../test-inputs.ts";
import type { RepositoryModulesCapability } from "../../../src/capabilities.ts";
import { nodeModules } from "../../../src/node-modules.ts";

let printed: string[] = [];
const tested = await nodeEngine();
const capabilities = Capabilities.create<
  AssetsCapability | FsCapability | RepositoryModulesCapability | RunStorageCapability | LogCapability | TexCapability
>({
  ...tested,
  fs: { ...fs, existsSync, statSync, readFileSync },
  repositoryModules: nodeModules,
  log: {
    out: (line) => void printed.push(line),
    write: () => undefined,
    err: () => undefined,
  },
});
await using _run = await videoRun(capabilities);
const ROOT = fileURLToPath(new URL("../../../../..", import.meta.url));
const h = host(capabilities, ROOT);
/** The diagnostics as the CLI prints them. */
async function text(diagnostics: readonly Diagnostic[]): Promise<string> {
  const engine = await getEngineMemoized(capabilities);
  return engine.engine.renderDiagnostics([...diagnostics]).trimEnd();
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
            capabilities,
            narrationScript(capabilities, { titleParts: alone.titleParts, theme: m.theme, language: alone.language }, [
              read.value,
            ])[1] ?? [],
            "en",
          ),
          lint: true,
          voice: "aula/george",
        });
  out.push(await text(result.diagnostics));
}
// A project module with a wrong default export names the module.
const broken = fileURLToPath(new URL("../broken", import.meta.url));
// The CLI entry reports it as this does.
const loaded = await importUserModule(() =>
  pickVideo(capabilities, ROOT, broken, {
    command: "check",
    includeDrafts: false,
    one: true,
    rules: true,
  }),
);
out.push(
  loaded._tag === "Right"
    ? "loaded"
    : (await getEngineMemoized(capabilities)).engine
        .renderDiagnostics(diagnosticsOf(capabilities, loaded.left, h))
        .trimEnd(),
);
// The title's pronounce problems, as `aula check` gives them for the project.
out.push(await text(checkTitle(await resolvedVideo(badTitle), { host: h })));
console.log(JSON.stringify(out));
