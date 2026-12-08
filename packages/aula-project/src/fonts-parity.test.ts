// The font files of a project reach the web app and `aula export` alike (#886). The web app reads
// the files that the engine asks for (`Host.media`) as bytes, and runs the chapter again until it
// has them (the build worker, `packages/aula-app/src/build/host.ts`). `aula export` reads them from
// the file system. Both must draw the same scene, bit for bit, from the same font files.

import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { renderChapter } from "@beff/aula-core";
import { type MediaSource, v8Frames } from "@beff/aula-core/run";
import { estimateNarration, narrationScript } from "@beff/aula-core/text";
import { expect, test } from "vitest";

import { texts } from "./chapters.ts";
import { type FsCapability, host, loadProject } from "./node.ts";
import { localProject, workspaceHost } from "./workspace.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const capabilities = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync, statSync, readFileSync } });

test("examples/project-fonts: the web app and aula export draw the same glyphs from the project fonts", async () => {
  const project = await loadProject(
    capabilities,
    (url) => import(url),
    ROOT,
    path.join(ROOT, "examples/project-fonts"),
  );
  const disk = host(capabilities, ROOT);
  const script = narrationScript(project, texts(project, disk));
  const narrations = script.map((cues) => estimateNarration(cues));

  // The web app: the files that a run asks for are fetched, then the run goes again.
  const fetched = new Map<string, Uint8Array>();
  const asked = new Set<string>();
  const media = (file: string): MediaSource | undefined => {
    asked.add(file);
    const bytes = fetched.get(file);
    return bytes === undefined ? undefined : { size: bytes.length, read: () => bytes };
  };
  const read = <T>(run: () => T): T => {
    for (;;) {
      const before = asked.size;
      const result = run();
      const missing = [...asked].filter((file) => !fetched.has(file));
      if (missing.length === 0 && asked.size === before) return result;
      for (const file of missing) fetched.set(file, new Uint8Array(readFileSync(path.resolve(ROOT, file))));
    }
  };
  const web = localProject("fonts", "", undefined, project, workspaceHost(v8Frames, media));
  read(() => web.script());
  const fonts = [...fetched.keys()].filter((file) => /\.(ttf|woff2)$/.test(file)).map((file) => path.basename(file));
  expect(fonts.toSorted()).toEqual(["NotoSerif-Bold.ttf", "NotoSerif-Italic.woff2", "NotoSerif-Regular.ttf"]);

  narrations.forEach((narration, index) => {
    const drawn = read(() => web.render(index, narration));
    if (drawn._tag === "Left") throw new Error(drawn.left.map((d) => d.message).join("\n"));
    const exported = renderChapter(project, index, { host: disk, narration });
    if (exported.value === undefined) throw new Error(exported.diagnostics.map((d) => d.message).join("\n"));
    expect(drawn.right.warnings).toEqual([]);
    // The same bytes: the same glyphs in both.
    expect(drawn.right.scene).toEqual(new Uint8Array(exported.value.scene));
  });

  // With no files, the texts of the chapter have no family: the glyphs come from the files.
  const blind = renderChapter(project, 1, {
    host: workspaceHost(v8Frames),
    narration: narrations[1] ?? estimateNarration([]),
  });
  expect(blind.diagnostics.map((d) => d.code)).toContain("unknown-font");
});
