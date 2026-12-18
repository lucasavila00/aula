// The executor and the printer of effects, with a fake file system and a fake spawn that
// record each call.
import { existsSync, readFileSync, statSync } from "node:fs";
import * as nodeFs from "node:fs/promises";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import { error, type InstallStep, type ShownEffect } from "aula-engine";
import type { FsCapability } from "aula-voice/node";
import { apply, shown, type SpawnCapability } from "../src/effects.ts";
import { fakeSpawn } from "./fake-spawn.ts";

const FOLDER = "/work";

/** The real reads: the executor calls only the write functions below. */
const realFs = { ...nodeFs, existsSync, statSync, readFileSync };

/** A fake file system and spawn that keep each call. `symlink` throws for a path under
 * `refused`, and each command ends with `exitCode`. */
function recording(refused: string, exitCode: number) {
  const calls: string[] = [];
  const capabilities = Capabilities.create<FsCapability | SpawnCapability>({
    spawn: fakeSpawn(calls, exitCode),
    fs: {
      ...realFs,
      mkdir: async (folder) => {
        calls.push(`mkdir ${String(folder)}`);
        return undefined;
      },
      writeFile: async (file, text) => {
        calls.push(`writeFile ${typeof file === "string" ? file : ""} ${typeof text === "string" ? text : ""}`);
      },
      rm: async (at) => {
        calls.push(`rm ${String(at)}`);
      },
      symlink: async (target, at) => {
        if (String(at).startsWith(refused)) throw new Error(`EACCES: permission denied, symlink '${String(at)}'`);
        calls.push(`symlink ${String(target)} ${String(at)}`);
      },
    },
  });
  return { calls, capabilities };
}

const step = (effects: ShownEffect[]): InstallStep => ({
  tag: "apply",
  val: { effects, hint: "the hint" },
});

const STEPS: InstallStep[] = [
  step([{ effect: { tag: "run", val: { command: "npm", args: ["install"], cwd: FOLDER } }, text: "run npm install" }]),
  step([{ effect: { tag: "write", val: ["/work/a/b.json", "{}"] }, text: "write a/b.json" }]),
  step([
    { effect: { tag: "remove", val: "/work/.claude/skills/x" }, text: "remove .claude/skills/x" },
    {
      effect: { tag: "link", val: ["/work/.claude/skills/x", "/work/node_modules/m/skills/x"] },
      text: "link .claude/skills/x to node_modules/m/skills/x",
    },
    { effect: { tag: "write", val: ["/work/after.txt", "never"] }, text: "write after.txt" },
  ]),
  step([
    {
      effect: { tag: "link", val: ["/work/.agents/skills/x", "/work/node_modules/m/skills/x"] },
      text: "link .agents/skills/x to node_modules/m/skills/x",
    },
  ]),
];

test("apply does the effects in order; a failed effect skips the rest of its step only", async () => {
  const { calls, capabilities } = recording("/work/.claude", 0);
  const outcomes = [];
  for (const one of STEPS) outcomes.push(await apply(capabilities, one));
  expect(calls).toEqual([
    "run npm install in /work",
    "mkdir /work/a",
    "writeFile /work/a/b.json {}",
    "rm /work/.claude/skills/x",
    "mkdir /work/.claude/skills",
    "mkdir /work/.agents/skills",
    "symlink ../../node_modules/m/skills/x /work/.agents/skills/x",
  ]);
  expect(outcomes.flatMap((outcome) => outcome.lines)).toEqual([
    "done: run npm install",
    "done: write a/b.json",
    "done: remove .claude/skills/x",
    "done: link .agents/skills/x to node_modules/m/skills/x",
  ]);
  expect(
    outcomes.flatMap((outcome) => outcome.failed).map(({ code, message, hint }) => ({ code, message, hint })),
  ).toEqual([
    {
      code: "install-failed",
      message:
        "cannot link .claude/skills/x to node_modules/m/skills/x: EACCES: permission denied, symlink '/work/.claude/skills/x'",
      hint: "the hint",
    },
  ]);
});

test("a run that exits with 2 fails with its exit code", async () => {
  const { capabilities } = recording("/none", 2);
  const outcome = await apply(capabilities, STEPS[0] ?? step([]));
  expect(outcome.lines).toEqual([]);
  expect(outcome.failed.map(({ message }) => message)).toEqual(["cannot run npm install: it stopped with exit code 2"]);
});

test("shown gives the same steps as text and changes nothing", () => {
  expect(STEPS.flatMap((one) => shown(one).lines)).toEqual([
    "would run npm install",
    "would write a/b.json",
    "would remove .claude/skills/x",
    "would link .claude/skills/x to node_modules/m/skills/x",
    "would write after.txt",
    "would link .agents/skills/x to node_modules/m/skills/x",
  ]);
  const failed = error("no", { code: "test-failed" });
  expect(shown({ tag: "refuse", val: failed })).toEqual({ lines: [], failed: [failed] });
  expect(shown({ tag: "wait", val: { does: "link the skills", failed } })).toEqual({
    lines: ["would link the skills, after the steps above"],
    failed: [],
  });
});
