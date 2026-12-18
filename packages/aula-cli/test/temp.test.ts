// The temporary folders of the commands: an error that stops a command removes its folder.
import type { ClockCapability, LogCapability } from "aula-engine/capability";
import { existsSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { AulaChapter, AulaThumbnail, AulaVideo, m, paragraph, say, show, videoRun } from "@beff/aula";
import { Capabilities } from "@beff/diy";
import { fakeThreads, renderReply } from "./fixtures/test-pool.ts";
import { expect, test } from "vitest";

import type { EnvCapability, ThreadCapability } from "../src/capabilities.ts";
import type { NarratorCapability } from "aula-voice";
import type { FsCapability } from "aula-voice/node";
import { stillClock } from "./fixtures/clock.ts";
import { silentLog, testFs } from "./fixtures/capabilities.ts";
import { preview } from "../src/commands.ts";
import { theme } from "./fixtures/errors/theme.ts";
import { tempFolder } from "../src/temp.ts";
import { resolveRootProjects } from "../src/workspace-load.ts";
import { oneNarrator } from "aula-voice";
import type { TexCapability, AssetsCapability, RunStorageCapability } from "aula-engine";
import { lazy, resolvedVideo } from "./test-inputs.ts";
import { nodeEngine } from "@beff/aula/node";
import { userCode } from "./user-code.ts";

/** The root bag of a test. */
const tested = await nodeEngine();

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

test("an error in the scope of a temporary folder removes the folder", async () => {
  await using run = await videoRun(await nodeEngine());
  await using parent = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-temp-"));
  const capabilities = Capabilities.create<AssetsCapability | FsCapability | RunStorageCapability | TexCapability>({
    ...tested,
    fs: testFs,
  });
  let made = "";
  const fail = async (): Promise<void> => {
    await using work = await tempFolder(capabilities, path.join(parent.path, "work-"));
    made = work.path;
    await fs.writeFile(path.join(work.path, "a.txt"), "a");
    throw new Error("stopped");
  };
  await expect(fail()).rejects.toThrow("stopped");
  expect(made).not.toBe("");
  expect(existsSync(made)).toBe(false);
});

test("a preview that a render error stops removes its work folder", async () => {
  await using run = await videoRun(await nodeEngine());
  await using temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-temp-preview-"));
  await using out = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-temp-out-"));
  const chapter = AulaChapter({
    id: "square",
    heading: say`Square`,
    metaphor: "a square",
    camera: "off",
    timeline: () => [paragraph({}, {}), say`A square appears.`, show`square``25%`((s) => s.play(m.FadeIn(m.Square())))],
  });
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "temp",
      music: false,
      title: say`Temp`,
      theme,
      chapters: [lazy(chapter)],
    }),
  );
  const capabilities = Capabilities.create<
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
    env: { variables: {}, temp: temp.path, cores: 1, freeMemory: () => Number.POSITIVE_INFINITY },
    fs: testFs,
    log: silentLog,
    narrator: oneNarrator({
      speak: () => Promise.reject(new Error("preview does not speak")),
      time: () => Promise.reject(new Error("preview does not time the sound")),
      tryTime: () => Promise.reject(new Error("preview does not time the sound")),
      predict: async (words) => ({
        _tag: "Right" as const,
        right: { samples: words.join(" ").length * 6, sampleRate: 100, sentences: null, words: null },
      }),
    }),
    ...fakeThreads((request) =>
      request.name === "pictures" ? { kind: "fail", message: "the renderer stopped" } : renderReply(request),
    ).run,
  });
  await expect(preview(capabilities, ROOT, ROOT, project, out.path, [], false)).rejects.toThrow("the renderer stopped");
  expect(await fs.readdir(temp.path)).toEqual([]);
});

test("a project that does not load removes the folder of its loader", async () => {
  await using run = await videoRun(await nodeEngine());
  await using root = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-temp-root-"));
  await fs.writeFile(path.join(root.path, "index.ts"), 'throw new Error("the project stopped");\n');
  await fs.writeFile(
    path.join(root.path, "aula.json"),
    '{"entry": "./index.ts", "theme": "./theme.ts", "language": "en"}',
  );
  await fs.writeFile(path.join(root.path, "theme.ts"), "export default {};\n");
  const removed: string[] = [];
  const capabilities = Capabilities.create<
    AssetsCapability | FsCapability | RunStorageCapability | LogCapability | TexCapability
  >({
    ...tested,
    fs: {
      ...testFs,
      rm: (folder, options) => {
        removed.push(String(folder));
        return fs.rm(folder, options);
      },
    },
    log: silentLog,
  });
  const resolved = await resolveRootProjects(Capabilities.extend(capabilities, userCode()), root.path, false);
  expect(resolved._tag).toBe("Left");
  expect(
    resolved._tag === "Left" ? resolved.left.map((diagnostic) => diagnostic.message).join("\n") : "",
  ).toContain("the project stopped");
  const loader = removed.filter((folder) => path.basename(folder).startsWith("aula-workspace-"));
  expect(loader).toHaveLength(1);
  expect(loader.filter((folder) => existsSync(folder))).toEqual([]);
});
