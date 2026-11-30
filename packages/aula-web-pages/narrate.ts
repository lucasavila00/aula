// Narrates the examples of the Pages build (src/examples.ts) into public/narration/, which Vite
// copies into the build: the page plays them with no narrator. `pnpm build` runs it first.
//
// It loads the examples' workspace as the page does (aula-app's loadProjects, with esbuild-wasm)
// and narrates each chapter with the page's own narrateChapter, so the files carry the page's
// keys. Kokoro v1.0 runs as in the CLI (aula-cli's kokoro.ts): with MLX on Apple Silicon, else on
// the CPU, under the host's heavy lock. A chapter whose files exist is not narrated again; files
// of other chapters are removed. The files are those of aula-app's `servedStore`: the samples as
// 16-bit little-endian PCM (`<name>.pcm`) and the cues (`<name>.json`), named by the SHA-256 of
// the chapter's key.

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import * as esbuild from "esbuild-wasm";

import { type ChapterStore, narrateChapter } from "../aula-app/src/build/narration.ts";
import { loadProjects } from "../aula-app/src/build/workspace.ts";
import { Parsers } from "../aula-app/src/parsers.ts";
import { userCache } from "../aula-cli/src/cache.ts";
import { createKokoro } from "../aula-cli/src/kokoro.ts";
import { createLocks } from "../aula-cli/src/locks.ts";
import { EXAMPLES, exampleFiles } from "./src/examples.ts";

const root = fileURLToPath(new URL("../..", import.meta.url));
const out = fileURLToPath(new URL("public/narration", import.meta.url));
const log = { out: console.log, write: (text: string) => process.stdout.write(text), err: console.error };
const capabilities = {
  clock: { now: () => performance.now(), timeout: (s: number) => AbortSignal.timeout(s * 1000) },
  fs: { ...fs, existsSync },
  log,
  spawn,
};

/** The files of `folder` and its subfolders (not `node_modules`), as paths from the root. */
async function walk(folder: string): Promise<string[]> {
  const names = await fs.readdir(path.join(root, folder), { recursive: true });
  return names.filter((name) => !name.split(path.sep).includes("node_modules")).map((name) => `${folder}/${name}`);
}

const sources = Object.fromEntries(
  [...(await walk("projects")), ...(await walk("packages/aula-method"))].map((file) => [
    file,
    () => fs.readFile(path.join(root, file), "utf8"),
  ]),
);

// The workspace's bundles, imported from files.
const modules = await fs.mkdtemp(path.join(os.tmpdir(), "aula-pages-"));
let count = 0;
const loaded = await loadProjects(
  exampleFiles(sources),
  {
    load: async (bundle) => {
      count += 1;
      const file = path.join(modules, `bundle-${String(count)}.mjs`);
      await fs.writeFile(file, bundle.code);
      const url = pathToFileURL(file).href;
      return { url, exports: (await import(url)) as unknown };
    },
  },
  esbuild,
  pathToFileURL(path.join(root, "packages/aula/src/index.ts")).href,
);
await esbuild.stop();
await fs.rm(modules, { recursive: true, force: true });
if (loaded._tag === "Left") throw new Error(loaded.left);

const nameOf = (key: string): string => createHash("sha256").update(key).digest("hex");
/** The names of the chapters of this build. */
const kept = new Set<string>();
const store: ChapterStore = {
  get: async (key) => {
    const name = nameOf(key);
    kept.add(name);
    const meta = path.join(out, `${name}.json`);
    if (!existsSync(meta)) return null;
    const pcm = await fs.readFile(path.join(out, `${name}.pcm`));
    const samples = Float32Array.from({ length: pcm.length >> 1 }, (_, i) => pcm.readInt16LE(i * 2) / 32767);
    return { samples, meta: Parsers.ChapterMeta.parse(JSON.parse(await fs.readFile(meta, "utf8"))) };
  },
  put: async (key, chapter) => {
    const name = nameOf(key);
    const pcm = Buffer.alloc(chapter.samples.length * 2);
    chapter.samples.forEach((sample, i) => {
      pcm.writeInt16LE(Math.round(Math.min(1, Math.max(-1, sample)) * 32767), i * 2);
    });
    // The samples first: a chapter counts as stored once its cues exist.
    await fs.writeFile(path.join(out, `${name}.pcm`), pcm);
    await fs.writeFile(path.join(out, `${name}.json`), JSON.stringify(chapter.meta));
  },
};

const kokoro = createKokoro(
  capabilities,
  fetch,
  path.join(userCache(process.platform, os.homedir(), process.env), "models"),
  process.platform === "darwin" && process.arch === "arm64",
);
const locks = createLocks(capabilities, {
  heavy: path.join(os.homedir(), ".cache/aula/heavy.lock"),
  projects: path.join(root, ".cache/aula"),
});
/** The heavy lock, taken before the first text that is narrated. */
const lock: { release: (() => Promise<void>) | null } = { release: null };
const narrator = {
  speak: async (text: string, speed: number) => {
    lock.release ??= await locks.heavy({ onWait: () => log.out("Waiting for the heavy lock") });
    return kokoro.speak(text, speed);
  },
};

await fs.mkdir(out, { recursive: true });
try {
  for (const slug of EXAMPLES) {
    const project = loaded.right.find((p) => p.slug === slug);
    if (!project) throw new Error(`src/examples.ts names ${slug}, but projects/${slug} has no such project`);
    const script = project.script();
    if (script._tag === "Left") throw new Error(script.left);
    for (let index = 0; index < project.chapters; index++) {
      await narrateChapter(narrator, store, script.right.script, index);
      log.out(`${slug}: chapter ${String(index + 1)} of ${String(project.chapters)} narrated`);
    }
  }
} finally {
  await lock.release?.();
}
for (const file of await fs.readdir(out)) {
  if (!kept.has(file.replace(/\.(pcm|json)$/, ""))) await fs.rm(path.join(out, file));
}
log.out(`${String(kept.size)} narrated chapters in ${path.relative(root, out)}`);
