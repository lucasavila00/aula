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
  type ResolvedVideo,
  show,
  withProjectFonts,
  AulaThumbnail,
  videoRun,
} from "@beff/aula";
import {
  type Diagnostic,
  estimateNarration,
  fileAsset,
  type Host,
  narrationScript,
  getSamplerMemoized,
  type AssetsCapability,
  type RunStorageCapability,
  type TexCapability,
} from "aula-engine";
import { texts } from "aula-video";
import { fixtureVideo as fixtureVideoOf } from "./repository-video.ts";
import { describe, expect, test } from "vitest";

import type { FsCapability } from "aula-voice/node";
import { testFs } from "./fixtures/capabilities.ts";
import { withThumbnails } from "./fixtures/thumbnail-module.ts";
import { host } from "../src/video.ts";
import acrossWritten from "./fixtures/assets/across/index.ts";
import { theme } from "./fixtures/errors/theme.ts";
import broken from "./fixtures/assets/files/broken.png";
import clip from "./fixtures/assets/files/clip.mp4";
import shot from "./fixtures/assets/files/shot.png";
import subfolderWritten from "./fixtures/assets/subfolder/index.ts";
import titleLogoWritten from "./fixtures/assets/title-logo/index.ts";
import { lazy, resolvedVideo } from "./test-inputs.ts";
import { nodeEngine } from "@beff/aula/node";
import type { RepositoryModulesCapability } from "../src/capabilities.ts";
import { nodeModules } from "../src/node-modules.ts";
import { AULA, AULA_ARGS } from "./program.ts";

/** The root bag of a test. */
const tested = await nodeEngine();

/** The sampler module: it reads the pictures of a scene. */
const samplerModule = await getSamplerMemoized(tested);

/** The fixture videos, each resolved as its repository gives it (#1461). */
const across = await resolvedVideo(acrossWritten);
const subfolder = await resolvedVideo(subfolderWritten);
const titleLogo = await resolvedVideo(titleLogoWritten);

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const FIXTURES = "packages/aula-cli/test/fixtures/assets";
const capabilities = Capabilities.create<
  AssetsCapability | FsCapability | RepositoryModulesCapability | RunStorageCapability | TexCapability
>({
  ...tested,
  fs: testFs,
  repositoryModules: nodeModules,
});
const disk: Host = host(capabilities, ROOT);

const sha = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
const fileSha = (file: string): string => sha(readFileSync(path.join(ROOT, file)));

/** The line of the caller: a test calls it on the line of the call that it checks. */
const here = (): number => {
  const line = new Error("here").stack?.split("\n")[2]?.match(/:(\d+):\d+\)?$/)?.[1];
  return Number(line ?? 0);
};

/** This file, as the host of Node names it. */
const THIS = "packages/aula-cli/test/assets.test.ts";

/** The video `id` of the series of an example folder, with the fields that its series gives, as
 * `aula check --video <id>` loads it. */
async function fixtureVideo(folder: string, id: string): Promise<{ video: ResolvedVideo; host: Host }> {
  return await fixtureVideoOf(capabilities, ROOT, path.join(ROOT, folder), id);
}

/** The SHA-256 of each picture in the scene of chapter `index` of `project`, drawn on an estimated
 * narration. */
function pictures(project: ResolvedVideo, index: number, hostFiles?: Host | null | undefined): string[] {
  const files = hostFiles ?? disk;
  const narration = estimateNarration(
    tested,
    narrationScript(tested, project, texts(project, files))[index] ?? [],
    "en",
  );
  const drawn = renderChapter(project, index, { voice: "aula/george", host: files, narration });
  if (drawn.value == null) throw new Error(drawn.diagnostics.map((d) => d.message).join("\n"));
  const { scene } = drawn.value;
  using loaded = samplerModule.load(scene);
  return loaded.info.pictures.map((p) => sha(scene.subarray(p.at, p.at + p.length)));
}

/** The errors of `aula check` of chapter `index`. */
const errors = (project: ResolvedVideo, index: number, hostFiles?: Host | null | undefined): Diagnostic[] =>
  checkChapter(project, index, { host: hostFiles ?? disk }).diagnostics.filter((d) => d.severity === "error");

describe("the title card (#922)", () => {
  test("a card in the project file draws a file that the project file imports", async () => {
    await using _run = await videoRun(await nodeEngine());
    expect(checkChapter(titleLogo, 0, { host: disk }).diagnostics).toEqual([]);
    expect(pictures(titleLogo, 0)).toEqual([fileSha(`${FIXTURES}/title-logo/brand/ay-logo.svg`)]);
  });
});

describe("a kit ships its files", () => {
  const KIT = "fixtures/kit-logo/logo-kit/brand/logo.svg";

  test(
    "the title card and a chapter card draw the file of the kit, not the project's file with the same path",
    { timeout: 60_000 },
    async () => {
      await using _run = await videoRun(await nodeEngine());
      // The series fixtures/kit-logo gives `talk` the card and the fonts of the kit.
      const loaded = await fixtureVideo("fixtures/kit-logo", "talk");
      expect(checkFonts(loaded.video, { host: loaded.host })).toEqual([]);
      for (const index of [0, 1]) {
        expect(errors(loaded.video, index, loaded.host), `chapter ${String(index)}`).toEqual([]);
        expect(pictures(loaded.video, index, loaded.host), `chapter ${String(index)}`).toEqual([fileSha(KIT)]);
      }
      expect(fileSha("fixtures/kit-logo/talk/brand/logo.svg")).not.toEqual(fileSha(KIT));
    },
  );

  test("a project replaces the file of the kit with a file that it imports", async () => {
    await using _run = await videoRun(await nodeEngine());
    const loaded = await fixtureVideo("fixtures/kit-logo", "own-logo");
    for (const index of [0, 1]) {
      expect(errors(loaded.video, index, loaded.host), `chapter ${String(index)}`).toEqual([]);
      expect(pictures(loaded.video, index, loaded.host), `chapter ${String(index)}`).toEqual([
        fileSha("fixtures/kit-logo/own-logo/brand/logo.svg"),
      ]);
    }
  });
});

describe("an import starts at the file that has it", () => {
  test("a chapter in a subfolder finds its picture and its clip in its own folder", async () => {
    await using _run = await videoRun(await nodeEngine());
    expect(errors(subfolder, 1)).toEqual([]);
    expect(pictures(subfolder, 1)).toEqual([fileSha(`${FIXTURES}/subfolder/chapters/shot.png`)]);
    const [text] = texts(subfolder, disk);
    const embeds = text?.paragraphs.flatMap((p) => p.embeds.map((e) => e.path));
    expect(embeds).toEqual([`${FIXTURES}/subfolder/chapters/clip.mp4`]);
  });

  test("a helper in another folder draws the file that its caller imports", async () => {
    await using _run = await videoRun(await nodeEngine());
    expect(errors(across, 1)).toEqual([]);
    expect(pictures(across, 1)).toEqual([fileSha(`${FIXTURES}/across/pictures/p.png`)]);
  });
});

/** A project whose one chapter has the timeline `timeline`. Its project file is this file. */
const projectOf = (timeline: () => TimelineItem[]): Promise<ResolvedVideo> =>
  resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "errors",
      music: false,
      title: say`Errors`,
      theme,
      chapters: [
        lazy(
          AulaChapter({ id: "errors", heading: say`Errors`, metaphor: "a list of faults.", camera: "off", timeline }),
        ),
      ],
    }),
  );

/** A project whose one move runs `move`. */
const moveProject = (move: () => void): Promise<ResolvedVideo> =>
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
  test.each(cases)("$code at line $line", async ({ code, line, move, message }) => {
    await using _run = await videoRun(await nodeEngine());
    const found = onlyError(await moveProject(move));
    expect(found).toMatchObject({ code, location: { file: THIS, line } });
    expect(found.message).toContain(message);
  });

  test("a string has the fix: the import of the path", async () => {
    await using _run = await videoRun(await nodeEngine());
    const found = onlyError(await moveProject(() => m.Image(notAFile("pictures/photo.png"))));
    expect(found.hint).toContain('import file from "./pictures/photo.png"');
  });

  test("a string in an embed is an error at the line of the embed, with the fix", async () => {
    await using _run = await videoRun(await nodeEngine());
    const found = onlyError(await projectOf(stringAsClip));
    expect(found).toMatchObject({ location: { file: THIS, line: STRING_LINE } });
    expect(found.message).toContain('embed: give an imported file, not the string "clips/demo.mp4"');
    expect(found.hint).toContain('import file from "./clips/demo.mp4"');
  });

  test("a picture as a clip is an error of the embed", async () => {
    await using _run = await videoRun(await nodeEngine());
    expect(onlyError(await projectOf(pictureAsClip))).toMatchObject({
      code: "asset-kind",
      location: { file: THIS, line: CLIP_LINE },
    });
  });

  test("a missing font file is an error at the line of the video", async () => {
    await using _run = await videoRun(await nodeEngine());
    const line = here() + 2;
    const project = await resolvedVideo(
      AulaVideo({
        thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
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

/** `aula check --json`, run in the repository `cwd`: the exit code and the findings. */
function check(cwd: string): { status: number | null | undefined; findings: Diagnostic[] } {
  const ran = spawnSync(AULA, [...AULA_ARGS, "check", "--json"], { cwd, encoding: "utf8" });
  const out: unknown = JSON.parse(ran.stdout);
  const findings: unknown = typeof out === "object" && out != null ? Reflect.get(out, "findings") : undefined;
  if (!isDiagnostics(findings)) throw new Error(`no findings: ${ran.stdout}${ran.stderr}`);
  return { status: ran.status, findings };
}

/** `aula check`, run in the repository `cwd`: the exit code and what it prints. A module that cannot be
 * imported stops the command before its checks, with the error of the import. */
function checkText(cwd: string): { status: number | null | undefined; out: string } {
  const ran = spawnSync(AULA, [...AULA_ARGS, "check"], { cwd, encoding: "utf8" });
  return { status: ran.status, out: ran.stdout + ran.stderr };
}

/** Runs `run` on the fixture folder `name` (absolute) with the kit of kit-src/ installed in its node_modules. */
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
    return run(folder);
  } finally {
    rmSync(path.join(folder, "node_modules"), { recursive: true, force: true });
  }
}

describe("aula check of a card on the title card", () => {
  test(
    "the card of #922 passes aula check: the hooks of Node import its file",
    { timeout: 60_000, tags: "program" },
    async () => {
      await using _run = await videoRun(await nodeEngine());
      const ran = spawnSync(AULA, [...AULA_ARGS, "check"], {
        cwd: path.join(ROOT, FIXTURES, "title-logo"),
        encoding: "utf8",
      });
      expect(ran.stdout + ran.stderr).toContain("0 errors");
      expect(ran.status).toBe(0);
    },
  );

  test(
    "a kit in node_modules that imports a file that it does not have: the error is at its line, named node_modules/<name>/…",
    { timeout: 60_000, tags: "program" },
    async () => {
      await using _run = await videoRun(await nodeEngine());
      const { status, out } = withKit("kit-missing", (folder) => checkText(folder));
      expect(status).toBe(1);
      expect(out).toContain('error[import-missing]: no file "./brand/missing.svg"');
      expect(out).toContain("node_modules/asset-error-kit/missing.js");
      expect(out).toMatch(/3:\d+ error\[import-missing\]/);
    },
  );

  test("a card that throws on the title card has a place", { timeout: 60_000, tags: "program" }, async () => {
    await using _run = await videoRun(await nodeEngine());
    const { status, findings } = withKit("kit-throws", (folder) => check(folder));
    expect(status).toBe(1);
    expect(findings[0]).toMatchObject({
      message: expect.stringMatching(/^video [^,]+, chapter 0: the card failed$/),
      location: { file: "node_modules/asset-error-kit/card.js", line: 8 },
    });
  });
});

/** `aula check` of the repository `video` (its `aula.json` names `video/index.ts`) of a new temporary
 * folder that has the files `files`. */
async function checkFolder(files: Record<string, string>): Promise<{ status: number | null | undefined; out: string }> {
  await using temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-imports-"));
  const repository = {
    "video/aula.json": '{"entry": "./index.ts", "theme": "./theme.ts", "language": "en"}',
    "video/theme.ts": "export default {};\n",
  };
  for (const [name, text] of Object.entries(withThumbnails({ ...repository, ...files }))) {
    await fs.mkdir(path.dirname(path.join(temp.path, name)), { recursive: true });
    await fs.writeFile(path.join(temp.path, name), text);
  }
  return checkText(path.join(temp.path, "video"));
}

/** The index of a video that imports `specifier` on line 2, at column 18. */
const importing = (specifier: string): string =>
  `import { AulaVideo, m, say } from "@beff/aula";\nimport file from ${JSON.stringify(specifier)};\n` +
  "export const used = file;\n" +
  'export default AulaVideo({ thumbnail: () => import("./thumbnail.ts"), id: "imports", music: false, title: say`Imports`, chapters: [] });\n';

describe("the import of a file in Node", () => {
  test(
    "a file that is not there is an error at the line of its import, with the fix",
    { timeout: 60_000, tags: "program" },
    async () => {
      await using _run = await videoRun(await nodeEngine());
      const { status, out } = await checkFolder({ "video/index.ts": importing("./pictures/gone.png") });
      expect(status).toBe(1);
      expect(out).toContain('error[import-missing]: no file "./pictures/gone.png"');
      expect(out).toContain("2:18 error[import-missing]");
      expect(out).toContain("fix: add the file, or correct the path");
    },
  );

  test(
    "a file that is neither a module nor a file of a scene is an error at its import",
    { timeout: 60_000, tags: "program" },
    async () => {
      await using _run = await videoRun(await nodeEngine());
      const { status, out } = await checkFolder({
        "video/index.ts": importing("./notes.txt"),
        "video/notes.txt": "notes",
      });
      expect(status).toBe(1);
      expect(out).toContain('error[import-kind]: "./notes.txt" is not a module or a file that aula loads');
      expect(out).toContain("2:18 error[import-kind]");
      expect(out).toContain("png, jpg");
    },
  );
});

/** The points of each leaf of a text of `family`, made with the fonts of `project`. */
const glyphs = (project: ResolvedVideo, family: string, hostFiles?: Host | null | undefined): number[][] =>
  withProjectFonts(project, hostFiles ?? disk, () =>
    m
      .Text("Kit files", { font: family })
      .familyMembersWithPoints()
      .map((leaf) => leaf.getPoints().flat()),
  );

describe("fonts", () => {
  test("a font that a kit imports draws the text in its family", { timeout: 60_000 }, async () => {
    await using _run = await videoRun(await nodeEngine());
    const talk = await fixtureVideo("fixtures/kit-logo", "talk");
    const fonts = await fixtureVideo("fixtures", "video-fonts");
    // The kit's file is a copy of the mono file of fixtures/video-fonts.
    expect(fileSha("fixtures/kit-logo/logo-kit/fonts/NotoSansMono-Regular.ttf")).toEqual(
      fileSha("fixtures/video-fonts/fonts/NotoSansMono-Regular.ttf"),
    );
    const kit = glyphs(talk.video, "Logo Mono", talk.host);
    expect(kit).toEqual(glyphs(fonts.video, "Noto Sans Mono", fonts.host));
    expect(kit).not.toEqual(
      glyphs(
        { ...talk.video, theme: { ...talk.video.theme, picture: { ...talk.video.theme.picture, fonts: [] } } },
        "Monospace",
        talk.host,
      ),
    );
  });
});
