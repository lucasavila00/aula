// `aula preview <out> thumbnail` (#1642): the thumbnail of the video as `<out>/thumbnail.png`,
// with no chapter drawn.
import type { ClockCapability, LogCapability } from "aula-engine/capability";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { AulaThumbnail, AulaVideo, m, say, videoRun } from "@beff/aula";
import { Capabilities } from "@beff/diy";
import { fakeThreads } from "./fixtures/test-pool.ts";
import { expect, test } from "vitest";

import type { EnvCapability, ThreadCapability } from "../src/capabilities.ts";
import type { NarratorCapability } from "aula-voice";
import type { FsCapability } from "aula-voice/node";
import { stillClock } from "./fixtures/clock.ts";
import { testFs } from "./fixtures/capabilities.ts";
import { preview } from "../src/commands.ts";
import { oneNarrator } from "aula-voice";
import type { TexCapability, AssetsCapability, RunStorageCapability } from "aula-engine";
import { resolvedVideo } from "./test-inputs.ts";
import { nodeEngine } from "@beff/aula/node";

/** The root bag of a test. */
const tested = await nodeEngine();

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** A narrator that a thumbnail never asks. */
const refuse = (): Promise<never> => Promise.reject(new Error("a thumbnail needs no narrator"));

/** A video whose thumbnail module exports `thumbnail`. */
const video = (thumbnail: AulaThumbnail) =>
  resolvedVideo(
    AulaVideo({
      id: "thumb",
      music: false,
      title: say`Thumb`,
      chapters: [],
      thumbnail: () => Promise.resolve({ default: thumbnail }),
    }),
  );

/** The preview capabilities, with no narrator and no renderer: a thumbnail needs neither. */
function capabilitiesOf(temp: string, lines: string[]) {
  return Capabilities.create<
    | AssetsCapability
    | ClockCapability
    | EnvCapability
    | FsCapability
    | RunStorageCapability
    | LogCapability
    | NarratorCapability
    | ThreadCapability
    | TexCapability
  >({
    ...tested,
    clock: stillClock,
    env: { variables: {}, temp, cores: 1, freeMemory: () => Number.POSITIVE_INFINITY },
    fs: testFs,
    log: {
      out: (line: string) => {
        lines.push(line);
      },
      write: () => undefined,
      err: () => undefined,
    },
    narrator: oneNarrator({ speak: refuse, time: refuse, tryTime: refuse, predict: refuse }),
    ...fakeThreads(() => ({ kind: "fail", message: "a thumbnail needs no renderer" })).run,
  });
}

test("aula preview <out> thumbnail writes the thumbnail as one PNG, and an invalid thumbnail is its error", async () => {
  await using run = await videoRun(await nodeEngine());
  await using temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-thumb-"));
  const lines: string[] = [];
  const out = path.join(temp.path, "out");
  const ok = await preview(
    capabilitiesOf(temp.path, lines),
    ROOT,
    ROOT,
    await video(AulaThumbnail((theme) => m.Circle({ radius: 2, color: theme.picture.accent }))),
    out,
    ["thumbnail"],
    false,
  );
  expect(ok).toBe(true);
  expect(lines).toEqual([path.join(out, "thumbnail.png")]);
  const png = await fs.readFile(path.join(out, "thumbnail.png"));
  expect([...png.subarray(1, 4)].map((c) => String.fromCodePoint(c)).join("")).toBe("PNG");
  expect(png.readUInt32BE(16)).toBeGreaterThan(0);
  const bad = await preview(
    capabilitiesOf(temp.path, lines),
    ROOT,
    ROOT,
    // @ts-expect-error A thumbnail gives a mobject.
    await video(AulaThumbnail(() => 3)),
    out,
    ["thumbnail"],
    false,
  );
  expect(bad).toBe(false);
  expect(lines.join("\n")).toContain("thumbnail-invalid");
});
