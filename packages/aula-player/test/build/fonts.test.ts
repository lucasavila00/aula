// The fonts of a project on the web app's path (#886): the build worker (`buildHost`) asks the page
// for the font files as bytes, and runs a chapter again until it has them. The test drives the
// real `buildHost` with two examples: the page gives the bundle of the example, as
// `aula build` makes it, and the files from the disk, and a fake narrator gives the speech of each sentence. Each chapter that the build draws must
// be the scene of `aula export` (`renderChapter`) on the same clock, bit for bit.

import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import { renderChapter, resolveChapters, videoRun } from "@beff/aula";
import {
  isAssetFile,
  narrationScript,
  videoScript,
  getEngine,
  type Sentence,
  type SentenceSpeech,
  type TexCapability,
  type AssetsCapability,
  type RunStorageCapability,
} from "aula-engine";
import type { VideoScript } from "aula-engine/contract";
import {
  bundleRepository,
  declaredEntryTree,
  type EsbuildCapability,
  loadBuiltVideos,
  REPOSITORY_ENTRY,
  type Tree,
  type RepositoryBundle,
  type RepositoryFiles,
  bundledRepositoryHost,
} from "aula-project";
import { narrateScript } from "aula-voice";
import { plainFrames, texts } from "aula-video";
import type { FsCapability } from "aula-voice/program";
import { writtenBundle } from "aula-project/program";

import type { NarratorAnswer, NarratorRequest } from "../../src/narrator/protocol.ts";
import { type BuildWorkerIo, buildHost } from "../../src/build/host.ts";
import { portNarrator } from "../../src/narrator/port.ts";
import { manifestText } from "../fixtures/manifest.ts";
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
/** Vitest finds the provided packages (vitest.config.ts). */
const link = (code: string): string => code;

/** The name of the manifest of the bundle. */
const MANIFEST = "aula-bundle-0a1b2c3d.json";
/** The name of the narration script of the bundle. */
const SCRIPT = "script-0a1b2c3d.json";

const isFile = (full: string): boolean => existsSync(full) && statSync(full).isFile();

/** The example `fixtures/<name>`: its files on the disk, and the files that the page has of it. */
function exampleOf(name: string) {
  /** The path on disk of `file`, a path from the example folder. The packages are those of `fixtures/`. */
  const diskPath = (file: string): string =>
    path.join(file.startsWith("node_modules/") ? path.join(ROOT, "fixtures") : path.join(ROOT, "fixtures", name), file);

  /** The bytes of the file of the example at `file`. */
  const mediaOf = (file: string) => {
    const full = diskPath(file);
    return isFile(full) ? { size: statSync(full).size, read: () => new Uint8Array(readFileSync(full)) } : undefined;
  };

  /** The files of the example on the disk, by paths from the repository root, with the theme of
   * its repository (`fixtures/theme.ts`) as `theme.ts`, as the repository's `aula.json` declares it. */
  const files: Tree = {
    read: async (file) => {
      const full = file === "theme.ts" ? path.join(ROOT, "fixtures/theme.ts") : diskPath(file);
      return isFile(full) ? fs.readFile(full, "utf8") : null;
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

  /** The page's files: the site list with the one video of the example, its bundle at the site
   * root (its manifest names the entry file of the built bundle, the script and each imported file,
   * as `aula build` writes it), and the bytes of a media file from the disk. `asked` gets the path of
   * each media file read. */
  const pageFiles = (
    bundle: RepositoryBundle,
    script: VideoScript,
    inputs: readonly string[],
    asked: string[],
  ): RepositoryFiles => ({
    videos: () => Promise.resolve({ aula: "0.34.0", videos: [{ id: name, bundle: "", manifest: MANIFEST }] }),
    file: async (_video, file) => {
      if (file === MANIFEST) {
        const media = Object.fromEntries(inputs.filter(isAssetFile).map((input) => [input, `media/${input}`]));
        return new TextEncoder().encode(
          manifestText({
            code: { formulas: { chapters: false, thumbnail: false }, script: SCRIPT, entry: bundle.entry },
            media,
          }),
        );
      }
      if (file === SCRIPT) return new TextEncoder().encode(JSON.stringify(script));
      const at = file.slice("media/".length);
      asked.push(at);
      return new Uint8Array(await fs.readFile(diskPath(at)));
    },
  });

  return { mediaOf, tree, pageFiles };
}

/** A silent speech of `sentence`: 0.25 seconds for each word. */
const speechOf = ({ words }: Sentence): SentenceSpeech => {
  const word = 0.25 * getEngine(tested).catalog.sampleRate;
  return { samples: new Float32Array(words.length * word), words: Uint32Array.from(words, (_, i) => i * word) };
};

/** A narrator on `port` that gives the speech of each sentence. */
function fakeNarrator(port: MessagePort): void {
  port.addEventListener("message", (event: MessageEvent<NarratorRequest>) => {
    const request = event.data;
    if (request.kind !== "speak") throw new Error("the video has no prebuilt voice");
    const reply: NarratorAnswer = { kind: "speech", id: request.id, speech: speechOf(request.sentence) };
    port.postMessage(reply);
  });
  port.start();
}

test.each([
  {
    name: "video-fonts",
    read: [
      "fonts/NotoSansMono-Regular.ttf",
      "fonts/NotoSerif-Bold.ttf",
      "fonts/NotoSerif-Italic.ttf",
      "fonts/NotoSerif-Regular.ttf",
    ],
  },
  // Its words have a reading in words: the web build draws them as written.
  { name: "video-lexicon", read: [] },
])(
  "the web build of fixtures/$name fetches its files and draws the scenes of aula export",
  {
    timeout: 240_000,
  },
  async ({ name, read }) => {
    const { mediaOf, tree, pageFiles } = exampleOf(name);
    await using _run = await videoRun(await pageEngine());
    const scratch = await fs.mkdtemp(path.join(os.tmpdir(), "aula-fonts-web-"));
    const asked: string[] = [];
    const scenes = new Map<number, Uint8Array>();
    const errors: string[] = [];
    let count = 0;
    let building = true;
    const channel = new MessageChannel();
    fakeNarrator(channel.port2);
    const programCapabilities = Capabilities.create<
      AssetsCapability | EsbuildCapability | FsCapability | RunStorageCapability | TexCapability
    >({
      ...tested,
      esbuild: () => import("esbuild-wasm"),
      fs: { ...fs, existsSync, statSync, readFileSync, realpathSync },
    });
    const bundled = await bundleRepository(programCapabilities, tree, name, REPOSITORY_ENTRY);
    if (bundled._tag === "Left") throw new Error(bundled.left.map((d) => d.message).join("\n"));
    const bundle = bundled.right.bundle;

    // The commands read the project from the disk: its script is a file of the bundle.
    const capabilities = programCapabilities;
    const exportModules = await writtenBundle(
      capabilities,
      path.join(scratch, "export"),
      bundle.files,
      link,
      (url) => import(/* @vite-ignore */ url),
    );
    const disk = bundledRepositoryHost(await plainFrames(capabilities), mediaOf);
    const loaded = await loadBuiltVideos(capabilities, bundle, disk, exportModules, true);
    if (loaded._tag === "Left") throw new Error(loaded.left.map((d) => d.message).join("\n"));
    const video = loaded.right.videos[0];
    if (video == null) throw new Error("the bundle has no video");
    const project = await resolveChapters(video);
    const script = narrationScript(tested, project, texts(project, disk));
    const send = buildHost(
      Capabilities.create<BuildWorkerIo>({
        ...tested,
        clock: stillClock,
        repository: pageFiles(bundle, videoScript(script), bundled.right.inputs, asked),
        stage: () => undefined,
        // The files of the bundle, written as the commands write them.
        modules: await writtenBundle(
          programCapabilities,
          path.join(scratch, "bundle"),
          bundle.files,
          link,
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
          if (chapter?.scene) scenes.set(index, new Uint8Array(chapter.scene.bytes));
        }
      },
      () => undefined,
      { picked: null },
    );

    // The build draws the chapter at the place and the next one; a seek draws the last one.
    send({ kind: "watch", watch: 1, name });
    await expect.poll(() => scenes.has(0) && scenes.has(1) && !building, { timeout: 120_000 }).toBe(true);
    const last = script.length - 1;
    send({ kind: "seek", name, place: { chapter: last, seconds: 0 } });
    await expect.poll(() => scenes.has(last) && !building, { timeout: 120_000 }).toBe(true);
    expect(errors).toEqual([]);
    expect(count).toBe(script.length);

    // The build asked for these files, and for no other file.
    expect([...new Set(asked)].toSorted()).toEqual(read);

    // aula export: the same project from the disk, on the same speech of each cue.
    const spoken = await narrateScript(
      tested,
      (sentence) => Promise.resolve(speechOf(sentence)),
      script,
      () => undefined,
    );
    spoken.forEach(({ narration }, index) => {
      const drawn = renderChapter(project, index, { host: disk, narration, voice: "aula/george" });
      if (drawn.value == null) throw new Error(drawn.diagnostics.map((d) => d.message).join("\n"));
      expect(scenes.get(index), `chapter ${String(index)}`).toEqual(new Uint8Array(drawn.value.scene.bytes));
    });

    channel.port1.close();
    await fs.rm(scratch, { recursive: true, force: true });
  },
);
