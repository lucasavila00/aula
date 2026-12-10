// The temporary folders of the commands: an error that stops a command removes its folder.
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { AulaChapter, AulaVideo, m, paragraph, say, show } from "@beff/aula";
import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import type {
  ClockCapability,
  EnvCapability,
  FsCapability,
  LogCapability,
  NarratorCapability,
  RenderCapability,
} from "./capabilities.ts";
import { stillClock } from "./fixtures/clock.ts";
import { preview } from "./commands.ts";
import { theme } from "./fixtures/errors/theme.ts";
import { tempFolder } from "./temp.ts";
import { resolveRootProjects } from "./workspace-load.ts";
import { oneNarrator } from "@beff/aula-narration";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

const files = { ...fs, existsSync, statSync, readFileSync };

const quiet = { out: () => undefined, write: () => undefined, err: () => undefined };

test("an error in the scope of a temporary folder removes the folder", async () => {
  await using parent = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-temp-"));
  const capabilities = Capabilities.create<FsCapability>({ fs: files });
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
  await using temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-temp-preview-"));
  await using out = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-temp-out-"));
  const chapter = AulaChapter({
    id: "square",
    heading: say`Square`,
    metaphor: "a square",
    camera: "off",
    rows: () => [paragraph(), say`A square appears.`, show`square``25%`((s) => s.play(m.FadeIn(m.Square())))],
  });
  const project = AulaVideo({ id: "temp", music: false, title: say`Temp`, theme, chapters: [chapter] });
  const capabilities = Capabilities.create<
    ClockCapability | EnvCapability | FsCapability | LogCapability | NarratorCapability | RenderCapability
  >({
    clock: stillClock,
    env: { variables: {}, temp: temp.path, parallelism: 1 },
    fs: files,
    log: quiet,
    narrator: oneNarrator({
      speak: () => Promise.reject(new Error("preview does not speak")),
      time: (words) =>
        Promise.resolve({ samples: words.join(" ").length * 6, sampleRate: 100, sentences: null, words: null }),
      tryTime: async (_capabilities, words) => ({
        _tag: "Right" as const,
        right: { samples: words.join(" ").length * 6, sampleRate: 100, sentences: null, words: null },
      }),
    }),
    render: {
      pictures: () => Promise.reject(new Error("the renderer stopped")),
      clip: () => Promise.resolve(),
    },
  });
  await expect(preview(capabilities, ROOT, project, out.path, [])).rejects.toThrow("the renderer stopped");
  expect(await fs.readdir(temp.path)).toEqual([]);
});

test("a project that does not load removes the folder of its loader", async () => {
  await using root = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-temp-root-"));
  await fs.writeFile(path.join(root.path, "index.ts"), 'throw new Error("the project stopped");\n');
  const removed: string[] = [];
  const capabilities = Capabilities.create<FsCapability | LogCapability>({
    fs: {
      ...files,
      rm: (folder, options) => {
        removed.push(String(folder));
        return fs.rm(folder, options);
      },
    },
    log: quiet,
  });
  await expect(resolveRootProjects(capabilities, root.path, false)).rejects.toThrow("the project stopped");
  const loader = removed.filter((folder) => path.basename(folder).startsWith("aula-workspace-"));
  expect(loader).toHaveLength(1);
  expect(loader.filter((folder) => existsSync(folder))).toEqual([]);
});
