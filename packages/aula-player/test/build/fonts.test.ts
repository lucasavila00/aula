// The fonts of a project on the web app's path (#886): the build worker (`buildHost`) asks the page
// for the font files as bytes, and runs a chapter again until it has them. The test drives the
// real `buildHost` with `fixtures/video-fonts`: the page gives the bundle of the example, as
// `aula web` makes it, and the files from the disk, and a fake narrator gives the clock of each cue. Each chapter that the build draws must
// be the scene of `aula export` (`renderChapter`) on the same clock, bit for bit.

import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { Capabilities } from "@beff/diy";
import * as esbuild from "esbuild-wasm";
import { expect, test } from "vitest";

import { renderChapter, runEngine } from "@beff/aula";
import { narrationScript, type ScriptCue, type EngineCapability } from "aula-engine";
import { bundleWorkspace, declaredEntryTree, ROOT_ENTRY, type Tree, type WorkspaceBundle } from "aula-project";
import { timeChapter, type Timing } from "aula-voice";
import { texts } from "aula-video";
import type { FsCapability } from "aula-voice/node";
import { host, loadVideo, writtenBundle } from "aula-project/node";

import type { NarratorAnswer } from "../../src/narrator/protocol.ts";
import { buildHost } from "../../src/build/host.ts";
import type { FilesAnswer, FilesQuestion, FromBuild, ToBuild } from "../../src/build/protocol.ts";

/** The engine of the tests. */
const engine = runEngine();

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

/** The files of the example on the disk, by paths from the workspace root, with the theme of
 * its root (`fixtures/theme.ts`) as `theme.ts`, as the root's `aula.json` declares it. */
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

/** The tree of the example with the entry module of its root: the video, and the root's theme. */
const tree = declaredEntryTree(files, {
  file: "aula.json",
  entryWritten: "./index.ts",
  themeWritten: "./theme.ts",
  entryPath: "index.ts",
  themePath: "theme.ts",
  language: "en",
  warningsAreErrors: false,
});

/** The page's answer to a question of the build worker: the prebuilt bundle of the example (as
 * `aula web` serves it), or the bytes of a file from the disk. */
async function answer(question: FilesQuestion, bundle: WorkspaceBundle, asked: string[]): Promise<FilesAnswer> {
  if (question.kind === "bundle") return { kind: "bundle", result: { _tag: "Right", right: bundle } };
  asked.push(question.path);
  const full = diskPath(question.path);
  return { kind: "bytes", bytes: isFile(full) ? new Uint8Array(await fs.readFile(full)) : null };
}

/** The fake narrator's clock of a cue: 0.25 seconds for each word. */
const RATE = 24_000;
const clock = (words: readonly string[]): Timing => ({
  samples: words.length * RATE * 0.25,
  sampleRate: RATE,
  sentences: null,
  words: words.map((_, i) => i * RATE * 0.25),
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
      sentences: null,
      words: timing.words ?? [],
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
    const scratch = await fs.mkdtemp(path.join(os.tmpdir(), "aula-fonts-web-"));
    const asked: string[] = [];
    const scenes = new Map<number, Uint8Array>();
    const errors: string[] = [];
    let count = 0;
    let building = true;
    const { promise: listed, resolve: list } = Promise.withResolvers<Extract<FromBuild, { kind: "listed" }>>();
    const channel = new MessageChannel();
    fakeNarrator(channel.port2);
    const bundled = await bundleWorkspace(esbuild, tree, NAME, ROOT_ENTRY);
    if (bundled._tag === "Left") throw new Error(bundled.left.map((d) => d.message).join("\n"));
    const bundle = bundled.right.bundle;

    const send = buildHost({
      getEngine: () => Promise.resolve(runEngine()),
      post: (message) => {
        switch (message.kind) {
          case "files":
            void answer(message.question, bundle, asked).then((given) => {
              const reply: ToBuild = { kind: "files", id: message.id, answer: given };
              send(reply);
            });
            return;
          case "listed":
            list(message);
            return;
          case "state":
            building = message.state.building;
            count = message.count;
            errors.push(...message.state.errors.map((e) => e.message));
            for (const [index, chapter] of message.chapters) {
              if (chapter?.scene) scenes.set(index, new Uint8Array(chapter.scene));
            }
            return;
          default:
            return;
        }
      },
      // The files of the bundle, written with the provided packages, as `aula site` writes them.
      modules: await writtenBundle(
        Capabilities.create<EngineCapability | FsCapability>({
          getEngine: () => Promise.resolve(runEngine()),
          fs: { ...fs, existsSync, statSync, readFileSync },
        }),
        path.join(scratch, "bundle"),
        bundle.files,
        {
          "@beff/aula": import.meta.resolve("@beff/aula"),
          "@beff/aula-method": pathToFileURL(path.join(ROOT, "packages/aula-method/src/index.ts")).href,
        },
        (url) => import(/* @vite-ignore */ url),
      ),
      music: { stems: () => Promise.reject(new Error("the example has no music")) },
      narrator: channel.port1,
      voices: { picked: null },
      workers: { aulaVoice: 4, phonon: 1 },
      sendSlides: () => undefined,
      now: () => 0,
    });

    send({ kind: "list", id: 1 });
    // A root video: a series of one, with its count of chapters.
    expect((await listed).videos).toMatchObject({
      _tag: "Right",
      right: {
        root: "video",
        title: "Project Fonts",
        series: [
          {
            id: NAME,
            title: "Project Fonts",
            videos: [{ id: NAME, title: "Project Fonts", chapters: 2, views: ["video", "article", "slides"] }],
          },
        ],
      },
    });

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
    const capabilities = Capabilities.create<EngineCapability | FsCapability>({
      getEngine: () => Promise.resolve(runEngine()),
      fs: { ...fs, existsSync, statSync, readFileSync },
    });
    const project = await loadVideo(
      capabilities,
      (url) => import(/* @vite-ignore */ url),
      ROOT,
      path.dirname(FIXTURE),
      [],
      undefined,
      path.basename(FIXTURE),
    );
    const disk = host(capabilities, engine, ROOT, []);
    const script = narrationScript(engine, project, texts(project, disk));
    expect(script.length).toBe(count);
    script.forEach((cues: ScriptCue[], index) => {
      const narration = timeChapter(
        engine,
        cues,
        cues.map((cue) => clock(cue.words)),
      );
      const drawn = renderChapter(project, index, { host: disk, narration });
      if (drawn.value == null) throw new Error(drawn.diagnostics.map((d) => d.message).join("\n"));
      expect(scenes.get(index), `chapter ${String(index)}`).toEqual(new Uint8Array(drawn.value.scene));
    });

    channel.port1.close();
    await fs.rm(scratch, { recursive: true, force: true });
  },
);
