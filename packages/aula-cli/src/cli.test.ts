import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { defineProject, defineChapter } from "@beff/aula";
import type { ChapterText } from "@beff/aula/text";
import { describe, expect, test } from "vitest";

import { userCache, workspaceCache } from "./cache.ts";
import type { FsCapability } from "./capabilities.ts";
import { subtitles } from "./media.ts";
import { cueWindow, parseNarration } from "./narration.ts";
import { Problems } from "./problems.ts";
import { Progress } from "./progress.ts";
import { findWorkspace, header, pickProject, projectsOf, chapterIndex } from "./project.ts";
import { USAGE, parse } from "./run.ts";
import { openCount } from "./texts.ts";

// A wrong argument throws Problems: the snapshot is its diagnostics.
expect.addSnapshotSerializer({
  test: (value: unknown) => value instanceof Problems,
  serialize: (value: Problems, config, indentation, depth, refs, printer) =>
    printer(value.diagnostics, config, indentation, depth, refs),
});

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
          "hint": "run \`aula help\` for the usage",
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
          "hint": "run \`aula help\` for the usage",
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
    expect(workspaceCache("/Users/a/Library/Caches/aula", "/work/videos")).toMatchInlineSnapshot(
      `"/Users/a/Library/Caches/aula/videos-5498ffac8d92cb45"`,
    );
  });

  test("the workspace is the nearest package.json with an aula field; a project is a slug or an index", async () => {
    const capabilities = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync } });
    const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "aula-workspace-")));
    await fs.mkdir(path.join(root, "videos"), { recursive: true });
    await fs.writeFile(
      path.join(root, "package.json"),
      JSON.stringify({ aula: { entry: "videos/index.ts", theme: "./theme.ts" } }),
    );
    await fs.writeFile(path.join(root, "videos", "package.json"), "{}");
    const workspace = await findWorkspace(capabilities, path.join(root, "videos"), "/cache/aula");
    expect(workspace).toEqual({
      root,
      entry: path.join(root, "videos", "index.ts"),
      cache: workspaceCache("/cache/aula", root),
      theme: "./theme.ts",
    });
    await fs.rm(root, { recursive: true });

    const chapter = defineChapter({ heading: "Who absorbs the loss?", metaphor: "m", rows: () => [] });
    const demo = defineProject({ title: "Démo: Two Columns", chapters: [chapter] });
    const [project] = projectsOf(workspace, [demo]);
    expect(project?.slug).toBe("demo-two-columns");
    expect(project?.names).toEqual(["title", "01-who-absorbs-the-loss"]);
    expect(project && path.relative(workspace.cache, project.cache)).toMatchInlineSnapshot(`"demo-two-columns"`);
    expect(project && header(project)).toBe("# Démo: Two Columns\n");
    const projects = projectsOf(workspace, [demo, defineProject({ title: "Other", chapters: [chapter] })]);
    expect(pickProject(projects, "other")).toBe(projects[1]);
    expect(() => pickProject(projects, "0")).toThrow(/^No project '0'/);
    expect(() => pickProject(projects, "nope")).toThrowErrorMatchingInlineSnapshot(`
      [
        {
          "hint": "run \`aula help\` for the usage",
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
    const n = parseNarration(
      JSON.stringify({
        sample_rate: 1000,
        duration_seconds: 3725.25,
        chapters: [{ first_cue: 0 }],
        cues: [
          { text: "Title.", start_frame: 0, end_frame: 1500 },
          { text: "Lines end.", start_frame: 1500, speech_start_frame: 2000, end_frame: 3725250 },
        ],
      }),
    );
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

  test("a narration file that is not valid: JSON.parse's error, or one that names the file and the fix", () => {
    const file = "output/demo/narration.meta.json";
    expect(() => parseNarration("{", file)).toThrowErrorMatchingInlineSnapshot(
      `[SyntaxError: Expected property name or '}' in JSON at position 1 (line 1 column 2)]`,
    );
    expect(() => parseNarration("{}", file)).toThrowErrorMatchingInlineSnapshot(
      `[AulaError: output/demo/narration.meta.json: #0 (chapters) expected array, received: undefined | #1 (cues) expected array, received: undefined | #2 (duration_seconds) expected number, received: undefined | #3 (sample_rate) expected number, received: undefined]`,
    );
    expect(() => parseNarration("{}", file)).toThrow(
      expect.objectContaining({ hint: "run `aula narrate <project>` to write it again" }),
    );
  });

  test(
    "a closed output pipe does not stop a command: it runs to the end, with no error",
    { timeout: 60_000 },
    async () => {
      // As `aula timeline first-video | head -0`: the reader closes stdout before the first line.
      const child = spawn("node", [fileURLToPath(new URL("cli.ts", import.meta.url)), "timeline", "first-video"], {
        cwd: fileURLToPath(new URL("../../..", import.meta.url)),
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
