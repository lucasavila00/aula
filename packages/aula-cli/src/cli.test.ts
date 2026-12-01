import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { defineProject, defineChapter } from "@beff/aula";
import * as engine from "@beff/aula/text";
import type { ChapterText, Narration } from "@beff/aula/text";
import { describe, expect, test } from "vitest";

import { userCache } from "./cache.ts";
import type { EngineCapability, FsCapability } from "./capabilities.ts";
import { subtitles } from "./media.ts";
import { cueWindow } from "./narration.ts";
import { Problems } from "./problems.ts";
import { Progress } from "./progress.ts";
import { theme } from "./fixtures/errors/theme.ts";
import { findWorkspace, header, pickProject, projectModules, projectsOf, chapterIndex } from "./project.ts";
import { USAGE, parse } from "./run.ts";
import { openCount, paragraphCue } from "./texts.ts";

// A wrong argument throws Problems: the snapshot is its diagnostics.
expect.addSnapshotSerializer({
  test: (value: unknown) => value instanceof Problems,
  serialize: (value: Problems, config, indentation, depth, refs, printer) =>
    printer(value.diagnostics, config, indentation, depth, refs),
});

// A place in a chapter module.
const placeAt = (line: number) => ({ file: "c.ts", line, col: 1 });

describe("aula CLI", () => {
  test("a chapter is its name, and the title card is title", () => {
    const names = ["title", "01-a", "02-b"];
    expect(chapterIndex(names, "02-b")).toBe(2);
    expect(chapterIndex(names, "title")).toBe(0);
  });

  test("a wrong chapter name is the message and the hint, with no location or frames", () => {
    expect(() => chapterIndex(["title", "01-a", "02-b"], "02-nope")).toThrowErrorMatchingInlineSnapshot(`
      [
        {
          "message": "No chapter '02-nope': use one of [title, 01-a, 02-b]",
          "related": [],
          "severity": "error",
          "stack": [],
        },
      ]
    `);
  });

  test("check counts the open moves of the given chapters only", () => {
    const at = { file: "c.ts", line: 1, col: 1 };
    const chapter = (done: boolean[]): ChapterText => ({
      place: at,
      heading: "h",
      metaphor: "m",
      paragraphs: [
        {
          place: at,
          notes: [],
          says: [{ place: at, text: "a" }],
          moves: done.map((d) => ({ place: at, note: "n", done: d, say: 0 })),
        },
      ],
    });
    // Chapter 1 has two open moves, chapter 2 one; 0 is the title card.
    const chapters = [chapter([false, false]), chapter([true, false])];
    expect([openCount(chapters, [0, 1, 2]), openCount(chapters, [2]), openCount(chapters, [0])]).toMatchInlineSnapshot(`
      [
        3,
        1,
        0,
      ]
    `);
  });

  test("preview <chapter>:<line>: a line in no paragraph is an error with the paragraph lines", () => {
    const text: ChapterText = {
      place: placeAt(10),
      heading: "h",
      metaphor: "m",
      paragraphs: [95, 140, 210].map((line) => ({
        place: placeAt(line),
        notes: [],
        says: [{ place: placeAt(line + 1), text: "a" }],
        moves: [],
      })),
    };
    const capabilities = Capabilities.create<EngineCapability>({ engine });
    expect(paragraphCue(capabilities, text, "01-a", 150)).toBe(2);
    expect(() => paragraphCue(capabilities, text, "01-a", 40)).toThrowErrorMatchingInlineSnapshot(`
      [
        {
          "message": "line 40 of 01-a is in no paragraph; the paragraphs start at lines 95, 140 and 210",
          "related": [],
          "severity": "error",
          "stack": [],
        },
      ]
    `);
  });

  test("options: flags, valued options and unknown ones", () => {
    const args = parse(["first-video", "--port", "8080", "--json", "02-x"], ["--json", "--port"]);
    expect(args).toMatchInlineSnapshot(`
      {
        "flags": Set {
          "--json",
        },
        "positional": [
          "first-video",
          "02-x",
        ],
        "values": Map {
          "--port" => 8080,
        },
      }
    `);
    expect(() => parse(["--port", "x"], ["--port"])).toThrowErrorMatchingInlineSnapshot(`
      [
        {
          "message": "--port x is not a number",
          "related": [],
          "severity": "error",
          "stack": [],
        },
      ]
    `);
    expect(() => parse(["--draft"], [])).toThrowErrorMatchingInlineSnapshot(`
      [
        {
          "hint": "run \`aula help\` for the options of each command",
          "message": "unknown option --draft",
          "related": [],
          "severity": "error",
          "stack": [],
        },
      ]
    `);
  });

  test("the usage", () => {
    expect(USAGE).toMatchSnapshot();
  });

  test("the user cache folder of each platform", () => {
    expect([
      userCache("darwin", "/Users/a", {}),
      userCache("linux", "/home/a", {}),
      userCache("linux", "/home/a", { XDG_CACHE_HOME: "/var/cache/a" }),
      userCache("linux", "/home/a", { XDG_CACHE_HOME: "relative" }),
    ]).toMatchInlineSnapshot(`
      [
        "/Users/a/Library/Caches/aula",
        "/home/a/.cache/aula",
        "/var/cache/a/aula",
        "/home/a/.cache/aula",
      ]
    `);
  });

  test("the workspace is the nearest folder with projects/; a project is a folder with index.ts", async () => {
    const capabilities = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync } });
    const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "aula-workspace-")));
    for (const folder of ["projects/b-video/pictures", "projects/a-video", "projects/notes"]) {
      await fs.mkdir(path.join(root, folder), { recursive: true });
    }
    for (const file of ["projects/b-video/index.ts", "projects/a-video/index.ts", "projects/notes/notes.md"]) {
      await fs.writeFile(path.join(root, file), "");
    }
    const workspace = findWorkspace(capabilities, path.join(root, "projects/b-video/pictures"));
    expect(workspace).toEqual({ root });
    expect(await projectModules(capabilities, workspace)).toEqual([
      path.join(root, "projects/a-video/index.ts"),
      path.join(root, "projects/b-video/index.ts"),
    ]);
    expect(() => findWorkspace(capabilities, path.join(root, "projects"))).not.toThrow();
    await fs.rm(root, { recursive: true });
    expect(() => findWorkspace(capabilities, root)).toThrow(/^No aula workspace in /);

    const chapter = defineChapter({ heading: "Who absorbs the loss?", metaphor: "m", rows: () => [] });
    const demo = defineProject({ title: "Démo: Two Columns", theme, chapters: [chapter] });
    const [project] = projectsOf(workspace, [demo]);
    expect(project?.slug).toBe("demo-two-columns");
    expect(project?.names).toEqual(["title", "01-who-absorbs-the-loss"]);
    expect(project && header(project)).toBe("# Démo: Two Columns\n");
    const projects = projectsOf(workspace, [demo, defineProject({ title: "Other", theme, chapters: [chapter] })]);
    expect(pickProject(projects, "other")).toBe(projects[1]);
    expect(() => pickProject(projects, "0")).toThrow(/^No project '0'/);
    expect(() => pickProject(projects, "nope")).toThrowErrorMatchingInlineSnapshot(`
      [
        {
          "message": "No project 'nope': use one of [demo-two-columns, other]",
          "related": [],
          "severity": "error",
          "stack": [],
        },
      ]
    `);
    expect(() => projectsOf(workspace, [demo, demo])).toThrow("give each project its own title");
  });

  test("subtitles follow the cue speech", () => {
    const n: Narration = {
      sampleRate: 1000,
      durationSeconds: 3725.25,
      chapters: [{ firstCue: 0, startFrame: 0, endFrame: 3725250 }],
      cues: [
        { text: "Title.", startFrame: 0, speechStartFrame: 0, endFrame: 1500, words: [] },
        { text: "Lines end.", startFrame: 1500, speechStartFrame: 2000, endFrame: 3725250, words: [] },
      ],
    };
    expect(subtitles(n)).toBe(
      "1\n00:00:00,000 --> 00:00:01,500\nTitle.\n\n2\n00:00:02,000 --> 01:02:05,250\nLines end.\n",
    );
  });

  test("progress counts the items done, with no times", () => {
    const p = new Progress(3);
    expect(p.line("S0")).toBe("[0/3] S0");
    p.advance();
    expect(p.line("S1")).toBe("[1/3] S1");
  });

  test("cues select a frame window of the chapter", () => {
    const n: Narration = {
      sampleRate: 1000,
      durationSeconds: 6,
      chapters: [
        { firstCue: 0, startFrame: 0, endFrame: 1000 },
        { firstCue: 1, startFrame: 1000, endFrame: 6000 },
      ],
      cues: [0, 1000, 2000, 4000].map((s) => ({
        text: "x",
        startFrame: s,
        speechStartFrame: s,
        endFrame: s + 900,
        words: [],
      })),
    };
    expect([cueWindow(n, 1, 1, 75), cueWindow(n, 1, 2, 75)]).toMatchInlineSnapshot(`
      [
        [
          15,
          45,
        ],
        [
          45,
          75,
        ],
      ]
    `);
    expect(() => cueWindow(n, 1, 3, 75)).toThrowErrorMatchingInlineSnapshot(`[AulaError: Cue 3 is not in 0-2]`);
  });

  test(
    "a closed output pipe does not stop a command: it runs to the end, with no error",
    { timeout: 60_000 },
    async () => {
      // As `aula timeline first-video | head -0`: the reader closes stdout before the first line.
      const child = spawn("node", [fileURLToPath(new URL("cli.ts", import.meta.url)), "timeline", "first-video"], {
        cwd: fileURLToPath(new URL("../../../examples", import.meta.url)),
        stdio: ["ignore", "pipe", "pipe"],
      });
      child.stdout.destroy();
      let stderr = "";
      child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
      const code = await new Promise<number | null>((resolve) => child.on("close", resolve));
      expect(stderr).not.toContain("EPIPE");
      expect(code).toBe(0);
    },
  );
});
