// The slide-empty check (#1262): the last frame of a paragraph is its slide, so a paragraph
// whose last move clears its picture has an empty slide — an error at its last `show` item,
// unless the theme turns the slides off (`page.slides: false`).

import { expect, test } from "vitest";

import {
  AulaChapter,
  AulaThumbnail,
  AulaVideo,
  m,
  paragraph,
  say,
  show,
  type ThemePart,
  videoRun,
} from "../src/index.ts";
import { checkChapter } from "../src/chapter-run.ts";
import { resolvedVideo, lazy } from "./test-inputs.ts";
import { pageEngine } from "aula-engine/test";

/** A project of two paragraphs: a dot appears, then (when `clears`) fades out in the last
 * paragraph's move, else holds. */
async function project(theme?: ThemePart | null | undefined) {
  const chapter = AulaChapter({
    id: "bank",
    heading: say`A bank`,
    metaphor: "two columns",
    camera: "off",
    timeline: () => {
      const dot = m.Dot(m.ORIGIN, { radius: 0.4 });
      return [
        paragraph({}, {}),
        say`A dot appears.`,
        show`a dot fades in``25%`((s) => {
          s.play(m.FadeIn(dot));
        }),
        paragraph({}, {}),
        say`The dot leaves.`,
        show`the dot fades out``25%`((s) => {
          s.play(m.FadeOut(dot));
        }),
      ];
    },
  });
  return await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "slides",
      music: false,
      title: say`Slides`,
      ...(theme == null ? {} : { theme }),
      chapters: [lazy(chapter)],
    }),
  );
}

test("a paragraph that clears its picture in its last move is slide-empty, at that move", async () => {
  await using _opened = await videoRun(await pageEngine());
  const run = checkChapter(await project(), 1, {});
  const found = run.diagnostics.filter((d) => d.code === "slide-empty");
  expect(found).toHaveLength(1);
  expect(found[0]?.severity).toBe("error");
  // At the last `show` item of the paragraph: the fade-out move's line.
  expect(found[0]?.location?.line).toBeGreaterThan(0);
});

test("with page.slides: false there is no slide-empty", async () => {
  await using _opened = await videoRun(await pageEngine());
  const run = checkChapter(await project({ page: { slides: false } }), 1, {});
  expect(run.diagnostics.filter((d) => d.code === "slide-empty")).toEqual([]);
});
