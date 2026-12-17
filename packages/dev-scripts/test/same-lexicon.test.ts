// The project lexicon (#483) and `pronounce` give the same phonemes in the CLI and in the browser.
// Both read the lexicon from the project module (`theme.narration.lexicon`), and the engine puts
// each word of it in the spoken text of the script: in each `say`, in the title and in each
// heading (#491). The title and the heading of the example are a `say` with `pronounce` (#499).
// This test loads one example as each one does:
// - the CLI: `loadVideo` (Node's `import()`) and `checkTimed`;
// - the browser (`aula web`, the Pages build): `loadVideos` with the esbuild bundles of the app,
//   then the project's `script`.
// The spoken text of each cue, and so its phonemes, must be the same.

import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { Capabilities } from "@beff/diy";
import * as esbuild from "esbuild-wasm";
import { expect, test } from "vitest";

import {
  getG2pMemoized,
  narrationScript,
  phonemize,
  type ScriptCue,
  type TexCapability,
  words,
  type AssetsCapability,
  type RunStorageCapability,
} from "aula-engine";
import { plainFrames } from "../../aula-video/src/frames.ts";
import { checkTimed, orderCheck } from "../../aula-video/src/check.ts";
import { loadProject, loadVideos, workspaceHost } from "aula-project";
import { writtenBundle } from "aula-project/node";
import type { FsCapability } from "aula-voice/node";
import { host, loadVideo } from "../../aula-cli/src/video.ts";
import { importUserModule } from "../../aula-cli/src/load-user.ts";
import type { LoadUserModuleCapability } from "../../aula-cli/src/capabilities.ts";
import { recommendedVoice, videoRun } from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";

/** The root bag of a test. */
const tested = await nodeEngine();

/** The engine of the tests. */
const engine = await getG2pMemoized(await nodeEngine());

const ROOT = fileURLToPath(new URL("../../..", import.meta.url)).replace(/\/$/, "");
const FIXTURE = "fixtures/video-lexicon";
const DISK = Capabilities.create<
  AssetsCapability | FsCapability | RunStorageCapability | LoadUserModuleCapability | TexCapability
>({
  ...tested,
  fs: { ...fs, existsSync, statSync, readFileSync },
  loadUserModule: (url) => importUserModule(tested, url),
});

/** The cues of the CLI's script. */
async function cli(): Promise<ScriptCue[][]> {
  const project = await loadVideo(DISK, ROOT, path.join(ROOT, path.dirname(FIXTURE)), path.basename(FIXTURE));
  const files = host(DISK, engine, ROOT);
  const { checked } = await checkTimed(
    DISK,
    project,
    files,
    null,
    () => Promise.resolve(),
    () => Promise.resolve(),
    [],
  );
  expect((await orderCheck(DISK, project, checked, new Map())).findings).toEqual([]);
  return narrationScript(engine, project, checked.texts);
}

/** The cues of the browser's script: the page's load of a folder with this one
 * project, with the esbuild bundles that it imports. */
async function browser(): Promise<ScriptCue[][]> {
  await using modulesFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-lexicon-"));
  const modules = modulesFolder.path;
  const parent = path.join(ROOT, path.dirname(FIXTURE));
  const at = (file: string): string => path.join(parent, file);
  const files = {
    name: () => Promise.resolve(path.basename(parent)),
    // The `aula.json` of the parent folder, with this one video as its entry.
    read: async (file: string) =>
      file === "aula.json"
        ? JSON.stringify({
            ...JSON.parse(await fs.readFile(at(file), "utf8")),
            entry: `./${path.basename(FIXTURE)}/index.ts`,
          })
        : existsSync(at(file))
          ? fs.readFile(at(file), "utf8")
          : null,
    list: async (sub: string) => {
      if (sub === "") return [path.basename(FIXTURE)];
      if (!existsSync(at(sub))) return [];
      const entries = await fs.readdir(at(sub), { withFileTypes: true });
      return entries.filter((e) => e.isDirectory()).map((e) => e.name);
    },
    watch: () => undefined,
  };
  const source = (file: string): string => pathToFileURL(path.join(ROOT, file)).href;
  // The packages that the page provides, from their sources.
  const player = {
    "@beff/aula": source("packages/aula/src/index.ts"),
    "@beff/aula-method": source("packages/aula-method/src/index.ts"),
  };
  const loaded = await loadVideos(
    DISK,
    files,
    workspaceHost(await plainFrames(tested)),
    (bundle) => writtenBundle(DISK, modules, bundle.files, player, (url) => import(url)),
    esbuild,
    recommendedVoice,
  );
  if (loaded._tag === "Left") throw new Error(loaded.left.map((d) => d.message).join("\n"));
  const [video] = loaded.right.videos;
  if (video == null) throw new Error(`${FIXTURE} has no video`);
  const opened = await loadProject(engine, video, workspaceHost(await plainFrames(tested)));
  if (opened._tag === "Left") throw new Error(opened.left.map((d) => d.message).join("\n"));
  const project = opened.right;
  const script = project.script();
  if (script._tag === "Left") throw new Error(script.left.map((d) => d.message).join("\n"));
  return script.right.script;
}

/** The spoken text of each cue. */
const spoken = (script: ScriptCue[][]): string[][] => script.map((cues) => cues.map((c) => c.words.join(" ")));

/** The word notes of `aula check` on a script (the engine's model of a check of no chapter), with
 * no place: each one names the files in its way. */
const notes = (script: ScriptCue[][]): string[] =>
  engine.engine
    .videoCheck([], {
      name: "",
      title: "",
      storyboard: "",
      voice: "aula/aula",
      findings: [],
      titleCard: { read: [], rules: [], timing: [], unspoken: [] },
      targets: [],
      script,
      language: "en",
      wordData: true,
      warningsAreErrors: false,
      openMovesAreErrors: false,
    })
    .notes.filter((n) => n.kind !== "provider")
    .map((n) => `${n.kind} ${n.word} ${String(n.uses)}: ${n.reading}`);

/** The script with no reading from `pronounce` or the video lexicon. */
const written = (script: ScriptCue[][]): ScriptCue[][] =>
  script.map((cues) => cues.map((c) => ({ ...c, words: words(engine, c.text) })));

test("the CLI and the browser give the same phonemes for the video lexicon and pronounce", async () => {
  await using run = await videoRun(await nodeEngine());
  const [nodeCues, browserCues] = [await cli(), await browser()];
  const [inNode, inBrowser] = [spoken(nodeCues), spoken(browserCues)];
  expect(inBrowser).toEqual(inNode);
  const paragraphs = inNode[1]?.slice(1) ?? [];
  // The project's words, the kit's words, and a pronounce that comes before the lexicon.
  expect(paragraphs.join(" ")).toContain("[Aula](/ˈWlə/)");
  expect(paragraphs.join(" ")).toContain(`[Mobject](/${phonemize(engine, "M object", {})}/)`);
  expect(paragraphs.join(" ")).toContain(`[GB](/${phonemize(engine, "gigabytes", {})}/)`);
  // The title and the heading are spoken with the lexicon too (#491), and with their pronounce
  // words (#499).
  const red = `[read](/${phonemize(engine, "red", {})}/)`;
  expect(inNode[0]).toEqual([`The lexicon of [aula](/ˈWlə/), ${red} aloud.`]);
  expect(inNode[1]?.[0]).toBe(`How a [Mobject](/${phonemize(engine, "M object", {})}/) is ${red}.`);
  expect(inBrowser.flat().map((t) => phonemize(engine, t, {}))).toEqual(
    inNode.flat().map((t) => phonemize(engine, t, {})),
  );
  // The notes of `aula check` (#495) come from the script, so they are the same too. The lexicon
  // decides each unclear word of this example: without it, the words have notes.
  expect(notes(browserCues)).toEqual(notes(nodeCues));
  expect(notes(nodeCues)).toEqual([]);
  expect(notes(written(browserCues))).toEqual(notes(written(nodeCues)));
  expect(notes(written(nodeCues)).map((n) => n.split(":")[0])).toEqual([
    "unknown aula 3",
    "unknown Mobject 3",
    "ambiguous GB 1",
  ]);
});
