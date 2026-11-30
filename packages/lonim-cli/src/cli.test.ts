import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import { defineProject, defineScene } from "@beff/lonim";
import { describe, expect, test } from "vitest";

import type { FsCapability } from "./capabilities.ts";
import { spoken } from "./guard.ts";
import { subtitles } from "./media.ts";
import { cueWindow, parseNarration } from "./narration.ts";
import { Progress, clock } from "./progress.ts";
import { findWorkspace, header, pickProject, projectsOf, chapterIndex } from "./project.ts";
import { parse } from "./run.ts";

describe("lonim CLI", () => {
  test("a chapter is its name or its number", () => {
    const names = ["00-title", "01-a", "02-b"];
    expect(chapterIndex(names, "02-b")).toBe(2);
    expect(chapterIndex(names, "1")).toBe(1);
    expect(() => chapterIndex(names, "3")).toThrow('3 is not one of ["00-title", "01-a", "02-b"]');
  });

  test("options: flags, valued options and unknown ones", () => {
    const args = parse(["bank", "--line", "131", "--final", "02-x"], ["--final", "--line"]);
    expect(args.positional).toEqual(["bank", "02-x"]);
    expect(args.values.get("--line")).toBe(131);
    expect(args.flags.has("--final")).toBe(true);
    expect(() => parse(["--line", "x"], ["--line"])).toThrow("--line x is not a number");
    expect(() => parse(["--draft"], [])).toThrow(/^unknown option --draft/);
  });

  test("the workspace is the nearest package.json with an lonim field; a project is a slug or an index", async () => {
    const capabilities = Capabilities.create<FsCapability>({ fs });
    const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "lonim-workspace-")));
    await fs.mkdir(path.join(root, "videos"), { recursive: true });
    await fs.writeFile(
      path.join(root, "package.json"),
      JSON.stringify({ lonim: { entry: "videos/index.ts", output: "out", theme: "./theme.ts" } }),
    );
    await fs.writeFile(path.join(root, "videos", "package.json"), "{}");
    const workspace = await findWorkspace(capabilities, path.join(root, "videos"));
    expect(workspace).toEqual({
      root,
      entry: path.join(root, "videos", "index.ts"),
      output: path.join(root, "out"),
      theme: "./theme.ts",
    });
    await fs.rm(root, { recursive: true });

    const scene = defineScene({ heading: "Who absorbs the loss?", metaphor: "m" }, () => {});
    const demo = defineProject({ title: "Démo: Two Columns", article: "a.md", chapters: [scene] });
    const [project] = projectsOf(workspace, [demo]);
    expect(project?.slug).toBe("demo-two-columns");
    expect(project?.names).toEqual(["00-title", "01-who-absorbs-the-loss"]);
    expect(project?.output).toBe(path.join(root, "out", "demo-two-columns"));
    expect(project && header(project)).toBe("# Démo: Two Columns\n");
    const projects = projectsOf(workspace, [demo, defineProject({ title: "Other", article: "", chapters: [scene] })]);
    expect(pickProject(projects, "other")).toBe(projects[1]);
    expect(pickProject(projects, "0")).toBe(projects[0]);
    expect(() => pickProject(projects, "nope")).toThrow(/^No project 'nope': use one of \[demo-two-columns, other\]/);
    expect(() => projectsOf(workspace, [demo, demo])).toThrow("give each project its own title");
    // @ts-expect-error -- the runtime check of a chapter that is not a scene
    expect(() => defineProject({ title: "T", article: "", chapters: ["01-a/scene.ts"] })).toThrow(
      'chapter 1 is the string "01-a/scene.ts", not a scene made by defineScene',
    );
  });

  test("the guard reads each paragraph's spoken text without running the scene", () => {
    const scene = [
      'export default defineScene({ heading: "h", metaphor: "m" }, (s) => {',
      '  s.paragraph({ sources: [], mechanism: "m", labels: [] });',
      '  s.say("A \\"bank\\" owns loans.");',
      '  // s.say("not this");',
      "  s.say(",
      "    'It owes deposits.',",
      "  );",
      '  s.paragraph({ sources: [], mechanism: "m", labels: [] });',
      "  s.say(`So \\u00e9.`);",
      "});",
    ].join("\n");
    expect(spoken(scene)).toEqual([
      { line: 2, text: 'A "bank" owns loans. It owes deposits.' },
      { line: 8, text: "So é." },
    ]);
  });

  test("subtitles follow the cue speech", () => {
    const n = parseNarration(
      JSON.stringify({
        sample_rate: 1000,
        duration_seconds: 3725.25,
        chapters: [{ first_cue: 0 }],
        cues: [
          { text: "Title.", start_frame: 0, end_frame: 1500 },
          { text: "Banks lend.", start_frame: 1500, speech_start_frame: 2000, end_frame: 3725250 },
        ],
      }),
    );
    expect(subtitles(n)).toBe(
      "1\n00:00:00,000 --> 00:00:01,500\nTitle.\n\n2\n00:00:02,000 --> 01:02:05,250\nBanks lend.\n",
    );
  });

  test("the clock reads minutes and hours, and the estimate follows the rate so far", () => {
    expect(clock(75.4)).toBe("1:15");
    expect(clock(3725)).toBe("1:02:05");
    const p = new Progress(300, 0);
    expect(p.line(0, "S0")).toBe("[0:00 elapsed, ? left] S0");
    p.advance(100);
    expect(p.line(60, "S1")).toBe("[1:00 elapsed, 2:00 left] S1");
  });

  test("cues select a frame window of the chapter", () => {
    const n = parseNarration(
      JSON.stringify({
        sample_rate: 1000,
        duration_seconds: 6,
        chapters: [
          { first_cue: 0, start_frame: 0, end_frame: 1000 },
          { first_cue: 1, start_frame: 1000, end_frame: 6000 },
        ],
        cues: [0, 1000, 2000, 4000].map((s) => ({ text: "x", start_frame: s, end_frame: s + 900 })),
      }),
    );
    expect(cueWindow(n, 1, "1", 75)).toEqual([15, 45]);
    expect(cueWindow(n, 1, "1-2", 75)).toEqual([15, 75]);
    expect(() => cueWindow(n, 1, "3", 75)).toThrow("Cues 3 are not in 0-2");
  });
});
