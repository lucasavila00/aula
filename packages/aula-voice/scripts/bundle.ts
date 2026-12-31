// Writes dist/, what a page loads as `@beff/aula-voice` (the `prepare` of this package runs it after build.ts): index.js,
// and the files that index.js names by their URL: the worker, the audio worklet and the WebAssembly, with threads and without. Each file has no import, so a page
// uses them with a bundler and with none. The name of each named file has the hash of its content. The types (index.d.ts) are
// src/public.ts and the types of the Rust voice that it names.
//
// It also writes the manifest of the published package (package.publish.json, which the pack puts in place of package.json): no
// development dependency, no script, and only the entries of `publishConfig`.
//
// After a change of the TypeScript, run `pnpm --filter @beff/aula-voice bundle`.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { NOTICE_FILES } from "aula-engine/built-files";
import { BROWSER_TARGETS } from "aula-ui/browsers";
import { build } from "rolldown";

const PACKAGE = join(import.meta.dirname, "..");
const DIST = join(PACKAGE, "dist");

/** The code of the entry `src/<entry>` in one file. `define` has the value of each constant of the build. */
async function bundled(entry: string, define: Record<string, string>, minify: boolean): Promise<string> {
  const { output } = await build({
    input: join(PACKAGE, "src", entry),
    platform: "browser",
    write: false,
    transform: { target: [...BROWSER_TARGETS], define },
    output: { format: "esm", minify, codeSplitting: false },
  });
  const [chunk, ...more] = output;
  if (more.length > 0 || chunk.imports.length > 0) throw new Error(`${entry}: the bundle is not one file`);
  return chunk.code;
}

/** Writes the file `<name>-<hash>.<ext>`, and gives its URL from index.js as a text of JavaScript. */
function named(name: string, ext: string, content: string | Buffer): string {
  const file = `${name}-${createHash("sha256").update(content).digest("hex").slice(0, 8)}.${ext}`;
  writeFileSync(join(DIST, file), content);
  return JSON.stringify(`./${file}`);
}

rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST);
const files = {
  AULA_VOICE_WORKER: named("voice-worker", "js", await bundled("worker-file.ts", {}, true)),
  AULA_VOICE_WORKLET: named("voice-worklet", "js", await bundled("worklet-file.ts", {}, true)),
  AULA_VOICE_MODULE: named("voice", "wasm", readFileSync(join(PACKAGE, "src/generated/text-voice.wasm"))),
  AULA_VOICE_THREADS_MODULE: named(
    "voice-threads",
    "wasm",
    readFileSync(join(PACKAGE, "src/generated/text-voice-threads.wasm")),
  ),
};
writeFileSync(join(DIST, "index.js"), await bundled("index.ts", files, false));
const notices = ["aula-text-to-words-NOTICE.txt", "aula-voice-g2p-NOTICE.txt", "rust-crates-LICENSES.txt"];
const texts = notices.map((name) => {
  const file = NOTICE_FILES[name];
  if (file == null) throw new Error(`aula-engine has no file ${name}`);
  return readFileSync(file, "utf8");
});
writeFileSync(join(DIST, "THIRD-PARTY-NOTICES.txt"), texts.join("\n"));

/** Writes the types of `src/<source>`, which has only types, as `dist/<file>`. The comments for a person who works on aula stay out. */
function declarations(source: string, file: string): void {
  const text = readFileSync(join(PACKAGE, "src", source), "utf8");
  const shipped = text.replaceAll(/^\/\/.*\n/gm, "").replaceAll('"./generated/text-voice.ts"', '"./text-voice.js"');
  writeFileSync(join(DIST, file), shipped.trimStart());
}
declarations("public.ts", "index.d.ts");
declarations("generated/text-voice.ts", "text-voice.d.ts");

const manifest: unknown = JSON.parse(readFileSync(join(PACKAGE, "package.json"), "utf8"));
if (typeof manifest !== "object" || manifest == null) throw new Error("package.json is not an object");
const field = (key: string): unknown => Reflect.get(manifest, key);
const published = {
  name: field("name"),
  version: field("version"),
  type: field("type"),
  description: field("description"),
  license: field("license"),
  keywords: field("keywords"),
  repository: field("repository"),
  files: field("files"),
  sideEffects: field("sideEffects"),
  exports: Reflect.get(Object(field("publishConfig")), "exports"),
  publishConfig: { access: "public" },
};
writeFileSync(join(PACKAGE, "package.publish.json"), JSON.stringify(published, null, 2) + "\n");
