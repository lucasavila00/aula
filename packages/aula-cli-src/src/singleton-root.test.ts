// Singleton commands (preview, export, bundle, script, timeline): same root resolver as check /
// web / site; after draft filtering they need exactly one project (#669).
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import { draftSkipMessage, Problems } from "@beff/aula-project";
import type { ClockCapability, FsCapability, LogCapability } from "./capabilities.ts";
import { folderArgs, optionsOf, parse } from "./run.ts";
import { resolveOneProject } from "./workspace-load.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const PLAYLIST = path.join(ROOT, "examples/playlist");
const DRAFT = path.join(PLAYLIST, "03-wip");
const PROJECT = path.join(PLAYLIST, "01-start-here");

type Caps = Capabilities<FsCapability | LogCapability>;

async function withCaps<T>(run: (capabilities: Caps, out: string[]) => Promise<T>): Promise<{ ok: T; out: string[] }> {
  const out: string[] = [];
  const capabilities = Capabilities.create<ClockCapability | FsCapability | LogCapability>({
    clock: { now: () => 0, timeout: () => new AbortController().signal },
    fs: { ...fs, existsSync, statSync, readFileSync },
    log: {
      out: (line) => void out.push(line),
      write: (text) => void out.push(text),
      err: (line) => void out.push(line),
    },
  });
  return { ok: await run(capabilities, out), out };
}

test("singleton options: --include-drafts is allowed; missing folder uses the shared error", () => {
  for (const command of ["preview", "export", "bundle", "script", "timeline"] as const) {
    // timeline also prints its pace report as JSON; export also writes an SRT file (--srt). Each
    // command that narrates takes the voice of the run (--voice).
    const own = { timeline: ["--json"], export: ["--srt"] }[command as string] ?? [];
    const voice = command === "bundle" ? [] : ["--voice"];
    expect(optionsOf(command)).toEqual([...own, "--include-drafts", ...voice]);
    expect(() => folderArgs("/work", command, parse([], optionsOf(command)))).toThrow(
      "missing <folder>: the project folder, which has index.ts",
    );
  }
  expect(folderArgs("/work", "script", parse([".", "--include-drafts"], optionsOf("script")))).toEqual({
    folder: "/work",
    rest: [],
  });
});

test("resolveOneProject: a project folder gives that one project", async () => {
  const { ok, out } = await withCaps((capabilities) => resolveOneProject(capabilities, PROJECT, false, "preview"));
  expect(ok.folder).toBe(PROJECT);
  expect(ok.project.name).toBe("start-here");
  expect(out).toEqual([]);
});

test("resolveOneProject: a draft project needs --include-drafts", async () => {
  const { out } = await withCaps(async (capabilities) => {
    await expect(resolveOneProject(capabilities, DRAFT, false, "export")).rejects.toThrow(Problems);
    await expect(resolveOneProject(capabilities, DRAFT, false, "export")).rejects.toThrow(
      "aula export needs exactly one project after filtering",
    );
  });
  expect(out).toContain(draftSkipMessage("03-wip"));

  const { ok } = await withCaps((capabilities) => resolveOneProject(capabilities, DRAFT, true, "export"));
  expect(ok.folder).toBe(DRAFT);
  expect(ok.project.name).toBe("wip");
});

test("resolveOneProject: a playlist with more than one project is an error", async () => {
  await withCaps(async (capabilities) => {
    await expect(resolveOneProject(capabilities, PLAYLIST, false, "bundle")).rejects.toThrow(
      "aula bundle needs exactly one project after filtering",
    );
  });
});

test("--srt is an option of export only", () => {
  expect(parse(["first-video", "out.mp4", "--srt", "out.srt"], optionsOf("export")).values.get("--srt")).toBe(
    "out.srt",
  );
  expect(() => parse(["first-video", "--srt", "out.srt"], optionsOf("preview"))).toThrow("unknown option --srt");
});
