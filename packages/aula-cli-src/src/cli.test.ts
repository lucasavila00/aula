import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

import { defineProject, defineChapter } from "@beff/aula";
import { chapterNames, loadEngine } from "@beff/aula-core/run";
import type { ChapterText } from "@beff/aula-core/text";
import {
  chapterIndex,
  chapterIndexes,
  header,
  openCount,
  paragraphCue,
  previewTargets,
  Problems,
} from "@beff/aula-project";
import { nameOf } from "@beff/aula-project/node";
import { beforeAll, describe, expect, test } from "vitest";

import { theme } from "./fixtures/errors/theme.ts";
import { checkOptions, fileArgument, optionsOf, parse, siteOptions, USAGE, webOptions } from "./run.ts";

// A wrong argument throws Problems: the snapshot is its diagnostics.
expect.addSnapshotSerializer({
  test: (value: unknown) => value instanceof Problems,
  serialize: (value: Problems, config, indentation, depth, refs, printer) =>
    printer(value.diagnostics, config, indentation, depth, refs),
});

// A place in a chapter module.
const placeAt = (line: number) => ({ file: "c.ts", line, col: 1 });

// `paragraphCue` runs in the engine: this file loads it, so no test needs another file first (#972).
beforeAll(() => loadEngine());

const options = (argv: string[]) => siteOptions("/work", parse(argv, optionsOf("site")));
const web = (argv: string[]) => webOptions("/work", parse(argv, optionsOf("web")));
const check = (argv: string[]) => checkOptions("/work", parse(argv, optionsOf("check")));

describe("aula CLI", () => {
  test("USAGE uses <chapter> only and requires <folder> except tokens", () => {
    expect(USAGE).toContain("aula check <folder> [<chapter> ...] [--json] [--include-drafts]");
    expect(USAGE).toContain(
      "a playlist prints\n                                          progress and a short summary on stderr, and checks\n                                          projects at the same time up to the CPU count with\n                                          a pool of long-lived check workers",
    );
    expect(USAGE).toContain("aula preview <folder> <out> [<chapter>[:<line>] ...] [--include-drafts]");
    expect(USAGE).toContain("aula export <folder> <file.mp4> [--srt <file.srt>] [--include-drafts]");
    expect(USAGE).toContain("aula web <folder> [--port N] [--host H] [--include-drafts]");
    expect(USAGE).toContain("aula bundle <folder> <file.zip> [--include-drafts]");
    expect(USAGE).toContain("aula site <folder> <out> [--title <text>] [--base <path>] [--include-drafts]");
    expect(USAGE).toContain("aula script <folder> [<chapter> ...] [--include-drafts]");
    expect(USAGE).toContain("aula timeline <folder> [<chapter> ...] [--json] [--include-drafts]");
    expect(USAGE).toContain("aula tokens");
    expect(USAGE).toContain(". means the current folder");
    expect(USAGE).toContain("title is not a\nchapter argument");
    expect(USAGE).not.toMatch(/\[<folder>\]/);
    expect(USAGE).not.toMatch(/\| title/);
    expect(USAGE).not.toContain("cwd when omitted");
    expect(USAGE).not.toContain("default folder is the current working directory");
  });

  test("a chapter id resolves; title is not a chapter argument", () => {
    const names = ["title", "01-a", "02-b"];
    expect(chapterIndex(names, "02-b")).toBe(2);
    expect(() => chapterIndex(names, "title")).toThrowErrorMatchingInlineSnapshot(`
      [
        {
          "code": "wrong-argument",
          "hint": "omit <chapter> to check or preview the whole project, including the title card",
          "message": "title is not a chapter: give a chapter id such as 01-double-the-side",
          "related": [],
          "severity": "error",
          "stack": [],
        },
      ]
    `);
  });

  test("a wrong chapter id is the message and the hint, without title in the list", () => {
    expect(() => chapterIndex(["title", "01-a", "02-b"], "02-nope")).toThrowErrorMatchingInlineSnapshot(`
      [
        {
          "code": "wrong-argument",
          "message": "No chapter '02-nope': use one of [01-a, 02-b]",
          "related": [],
          "severity": "error",
          "stack": [],
        },
      ]
    `);
  });

  test("chapterIndexes and previewTargets reject title; a full project still includes the title card", () => {
    const chapter = defineChapter({ heading: "A", metaphor: "m", camera: "off", rows: () => [] });
    const project = defineProject({ music: false, title: "T", theme, chapters: [chapter] });
    expect(chapterIndexes(project, [])).toBeNull();
    expect(previewTargets(project, []).map((t) => t.index)).toEqual([0, 1]);
    expect(() => chapterIndexes(project, ["title"])).toThrow("title is not a chapter");
    expect(() => previewTargets(project, ["title"])).toThrow("title is not a chapter");
    expect(() => previewTargets(project, ["title:1"])).toThrow("title is not a chapter");
  });

  test("check counts the open moves of the given chapters only", () => {
    const at = { file: "c.ts", line: 1, col: 1 };
    const chapter = (done: boolean[]): ChapterText => ({
      place: at,
      heading: "h",
      headingSpoken: "h",
      headingPlain: "h".split(" "),
      metaphor: "m",
      paragraphs: [
        {
          place: at,
          notes: [],
          says: [{ place: at, text: "a", spoken: "a", plain: "a".split(" ") }],
          moves: done.map((d) => ({ place: at, note: "n", timing: "25%", done: d, say: 0 })),
          embeds: [],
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
      headingSpoken: "h",
      headingPlain: "h".split(" "),
      metaphor: "m",
      paragraphs: [95, 140, 210].map((line) => ({
        place: placeAt(line),
        notes: [],
        says: [{ place: placeAt(line + 1), text: "a", spoken: "a", plain: "a".split(" ") }],
        moves: [],
        embeds: [],
      })),
    };
    expect(paragraphCue(text, "01-a", 150)).toBe(2);
    expect(() => paragraphCue(text, "01-a", 40)).toThrowErrorMatchingInlineSnapshot(`
      [
        {
          "code": "wrong-argument",
          "message": "line 40 of 01-a is in no paragraph; the paragraphs start at lines 95, 140 and 210",
          "related": [],
          "severity": "error",
          "stack": [],
        },
      ]
    `);
  });

  test("aula site: the folders, the title (the folder's name by default), the base path and --copy-assets", () => {
    expect(options(["videos", "out"])).toEqual({
      folder: "/work/videos",
      out: "/work/out",
      title: "videos",
      base: null,
      includeDrafts: false,
      copyAssets: false,
    });
    expect(
      options(["/a/b", "out", "--title", "My videos", "--base", "/aula/", "--include-drafts", "--copy-assets"]),
    ).toEqual({
      folder: "/a/b",
      out: "/work/out",
      title: "My videos",
      base: "/aula/",
      includeDrafts: true,
      copyAssets: true,
    });
    expect(() => options(["videos"])).toThrow("aula site takes a folder and an output folder");
    expect(() => options(["a", "b", "c"])).toThrow("aula site takes a folder and an output folder");
    expect(() => options(["a", "b", "--base", "aula"])).toThrow("--base aula must start and end with /");
    expect(() => options(["a", "b", "--port", "1"])).toThrow("unknown option --port");
  });

  test("aula web: required folder, port and host (127.0.0.1 by default); . is the current folder", () => {
    expect(() => web([])).toThrow("missing <folder>: the project folder, which has index.ts");
    expect(web(["."])).toEqual({ root: "/work", port: 0, host: "127.0.0.1", includeDrafts: false });
    expect(web(["examples", "--port", "8080"])).toEqual({
      root: "/work/examples",
      port: 8080,
      host: "127.0.0.1",
      includeDrafts: false,
    });
    expect(web(["examples", "--host", "0.0.0.0", "--port", "4173", "--include-drafts"])).toEqual({
      root: "/work/examples",
      port: 4173,
      host: "0.0.0.0",
      includeDrafts: true,
    });
    expect(() => web(["a", "b"])).toThrow("aula web takes one folder");
    expect(() => web(["examples", "--title", "x"])).toThrow("unknown option --title");
  });

  test(". works as the folder for check and web", () => {
    expect(check(["."])).toEqual({ root: "/work", only: [], json: false, includeDrafts: false });
    expect(web(["."])).toEqual({ root: "/work", port: 0, host: "127.0.0.1", includeDrafts: false });
    expect(check([".", "01-a"])).toEqual({
      root: "/work",
      only: ["01-a"],
      json: false,
      includeDrafts: false,
    });
  });

  test("export and bundle file paths accept good endings and reject bad endings", () => {
    expect(fileArgument("/work", "out/video.mp4", { extensions: [".mp4"], what: "video" })).toBe("/work/out/video.mp4");
    expect(fileArgument("/work", "/abs/clip.mp4", { extensions: [".mp4"], what: "video" })).toBe("/abs/clip.mp4");
    expect(() => fileArgument("/work", "out/video.mov", { extensions: [".mp4"], what: "video" }))
      .toThrowErrorMatchingInlineSnapshot(`
      [
        {
          "code": "wrong-argument",
          "hint": "Bad path: /work/out/video.mov",
          "message": "The video path must end with .mp4.",
          "related": [],
          "severity": "error",
          "stack": [],
        },
      ]
    `);
    expect(fileArgument("/work", "share.zip", { extensions: [".zip"], what: "zip" })).toBe("/work/share.zip");
    expect(() => fileArgument("/work", "share.tar", { extensions: [".zip"], what: "zip" }))
      .toThrowErrorMatchingInlineSnapshot(`
      [
        {
          "code": "wrong-argument",
          "hint": "Bad path: /work/share.tar",
          "message": "The zip path must end with .zip.",
          "related": [],
          "severity": "error",
          "stack": [],
        },
      ]
    `);
    expect(() => fileArgument("/work", "a.mp4", { extensions: [".zip"], what: "zip" })).toThrow(
      "The zip path must end with .zip.",
    );
    expect(() => fileArgument("/work", "a.zip", { extensions: [".mp4"], what: "video" })).toThrow(
      "The video path must end with .mp4.",
    );
  });

  test("options: valued options and unknown ones", () => {
    const args = parse(["first-video", "--port", "8080", "02-x"], ["--port"]);
    expect(args).toMatchInlineSnapshot(`
      {
        "flags": Set {},
        "positional": [
          "first-video",
          "02-x",
        ],
        "values": Map {
          "--port" => 8080,
        },
      }
    `);
    // An option with no value: `check --json`.
    expect(parse(["first-video", "--json"], ["--json"]).flags).toEqual(new Set(["--json"]));
    expect(() => parse(["first-video", "--json"], ["--port"])).toThrow("unknown option --json");
    expect(() => parse(["--port", "x"], ["--port"])).toThrowErrorMatchingInlineSnapshot(`
      [
        {
          "code": "wrong-argument",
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
          "code": "wrong-argument",
          "hint": "run \`aula help\` for the options of each command",
          "message": "unknown option --draft",
          "related": [],
          "severity": "error",
          "stack": [],
        },
      ]
    `);
  });

  test("a project: its folder name, its chapter names and its storyboard header", () => {
    const chapter = defineChapter({ heading: "Who absorbs the loss?", metaphor: "m", camera: "off", rows: () => [] });
    const project = defineProject({ music: false, title: "Démo: Two Columns", theme, chapters: [chapter] });
    expect(nameOf(project)).toBe("src");
    expect(chapterNames(project)).toEqual(["title", "01-who-absorbs-the-loss"]);
    expect(header(project)).toBe("# Démo: Two Columns\n");
  });

  test(
    "a closed output pipe does not stop a command: it runs to the end, with no error",
    { timeout: 60_000 },
    async () => {
      // As `aula timeline examples/first-video | head -0`: the reader closes stdout before the first line.
      const cli = fileURLToPath(new URL("cli.ts", import.meta.url));
      const child = spawn("node", [cli, "timeline", "examples/first-video"], {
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

  test("bare aula prints USAGE on stdout and exits 0, like aula help", async () => {
    const cli = fileURLToPath(new URL("cli.ts", import.meta.url));
    const cwd = fileURLToPath(new URL("../../..", import.meta.url));
    const run = (args: string[]) =>
      new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve) => {
        const child = spawn("node", [cli, ...args], { cwd, stdio: ["ignore", "pipe", "pipe"] });
        let stdout = "";
        let stderr = "";
        child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
        child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
        child.on("close", (code) => resolve({ code, stdout, stderr }));
      });
    const bare = await run([]);
    const help = await run(["help"]);
    expect(bare.code).toBe(0);
    expect(help.code).toBe(0);
    expect(bare.stdout).toContain("aula: storyboard-first narrated aula videos.");
    expect(bare.stdout).toBe(help.stdout);
    // Before the fix, bare `aula` threw USAGE: stderr got `error: <USAGE>` and a stack.
    expect(bare.stderr).not.toMatch(/^error:/m);
    expect(bare.stderr).not.toContain("Error: aula:");
  });
});
