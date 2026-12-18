// A run is one pass of one chapter (#901): when it ends, the engine frees the chapter and the
// objects of the run. So one process renders many chapters in the memory of one, and an object
// of a run that ended is an error, not a picture of freed memory.
import { expect, test } from "vitest";

import { AulaChapter, AulaThumbnail, AulaVideo, m, paragraph, readChapter, say, show, videoRun } from "@beff/aula";
import type { SayTimelineItem } from "@beff/aula";

import { caseNamed, draw, hostOf } from "../stress-cases.ts";
import { lazy, resolvedVideo } from "./test-inputs.ts";
import { nodeEngine } from "@beff/aula/node";
import { getEngine } from "aula-engine";

/** The root bag of the tests. */
const tested = await nodeEngine();

const host = hostOf(tested);

test("the engine memory after 20 chapters is that after 2", { timeout: 120_000 }, async () => {
  await using run = await videoRun(await nodeEngine());
  const c = caseNamed("many-chapters");
  if (c == null) throw new Error("no case many-chapters");
  const memory: number[] = [];
  const drawn = draw(
    tested,
    c.build(20, 0),
    0,
    () => 0,
    () => memory.push(getEngine(tested).memoryBytes()),
  );
  expect(drawn.error).toBeUndefined();
  expect(memory).toHaveLength(20);
  const [second, last] = [memory[1] ?? 0, memory[19] ?? 0];
  expect(last).toBeLessThanOrEqual(1.1 * second);
});

test("an object of a run that ended is an error", async () => {
  await using run = await videoRun(await nodeEngine());
  let kept: m.Mobject | undefined | null;
  const chapter = (id: string, heading: SayTimelineItem) =>
    AulaChapter({
      id,
      heading,
      metaphor: "two runs",
      camera: "off",
      timeline: () => {
        // The second run moves the square of the first one.
        const square = (kept ?? m.Square()).shift([0.5, 0]);
        kept = square;
        return [
          paragraph({}, {}),
          say`A square comes in.`,
          show`the square fades in``25%`((s) => s.play(m.FadeIn(square))),
        ];
      },
    });
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "runs",
      music: false,
      title: say`Runs`,
      chapters: [lazy(chapter("first", say`First`)), lazy(chapter("second", say`Second`))],
    }),
  );
  expect(readChapter(project, 1, { host }).ok).toBe(true);
  const second = readChapter(project, 2, { host });
  expect(second.ok).toBe(false);
  expect(second.diagnostics.map((d) => d.message)).toEqual([
    `video runs, chapter 2: ${kept?.name ?? ""}: this object was made by a run of a chapter that ended, and the engine freed it`,
  ]);
  // The objects of a new run work.
  kept = undefined;
  const text = readChapter(project, 1, { host });
  expect(text.ok).toBe(true);
});

test("a run that an error stops also frees its objects", async () => {
  await using run = await videoRun(await nodeEngine());
  let kept: m.Mobject | undefined | null;
  const chapter = (id: string, heading: SayTimelineItem, fail: boolean) =>
    AulaChapter({
      id,
      heading,
      metaphor: "two runs",
      camera: "off",
      timeline: () => {
        const square = (kept ?? m.Square()).shift([0.5, 0]);
        kept = square;
        if (fail) throw new Error("the rows stopped");
        return [
          paragraph({}, {}),
          say`A square comes in.`,
          show`the square fades in``25%`((s) => s.play(m.FadeIn(square))),
        ];
      },
    });
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "runs",
      music: false,
      title: say`Runs`,
      chapters: [lazy(chapter("first", say`First`, true)), lazy(chapter("second", say`Second`, false))],
    }),
  );
  const first = readChapter(project, 1, { host });
  expect(first.ok).toBe(false);
  expect(first.diagnostics.map((d) => d.message)).toEqual(["video runs, chapter 1: the rows stopped"]);
  const second = readChapter(project, 2, { host });
  expect(second.diagnostics.map((d) => d.message)).toEqual([
    `video runs, chapter 2: ${kept?.name ?? ""}: this object was made by a run of a chapter that ended, and the engine freed it`,
  ]);
});
