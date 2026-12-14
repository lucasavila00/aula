// The Vite plugin of a kit's Vitest (`@beff/aula/vite`, #1127): this repository's
// vitest.config.ts gives `aulaFiles()`, as a kit's config does, so the import below goes through it.
import { readFileSync, statSync } from "node:fs";

import { checkChapter } from "@beff/aula-core";
import { isAsset } from "@beff/aula-core/asset";
import { type Host, v8Frames } from "@beff/aula-core/run";
import { expect, test } from "vitest";

import photo from "./fixtures/photo.png";
import { AulaChapter, AulaVideo, m, paragraph, say, show } from "../src/index.ts";
import { aulaFiles } from "../src/vite.ts";
import { resolvedVideo } from "@beff/aula-core/test-inputs";

/** The host of a test: the file of an asset is its absolute path on the disk. */
const disk: Host = {
  frames: v8Frames,
  name: (file) => file,
  exists: () => true,
  media: (file) => ({ size: statSync(file).size, read: () => new Uint8Array(readFileSync(file)) }),
};

test("an imported picture is an Asset that m.Image draws in a chapter", () => {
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
  const video = resolvedVideo(AulaVideo({ id: "picture", music: false, title: say`Picture`, chapters: [chapter] }));
  expect(checkChapter(video, 1, { host: disk }).diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  expect(widths).toHaveLength(1);
  expect(widths[0]).toBeGreaterThan(0);
});

test("the plugin makes the module of each file that aula loads, and leaves every other module", () => {
  const plugin = aulaFiles();
  expect(plugin.load("/kit/brand/logo.svg?import")).toContain('file: "/kit/brand/logo.svg"');
  expect(plugin.load("/kit/fonts/Mono.TTF")).toContain('file: "/kit/fonts/Mono.TTF"');
  expect(plugin.load("/kit/card.ts")).toBeNull();
  expect(plugin.load("/kit/notes.txt")).toBeNull();
});
