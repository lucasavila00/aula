// A file is an ES import (#1127): `import logo from "./logo.svg"` starts at the folder of the file
// that has the import. These tests run the fixtures of fixtures/assets/ and the example
// fixtures/kit-logo on the host of Node (`aula check`, `aula preview`, `aula export`) and check
// what each run draws, plays and reports: the bytes of the pictures in the scene, the paths of the
// clips, and the place of each error.
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import {
  checkChapter,
  checkFonts,
  AulaChapter,
  AulaVideo,
  embed,
  m,
  paragraph,
  renderChapter,
  type TimelineItem,
  say,
  recommendedVoice,
  resolveVideos,
  type ResolvedVideo,
  show,
} from "@beff/aula-core";
import { fileAsset } from "@beff/aula-core/asset";
import { type Host, loadTex, v8Frames } from "@beff/aula-core/run";
import { withProjectFonts } from "@beff/aula-core/chapter-run";
import { sceneInfo } from "@beff/aula-core/sampler";
import { type Diagnostic, estimateNarration, narrationScript } from "@beff/aula-core/text";
import { texts } from "@beff/aula-video";
import { inputsOf, loadIndex, loadVideo as loadNodeProject } from "@beff/aula-video/node";
import { beforeAll, describe, expect, test } from "vitest";

import type { FsCapability } from "@beff/aula-video/node";
import { testFs } from "./fixtures/capabilities.ts";
import { host } from "../src/video.ts";
import acrossWritten from "./fixtures/assets/across/index.ts";
import { theme } from "./fixtures/errors/theme.ts";
import broken from "./fixtures/assets/files/broken.png";
import clip from "./fixtures/assets/files/clip.mp4";
import shot from "./fixtures/assets/files/shot.png";
import subfolderWritten from "./fixtures/assets/subfolder/index.ts";
import titleLogoWritten from "./fixtures/assets/title-logo/index.ts";
import { resolvedVideo } from "@beff/aula-core/test-inputs";

/** The fixture videos, each resolved as its root gives it (#1461). */
const across = resolvedVideo(acrossWritten);
const subfolder = resolvedVideo(subfolderWritten);
const titleLogo = resolvedVideo(titleLogoWritten);

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const FIXTURES = "packages/aula-cli-src/test/fixtures/assets";
const capabilities = Capabilities.create<FsCapability>({ fs: testFs });
const disk: Host = host(capabilities, ROOT);

const sha = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
const fileSha = (file: string): string => sha(readFileSync(path.join(ROOT, file)));

/** The line of the caller: a test calls it on the line of the call that it checks. */
const here = (): number => v8Frames(new Error("here"))[1]?.line ?? 0;

/** This file, as the host of Node names it. */
const THIS = "packages/aula-cli-src/test/assets.test.ts";

/** The CLI, run from its sources. */
const CLI = fileURLToPath(new URL("../src/cli.ts", import.meta.url));

/** The project of an example folder, as `aula check` loads it. */
const example = (folder: string): Promise<ResolvedVideo> =>
  loadNodeProject(capabilities, (url) => import(url), ROOT, path.join(ROOT, folder), [], [], undefined);

/** The video `id` of the series of an example folder, with the fields that its series gives, as
 * `aula check <folder> --video <id>` loads it. */
async function fixtureVideo(folder: string, id: string): Promise<ResolvedVideo> {
  const root = await loadIndex(capabilities, (url) => import(url), ROOT, path.join(ROOT, folder), [], [], undefined);
  const found = resolveVideos(root.entry, inputsOf(root, recommendedVoice, undefined)).videos.find(
    (each) => each.id === id,
  );
  if (found == null) throw new Error(`${folder} has no video ${id}`);
  return found;
}

/** The SHA-256 of each picture in the scene of chapter `index` of `project`, drawn on an estimated
 * narration. */
function pictures(project: ResolvedVideo, index: number): string[] {
  const narration = estimateNarration(narrationScript(project, texts(project, disk))[index] ?? [], "en");
  const drawn = renderChapter(project, index, { host: disk, narration });
  if (drawn.value == null) throw new Error(drawn.diagnostics.map((d) => d.message).join("\n"));
  return sceneInfo(drawn.value.scene).pictures.map((p) => sha(p.bytes));
}

/** The errors of `aula check` of chapter `index`. */
const errors = (project: ResolvedVideo, index: number): Diagnostic[] =>
  checkChapter(project, index, { host: disk }).diagnostics.filter((d) => d.severity === "error");

beforeAll(async () => {
  await loadTex();
});

describe("the title card (#922)", () => {
  test("a card in the project file draws a file that the project file imports", () => {
    expect(checkChapter(titleLogo, 0, { host: disk }).diagnostics).toEqual([]);
    expect(pictures(titleLogo, 0)).toEqual([fileSha(`${FIXTURES}/title-logo/brand/ay-logo.svg`)]);
  });
});

describe("a kit ships its files", () => {
  const KIT = "fixtures/kit-logo/logo-kit/brand/logo.svg";

  test("the title card and a chapter card draw the file of the kit, not the project's file with the same path", async () => {
    // The series fixtures/kit-logo gives `talk` the card and the fonts of the kit.
    const talk = await fixtureVideo("fixtures/kit-logo", "talk");
    expect(checkFonts(talk, { host: disk })).toEqual([]);
    for (const index of [0, 1]) {
      expect(errors(talk, index), `chapter ${String(index)}`).toEqual([]);
      expect(pictures(talk, index), `chapter ${String(index)}`).toEqual([fileSha(KIT)]);
    }
    expect(fileSha("fixtures/kit-logo/talk/brand/logo.svg")).not.toEqual(fileSha(KIT));
  });

  test("a project replaces the file of the kit with a file that it imports", async () => {
    const own = await fixtureVideo("fixtures/kit-logo", "own-logo");
    for (const index of [0, 1]) {
      expect(errors(own, index), `chapter ${String(index)}`).toEqual([]);
      expect(pictures(own, index), `chapter ${String(index)}`).toEqual([
        fileSha("fixtures/kit-logo/own-logo/brand/logo.svg"),
      ]);
    }
  });
});

describe("an import starts at the file that has it", () => {
  test("a chapter in a subfolder finds its picture and its clip in its own folder", () => {
    expect(errors(subfolder, 1)).toEqual([]);
    expect(pictures(subfolder, 1)).toEqual([fileSha(`${FIXTURES}/subfolder/chapters/shot.png`)]);
    const [text] = texts(subfolder, disk);
    const embeds = text?.paragraphs.flatMap((p) => p.embeds.map((e) => e.path));
    expect(embeds).toEqual([`${FIXTURES}/subfolder/chapters/clip.mp4`]);
  });

  test("a helper in another folder draws the file that its caller imports", () => {
    expect(errors(across, 1)).toEqual([]);
    expect(pictures(across, 1)).toEqual([fileSha(`${FIXTURES}/across/pictures/p.png`)]);
  });
});

/** A project whose one chapter has the timeline `timeline`. Its project file is this file. */
const projectOf = (timeline: () => TimelineItem[]): ResolvedVideo =>
  resolvedVideo(
    AulaVideo({
      id: "errors",
      music: false,
      title: say`Errors`,
      theme,
      chapters: [
        AulaChapter({ id: "errors", heading: say`Errors`, metaphor: "a list of faults.", camera: "off", timeline }),
      ],
    }),
  );

/** A project whose one move runs `move`. */
const moveProject = (move: () => void): ResolvedVideo =>
  projectOf(() => [
    paragraph({}, {}),
    say`A file loads.`,
    show`the file loads``25%`(() => {
      move();
    }),
  ]);

/** The one error of chapter 1 of `project`. */
function onlyError(project: ResolvedVideo): Diagnostic {
  const found = errors(project, 1);
  const [first] = found;
  if (first == null || found.length > 1) throw new Error(`not one error: ${JSON.stringify(found)}`);
  return first;
}

const FILES = `${path.dirname(THIS)}/fixtures/assets/files`;

/** A file of the fixtures that is not there. */
const none = fileAsset(path.join(ROOT, FILES, "none.png"));

/** `value` where the types want an imported file, as plain JavaScript can give it. */
const notAFile = (value: unknown): typeof shot => Reflect.apply((v: typeof shot) => v, undefined, [value]);

/** Timeline items with an embed of a picture, at line `CLIP_LINE`. */
const CLIP_LINE = here() + 1;
const pictureAsClip = (): TimelineItem[] => [paragraph({}, {}), say`A clip plays.`, embed`a picture`(shot)];

/** Timeline items with an embed of a string, at line `STRING_LINE`. */
const STRING_LINE = here() + 4;
const stringAsClip = (): TimelineItem[] => [
  paragraph({}, {}),
  say`A clip plays.`,
  embed`a clip`(notAFile("clips/demo.mp4")),
];

describe("the errors of a file have the place of the line that uses it", () => {
  const cases: { code: string; line: number; move: () => unknown; message: string }[] = [
    {
      code: "asset-path",
      line: here() + 1,
      move: () => m.Image(notAFile("pictures/photo.png")),
      message: 'm.Image: give an imported file, not the string "pictures/photo.png"',
    },
    { code: "asset-path", line: here(), move: () => m.Image(notAFile(42)), message: "not number" },
    { code: "asset-kind", line: here(), move: () => m.Image(clip), message: "is not a picture" },
    { code: "asset-file", line: here(), move: () => m.Image(broken), message: "has an unknown format" },
    { code: "asset-missing", line: here(), move: () => m.Image(none), message: `no file "${FILES}/none.png"` },
  ];
  test.each(cases)("$code at line $line", ({ code, line, move, message }) => {
    const found = onlyError(moveProject(move));
    expect(found).toMatchObject({ code, location: { file: THIS, line } });
    expect(found.message).toContain(message);
  });

  test("a string has the fix: the import of the path", () => {
    const found = onlyError(moveProject(() => m.Image(notAFile("pictures/photo.png"))));
    expect(found.hint).toContain('import file from "./pictures/photo.png"');
  });

  test("a string in an embed is an error at the line of the embed, with the fix", () => {
    const found = onlyError(projectOf(stringAsClip));
    expect(found).toMatchObject({ location: { file: THIS, line: STRING_LINE } });
    expect(found.message).toContain('embed: give an imported file, not the string "clips/demo.mp4"');
    expect(found.hint).toContain('import file from "./clips/demo.mp4"');
  });

  test("a picture as a clip is an error of the embed", () => {
    expect(onlyError(projectOf(pictureAsClip))).toMatchObject({
      code: "asset-kind",
      location: { file: THIS, line: CLIP_LINE },
    });
  });

  test("a missing font file is an error at the line of the video", () => {
    const line = here() + 2;
    const project = resolvedVideo(
      AulaVideo({
        id: "fonts",
        music: false,
        title: say`Fonts`,
        theme: { picture: { fonts: [{ family: "Gone", file: fileAsset(path.join(ROOT, FILES, "gone.ttf")) }] } },
        chapters: [],
      }),
    );
    const [found] = checkFonts(project, { host: disk });
    expect(found).toMatchObject({ code: "font-file", location: { file: THIS, line } });
  });
});

/** True for a list of diagnostics (the findings of `aula check --json`). */
const isDiagnostics = (value: unknown): value is Diagnostic[] =>
  Array.isArray(value) &&
  value.every((d: unknown) => typeof d === "object" && d != null && "message" in d && "severity" in d);

/** `aula check <folder> --json`, run in `cwd`: the exit code and the findings. */
function check(cwd: string, folder: string): { status: number | null | undefined; findings: Diagnostic[] } {
  const ran = spawnSync("node", [CLI, "check", folder, "--json"], { cwd, encoding: "utf8" });
  const out: unknown = JSON.parse(ran.stdout);
  const findings: unknown = typeof out === "object" && out != null ? Reflect.get(out, "findings") : undefined;
  if (!isDiagnostics(findings)) throw new Error(`no findings: ${ran.stdout}${ran.stderr}`);
  return { status: ran.status, findings };
}

/** `aula check <folder>`, run in `cwd`: the exit code and what it prints. A module that cannot be
 * imported stops the command before its checks, with the error of the import. */
function checkText(cwd: string, folder: string): { status: number | null | undefined; out: string } {
  const ran = spawnSync("node", [CLI, "check", folder], { cwd, encoding: "utf8" });
  return { status: ran.status, out: ran.stdout + ran.stderr };
}

/** Runs `run` on the fixture folder `name` with the kit of kit-src/ installed in its node_modules. */
function withKit<T>(name: string, run: (folder: string) => T): T {
  const folder = path.join(ROOT, FIXTURES, name);
  const kit = path.join(folder, "node_modules", "asset-error-kit");
  cpSync(path.join(ROOT, FIXTURES, "kit-src"), kit, { recursive: true });
  // The package.json of the kit is written here: a package.json in the repository would be a
  // package of the workspace.
  const manifest = {
    name: "asset-error-kit",
    private: true,
    type: "module",
    exports: { ".": "./card.js", "./missing": "./missing.js" },
  };
  writeFileSync(path.join(kit, "package.json"), JSON.stringify(manifest));
  try {
    return run(path.join(FIXTURES, name));
  } finally {
    rmSync(path.join(folder, "node_modules"), { recursive: true, force: true });
  }
}

describe("aula check of a card on the title card", () => {
  test("the card of #922 passes aula check: the hooks of Node import its file", { timeout: 60_000 }, () => {
    const ran = spawnSync("node", [CLI, "check", `${FIXTURES}/title-logo`], { cwd: ROOT, encoding: "utf8" });
    expect(ran.stdout + ran.stderr).toContain("0 errors");
    expect(ran.status).toBe(0);
  });

  test(
    "a kit in node_modules that imports a file that it does not have: the error is at its line, named node_modules/<name>/…",
    { timeout: 60_000 },
    () => {
      const { status, out } = withKit("kit-missing", (folder) => checkText(ROOT, folder));
      expect(status).toBe(1);
      expect(out).toContain('error[import-missing]: no file "./brand/missing.svg"');
      expect(out).toContain("--> node_modules/asset-error-kit/missing.js:3:");
    },
  );

  test("a card that throws on the title card has a place", { timeout: 60_000 }, () => {
    const { status, findings } = withKit("kit-throws", (folder) => check(ROOT, folder));
    expect(status).toBe(1);
    expect(findings[0]).toMatchObject({
      message: "the card failed",
      location: { file: "node_modules/asset-error-kit/card.js", line: 8 },
    });
  });
});

/** `aula check` of the folder `video` of a new temporary folder that has the files `files`. */
async function checkFolder(files: Record<string, string>): Promise<{ status: number | null | undefined; out: string }> {
  await using temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-imports-"));
  for (const [name, text] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(temp.path, name)), { recursive: true });
    await fs.writeFile(path.join(temp.path, name), text);
  }
  return checkText(temp.path, "video");
}

/** The index of a video that imports `specifier` on line 2, at column 18. */
const importing = (specifier: string): string =>
  `import { AulaVideo, say } from "@beff/aula";\nimport file from ${JSON.stringify(specifier)};\n` +
  "export const used = file;\n" +
  'export default AulaVideo({ id: "imports", music: false, title: say`Imports`, chapters: [] });\n';

describe("the import of a file in Node", () => {
  test(
    "a file that is not there is an error at the line of its import, with the fix",
    { timeout: 60_000 },
    async () => {
      const { status, out } = await checkFolder({ "video/index.ts": importing("./pictures/gone.png") });
      expect(status).toBe(1);
      expect(out).toContain('error[import-missing]: no file "./pictures/gone.png"');
      expect(out).toContain("--> video/index.ts:2:18");
      expect(out).toContain("hint: add the file, or correct the path");
    },
  );

  test(
    "a file that is neither a module nor a file of a scene is an error at its import",
    { timeout: 60_000 },
    async () => {
      const { status, out } = await checkFolder({
        "video/index.ts": importing("./notes.txt"),
        "video/notes.txt": "notes",
      });
      expect(status).toBe(1);
      expect(out).toContain('error[import-kind]: "./notes.txt" is not a module or a file that aula loads');
      expect(out).toContain("--> video/index.ts:2:18");
      expect(out).toContain("png, jpg");
    },
  );
});

/** The points of each leaf of a text of `family`, made with the fonts of `project`. */
const glyphs = (project: ResolvedVideo, family: string): number[][] =>
  withProjectFonts(project, disk, () =>
    m
      .Text("Kit files", { font: family })
      .familyMembersWithPoints()
      .map((leaf) => leaf.getPoints().flat()),
  );

describe("fonts", () => {
  test("a font that a kit imports draws the text in its family", async () => {
    const talk = await fixtureVideo("fixtures/kit-logo", "talk");
    const fonts = await example("fixtures/video-fonts");
    // The kit's file is a copy of the mono file of fixtures/video-fonts.
    expect(fileSha("fixtures/kit-logo/logo-kit/fonts/NotoSansMono-Regular.ttf")).toEqual(
      fileSha("fixtures/video-fonts/fonts/NotoSansMono-Regular.ttf"),
    );
    const kit = glyphs(talk, "Logo Mono");
    expect(kit).toEqual(glyphs(fonts, "Noto Sans Mono"));
    expect(kit).not.toEqual(
      glyphs({ ...talk, theme: { ...talk.theme, picture: { ...talk.theme.picture, fonts: [] } } }, "Monospace"),
    );
  });
});
