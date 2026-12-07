// The Node side of packages/web-tests/tests/sampler.spec.ts: `node scene-hashes.ts <out folder>` draws each chapter of
// each video of projects/ on its estimated narration, writes its scene to
// `<out folder>/<project>-<chapter>.scene`, samples frames of it with the sampler module
// (crates/aula-sampler, as the render worker of the web app loads it), and writes the SHA-256 of
// the command buffer of each frame to `<out folder>/hashes.json`:
// `{ "<file>": { "<frame>": "<hex>" } }`. The browser samples the same frames of the same files.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { renderChapter } from "@beff/aula-core";
import { initG2p, loadEngine, loadTex } from "@beff/aula-core/run";
import { loadSampler, sceneInfo } from "@beff/aula-core/sampler";
import { estimateNarration, narrationScript } from "@beff/aula-core/text";

import type { FsCapability } from "../aula-narration/src/node.ts";
import { texts } from "../aula-project/src/chapters.ts";
import { host, loadProject } from "../aula-project/src/node.ts";

/** The frames that both sides sample of a scene of `frames` frames: about 40, and the last. */
function sampledFrames(frames: number): number[] {
  const step = Math.max(1, Math.floor(frames / 40));
  const out: number[] = [];
  for (let k = 0; k < frames; k += step) out.push(k);
  if (frames > 0 && out.at(-1) !== frames - 1) out.push(frames - 1);
  return out;
}

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const [outArg] = process.argv.slice(2);
{
  if (outArg === undefined) throw new Error("usage: node scene-hashes.ts <out folder>");
  await loadEngine();
  await initG2p();
  await loadTex();
  const capabilities = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync, readFileSync, statSync } });
  const folders = readdirSync(path.join(ROOT, "projects"), { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(path.join(ROOT, "projects", e.name, "index.ts")))
    .map((e) => path.join(ROOT, "projects", e.name));
  const sampler = await loadSampler();
  const hashes: Record<string, Record<string, string>> = {};
  await fs.mkdir(outArg, { recursive: true });
  for (const folder of folders) {
    const project = await loadProject(capabilities, (url) => import(url), ROOT, folder);
    const h = host(capabilities, ROOT);
    const script = narrationScript(project, texts(project, h));
    for (const [index, cues] of script.entries()) {
      const drawn = renderChapter(project, index, { host: h, narration: estimateNarration(cues) });
      const scene = drawn.value?.scene;
      if (scene === undefined) throw new Error(`${folder} chapter ${String(index)} did not draw`);
      const file = `${path.basename(folder)}-${String(index)}.scene`;
      await fs.writeFile(path.join(outArg, file), scene);
      const one = sampler.load(scene);
      const frames: Record<string, string> = {};
      for (const k of sampledFrames(sceneInfo(scene).frames)) {
        const f = one.frame(k);
        const hash = createHash("sha256");
        hash.update(new Uint8Array(f.words.buffer, 4 * f.commands, 4 * f.length));
        hash.update(new Uint8Array(f.words.buffer, 4 * f.geometry, 4 * f.geometryLength));
        frames[String(k)] = hash.digest("hex");
      }
      one.release();
      hashes[file] = frames;
    }
  }
  await fs.writeFile(path.join(outArg, "hashes.json"), JSON.stringify(hashes));
}
