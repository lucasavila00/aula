// Each consumer loads the same file (#922). The video `talk` of examples/kit-logo/index.ts uses the kit
// logo-kit, which ships its logo and its font: the series gives them. The test draws the title card and the chapter on the host of Node
// (`aula check`, `aula preview` and `aula export` draw there), and from the bundle of `aula web`
// as the web app loads it (the prebuilt bundle, and the files that the server reads). The scenes
// are the same bytes, and their picture is the kit's file. The still of the title card has the logo. The site and the
// web player are in packages/aula-cli-src/src/site.test.ts and packages/web-tests.

import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import { m, renderChapter, seriesVideos } from "../aula-core/src/index.ts";
import { sceneInfo } from "../aula-core/src/sampler.ts";
import { estimateNarration, narrationScript } from "../aula-core/src/text.ts";
import { bundleWorkspace, SOURCE_PREFIX } from "../aula-bundle/src/index.ts";
import { frames as bundleFrames, registerSourceMap } from "../aula-app/src/build/frames.ts";
import { texts } from "../aula-video/src/chapters.ts";
import { loadBuiltVideos, workspaceHost } from "../aula-video/src/workspace.ts";
import { createNodeBundler, nodeTree } from "../aula-cli-src/src/bundler.ts";
import type { FsCapability } from "../aula-cli-src/src/capabilities.ts";
import { render } from "../aula-cli-src/src/generated/aula-render.js";
import { host, loadIndex } from "../aula-cli-src/src/video.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url)).replace(/\/$/, "");
const EXAMPLES = "examples/kit-logo";
const VIDEO = "talk";
const KIT_LOGO = "examples/kit-logo/logo-kit/brand/logo.svg";
const capabilities = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync, statSync, readFileSync } });

const sha = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

test(
  "the web app's load and the host of Node draw the same scenes with the kit's logo",
  { timeout: 120_000 },
  async () => {
    // The host of Node.
    const series = await loadIndex(capabilities, ROOT, path.join(ROOT, EXAMPLES));
    const project = seriesVideos(series).videos.find((video) => video.video.id === VIDEO)?.video;
    if (project === undefined) throw new Error(`${EXAMPLES}/index.ts has no video ${VIDEO}`);
    const disk = host(capabilities, ROOT);
    const narrations = narrationScript(project, texts(project, disk)).map((cues) => estimateNarration(cues));
    const scenes = narrations.map((narration, index) => {
      const drawn = renderChapter(project, index, { host: disk, narration });
      if (drawn.value === undefined) throw new Error(drawn.diagnostics.map((d) => d.message).join("\n"));
      return new Uint8Array(drawn.value.scene);
    });
    const logo = sha(readFileSync(path.join(ROOT, KIT_LOGO)));
    for (const scene of scenes) expect(sceneInfo(scene).pictures.map((p) => sha(p.bytes))).toEqual([logo]);

    // `aula preview`: the still of the end of the title card has the logo; the same card without
    // it gives another still.
    const [title] = narrations;
    if (title === undefined) throw new Error("no title card");
    const plain = renderChapter(
      { ...project, theme: { ...project.theme, picture: { ...project.theme.picture, card: m.card } } },
      0,
      { host: disk, narration: title },
    );
    const end = sceneInfo(scenes[0] ?? new Uint8Array()).frames - 1;
    using withLogo = render.Player.load(scenes[0] ?? new Uint8Array()).still(end);
    using without = render.Player.load(plain.value?.scene ?? new Uint8Array()).still(end);
    expect(withLogo.png()).not.toEqual(without.png());

    // `aula web`: the bundle of the series folder, made on the disk.
    const tree = nodeTree(capabilities, path.join(ROOT, EXAMPLES));
    await using bundler = createNodeBundler();
    const bundled = await bundleWorkspace(bundler, tree, EXAMPLES);
    if (bundled._tag === "Left") throw new Error(bundled.left.map((d) => d.message).join("\n"));

    // The web app loads the bundle, and reads the files that the server reads (`/media/…`).
    await using modulesFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-assets-"));
    const modules = modulesFolder.path;
    let count = 0;
    const loader = {
      load: async (bundle: { code: string; map: string }) => {
        count += 1;
        const file = path.join(modules, `bundle-${String(count)}.mjs`);
        // Without its inline source map: Node would map the frames itself, to paths in this folder.
        await fs.writeFile(file, bundle.code.replace(/\n\/\/# sourceMappingURL=[^\n]*\s*$/, "\n"));
        const url = pathToFileURL(file).href;
        // The page maps the frames of each bundle to the files of the project, as the web app does.
        // Node names the frames of a file: URL by its path.
        registerSourceMap(url, bundle.map, SOURCE_PREFIX);
        registerSourceMap(file, bundle.map, SOURCE_PREFIX);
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
      if (at === null || !existsSync(at)) return undefined;
      const found = new Uint8Array(readFileSync(at));
      return { size: found.length, read: () => found };
    };
    const loaded = await loadBuiltVideos(
      bundled.right.bundle,
      workspaceHost(bundleFrames, media, bundled.right.bundle.packages),
      loader,
      player,
    );
    if (loaded._tag === "Left") throw new Error(loaded.left.map((d) => d.message).join("\n"));
    const opened = loaded.right.projects.find((video) => video.id === VIDEO);
    if (opened === undefined) throw new Error("the bundle has no project");
    narrations.forEach((narration, index) => {
      const drawn = opened.render(index, narration);
      if (drawn._tag === "Left") throw new Error(drawn.left.map((d) => d.message).join("\n"));
      expect(drawn.right.scene, `chapter ${String(index)}`).toEqual(scenes[index]);
    });
  },
);
