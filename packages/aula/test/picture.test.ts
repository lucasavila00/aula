// `m.Image`: what `aula check` says of a picture that cannot be drawn, at the line of the call.
// crates/aula-media tests what the engine reads of each file.
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, test } from "vitest";

import { fileAsset, type Host, stackFrames } from "aula-engine";
import {
  checkChapter,
  AulaChapter,
  AulaVideo,
  m,
  paragraph,
  say,
  show,
  type TimelineItem,
  type Rule,
  AulaThumbnail,
  videoRun,
} from "../src/index.ts";
import { sceneOf } from "./scene.ts";
import { resolvedVideo, lazy } from "./test-inputs.ts";
import { pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

/** The line of the call to `here`, in this file. */
const here = (): number => {
  const line = new Error("here").stack?.split("\n")[2]?.match(/:(\d+):\d+\)?$/)?.[1];
  return Number(line ?? 0);
};

const FIXTURE = new URL("../../../fixtures/image-scene/pictures/", import.meta.url);
const example = (name: string): Uint8Array => new Uint8Array(readFileSync(new URL(name, FIXTURE)));

const text = (value: string): Uint8Array => new TextEncoder().encode(value);

/** The limit of the size of a picture file (`FileUse::too_big` of crates/aula-media). */
const MAX_PICTURE_BYTES = 10 * 1024 * 1024;

const theme: m.ThemePart = {
  picture: {
    background: "#000000",
    heading: "#FFFFFF",
    accent: "#FFFF00",
    noticeColor: "#888888",
    headingSize: 52,
    kickerSize: 20,
    noticeSize: 16,
  },
};

/** The files of the host, by their names. */
const files = new Map<string, Uint8Array>([
  ["pictures/photo.png", example("photo.png")],
  ["pictures/diagram.svg", example("diagram.svg")],
  ["pictures/logo.svg", example("logo.svg")],
  ["broken.svg", text('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect')],
  ["empty.svg", text('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"></svg>')],
  ["notes.txt", text("not a picture")],
  ["huge.png", new Uint8Array(MAX_PICTURE_BYTES + 1)],
]);

const host: Host = {
  frames: (made: Error) => stackFrames(tested, made),
  // A frame's file is an absolute path; a file of `files` keeps its name.
  name: (file) => (file.startsWith("/") ? path.basename(file) : file),
  exists: () => true,
  media: (file) => {
    const found = [...files].find(([name]) => file === name || file.endsWith(`/${name}`));
    return found == null ? undefined : { size: found[1].length, read: () => found[1] };
  },
};

/** What `aula check` says of a one-chapter project whose move makes the picture `given`, as
 * `severity line: message`. The `m.Image` call is at `IMAGE_LINE`. */
/** The error of the Image of `check` with `message` (a pattern). */
const imageError = (message: string) => new RegExp(`^error ${String(IMAGE_LINE)}: Image: ${message}`);
const IMAGE_LINE = here() + 6;
async function check(given: string): Promise<string[]> {
  const timeline = (): TimelineItem[] => [
    paragraph({}, {}),
    say`A picture shows.`,
    show`the picture fades in``25%`((s) => {
      s.play(m.FadeIn(m.Image(fileAsset(given))));
    }),
  ];
  const chapter = AulaChapter({
    id: "pictures",
    heading: say`Pictures`,
    metaphor: "a frame",
    ambientMotion: "off",
    timeline,
  });
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "pictures",
      music: false,
      title: say`Pictures`,
      theme,
      chapters: [lazy(chapter)],
    }),
  );
  return checkChapter(project, 1, { host }).diagnostics.map(
    (d) => `${d.severity} ${String(d.location?.line)}: ${d.message}`,
  );
}

/** The pixels of each side in the export of the pictures of the stage that a rule sees, after
 * each play of a chapter whose move is `move`, with the SVG logo on the stage. */
async function sized(move: (s: m.Scene, logo: m.Mobject) => void): Promise<string[]> {
  const seen: string[] = [];
  const pixels: Rule = {
    summary: "A picture reports its pixels.",
    options: {},
    create: () => ({
      play(stage) {
        for (const p of stage.pictures)
          seen.push(`${p.file}: ${p.exportPixels.map((side) => side.toFixed(0)).join("×")}`);
      },
    }),
  };
  const timeline = (): TimelineItem[] => [
    paragraph({}, {}),
    say`A picture grows.`,
    show`the picture grows``25%`((s) => {
      const logo = m.Image(fileAsset("pictures/logo.svg"));
      s.add(logo);
      move(s, logo);
    }),
  ];
  const chapter = AulaChapter({
    id: "pictures",
    heading: say`Pictures`,
    metaphor: "a frame",
    ambientMotion: "breathe",
    timeline,
  });
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "pictures",
      music: false,
      title: say`Pictures`,
      theme: { ...theme, rules: { pixels } },
      chapters: [lazy(chapter)],
    }),
  );
  checkChapter(project, 1, { host });
  return seen;
}

describe("aula check", () => {
  test("a picture of the video folder is checked with no problem", async () => {
    await using _run = await videoRun(await pageEngine());
    expect(await check("pictures/photo.png")).toEqual([]);
    expect(await check("pictures/diagram.svg")).toEqual([]);
  });

  test("an SVG with a linear gradient is a picture", async () => {
    await using _run = await videoRun(await pageEngine());
    expect(await check("pictures/logo.svg")).toEqual([]);
  });

  test("an SVG that resvg cannot read, or that draws nothing, is an error at the call", async () => {
    await using _run = await videoRun(await pageEngine());
    const [broken] = await check("broken.svg");
    expect(broken).toContain(`error ${String(IMAGE_LINE)}: m.Image: "broken.svg" does not parse as SVG: `);
    const [empty] = await check("empty.svg");
    expect(empty).toMatch(imageError('"empty\\.svg" draws nothing: '));
  });

  test("a missing file, a file that is not a picture and a file that is too large are errors at the call", async () => {
    await using _run = await videoRun(await pageEngine());
    expect(await check("pictures/missing.png")).toEqual([
      `error ${String(IMAGE_LINE)}: m.Image: no file "pictures/missing.png"`,
    ]);
    expect(await check("notes.txt")).toEqual([
      `error ${String(IMAGE_LINE)}: m.Image: "notes.txt" is not a picture: PNG, JPEG, WebP, GIF or SVG`,
    ]);
    expect(await check("huge.png")).toEqual([
      `error ${String(IMAGE_LINE)}: m.Image: "huge.png" is 10.0 MB, and the limit is 10.0 MB`,
    ]);
  });

  test("the facts of a picture give the pixels of each side in the export, with the most zoom of the ambient motion", async () => {
    await using _run = await videoRun(await pageEngine());
    // 2 units high and 4 wide: 360 pixels across in the 720p export (60.05 a unit), times 1.02 for
    // the most zoom of the ambient motion. The rule picture-too-large of @beff/aula-method reads them.
    expect(await sized((s, logo) => s.play(logo.animate.scale(30)))).toEqual(["pictures/logo.svg: 11025×5512"]);
    // The zoomed display shows 0.5 units of the picture on 3 units.
    const seen = await sized((s) => {
      s.zoomedCamera.frame.stretchToFitWidth(0.5).stretchToFitHeight(0.5);
      s.activateZooming();
      s.play(m.FadeIn(m.Dot([-5, 0])));
      s.play(m.FadeOut(s.zoomedDisplay, s.zoomedCamera.frame));
    });
    expect(seen).toEqual(["pictures/logo.svg: 2205×1102", "pictures/logo.svg: 367×184"]);
  });

  test("a picture made where no chapter runs is an error", async () => {
    await using _run = await videoRun(await pageEngine());
    expect(() => m.Image(fileAsset("pictures/photo.png"))).toThrow("called outside a chapter");
  });
});

test("the scene stores no frame of a picture that fades, moves, turns, grows and flips", async () => {
  await using _run = await videoRun(await pageEngine());
  const { kinds, error } = await sceneOf((s) => {
    const logo = m.Image(fileAsset("pictures/logo.svg"));
    s.play(m.FadeIn(logo));
    s.play(logo.animate.shift([2, 1]).rotate(1));
    s.play(m.Rotate(logo, 2));
    s.play(logo.animate.scale(2));
    s.play(logo.animate.flip());
    s.play(m.FadeOut(logo, { shift: [1, 0] }));
  }, host);
  expect(kinds.toSorted()).toEqual(["HOLD", "MORPH", "TRANSFORM"]);
  expect(error).toBeLessThan(0.012);
});

test("the picture of Create is in the scene", async () => {
  await using _run = await videoRun(await pageEngine());
  const { kinds } = await sceneOf((s) => {
    s.play(m.Create(m.Image(fileAsset("pictures/logo.svg"))));
    s.wait(1);
  }, host);
  expect(kinds).not.toEqual([]);
});
