// The executor and the printer of effects, with a fake file system and a fake runCommand that
// record each call.
import { existsSync, readFileSync, statSync } from "node:fs";
import * as nodeFs from "node:fs/promises";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import { error } from "aula-engine";
import type { FsCapability } from "aula-voice/node";
import { apply, describe, type RunCommandCapability, shown, type Step } from "../src/effects.ts";

const FOLDER = "/work";

/** The real reads: the executor calls only the write functions below. */
const realFs = { ...nodeFs, existsSync, statSync, readFileSync };

/** A fake file system and runCommand that keep each call. `symlink` throws for a path under
 * `refused`, and `runCommand` gives `exitCode`. */
function recording(refused: string, exitCode: number) {
  const calls: string[] = [];
  const runCommand = async (command: string, args: readonly string[], cwd: string) => {
    calls.push(`run ${command} ${args.join(" ")} in ${cwd}`);
    return exitCode;
  };
  const capabilities = Capabilities.create<FsCapability | RunCommandCapability>({
    runCommand,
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

const step = (effects: Extract<Step, { kind: "apply" }>["effects"]): Step => ({
  kind: "apply",
  effects,
  code: "test-failed",
  hint: "the hint",
});

const STEPS: Step[] = [
  step([{ kind: "run", command: "npm", args: ["install"], cwd: FOLDER }]),
  step([{ kind: "write", file: "/work/a/b.json", text: "{}" }]),
  step([
    { kind: "remove", path: "/work/.claude/skills/x" },
    { kind: "link", at: "/work/.claude/skills/x", target: "/work/node_modules/m/skills/x" },
    { kind: "write", file: "/work/after.txt", text: "never" },
  ]),
  step([{ kind: "link", at: "/work/.agents/skills/x", target: "/work/node_modules/m/skills/x" }]),
];

test("apply does the effects in order; a failed effect skips the rest of its step only", async () => {
  const { calls, capabilities } = recording("/work/.claude", 0);
  const outcomes = [];
  for (const one of STEPS) outcomes.push(await apply(capabilities, one, FOLDER));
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
      code: "test-failed",
      message:
        "cannot link .claude/skills/x to node_modules/m/skills/x: EACCES: permission denied, symlink '/work/.claude/skills/x'",
      hint: "the hint",
    },
  ]);
});

test("a run that exits with 2 fails with its exit code", async () => {
  const { capabilities } = recording("/none", 2);
  const outcome = await apply(capabilities, STEPS[0] ?? step([]), FOLDER);
  expect(outcome.lines).toEqual([]);
  expect(outcome.failed.map(({ message }) => message)).toEqual(["cannot run npm install: it stopped with exit code 2"]);
});

test("shown gives the same steps as text and changes nothing", () => {
  expect(STEPS.flatMap((one) => shown(one, FOLDER).lines)).toEqual([
    "would run npm install",
    "would write a/b.json",
    "would remove .claude/skills/x",
    "would link .claude/skills/x to node_modules/m/skills/x",
    "would write after.txt",
    "would link .agents/skills/x to node_modules/m/skills/x",
  ]);
  const failed = error("no", { code: "test-failed" });
  expect(shown({ kind: "refuse", failed }, FOLDER)).toEqual({ lines: [], failed: [failed] });
  expect(shown({ kind: "wait", does: "link the skills", failed }, FOLDER)).toEqual({
    lines: ["would link the skills, after the steps above"],
    failed: [],
  });
  expect(describe({ kind: "run", command: "npm", args: ["ci"], cwd: "/work/sub" }, FOLDER)).toBe("run npm ci in sub");
});
