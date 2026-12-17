import { spawn, spawnSync } from "node:child_process";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { AulaThumbnail, AulaVideo, m, AulaChapter, say, videoRun } from "@beff/aula";
import { chapterNames, g2p, Problems } from "aula-engine";
import type { ChapterText } from "aula-engine";
import { chapterIndex, header, openCount, paragraphCue, chapterTargets } from "aula-video";
import { describe, expect, test } from "vitest";

import { theme } from "./fixtures/errors/theme.ts";
import { parseArgs } from "../src/args.ts";
import { checkOptions, fileArgument, siteOptions, webOptions } from "../src/run.ts";
import { lazy, resolvedVideo } from "./test-inputs.ts";
import { nodeEngine } from "@beff/aula/node";

/** The engine of the tests. */
const engine = await g2p(await nodeEngine());

// A wrong argument throws Problems: the snapshot is its diagnostics.
expect.addSnapshotSerializer({
  test: (value: unknown) => value instanceof Problems,
  serialize: (value: Problems, config, indentation, depth, refs, printer) =>
    printer(value.diagnostics, config, indentation, depth, refs),
});

// A place in a chapter module.
const placeAt = (line: number) => ({ file: "c.ts", line, col: 1 });

// `paragraphCue` runs in the engine: this file loads it, so no test needs another file first (#972).

const options = (argv: string[]) => siteOptions("/work", parseArgs("site", argv));
const web = (argv: string[]) => webOptions("/work", parseArgs("web", argv));
const check = (argv: string[]) => checkOptions("/work", parseArgs("check", argv));

describe("aula CLI", () => {
  test("a chapter is its number: 0 is the title card, k is chapters[k - 1]", async () => {
    await using run = await videoRun(await nodeEngine());
    expect(chapterIndex(2, "2")).toBe(2);
    expect(chapterIndex(2, "0")).toBe(0);
    expect(() => chapterIndex(2, "02-b")).toThrowErrorMatchingInlineSnapshot(`
      [
        {
          "code": "wrong-argument",
          "hint": "the number of a chapter is its place in chapters, as the chapter list of the page numbers it",
          "message": "no chapter '02-b': give the number of the chapter, from 1 to 2 (0 is the title card)",
          "related": [],
          "severity": "error",
          "stack": [],
        },
      ]
    `);
    const chapter = AulaChapter({ id: "a", heading: say`A`, metaphor: "m", camera: "off", timeline: () => [] });
    const project = await resolvedVideo(
      AulaVideo({
        thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
        id: "t",
        music: false,
        title: say`T`,
        theme,
        chapters: [lazy(chapter)],
      }),
    );
    expect(chapterTargets(project, []).map((t) => t.index)).toEqual([0, 1]);
    expect(chapterTargets(project, ["1:3", "0"]).map((t) => [t.index, t.name, t.line])).toEqual([
      [1, "a", 3],
      [0, "title", null],
    ]);
    expect(() => chapterTargets(project, ["a"])).toThrow("no chapter 'a'");
  });

  test("check counts the open moves of the given chapters only", async () => {
    await using run = await videoRun(await nodeEngine());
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

  test("preview <chapter>:<line>: a line in no paragraph is an error with the paragraph lines", async () => {
    await using run = await videoRun(await nodeEngine());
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
    expect(paragraphCue(engine, text, "01-a", 150)).toBe(2);
    expect(() => paragraphCue(engine, text, "01-a", 40)).toThrowErrorMatchingInlineSnapshot(`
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

  test("aula site: the root, the output folder, the base path and --copy-assets", async () => {
    await using run = await videoRun(await nodeEngine());
    expect(options(["out"])).toEqual({
      folder: "/work",
      out: "/work/out",
      base: null,
      includeDrafts: false,
      copyAssets: false,
    });
    expect(options(["out", "--root", "/a/b", "--base", "/aula/", "--include-drafts", "--copy-assets"])).toEqual({
      folder: "/a/b",
      out: "/work/out",
      base: "/aula/",
      includeDrafts: true,
      copyAssets: true,
    });
    expect(() => options([])).toThrow("missing <out>");
    expect(() => options(["a", "b"])).toThrow("unexpected argument b");
    expect(() => options(["a", "--base", "aula"])).toThrow("--base aula must start and end with /");
    expect(() => options(["a", "--port", "1"])).toThrow("aula site takes no --port");
  });

  test("aula web: the root, port and host (127.0.0.1 by default)", async () => {
    await using run = await videoRun(await nodeEngine());
    expect(web([])).toEqual({ root: "/work", port: 0, host: "127.0.0.1", includeDrafts: false });
    expect(web(["--root", "fixtures", "--port", "8080"])).toEqual({
      root: "/work/fixtures",
      port: 8080,
      host: "127.0.0.1",
      includeDrafts: false,
    });
    expect(web(["--host", "0.0.0.0", "--port", "4173", "--include-drafts"])).toEqual({
      root: "/work",
      port: 4173,
      host: "0.0.0.0",
      includeDrafts: true,
    });
    expect(() => web(["a"])).toThrow("unexpected argument a");
    expect(() => web(["--title", "x"])).toThrow("unknown option --title");
  });

  test("check: the root, and the chapters", async () => {
    await using run = await videoRun(await nodeEngine());
    expect(check([])).toEqual({ root: "/work", only: [], json: false, includeDrafts: false });
    expect(check(["01-a"])).toEqual({
      root: "/work",
      only: ["01-a"],
      json: false,
      includeDrafts: false,
    });
  });

  test("export file paths accept good endings and reject bad endings", async () => {
    await using run = await videoRun(await nodeEngine());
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

  test("a project: its id, its chapter names and its storyboard header", async () => {
    await using run = await videoRun(await nodeEngine());
    const chapter = AulaChapter({
      id: "who-absorbs-the-loss",
      heading: say`Who absorbs the loss?`,
      metaphor: "m",
      camera: "off",
      timeline: () => [],
    });
    const project = await resolvedVideo(
      AulaVideo({
        thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
        id: "demo-two-columns",
        music: false,
        title: say`Démo: Two Columns`,
        theme,
        chapters: [lazy(chapter)],
      }),
    );
    expect(chapterNames(project)).toEqual(["title", "who-absorbs-the-loss"]);
    expect(header(project)).toBe("# Démo: Two Columns\n");
  });

  test(
    "--root from another folder: the sources of a paragraph are paths from the root, not from the working directory",
    { timeout: 60_000 },
    async () => {
      await using run = await videoRun(await nodeEngine());
      // The sources of the bank fixture are paths from fixtures/; the command runs in the repository root.
      const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
      const argv = ["check", "1", "--video", "bank-funding-and-solvency", "--json"];
      const ran = spawnSync("node", [cli, ...argv, "--root", "fixtures"], {
        cwd: fileURLToPath(new URL("../../..", import.meta.url)),
        encoding: "utf8",
      });
      expect(ran.stdout).toContain('"findings"');
      expect(ran.stdout).not.toContain("method-missing-source");
      // A source checkout has no out-of-date line (#1651).
      expect(ran.stderr).not.toContain("out of date");
    },
  );

  test(
    "another version of @beff/aula stops each command with version-mismatch; --version still prints",
    { timeout: 60_000 },
    async () => {
      await using run = await videoRun(await nodeEngine());
      const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
      await using root = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-mismatch-"));
      const folder = path.join(root.path, "node_modules", "@beff", "aula");
      await fs.mkdir(folder, { recursive: true });
      await fs.writeFile(path.join(folder, "package.json"), JSON.stringify({ name: "@beff/aula", version: "0.0.1" }));
      const tokens = spawnSync("node", [cli, "tokens", "--language", "en"], {
        cwd: root.path,
        encoding: "utf8",
        input: "",
      });
      expect(tokens.status).toBe(1);
      expect(tokens.stdout).toBe("");
      expect(tokens.stderr).toContain("error[version-mismatch]");
      expect(tokens.stderr).toContain("@beff/aula 0.0.1");
      // With --json, the error is the finding of one JSON object on stdout.
      const checked = spawnSync("node", [cli, "check", "--json"], { cwd: root.path, encoding: "utf8" });
      expect(checked.status).toBe(1);
      expect(checked.stderr).not.toContain("error[version-mismatch]");
      const parsed: unknown = JSON.parse(checked.stdout);
      expect(parsed).toMatchObject({
        errors: 1,
        findings: [{ code: "version-mismatch", message: expect.stringContaining("@beff/aula 0.0.1") }],
      });
      const version = spawnSync("node", [cli, "--version"], { cwd: root.path, encoding: "utf8" });
      expect(version.status).toBe(0);
      expect(version.stdout.trim()).toMatch(/^\d+\.\d+\.\d+$/);
    },
  );

  test(
    "a closed output pipe does not stop a command: it runs to the end, with no error",
    { timeout: 60_000 },
    async () => {
      await using run = await videoRun(await nodeEngine());
      // As `aula timeline --video first-video | head -0` in fixtures: the reader closes stdout before the first line.
      const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
      const child = spawn("node", [cli, "timeline", "--video", "first-video"], {
        cwd: fileURLToPath(new URL("../../../fixtures", import.meta.url)),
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
