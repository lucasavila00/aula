// One rule for every asset path (#922): a path starts at the folder of the source file that gives
// the path to aula. These tests run the fixtures of fixtures/assets/ and the example
// examples/kit-logo on the host of Node (`aula check`, `aula preview`, `aula export`) and check
// what each run draws, plays and reports: the bytes of the pictures in the scene, the paths of the
// clips, and the place of each error.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { checkChapter, checkFonts, type ProjectDefinition, renderChapter } from "@beff/aula-core";
import { type Host, loadTex } from "@beff/aula-core/run";
import { sceneInfo } from "@beff/aula-core/sampler";
import { type Diagnostic, estimateNarration, narrationScript } from "@beff/aula-core/text";
import { texts } from "@beff/aula-project";
import { loadProject as loadNodeProject } from "@beff/aula-project/node";
import { beforeAll, describe, expect, test } from "vitest";

import type { FsCapability } from "./capabilities.ts";
import { host } from "./project.ts";
import across from "./fixtures/assets/across/index.ts";
import subfolder from "./fixtures/assets/subfolder/index.ts";
import titleLogo from "./fixtures/assets/title-logo/index.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const FIXTURES = "packages/aula-cli-src/src/fixtures/assets";
const capabilities = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync, statSync, readFileSync } });
const disk: Host = host(capabilities, ROOT);

const sha = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
const fileSha = (file: string): string => sha(readFileSync(path.join(ROOT, file)));

/** The project of an example folder, as `aula check` loads it. */
const example = (folder: string): Promise<ProjectDefinition> =>
  loadNodeProject(capabilities, (url) => import(url), ROOT, path.join(ROOT, folder));

/** The SHA-256 of each picture in the scene of chapter `index` of `project`, drawn on an estimated
 * narration. */
function pictures(project: ProjectDefinition, index: number): string[] {
  const narration = estimateNarration(narrationScript(project, texts(project, disk))[index] ?? []);
  const drawn = renderChapter(project, index, { host: disk, narration });
  if (drawn.value === undefined) throw new Error(drawn.diagnostics.map((d) => d.message).join("\n"));
  return sceneInfo(drawn.value.scene).pictures.map((p) => sha(p.bytes));
}

/** The errors of `aula check` of chapter `index`. */
const errors = (project: ProjectDefinition, index: number): Diagnostic[] =>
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
    const talk = await example("examples/kit-logo/talk");
    expect(checkFonts(talk, { host: disk })).toEqual([]);
    for (const index of [0, 1]) {
      expect(errors(talk, index), `chapter ${String(index)}`).toEqual([]);
      expect(pictures(talk, index), `chapter ${String(index)}`).toEqual([fileSha(KIT)]);
    }
    expect(fileSha("examples/kit-logo/talk/brand/logo.svg")).not.toEqual(fileSha(KIT));
  });

  test("a project replaces the file of the kit with an asset of its own", async () => {
    const own = await example("examples/kit-logo/own-logo");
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
