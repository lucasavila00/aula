import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import * as fs from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import * as engine from "@beff/aula/text";
import { expect, test } from "vitest";

import type {
  EngineCapability,
  FsCapability,
  LogCapability,
  RenderCapability,
  RunnerCapability,
  SpawnCapability,
} from "./capabilities.ts";
import { check } from "./commands.ts";
import { findWorkspace, projectsOf } from "./project.ts";
import { createRender } from "./render.ts";
import { buildChapter, chapterText, runnerWorkspace } from "./runner.ts";
import unloaded from "./fixtures/unloaded/index.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** `aula check` on the fixture project, whose chapter 2 does not load: its result and output. */
async function checkUnloaded(only: readonly string[]): Promise<{ ok: boolean; out: string[] }> {
  const out: string[] = [];
  const base = Capabilities.create<FsCapability | LogCapability | SpawnCapability>({
    fs: { ...fs, existsSync },
    log: {
      out: (line) => void out.push(line),
      write: (text) => void out.push(text),
      err: (line) => void out.push(line),
    },
    spawn,
  });
  const workspace = await findWorkspace(base, ROOT);
  const runner = await runnerWorkspace(workspace);
  const [project] = projectsOf({ root: ROOT }, [unloaded]);
  if (project === undefined) throw new Error("no fixture project");
  const capabilities = Capabilities.extend(
    base,
    Capabilities.create<EngineCapability | RenderCapability | RunnerCapability>({
      engine,
      render: createRender(base, process.execPath),
      runner: {
        projects: async () => [project],
        chapterText: async (_, index) => chapterText(base, runner, project, index),
        buildChapter: async (_, index, meta, options) => buildChapter(base, runner, project, index, meta, options),
      },
    }),
  );
  const ok = await check(capabilities, workspace, [project], only, false);
  return { ok, out };
}

test("check of a chapter by name: the chapter that does not load is an error finding, and the named chapter is checked", async () => {
  expect(await checkUnloaded(["01-good"])).toMatchSnapshot();
});

test("check of the whole project: it reports the chapter that does not load, and checks the others", async () => {
  expect(await checkUnloaded([])).toMatchSnapshot();
});
