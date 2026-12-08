// Each consumer loads the same file (#922). examples/kit-logo/talk uses the kit logo-kit, which
// ships its logo and its font. The test draws the title card and the chapter on the host of Node
// (`aula check`, `aula preview` and `aula export` draw there), and from the zip of `aula bundle`
// as the web app loads it (esbuild, a bundle, the files of the zip). The scenes are the same bytes,
// and their picture is the kit's file. The still of the title card has the logo. The site and the
// web player are in packages/aula-cli-src/src/site.test.ts and packages/web-tests.

import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { Capabilities } from "@beff/diy";
import * as esbuild from "esbuild-wasm";
import { expect, test } from "vitest";

import { m, renderChapter } from "../aula-core/src/index.ts";
import { sceneInfo } from "../aula-core/src/sampler.ts";
import { estimateNarration, narrationScript } from "../aula-core/src/text.ts";
import { SOURCE_PREFIX } from "../aula-bundle/src/index.ts";
import { zipBytes, zipTree } from "../aula-bundle/src/zip.ts";
import { frames as bundleFrames, registerSourceMap } from "../aula-app/src/build/frames.ts";
import { texts } from "../aula-project/src/chapters.ts";
import { loadProjects, workspaceHost } from "../aula-project/src/workspace.ts";
import { createNodeBundler } from "../aula-cli-src/src/bundler.ts";
import type { FsCapability } from "../aula-cli-src/src/capabilities.ts";
import { render } from "../aula-cli-src/src/generated/aula-render.js";
import { projectFiles } from "../aula-cli-src/src/project-zip.ts";
import { host, loadProject } from "../aula-cli-src/src/project.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url)).replace(/\/$/, "");
const EXAMPLE = "examples/kit-logo/talk";
const KIT_LOGO = "examples/kit-logo/logo-kit/brand/logo.svg";
const capabilities = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync, statSync, readFileSync } });

const sha = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

test(
  "the zip, the web app's load and the host of Node draw the same scenes with the kit's logo",
  { timeout: 120_000 },
  async () => {
    // The host of Node.
    const project = await loadProject(capabilities, ROOT, path.join(ROOT, EXAMPLE));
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
    const plain = renderChapter({ ...project, card: m.card }, 0, { host: disk, narration: title });
    const end = sceneInfo(scenes[0] ?? new Uint8Array()).frames - 1;
    const still = render.Player.load(scenes[0] ?? new Uint8Array()).still(end);
    expect(still).not.toEqual(render.Player.load(plain.value?.scene ?? new Uint8Array()).still(end));

    // `aula bundle`: the zip has the files of the kit at node_modules/logo-kit/.
    const bundler = createNodeBundler();
    let entries: Map<string, string>;
    try {
      entries = await projectFiles(capabilities, bundler, ROOT, EXAMPLE);
    } finally {
      await bundler.stop();
    }
    expect([...entries.keys()]).toEqual(
      expect.arrayContaining([
        "node_modules/logo-kit/brand/logo.svg",
        "node_modules/logo-kit/fonts/NotoSansMono-Regular.ttf",
        "node_modules/logo-kit/card.ts",
        "brand/logo.svg",
      ]),
    );
    const bytes = new Map([...entries].map(([inZip, from]) => [inZip, readFileSync(path.join(ROOT, from))]));
    const zip = zipTree(zipBytes(bytes));

    // The web app opens the zip: it bundles index.ts, and reads the files of the zip.
    const modules = await fs.mkdtemp(path.join(os.tmpdir(), "aula-assets-"));
    let count = 0;
    const loader = {
      load: async (bundle: { code: string; map: string }) => {
        count += 1;
        const file = path.join(modules, `bundle-${String(count)}.mjs`);
        // Without its inline source map: Node would map the frames itself, to paths in this folder.
        await fs.writeFile(file, bundle.code.replace(/\n\/\/# sourceMappingURL=[^\n]*\s*$/, "\n"));
        const url = pathToFileURL(file).href;
        // The page maps the frames of each bundle to the files of the zip, as the web app does.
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
      const found = zip.bytes(file);
      return found === null ? undefined : { size: found.length, read: () => found };
    };
    try {
      const files = { ...zip, name: () => Promise.resolve("talk") };
      const loaded = await loadProjects(files, workspaceHost(bundleFrames, media), loader, esbuild, player);
      if (loaded._tag === "Left") throw new Error(loaded.left.map((d) => d.message).join("\n"));
      const [opened] = loaded.right;
      if (opened === undefined) throw new Error("the zip has no project");
      narrations.forEach((narration, index) => {
        const drawn = opened.render(index, narration);
        if (drawn._tag === "Left") throw new Error(drawn.left.map((d) => d.message).join("\n"));
        expect(drawn.right.scene, `chapter ${String(index)}`).toEqual(scenes[index]);
      });
    } finally {
      await fs.rm(modules, { recursive: true, force: true });
    }
  },
);
