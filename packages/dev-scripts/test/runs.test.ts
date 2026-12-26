// A run is one pass of one chapter (#901): when it ends, the engine frees the chapter and the
// objects of the run. So one process renders many chapters in the memory of one, and an object
// of a run that ended is an error, not a picture of freed memory.
import { setImmediate } from "node:timers/promises";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";

import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { getEngine, memoryStorage } from "aula-engine";
import { expect, test } from "vitest";

import {
  AulaChapter,
  AulaThumbnail,
  AulaVideo,
  checkChapter,
  m,
  paragraph,
  readChapter,
  say,
  show,
  videoRun,
  type AssetsCapability,
  type HighlightCapability,
  type RunStorageCapability,
  type SayTimelineItem,
  type TexCapability,
} from "@beff/aula";

import type { FsCapability } from "aula-project/program";

import { loadFixture } from "../../aula-project/test/bundled-repository.ts";
import { lazy, resolvedVideo } from "@beff/aula/test";
import { drawChapters } from "./test-inputs.ts";
import { pageEngine } from "aula-engine/test";

setFlagsFromString("--expose-gc");
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the `gc` of `--expose-gc`
const gc = runInNewContext("gc") as () => void;

/** The root bag of the tests. */
const tested = await pageEngine();

test("the engine memory after 20 chapters is that after 2", { timeout: 10_000 }, async () => {
  await using _run = await videoRun(await pageEngine());
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "many-chapters",
      music: false,
      title: say`Many chapters`,
      chapters: Array.from({ length: 20 }, (_, i) =>
        lazy(
          AulaChapter({
            id: `chapter-${String(i)}`,
            heading: say`A chapter`,
            metaphor: "a text in a box",
            camera: "off",
            timeline: () => {
              const text = m.Text("before the change");
              return [
                paragraph({}, {}),
                say`The text changes.`,
                show`the text morphs``25%`((s) => {
                  s.play(m.Write(text));
                  s.play(m.Transform(text, m.Text("after the change")));
                }),
              ];
            },
          }),
        ),
      ),
    }),
  );
  const memory: number[] = [];
  await drawChapters(tested, project, 3, async () => {
    // An object of the engine that has no wrapper goes when JavaScript collects its handle (`wrap`).
    gc();
    await setImmediate();
    memory.push(getEngine(tested).memoryBytes());
  });
  expect(memory).toHaveLength(20);
  const [second, last] = [memory[1] ?? 0, memory[19] ?? 0];
  expect(last).toBeLessThanOrEqual(1.1 * second);
});

test("an object of a run that ended is an error", async () => {
  await using _run = await videoRun(await pageEngine());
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
  expect(readChapter(project, 1, {}).ok).toBe(true);
  const second = readChapter(project, 2, {});
  expect(second.ok).toBe(false);
  expect(second.diagnostics.map((d) => d.message)).toEqual([
    `${kept?.name ?? ""}: this object was made by a run of a chapter that ended, and the engine freed it`,
  ]);
  // The objects of a new run work.
  kept = undefined;
  const text = readChapter(project, 1, {});
  expect(text.ok).toBe(true);
});

test("a run that an error stops also frees its objects", async () => {
  await using _run = await videoRun(await pageEngine());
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
  const first = readChapter(project, 1, {});
  expect(first.ok).toBe(false);
  expect(first.diagnostics.map((d) => d.message)).toEqual(["the rows stopped"]);
  const second = readChapter(project, 2, {});
  expect(second.diagnostics.map((d) => d.message)).toEqual([
    `${kept?.name ?? ""}: this object was made by a run of a chapter that ended, and the engine freed it`,
  ]);
});

test("two engine clients one after the other run chapters with objects of their own", { timeout: 10_000 }, async () => {
  const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
  await using firstStorage = memoryStorage();
  await using secondStorage = memoryStorage();
  const bag = (runStorage: typeof firstStorage) =>
    Capabilities.create<AssetsCapability | FsCapability | HighlightCapability | RunStorageCapability | TexCapability>({
      ...tested,
      fs: { ...fs, existsSync, statSync, readFileSync, realpathSync },
      runStorage,
    });
  const first = bag(firstStorage);
  const second = bag(secondStorage);
  let loaded: Awaited<ReturnType<typeof loadFixture>>;
  {
    await using _run = await videoRun(first);
    loaded = await loadFixture(first, path.join(ROOT, "fixtures"), "two-columns");
    const errors = checkChapter(loaded.project, 1, { host: loaded.host })
      .diagnostics.filter((d) => d.severity === "error")
      .map((d) => d.message);
    expect(errors).toEqual([]);
  }
  {
    await using _run = await videoRun(second);
    const errors = checkChapter(loaded.project, 1, { host: loaded.host })
      .diagnostics.filter((d) => d.severity === "error")
      .map((d) => d.message);
    expect(errors).toEqual([]);
  }
});
