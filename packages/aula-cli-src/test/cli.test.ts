import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

import { AulaVideo, AulaChapter, say } from "@beff/aula";
import { chapterNames, loadEngine } from "@beff/aula-core/run";
import type { ChapterText } from "@beff/aula-core/text";
import {
  chapterIndex,
  chapterIndexes,
  header,
  openCount,
  paragraphCue,
  chapterTargets,
  Problems,
} from "@beff/aula-video";
import { beforeAll, describe, expect, test } from "vitest";

import { theme } from "./fixtures/errors/theme.ts";
import { parseArgs } from "../src/args.ts";
import { checkOptions, fileArgument, siteOptions, webOptions } from "../src/run.ts";
import { resolvedVideo } from "@beff/aula-core/test-inputs";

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

const options = (argv: string[]) => siteOptions("/work", parseArgs("site", argv));
const web = (argv: string[]) => webOptions("/work", parseArgs("web", argv));
const check = (argv: string[]) => checkOptions("/work", parseArgs("check", argv));

describe("aula CLI", () => {
  test("a chapter id resolves; title is not a chapter argument", () => {
    const names = ["title", "01-a", "02-b"];
    expect(chapterIndex(names, "02-b")).toBe(2);
    expect(() => chapterIndex(names, "title")).toThrowErrorMatchingInlineSnapshot(`
      [
        {
          "code": "wrong-argument",
          "hint": "omit <chapter> to check or preview the whole video, including the title card",
          "message": "title is not a chapter: give a chapter id such as double-the-side",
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
          "message": "no chapter '02-nope': use one of [01-a, 02-b]",
          "related": [],
          "severity": "error",
          "stack": [],
        },
      ]
    `);
  });

  test("chapterIndexes and chapterTargets reject title; a full project still includes the title card", () => {
    const chapter = AulaChapter({ id: "a", heading: say`A`, metaphor: "m", camera: "off", timeline: () => [] });
    const project = resolvedVideo(AulaVideo({ id: "t", music: false, title: say`T`, theme, chapters: [chapter] }));
    expect(chapterIndexes(project, [])).toBeNull();
    expect(chapterTargets(project, []).map((t) => t.index)).toEqual([0, 1]);
    expect(() => chapterIndexes(project, ["title"])).toThrow("title is not a chapter");
    expect(() => chapterTargets(project, ["title"])).toThrow("title is not a chapter");
    expect(() => chapterTargets(project, ["title:1"])).toThrow("title is not a chapter");
  });

  test("check counts the open moves of the given chapters only", () => {
    const at = { file: "c.ts", line: 1, col: 1 };
    const chapter = (done: boolean[]): ChapterText => ({
      place: at,
      heading: "h",
      headingSpoken: "h",
      headingPlain: ["h"],
      headingReaders: [{ aula: false, phonon: false }],
      metaphor: "m",
      paragraphs: [
        {
          place: at,
          notes: [],
          says: [{ place: at, text: "a", spoken: "a", plain: ["a"], readers: [{ aula: false, phonon: false }] }],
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
      headingPlain: ["h"],
      headingReaders: [{ aula: false, phonon: false }],
      metaphor: "m",
      paragraphs: [95, 140, 210].map((line) => ({
        place: placeAt(line),
        notes: [],
        says: [
          { place: placeAt(line + 1), text: "a", spoken: "a", plain: ["a"], readers: [{ aula: false, phonon: false }] },
        ],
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

  test("aula site: the folders, the base path and --copy-assets", () => {
    expect(options(["videos", "out"])).toEqual({
      folder: "/work/videos",
      out: "/work/out",
      base: null,
      includeDrafts: false,
      copyAssets: false,
    });
    expect(options(["/a/b", "out", "--base", "/aula/", "--include-drafts", "--copy-assets"])).toEqual({
      folder: "/a/b",
      out: "/work/out",
      base: "/aula/",
      includeDrafts: true,
      copyAssets: true,
    });
    expect(() => options(["videos"])).toThrow("missing <out>");
    expect(() => options(["a", "b", "c"])).toThrow("unexpected argument c");
    expect(() => options(["a", "b", "--base", "aula"])).toThrow("--base aula must start and end with /");
    expect(() => options(["a", "b", "--port", "1"])).toThrow("aula site takes no --port");
  });

  test("aula web: required folder, port and host (127.0.0.1 by default); . is the current folder", () => {
    expect(() => web([])).toThrow("missing <folder>");
    expect(web(["."])).toEqual({ root: "/work", port: 0, host: "127.0.0.1", includeDrafts: false });
    expect(web(["fixtures", "--port", "8080"])).toEqual({
      root: "/work/fixtures",
      port: 8080,
      host: "127.0.0.1",
      includeDrafts: false,
    });
    expect(web(["fixtures", "--host", "0.0.0.0", "--port", "4173", "--include-drafts"])).toEqual({
      root: "/work/fixtures",
      port: 4173,
      host: "0.0.0.0",
      includeDrafts: true,
    });
    expect(() => web(["a", "b"])).toThrow("unexpected argument b");
    expect(() => web(["fixtures", "--title", "x"])).toThrow("unknown option --title");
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

  test("export file paths accept good endings and reject bad endings", () => {
    expect(fileArgument("/work", "out/video.mp4", { extensions: [".mp4"], what: "video" })).toBe("/work/out/video.mp4");
    expect(fileArgument("/work", "/abs/clip.mp4", { extensions: [".mp4"], what: "video" })).toBe("/abs/clip.mp4");
    expect(() => fileArgument("/work", "out/video.mov", { extensions: [".mp4"], what: "video" }))
      .toThrowErrorMatchingInlineSnapshot(`
      [
        {
          "code": "wrong-argument",
          "hint": "the path is /work/out/video.mov",
          "message": "the video path must end with .mp4",
          "related": [],
          "severity": "error",
          "stack": [],
        },
      ]
    `);
    expect(fileArgument("/work", "captions.srt", { extensions: [".srt"], what: "SRT" })).toBe("/work/captions.srt");
    expect(() => fileArgument("/work", "captions.txt", { extensions: [".srt"], what: "SRT" }))
      .toThrowErrorMatchingInlineSnapshot(`
      [
        {
          "code": "wrong-argument",
          "hint": "the path is /work/captions.txt",
          "message": "the SRT path must end with .srt",
          "related": [],
          "severity": "error",
          "stack": [],
        },
      ]
    `);
    expect(() => fileArgument("/work", "a.mp4", { extensions: [".srt"], what: "SRT" })).toThrow(
      "the SRT path must end with .srt",
    );
    expect(() => fileArgument("/work", "a.srt", { extensions: [".mp4"], what: "video" })).toThrow(
      "the video path must end with .mp4",
    );
  });

  test("a project: its id, its chapter names and its storyboard header", () => {
    const chapter = AulaChapter({
      id: "who-absorbs-the-loss",
      heading: say`Who absorbs the loss?`,
      metaphor: "m",
      camera: "off",
      timeline: () => [],
    });
    const project = resolvedVideo(
      AulaVideo({
        id: "demo-two-columns",
        music: false,
        title: say`Démo: Two Columns`,
        theme,
        chapters: [chapter],
      }),
    );
    expect(chapterNames(project)).toEqual(["title", "who-absorbs-the-loss"]);
    expect(header(project)).toBe("# Démo: Two Columns\n");
  });

  test(
    "a closed output pipe does not stop a command: it runs to the end, with no error",
    { timeout: 60_000 },
    async () => {
      // As `aula timeline fixtures --video first-video | head -0`: the reader closes stdout before the first line.
      const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
      const child = spawn("node", [cli, "timeline", "fixtures", "--video", "first-video"], {
        cwd: fileURLToPath(new URL("../../..", import.meta.url)),
        stdio: ["ignore", "pipe", "pipe"],
      });
      child.stdout.destroy();
      let stderr = "";
      child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
      const code = await new Promise<number | null | undefined>((resolve) => child.on("close", resolve));
      expect(stderr).not.toContain("EPIPE");
      expect(code).toBe(0);
    },
  );
});
