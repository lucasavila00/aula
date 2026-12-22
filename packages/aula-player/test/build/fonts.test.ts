// The fonts of a project on the web app's path (#886): the build worker (`buildHost`) asks the page
// for the font files as bytes, and runs a chapter again until it has them. The test drives the
// real `buildHost` with `fixtures/video-fonts`: the page gives the bundle of the example, as
// `aula dev` makes it, and the files from the disk, and a fake narrator gives the clock of each cue. Each chapter that the build draws must
// be the scene of `aula export` (`renderChapter`) on the same clock, bit for bit.

import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { Capabilities } from "@beff/diy";
import * as esbuild from "esbuild-wasm";
import { expect, test } from "vitest";

import { renderChapter, resolveChapters, videoRun } from "@beff/aula";
import {
  narrationScript,
  type ScriptCue,
  type TexCapability,
  type AssetsCapability,
  type RunStorageCapability,
} from "aula-engine";
import {
  bundleWorkspace,
  declaredEntryTree,
  loadBuiltVideos,
  REPOSITORY_ENTRY,
  type Tree,
  type WorkspaceBundle,
  type WorkspaceFiles,
  workspaceHost,
} from "aula-project";
import { timeChapter, type Timing } from "aula-voice";
import { plainFrames, texts } from "aula-video";
import type { FsCapability } from "aula-voice/program";
import { writtenBundle } from "aula-project/program";

import type { NarratorAnswer } from "../../src/narrator/protocol.ts";
import { type BuildWorkerIo, buildHost } from "../../src/build/host.ts";
import { portNarrator } from "../../src/narrator/port.ts";
import { pageEngine } from "aula-engine/test";

/** The root bag of a test. */
const tested = await pageEngine();

/** The clock of the tests: the time stands still. */
const stillClock = {
  now: () => 0,
  wall: () => 0,
  timeout: () => new AbortController().signal,
  pause: () => Promise.resolve(),
  after: () => ({ [Symbol.dispose]: () => undefined }),
};

const ROOT = fileURLToPath(new URL("../../../..", import.meta.url));
const FIXTURE = path.join(ROOT, "fixtures/video-fonts");
const NAME = "video-fonts";

/** The path on disk of `file`, a path from the workspace root (the example folder). A path in
 * `node_modules/` is looked for in each folder up from the example, as Node does. */
function diskPath(file: string): string {
  if (!file.startsWith("node_modules/")) return path.join(FIXTURE, file);
  for (let dir = FIXTURE; ; dir = path.dirname(dir)) {
    const found = path.join(dir, file);
    const pkg = file.split("/").slice(0, file.startsWith("node_modules/@") ? 3 : 2);
    if (existsSync(path.join(dir, ...pkg)) || dir === path.dirname(dir)) return found;
  }
}

const isFile = (full: string): boolean => existsSync(full) && statSync(full).isFile();

/** The bytes of the file of the example at `file`. */
const mediaOf = (file: string) => {
  const full = diskPath(file);
  return isFile(full) ? { size: statSync(full).size, read: () => new Uint8Array(readFileSync(full)) } : undefined;
};

/** The files of the example on the disk, by paths from the workspace root, with the theme of
 * its repository (`fixtures/theme.ts`) as `theme.ts`, as the repository's `aula.json` declares it. */
const files: Tree = {
  read: async (file) => {
    const full = file === "theme.ts" ? path.join(ROOT, "fixtures/theme.ts") : diskPath(file);
    return isFile(full) ? fs.readFile(full, "utf8") : null;
  },
  list: async (folder) => {
    const full = diskPath(folder);
    if (!existsSync(full)) return [];
    const entries = await fs.readdir(full, { withFileTypes: true });
    return entries.filter((e) => e.isDirectory()).map((e) => e.name);
  },
};

/** The tree of the example with the entry module of its repository: the video, and the repository's
 * theme. */
const tree = declaredEntryTree(files, {
  file: "aula.json",
  entryWritten: "./index.ts",
  themeWritten: "./theme.ts",
  entryPath: "index.ts",
  themePath: "theme.ts",
  language: "en",
  warningsAreErrors: false,
});

/** The name of the manifest of the bundle. */
const MANIFEST = "aula-bundle-0a1b2c3d.json";

/** The page's files: the site list with the one video of the example, its bundle at the site
 * root (its manifest names the entry file of the prebuilt bundle and each input as a media file,
 * as `aula dev` serves it), and the bytes of a media file from the disk. `asked` gets the path of
 * each media file read. */
const pageFiles = (bundle: WorkspaceBundle, inputs: readonly string[], asked: string[]): WorkspaceFiles => ({
  videos: () =>
    Promise.resolve({
      _tag: "Right",
      right: { aula: "0.34.0", videos: [{ id: NAME, bundle: "", manifest: MANIFEST }] },
    }),
  file: async (_video, file) => {
    if (file === MANIFEST) {
      const manifest = {
        format: 2,
        aula: "0.34.0",
        entry: bundle.entry,
        media: Object.fromEntries(inputs.map((input) => [input, `media/${input}`])),
      };
      return new TextEncoder().encode(JSON.stringify(manifest));
    }
    const at = file.slice("media/".length);
    asked.push(at);
    return new Uint8Array(await fs.readFile(diskPath(at)));
  },
});

/** The fake narrator's clock of a cue: 0.25 seconds for each word. */
const RATE = 24_000;
const clock = (words: readonly string[]): Timing => ({
  samples: words.length * RATE * 0.25,
  sampleRate: RATE,
  sentences: undefined,
  words: Uint32Array.from({ length: words.length }, (_, i) => i * RATE * 0.25),
});

/** A narrator on `port` that gives a silent speech on `clock` for each cue. */
function fakeNarrator(port: MessagePort): void {
  port.addEventListener("message", (event: MessageEvent<{ id: number; words: string[] }>) => {
    const { id, words } = event.data;
    const timing = clock(words);
    const reply: NarratorAnswer = {
      kind: "speech",
      id,
      samples: new Float32Array(timing.samples),
      sampleRate: RATE,
      sentences: undefined,
      words: timing.words,
    };
    port.postMessage(reply);
  });
  port.start();
}

test(
  "the web build of fixtures/video-fonts fetches its font files and draws the scenes of aula export",
  {
    timeout: 240_000,
  },
  async () => {
    await using _run = await videoRun(await pageEngine());
    const scratch = await fs.mkdtemp(path.join(os.tmpdir(), "aula-fonts-web-"));
    const asked: string[] = [];
    const scenes = new Map<number, Uint8Array>();
    const errors: string[] = [];
    let count = 0;
    let building = true;
    const channel = new MessageChannel();
    fakeNarrator(channel.port2);
    const bundled = await bundleWorkspace(esbuild, tree, NAME, REPOSITORY_ENTRY);
    if (bundled._tag === "Left") throw new Error(bundled.left.map((d) => d.message).join("\n"));
    const bundle = bundled.right.bundle;
    const player = {
      "@beff/aula": import.meta.resolve("@beff/aula"),
      "@beff/aula-method": pathToFileURL(path.join(ROOT, "packages/aula-method/src/index.ts")).href,
    };
    const fsCapabilities = Capabilities.create<AssetsCapability | FsCapability | RunStorageCapability | TexCapability>({
      ...tested,
      fs: { ...fs, existsSync, statSync, readFileSync },
    });

    const send = buildHost(
      Capabilities.create<BuildWorkerIo>({
        ...tested,
        clock: stillClock,
        workspace: { open: () => pageFiles(bundle, bundled.right.inputs, asked) },
        stage: () => undefined,
        // The files of the bundle, written with the provided packages, as `aula build` writes them.
        modules: await writtenBundle(
          fsCapabilities,
          path.join(scratch, "bundle"),
          bundle.files,
          player,
          (url) => import(/* @vite-ignore */ url),
        ),
        voice: portNarrator(channel.port1, { aulaVoice: 4, phonon: 1 }),
      }),
      (message) => {
        if (message.kind !== "state") return;
        building = message.state.building;
        count = message.count;
        errors.push(...message.state.errors.map((e) => e.message));
        for (const [index, chapter] of message.chapters) {
          if (chapter?.scene) scenes.set(index, new Uint8Array(chapter.scene));
        }
      },
      () => undefined,
      { picked: null },
    );

    // The build draws the chapter at the place and the next one; a seek draws the last one.
    send({ kind: "watch", watch: 1, name: NAME });
    await expect.poll(() => scenes.has(0) && scenes.has(1) && !building, { timeout: 120_000 }).toBe(true);
    send({ kind: "seek", name: NAME, place: { chapter: 2, seconds: 0 } });
    await expect.poll(() => scenes.has(2) && !building, { timeout: 120_000 }).toBe(true);
    expect(errors).toEqual([]);
    expect(count).toBe(3);

    // The build asked for the four font files, and for no other file.
    expect([...new Set(asked)].toSorted()).toEqual([
      "fonts/NotoSansMono-Regular.ttf",
      "fonts/NotoSerif-Bold.ttf",
      "fonts/NotoSerif-Italic.ttf",
      "fonts/NotoSerif-Regular.ttf",
    ]);

    // aula export: the same project from the disk, on the same clock of each cue.
    const capabilities = fsCapabilities;
    const exportModules = await writtenBundle(
      capabilities,
      path.join(scratch, "export"),
      bundle.files,
      player,
      (url) => import(/* @vite-ignore */ url),
    );
    const disk = workspaceHost(await plainFrames(capabilities), mediaOf);
    const loaded = await loadBuiltVideos(capabilities, bundle, disk, exportModules, true);
    if (loaded._tag === "Left") throw new Error(loaded.left.map((d) => d.message).join("\n"));
    const video = loaded.right.videos[0];
    if (video == null) throw new Error("the bundle has no video");
    const project = await resolveChapters(video);
    const script = narrationScript(tested, project, texts(project, disk));
    expect(script.length).toBe(count);
    script.forEach((cues: ScriptCue[], index) => {
      const narration = timeChapter(
        tested,
        cues,
        cues.map((cue) => clock(cue.words)),
      );
      const drawn = renderChapter(project, index, { host: disk, narration, voice: "aula/george" });
      if (drawn.value == null) throw new Error(drawn.diagnostics.map((d) => d.message).join("\n"));
      expect(scenes.get(index), `chapter ${String(index)}`).toEqual(new Uint8Array(drawn.value.scene));
    });

    channel.port1.close();
    await fs.rm(scratch, { recursive: true, force: true });
  },
);
