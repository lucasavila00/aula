import type { LogCapability } from "aula-engine/capability";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import {
  AulaChapter,
  AulaThumbnail,
  AulaVideo,
  m,
  paragraph,
  readChapter,
  renderChapter,
  say,
  show,
  videoRun,
} from "@beff/aula";
import {
  estimateNarration,
  narrationScript,
  type MediaSource,
  type TexCapability,
  type AssetsCapability,
  type RunStorageCapability,
} from "aula-engine";
import type { ThemePart } from "@beff/aula";
import { loadProject, loadVideos, workspaceHost } from "aula-project";
import { writtenBundle } from "aula-project/node";
import { plainFrames } from "aula-video";

import { getRendererMemoized } from "./fixtures/renderer.ts";
import type { FsCapability } from "aula-voice/node";
import { decodePng } from "./png.ts";
import { testFs, lineLog } from "./fixtures/capabilities.ts";
import type { RepositoryModulesCapability } from "../src/capabilities.ts";
import { resolveRepositoryProjects } from "../src/workspace-load.ts";
import { nodeBundler, nodeTree } from "../src/bundler.ts";
import { lazy, resolvedVideo } from "./test-inputs.ts";
import { pageEngine } from "aula-engine/test";
import { nodeModules } from "./fixtures/node-modules.ts";

/** The root bag of a test. */
const tested = await pageEngine();
const render = await getRendererMemoized(tested);

const theme: ThemePart = {
  picture: {
    background: "#000000",
    heading: "#FFFFFF",
    accent: "#FFFF00",
    docked: "#888888",
    headingSize: 52,
    kickerSize: 20,
    dockedSize: 24,
    numberSize: 16,
  },
};

// The still of a move is its end state: the last frame before the next move of the chapter
// starts (also in the next paragraph), or the end of the chapter. The tiles take 8 seconds, and
// their still is after them, not 1.5 seconds in.
test("the still of a move is just before the next move", async () => {
  await using _run = await videoRun(await pageEngine());
  const chapter = AulaChapter({
    id: "tiles",
    heading: say`Tiles`,
    metaphor: "the floor",
    camera: "off",
    timeline: () => [
      paragraph({}, {}),
      say`The tiles arrive one by one, while we count them from the left wall to the right wall of the room.`,
      show`the tiles arrive one by one``8s`((s) => {
        const tiles = Array.from({ length: 8 }, (_, i) => m.Square({ sideLength: 0.5 }).shift([i - 4, 0]));
        s.play(m.LaggedStart(...tiles.map((t) => m.FadeIn(t)), { lagRatio: 1 }));
      }),
      say`Then the floor is done.`,
      show`the floor flashes``25%`,
      paragraph({}, {}),
      say`It holds.`,
      show`the floor dims``25%`,
    ],
  });
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "floors",
      music: false,
      title: say`Floors`,
      theme,
      chapters: [lazy(chapter)],
    }),
  );
  const { value: text } = readChapter(project, 1, {});
  if (text == null) throw new Error("the chapter did not read");
  const estimate = estimateNarration(
    tested,
    narrationScript(tested, { titleParts: project.titleParts, theme: m.theme, language: project.language }, [
      text,
    ])[1] ?? [],
    "en",
  );
  const drawn = renderChapter(project, 1, { narration: estimate, voice: "aula/george" }).value;
  if (drawn == null) throw new Error("the chapter did not draw");
  const { stills } = drawn.timeline;
  for (const still of stills) expect(still.name).toMatch(/^L\d{4}$/);
  expect(stills.map((s) => `${String(s.frame)}: ${s.note}`)).toMatchInlineSnapshot(`
    [
      "589: the tiles arrive one by one",
      "812: the floor flashes",
      "843: the floor dims",
    ]
  `);
});

// `aula build` and the page load a workspace with the real `@beff/aula-method` and no rules, so the
// timeline and still frames computed by the CLI are the page's. The fixture gives a method
// paragraph: its chapter 1 has the same moves and the same stills when loaded as `aula build` loads
// it and as the page loads it from the source import map.
test(
  "aula build and the page give the same timeline and stills with the real method",
  { timeout: 180_000 },
  async () => {
    await using _opened = await videoRun(await pageEngine());
    const fixtures = fileURLToPath(new URL("../../../fixtures", import.meta.url));
    const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
    const capabilities = Capabilities.create<
      | AssetsCapability
      | FsCapability
      | RepositoryModulesCapability
      | RunStorageCapability
      | LogCapability
      | TexCapability
    >({
      ...tested,
      fs: testFs,
      repositoryModules: nodeModules,
      log: lineLog([], null),
    });
    const resolved = await resolveRepositoryProjects(capabilities, fixtures, false);
    if (resolved._tag === "Left") throw new Error(resolved.left.map((d) => d.message).join("\n"));
    const { projects } = resolved.right;
    const siteProject = projects.find((one) => one.id === "bank-funding-and-solvency");
    if (siteProject == null) throw new Error("the bank project did not load");

    const tree = nodeTree(capabilities, fixtures);
    const files = { ...tree, name: () => Promise.resolve(path.basename(fixtures)) };
    const source = (file: string): string => pathToFileURL(path.join(ROOT, file)).href;
    const player = {
      "@beff/aula": source("packages/aula/src/index.ts"),
      "@beff/aula-method": source("packages/aula-method/src/index.ts"),
    };
    const media = (file: string): MediaSource | null | undefined => {
      const at = tree.diskPath(file);
      if (!capabilities.fs.existsSync(at) || !capabilities.fs.statSync(at).isFile()) return undefined;
      return { size: capabilities.fs.statSync(at).size, read: () => new Uint8Array(capabilities.fs.readFileSync(at)) };
    };
    const host = workspaceHost(await plainFrames(capabilities), media);
    await using modulesFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-stills-page-"));
    await using bundler = nodeBundler(() => import("esbuild-wasm"));
    const loaded = await loadVideos(
      capabilities,
      files,
      host,
      (bundle) => writtenBundle(capabilities, modulesFolder.path, bundle.files, player, (url) => import(url)),
      bundler,
    );
    if (loaded._tag === "Left") throw new Error(loaded.left.map((d) => d.message).join("\n"));
    const video = loaded.right.videos.find((one) => one.id === "bank-funding-and-solvency");
    if (video == null) throw new Error("the bank video did not load");
    const page = await loadProject(capabilities, video, host);
    if (page._tag === "Left") throw new Error(page.left.map((d) => d.message).join("\n"));

    const chapterOne = (project: typeof siteProject) => {
      const script = project.script();
      if (script._tag === "Left") throw new Error("the bank script did not read");
      const run = project.render(1, estimateNarration(tested, script.right.script[1] ?? [], "en"), project.narrator);
      if (run._tag === "Left") throw new Error("the bank chapter did not draw");
      return {
        moves: [...run.right.timeline.moves],
        stills: run.right.timeline.paragraphs.map((item) => item.still),
      };
    };
    expect(chapterOne(page.right)).toEqual(chapterOne(siteProject));
  },
);

// The review still of a move is the frame of the scene there with the guide of the safe area. With no
// guides it is the frame itself, as `png` draws it: the guide pixels are absent, and no other pixel
// changes.
test("a still has the pixels of the frame of the scene at its move", { timeout: 60_000 }, async () => {
  await using _run = await videoRun(await pageEngine());
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "pixels",
      music: false,
      title: say`Pixels`,
      theme,
      chapters: [
        lazy(
          AulaChapter({
            id: "pixels",
            heading: say`Pixels`,
            metaphor: "a square",
            camera: "off",
            timeline: () => [
              paragraph({}, {}),
              say`A square comes in.`,
              show`a square fades in``25%`((s) => s.play(m.FadeIn(m.Square({ sideLength: 2 })))),
              say`Then a circle comes in.`,
              show`a circle fades in``25%`((s) => s.play(m.FadeIn(m.Circle({ radius: 1 }).shift([3, 0])))),
            ],
          }),
        ),
      ],
    }),
  );
  const { value: text } = readChapter(project, 1, {});
  if (text == null) throw new Error("the chapter did not read");
  const narration = estimateNarration(tested, narrationScript(tested, project, [text])[1] ?? [], "en");
  const drawn = renderChapter(project, 1, { narration, voice: "aula/george" });
  if (drawn.value == null) throw new Error("the chapter did not draw");
  const { stills } = drawn.value.timeline;
  using player = render.Player.load(drawn.value.scene);
  expect(stills.map((s) => s.note)).toEqual(["a square fades in", "a circle fades in"]);
  for (const still of stills) {
    using picture = player.still(still.frame, true);
    using clean = player.still(still.frame, false);
    const cleanPng = clean.png();
    // Without the guide the still is the frame itself.
    expect(cleanPng).toEqual(player.png(still.frame));
    const guided = decodePng(picture.png());
    const plain = decodePng(cleanPng);
    expect(plain.width).toBe(guided.width);
    expect(plain.height).toBe(guided.height);
    const { width, height } = guided;
    const changed: [number, number][] = [];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const at = (y * width + x) * 4;
        if (
          guided.rgba[at] !== plain.rgba[at] ||
          guided.rgba[at + 1] !== plain.rgba[at + 1] ||
          guided.rgba[at + 2] !== plain.rgba[at + 2]
        )
          changed.push([x, y]);
      }
    }
    // The guides are there by default: they change pixels, and only on the border of the safe
    // rectangle and on the amber caption line (y −2, #1356).
    expect(changed.length).toBeGreaterThan(0);
    const xs = changed.map(([x]) => x);
    const ys = changed.map(([, y]) => y);
    const [left, right] = [Math.min(...xs), Math.max(...xs)];
    const [top, bottom] = [Math.min(...ys), Math.max(...ys)];
    const captionY = Math.floor(height / 2 + 2 * (width / m.FRAME_WIDTH));
    expect(changed.some(([, y]) => Math.abs(y - captionY) <= 1)).toBe(true);
    for (const [x, y] of changed) {
      expect(x <= left + 1 || x >= right - 1 || y <= top + 1 || y >= bottom - 1 || Math.abs(y - captionY) <= 1).toBe(
        true,
      );
    }
    // Away from the border nothing changes.
    const centre = (Math.floor(height / 2) * width + Math.floor(width / 2)) * 4;
    expect(guided.rgba.subarray(centre, centre + 3)).toEqual(plain.rgba.subarray(centre, centre + 3));
  }
});
