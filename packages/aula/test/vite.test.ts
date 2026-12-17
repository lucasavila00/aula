// The Vite plugin of a kit's Vitest (`@beff/aula/node`, #1127): this repository's
// vitest.config.ts gives `aulaFiles()`, as a kit's config does, so the import below goes through it.
import { readFileSync, statSync } from "node:fs";

import { checkChapter } from "../src/chapter-run.ts";
import { getG2pMemoized, type Host, isAsset, stackFrames } from "aula-engine";
import { expect, test } from "vitest";

import photo from "./fixtures/photo.png";
import { AulaChapter, AulaThumbnail, AulaVideo, m, paragraph, say, show, videoRun } from "../src/index.ts";
import { aulaFiles, nodeEngine } from "../src/node.ts";
import { resolvedVideo, lazy } from "./test-inputs.ts";

/** The engine of the tests. */
const engine = await getG2pMemoized(await nodeEngine());

/** The host of a test: the file of an asset is its absolute path on the disk. */
const disk: Host = {
  frames: (made: Error) => stackFrames(engine, made),
  name: (file) => file,
  exists: () => true,
  media: (file) => ({ size: statSync(file).size, read: () => new Uint8Array(readFileSync(file)) }),
};

test("an imported picture is an Asset that m.Image draws in a chapter", async () => {
  await using run = await videoRun(await nodeEngine());
  expect(isAsset(photo)).toBe(true);
  const widths: number[] = [];
  const chapter = AulaChapter({
    id: "picture",
    heading: say`A picture`,
    metaphor: "a photo",
    camera: "off",
    timeline: () => [
      paragraph({}, {}),
      say`A photo appears.`,
      show`the photo fades in``25%`((s) => {
        const picture = m.Image(photo, { height: 2 });
        widths.push(picture.width);
        s.play(m.FadeIn(picture));
      }),
    ],
  });
  const video = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "picture",
      music: false,
      title: say`Picture`,
      chapters: [lazy(chapter)],
    }),
  );
  expect(checkChapter(video, 1, { host: disk }).diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  expect(widths).toHaveLength(1);
  expect(widths[0]).toBeGreaterThan(0);
});

test("the plugin makes the module of each file that aula loads, and leaves every other module", async () => {
  await using run = await videoRun(await nodeEngine());
  const plugin = aulaFiles();
  expect(plugin.load("/kit/brand/logo.svg?import")).toContain('file: "/kit/brand/logo.svg"');
  expect(plugin.load("/kit/fonts/Mono.TTF")).toContain('file: "/kit/fonts/Mono.TTF"');
  expect(plugin.load("/kit/card.ts")).toBeNull();
  expect(plugin.load("/kit/notes.txt")).toBeNull();
});
