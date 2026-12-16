// Each consumer loads the same file (#922). The video `talk` of fixtures/kit-logo/index.ts uses the kit
// logo-kit, which ships its logo and its font: the series gives them. The test draws the title card and the chapter on the host of Node
// (`aula check`, `aula preview` and `aula export` draw there), and from the bundle of `aula web`
// as the web app loads it (the prebuilt bundle, and the files that the server reads). The scenes
// are the same bytes, and their picture is the kit's file. The still of the title card has the logo. The site and the
// web player are in packages/aula-cli/test/site.test.ts and packages/web-tests.

import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import { m, recommendedVoice, renderChapter, resolveVideos } from "@beff/aula";
import { sceneInfo, estimateNarration, narrationScript } from "aula-engine";
import { bundleWorkspace, declaredEntryTree, loadBuiltVideos, ROOT_ENTRY, workspaceHost } from "aula-project";
import { plainFrames } from "../../aula-player/src/crash.ts";
import { texts } from "../../aula-video/src/chapters.ts";
import { createNodeBundler, nodeTree } from "../../aula-cli/src/bundler.ts";
import type { FsCapability } from "aula-voice/node";
import { render } from "../../aula-cli/src/generated/aula-render.js";
import { host, loadEntry } from "../../aula-cli/src/video.ts";
import type { TaggerPtCapability } from "../../aula-cli/src/capabilities.ts";
import { inputsOf } from "aula-project/node";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url)).replace(/\/$/, "");
const FIXTURES = "fixtures/kit-logo";
const VIDEO = "talk";
const KIT_LOGO = "fixtures/kit-logo/logo-kit/brand/logo.svg";
const capabilities = Capabilities.create<FsCapability | TaggerPtCapability>({
  fs: { ...fs, existsSync, statSync, readFileSync },
  taggerPt: () => Promise.reject(new Error("the fixtures root is not pt-BR")),
});

const sha = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

test(
  "the web app's load and the host of Node draw the same scenes with the kit's logo",
  { timeout: 120_000 },
  async () => {
    // The host of Node.
    const series = await loadEntry(capabilities, ROOT, path.join(ROOT, FIXTURES));
    const project = resolveVideos(series.entry, inputsOf(series, recommendedVoice, undefined)).videos.find(
      (video) => video.id === VIDEO,
    );
    if (project == null) throw new Error(`${FIXTURES}/index.ts has no video ${VIDEO}`);
    const disk = host(capabilities, ROOT);
    const narrations = narrationScript(project, texts(project, disk)).map((cues) =>
      estimateNarration(cues, project.language),
    );
    const scenes = narrations.map((narration, index) => {
      const drawn = renderChapter(project, index, { host: disk, narration });
      if (drawn.value == null) throw new Error(drawn.diagnostics.map((d) => d.message).join("\n"));
      return new Uint8Array(drawn.value.scene);
    });
    const logo = sha(readFileSync(path.join(ROOT, KIT_LOGO)));
    for (const scene of scenes) expect(sceneInfo(scene).pictures.map((p) => sha(p.bytes))).toEqual([logo]);

    // `aula preview`: the still of the end of the title card has the logo; the same card without
    // it gives another still.
    const [title] = narrations;
    if (title == null) throw new Error("no title card");
    const plain = renderChapter(
      { ...project, theme: { ...project.theme, picture: { ...project.theme.picture, card: m.card } } },
      0,
      { host: disk, narration: title },
    );
    const end = sceneInfo(scenes[0] ?? new Uint8Array()).frames - 1;
    using withLogo = render.Player.load(scenes[0] ?? new Uint8Array()).still(end, true, 0);
    using without = render.Player.load(plain.value?.scene ?? new Uint8Array()).still(end, true, 0);
    expect(withLogo.png()).not.toEqual(without.png());

    // `aula web`: the bundle of the series folder, made on the disk.
    const tree = nodeTree(capabilities, path.join(ROOT, FIXTURES));
    await using bundler = createNodeBundler(() => import("esbuild-wasm"));
    // Its entry module as its aula.json declares it (`./index.ts`, `./theme.ts`).
    const declared = {
      file: "aula.json",
      entryWritten: "./index.ts",
      themeWritten: "./theme.ts",
      entryPath: "index.ts",
      themePath: "theme.ts",
      language: "en",
      warningsAreErrors: false,
    } as const;
    const bundled = await bundleWorkspace(bundler, declaredEntryTree(tree, declared), FIXTURES, ROOT_ENTRY);
    if (bundled._tag === "Left") throw new Error(bundled.left.map((d) => d.message).join("\n"));

    // The web app loads the bundle, and reads the files that the server reads (`/media/…`).
    await using modulesFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-assets-"));
    const modules = modulesFolder.path;
    let count = 0;
    const loader = {
      load: async (bundle: { code: string }) => {
        count += 1;
        const file = path.join(modules, `bundle-${String(count)}.mjs`);
        // Without its inline source map: Node would map the frames itself. The web app maps none.
        await fs.writeFile(file, bundle.code.replace(/\n\/\/# sourceMappingURL=[^\n]*\s*$/, "\n"));
        const url = pathToFileURL(file).href;
        return { url, exports: (await import(url)) as unknown };
      },
    };
    const source = (file: string): string => pathToFileURL(path.join(ROOT, file)).href;
    const player = {
      "@beff/aula": source("packages/aula/src/index.ts"),
      "@beff/aula-method": source("packages/aula-method/src/index.ts"),
    };
    const media = (file: string) => {
      const at = tree.diskPath(file);
      if (!existsSync(at)) return undefined;
      const found = new Uint8Array(readFileSync(at));
      return { size: found.length, read: () => found };
    };
    const loaded = await loadBuiltVideos(
      bundled.right.bundle,
      workspaceHost(plainFrames, media),
      loader,
      player,
      recommendedVoice,
    );
    if (loaded._tag === "Left") throw new Error(loaded.left.map((d) => d.message).join("\n"));
    const opened = loaded.right.projects.find((video) => video.id === VIDEO);
    if (opened == null) throw new Error("the bundle has no project");
    narrations.forEach((narration, index) => {
      const drawn = opened.render(index, narration);
      if (drawn._tag === "Left") throw new Error(drawn.left.map((d) => d.message).join("\n"));
      expect(drawn.right.scene, `chapter ${String(index)}`).toEqual(scenes[index]);
    });
  },
);
