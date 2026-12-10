// One rule for every asset path (#922): a path starts at the folder of the source file that gives
// the path to aula. These tests run the fixtures of fixtures/assets/ and the example
// examples/kit-logo on the host of Node (`aula check`, `aula preview`, `aula export`) and check
// what each run draws, plays and reports: the bytes of the pictures in the scene, the paths of the
// clips, and the place of each error.
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import {
  asset,
  checkChapter,
  checkFonts,
  AulaChapter,
  AulaVideo,
  embed,
  m,
  paragraph,
  renderChapter,
  type Row,
  say,
  seriesVideos,
  show,
} from "@beff/aula-core";
import { type Host, loadTex, v8Frames, withProjectFonts } from "@beff/aula-core/run";
import { sceneInfo } from "@beff/aula-core/sampler";
import { type Diagnostic, estimateNarration, narrationScript } from "@beff/aula-core/text";
import { texts } from "@beff/aula-video";
import { loadIndex, loadVideo as loadNodeProject } from "@beff/aula-video/node";
import { beforeAll, describe, expect, test } from "vitest";

import type { FsCapability } from "./capabilities.ts";
import { host } from "./video.ts";
import across from "./fixtures/assets/across/index.ts";
import { theme } from "./fixtures/errors/theme.ts";
import legacy from "./fixtures/assets/legacy/index.ts";
import subfolder from "./fixtures/assets/subfolder/index.ts";
import titleLogo from "./fixtures/assets/title-logo/index.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const FIXTURES = "packages/aula-cli-src/src/fixtures/assets";
const capabilities = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync, statSync, readFileSync } });
const disk: Host = host(capabilities, ROOT);

const sha = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
const fileSha = (file: string): string => sha(readFileSync(path.join(ROOT, file)));

/** The line of the caller: a test calls it on the line of the call that it checks. */
const here = (): number => v8Frames(new Error("here"))[1]?.line ?? 0;

/** This file, as the host of Node names it. */
const THIS = "packages/aula-cli-src/src/assets.test.ts";

/** The project of an example folder, as `aula check` loads it. */
const example = (folder: string): Promise<AulaVideo> =>
  loadNodeProject(capabilities, (url) => import(url), ROOT, path.join(ROOT, folder));

/** The video `id` of the series of an example folder, with the fields that its series gives, as
 * `aula check <folder> --video <id>` loads it. */
async function exampleVideo(folder: string, id: string): Promise<AulaVideo> {
  const root = await loadIndex(capabilities, (url) => import(url), ROOT, path.join(ROOT, folder));
  const found = seriesVideos(root).videos.find((each) => each.video.id === id);
  if (found === undefined) throw new Error(`${folder} has no video ${id}`);
  return found.video;
}

/** The SHA-256 of each picture in the scene of chapter `index` of `project`, drawn on an estimated
 * narration. */
function pictures(project: AulaVideo, index: number): string[] {
  const narration = estimateNarration(narrationScript(project, texts(project, disk))[index] ?? []);
  const drawn = renderChapter(project, index, { host: disk, narration });
  if (drawn.value === undefined) throw new Error(drawn.diagnostics.map((d) => d.message).join("\n"));
  return sceneInfo(drawn.value.scene).pictures.map((p) => sha(p.bytes));
}

/** The errors of `aula check` of chapter `index`. */
const errors = (project: AulaVideo, index: number): Diagnostic[] =>
  checkChapter(project, index, { host: disk }).diagnostics.filter((d) => d.severity === "error");

beforeAll(async () => {
  await loadTex();
});

describe("the title card (#922)", () => {
  test("a card in the project file draws a picture of the project on the title card", () => {
    expect(checkChapter(titleLogo, 0, { host: disk }).diagnostics).toEqual([]);
    expect(pictures(titleLogo, 0)).toEqual([fileSha(`${FIXTURES}/title-logo/brand/ay-logo.svg`)]);
  });
});

describe("a kit ships its files", () => {
  const KIT = "examples/kit-logo/logo-kit/brand/logo.svg";

  test("the title card and a chapter card draw the file of the kit, not the project's file with the same path", async () => {
    // The series examples/kit-logo gives `talk` the card and the fonts of the kit.
    const talk = await exampleVideo("examples/kit-logo", "talk");
    expect(checkFonts(talk, { host: disk })).toEqual([]);
    for (const index of [0, 1]) {
      expect(errors(talk, index), `chapter ${String(index)}`).toEqual([]);
      expect(pictures(talk, index), `chapter ${String(index)}`).toEqual([fileSha(KIT)]);
    }
    expect(fileSha("examples/kit-logo/talk/brand/logo.svg")).not.toEqual(fileSha(KIT));
  });

  test("a project replaces the file of the kit with an asset of its own", async () => {
    const own = await exampleVideo("examples/kit-logo", "own-logo");
    for (const index of [0, 1]) {
      expect(errors(own, index), `chapter ${String(index)}`).toEqual([]);
      expect(pictures(own, index), `chapter ${String(index)}`).toEqual([
        fileSha("examples/kit-logo/own-logo/brand/logo.svg"),
      ]);
    }
  });
});

describe("a path starts at the file of the call", () => {
  test("a chapter in a subfolder finds its picture and its clip in its own folder", () => {
    expect(errors(subfolder, 1)).toEqual([]);
    expect(pictures(subfolder, 1)).toEqual([fileSha(`${FIXTURES}/subfolder/chapters/shot.png`)]);
    const [text] = texts(subfolder, disk);
    const embeds = text?.paragraphs.flatMap((p) => p.embeds.map((e) => e.path));
    expect(embeds).toEqual([`${FIXTURES}/subfolder/chapters/clip.mp4`]);
  });

  test("a helper in another folder draws the asset of its caller; a string starts at the helper", () => {
    expect(errors(across, 1)).toEqual([]);
    expect(pictures(across, 1)).toEqual([fileSha(`${FIXTURES}/across/pictures/p.png`)]);
    const [missing] = errors(across, 2);
    expect(missing).toMatchObject({
      code: "asset-missing",
      location: { file: `${FIXTURES}/across/helpers/framed.ts`, line: 4 },
    });
    expect(missing?.related.map((r) => r.label)).not.toContain("used at");
    expect(missing?.message).toContain(`looked for ${FIXTURES}/across/helpers/pictures/p.png`);
  });
});

/** A project whose one chapter has the rows `rows`. Its project file is this file, so its folder
 * is the folder of this file. */
const projectOf = (rows: () => Row[]): AulaVideo =>
  AulaVideo({
    id: "errors",
    music: false,
    title: say`Errors`,
    theme,
    chapters: [AulaChapter({ id: "errors", heading: say`Errors`, metaphor: "a list of faults.", camera: "off", rows })],
  });

/** A project whose one move runs `move`. */
const moveProject = (move: () => void): AulaVideo =>
  projectOf(() => [
    paragraph(),
    say`A file loads.`,
    show`the file loads``25%`(() => {
      move();
    }),
  ]);

/** The one error of chapter 1 of `project`. */
function onlyError(project: AulaVideo): Diagnostic {
  const found = errors(project, 1);
  const [first] = found;
  if (first === undefined || found.length > 1) throw new Error(`not one error: ${JSON.stringify(found)}`);
  return first;
}

const FILES = `${path.dirname(THIS)}/fixtures/assets/files`;

/** Rows with an embed of a picture, at line `CLIP_LINE`. */
const CLIP_LINE = here() + 4;
const pictureAsClip = (): Row[] => [
  paragraph(),
  say`A clip plays.`,
  embed`a picture`("./fixtures/assets/files/shot.png"),
];

describe("the errors of a file have the place of the line that gave the path", () => {
  const cases: { code: string; line: number; move: () => unknown; message: string }[] = [
    { code: "asset-path", line: here(), move: () => m.Image("https://example.com/a.png"), message: "is a URL" },
    // A page of aula is cross-origin isolated (#933): it loads no file of another origin.
    { code: "asset-path", line: here(), move: () => m.Image("http://example.com/a.png"), message: "is a URL" },
    { code: "asset-path", line: here(), move: () => m.Image(asset("https://example.com/a.png")), message: "is a URL" },
    { code: "asset-path", line: here(), move: () => m.Image("/etc/a.png"), message: "is an absolute path" },
    { code: "asset-path", line: here(), move: () => m.Image("fixtures\\a.png"), message: 'has "\\"' },
    { code: "asset-path", line: here(), move: () => m.Image(""), message: "is an empty path" },
    {
      code: "asset-path",
      line: here() + 1,
      move: (): unknown => Reflect.apply(m.Image, undefined, [42]),
      message: "not number",
    },
    {
      code: "asset-outside",
      line: here() + 1,
      move: () => m.Image("../../outside.png"),
      message: "leaves its owner root, packages/aula-cli-src/src",
    },
    {
      code: "asset-kind",
      line: here() + 1,
      move: () => m.Image("./fixtures/assets/files/notes.txt"),
      message: `is not a file that aula loads (${FILES}/notes.txt)`,
    },
    {
      code: "asset-kind",
      line: here() + 1,
      move: () => m.Image("./fixtures/assets/files/clip.mp4"),
      message: "is not a picture",
    },
    {
      code: "asset-file",
      line: here() + 1,
      move: () => m.Image("./fixtures/assets/files/broken.png"),
      message: "has an unknown format",
    },
    {
      code: "asset-missing",
      line: here() + 1,
      move: () => m.Image("./fixtures/assets/files/none.png"),
      message: `looked for ${FILES}/none.png`,
    },
  ];
  test.each(cases)("$code at line $line", ({ code, line, move, message }) => {
    const found = onlyError(moveProject(move));
    expect(found).toMatchObject({ code, location: { file: THIS, line } });
    expect(found.message).toContain(message);
  });

  test("a picture as a clip is an error of the embed", () => {
    expect(onlyError(projectOf(pictureAsClip))).toMatchObject({
      code: "asset-kind",
      location: { file: THIS, line: CLIP_LINE },
    });
  });

  test("an asset made on another line has the place of the asset, and the line that used it", () => {
    const made = here() + 1;
    const missing = asset("./fixtures/assets/files/none.png");
    const used = here() + 1;
    const found = onlyError(moveProject(() => m.Image(missing)));
    expect(found).toMatchObject({ code: "asset-missing", location: { file: THIS, line: made } });
    expect(found.related).toContainEqual({
      label: "used at",
      location: expect.objectContaining({ file: THIS, line: used }),
    });
    expect(found.message).toContain(`looked for ${FILES}/none.png`);
  });

  test("a missing font file is an error at the line of its entry", () => {
    const line = here() + 1;
    const fonts = [{ family: "Gone", path: asset("./fixtures/assets/files/gone.ttf") }];
    const project = AulaVideo({
      id: "fonts",
      music: false,
      title: say`Fonts`,
      theme: { picture: { fonts } },
      chapters: [],
    });
    const [found] = checkFonts(project, { host: disk });
    expect(found).toMatchObject({ code: "font-file", location: { file: THIS, line } });
  });
});

/** True for a list of diagnostics (the findings of `aula check --json`). */
const isDiagnostics = (value: unknown): value is Diagnostic[] =>
  Array.isArray(value) &&
  value.every((d: unknown) => typeof d === "object" && d !== null && "message" in d && "severity" in d);

/** `aula check --json` of the fixture folder `name`, with the kit of kit-src/ installed in its
 * node_modules: the exit code and the findings. */
function checkWithKit(name: string): { status: number | null; findings: Diagnostic[] } {
  const folder = path.join(ROOT, FIXTURES, name);
  const kit = path.join(folder, "node_modules", "asset-error-kit");
  cpSync(path.join(ROOT, FIXTURES, "kit-src"), kit, { recursive: true });
  // The package.json of the kit is written here: a package.json in the repository would be a
  // package of the workspace.
  const manifest = { name: "asset-error-kit", private: true, type: "module", exports: { ".": "./card.js" } };
  writeFileSync(path.join(kit, "package.json"), JSON.stringify(manifest));
  try {
    const cli = fileURLToPath(new URL("cli.ts", import.meta.url));
    const ran = spawnSync("node", [cli, "check", path.join(FIXTURES, name), "--json"], { cwd: ROOT, encoding: "utf8" });
    const out: unknown = JSON.parse(ran.stdout);
    const findings: unknown = typeof out === "object" && out !== null ? Reflect.get(out, "findings") : undefined;
    if (!isDiagnostics(findings)) throw new Error(`no findings: ${ran.stdout}${ran.stderr}`);
    return { status: ran.status, findings };
  } finally {
    rmSync(path.join(folder, "node_modules"), { recursive: true, force: true });
  }
}

describe("aula check of a card on the title card", () => {
  test("the card of #922 passes aula check", { timeout: 60_000 }, () => {
    const cli = fileURLToPath(new URL("cli.ts", import.meta.url));
    const ran = spawnSync("node", [cli, "check", `${FIXTURES}/title-logo`], { cwd: ROOT, encoding: "utf8" });
    expect(ran.stdout + ran.stderr).toContain("0 errors");
    expect(ran.status).toBe(0);
  });

  test(
    "a kit in node_modules: the error of its file is at its line, named node_modules/<name>/…",
    { timeout: 60_000 },
    () => {
      const { status, findings } = checkWithKit("kit-missing");
      expect(status).toBe(1);
      const [found] = findings;
      expect(found).toMatchObject({
        code: "asset-missing",
        location: { file: "node_modules/asset-error-kit/card.js", line: 7 },
      });
      expect(found?.message).toContain("looked for node_modules/asset-error-kit/brand/missing.svg");
      expect(found?.related).toContainEqual({
        label: "title card of",
        location: expect.objectContaining({ file: `${FIXTURES}/kit-missing/index.ts` }),
      });
    },
  );

  test("a card that throws on the title card has a place", { timeout: 60_000 }, () => {
    const { status, findings } = checkWithKit("kit-throws");
    expect(status).toBe(1);
    expect(findings[0]).toMatchObject({
      message: "the card failed",
      location: { file: "node_modules/asset-error-kit/card.js", line: 13 },
    });
  });
});

describe("the note of a path that had a file before 0.18", () => {
  test("an embed of a chapter in a subfolder: the old path started at the video folder", () => {
    const [found] = errors(legacy, 1);
    expect(found?.code).toBe("asset-missing");
    expect(found?.hint).toContain(
      `${FIXTURES}/legacy/samples/tone.wav is a file. Before 0.18 this path started at the video folder.`,
    );
  });

  test("an m.Image of a helper in another folder: the old path started at the chapter file", () => {
    const [found] = errors(legacy, 2);
    expect(found).toMatchObject({ code: "asset-missing", location: { file: `${FIXTURES}/legacy/helpers/shot.ts` } });
    expect(found?.hint).toContain(
      `${FIXTURES}/legacy/pictures/p.png is a file. Before 0.18 this path started at the chapter file.`,
    );
  });
});

/** The points of each leaf of a text of `family`, made with the fonts of `project`. */
const glyphs = (project: AulaVideo, family: string): number[][] =>
  withProjectFonts(project, disk, () =>
    m
      .Text("Kit files", { font: family })
      .familyMembersWithPoints()
      .map((leaf) => leaf.getPoints().flat()),
  );

describe("fonts", () => {
  test("a font that a kit gives as an asset draws the text in its family", async () => {
    const talk = await exampleVideo("examples/kit-logo", "talk");
    const fonts = await example("examples/video-fonts");
    // The kit's file is a copy of the mono file of examples/video-fonts.
    expect(fileSha("examples/kit-logo/logo-kit/fonts/NotoSansMono-Regular.ttf")).toEqual(
      fileSha("examples/video-fonts/fonts/NotoSansMono-Regular.ttf"),
    );
    const kit = glyphs(talk, "Logo Mono");
    expect(kit).toEqual(glyphs(fonts, "Noto Sans Mono"));
    expect(kit).not.toEqual(
      glyphs({ ...talk, theme: { ...talk.theme, picture: { ...talk.theme.picture, fonts: [] } } }, "Monospace"),
    );
  });
});
