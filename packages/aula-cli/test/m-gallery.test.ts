// The stills of fixtures/m-gallery: each chapter draws one area of `m` (graph layouts, braces,
// plots, markup and labelled shapes, vector fields and seeded colours) and has one still. Each still is
// compared pixel by pixel with `fixtures/m-gallery/stills/<chapter>.png`, so a port of `m` that
// moves one pixel fails here, and a change to a PNG shows in the diff of the PR.
//
// The end of each chapter holds still, so its pixels do not depend on the clock of the
// narration. After an intended change, run `pnpm aula preview <out> --video m-gallery
// --no-guides` in fixtures/ and copy `<out>/<chapter>/stills/L*.png` to `stills/<chapter>.png`.

import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { renderChapter, videoRun } from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";
import { Capabilities } from "@beff/diy";
import { estimateNarration, narrationScript, type AssetsCapability, type RunStorageCapability } from "aula-engine";
import { texts } from "aula-video";
import type { FsCapability } from "aula-voice/node";
import { expect, test } from "vitest";

import { getRendererMemoized } from "../src/renderer.ts";
import { testFs } from "./fixtures/capabilities.ts";
import { decodePng } from "./png.ts";
import { fixtureVideo } from "./repository-video.ts";
import type { RepositoryModulesCapability } from "../src/capabilities.ts";
import { nodeModules } from "../src/node-modules.ts";

const tested = await nodeEngine();
const render = await getRendererMemoized(tested);
const capabilities = Capabilities.create<
  AssetsCapability | FsCapability | RepositoryModulesCapability | RunStorageCapability
>({
  ...tested,
  fs: testFs,
  repositoryModules: nodeModules,
});

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const STILLS = path.join(ROOT, "fixtures/m-gallery/stills");

test("each chapter of m-gallery draws the pixels of its still", { timeout: 300_000 }, async () => {
  await using _run = await videoRun(tested);
  const loaded = await fixtureVideo(capabilities, ROOT, path.join(ROOT, "fixtures"), "m-gallery");
  const project = loaded.video;
  const disk = loaded.host;
  const script = narrationScript(tested, project, texts(project, disk));
  const files = (await fs.readdir(STILLS)).toSorted();
  expect(files).toEqual(project.chapters.map((chapter) => `${chapter.id}.png`).toSorted());
  const changed: string[] = [];
  for (const [i, chapter] of project.chapters.entries()) {
    const narration = estimateNarration(tested, script[i + 1] ?? [], "en");
    const drawn = renderChapter(project, i + 1, { voice: "aula/george", host: disk, narration });
    if (drawn.value == null) throw new Error(drawn.diagnostics.map((d) => d.message).join("\n"));
    const [still, ...more] = drawn.value.timeline.stills;
    if (still == null || more.length > 0) throw new Error(`${chapter.id} has not one still`);
    using player = render.Player.load(drawn.value.scene);
    const actual = decodePng(player.png(still.frame));
    const expected = decodePng(new Uint8Array(await fs.readFile(path.join(STILLS, `${chapter.id}.png`))));
    const same =
      actual.width === expected.width &&
      actual.height === expected.height &&
      Buffer.from(actual.rgba).equals(expected.rgba);
    if (!same) changed.push(chapter.id);
  }
  // The chapters whose still changed: none.
  expect(changed).toEqual([]);
});
