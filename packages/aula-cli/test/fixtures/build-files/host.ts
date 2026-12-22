// A host of `build(files, host)` in a bare V8 context, for build-files.test.ts:
// `node --experimental-vm-modules host.ts <package> <repository> <out>`. The context has only
// JavaScript, WebAssembly and the functions of `HOST` below. It writes `<out>/site`,
// `<out>/thumbnails` and `<out>/aula-build.json`. The CDN files are in the asset cache already.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";

import { assetCache } from "aula-voice/node";

import type { BuildHost, BuildOutput } from "../../../src/build-files/build-files.ts";

type Files = Map<string, Uint8Array>;
/** The exports of the bundle that scripts/build-files.ts makes. */
interface Entry {
  build(files: Files, host: BuildHost): Promise<BuildOutput>;
  cdnFiles(files: Files, host: BuildHost): Promise<{ key: string; sha256: string }[]>;
}

const [release, repository, out] = process.argv.slice(2);
if (release == null || repository == null || out == null) throw new Error("give three folders");

/** Each function that the build needs from its host, next to `importModule`. */
const HOST = {
  encode: (text: string) => new TextEncoder().encode(text),
  encodeInto: (text: string, bytes: Uint8Array) => new TextEncoder().encodeInto(text, bytes),
  decode: (bytes: Uint8Array, ignoreBOM: boolean, fatal: boolean) =>
    new TextDecoder("utf-8", { ignoreBOM, fatal }).decode(bytes),
  url: (text: string, base: string | null | undefined) => {
    const { href, protocol, pathname } = base == null ? new URL(text) : new URL(text, base);
    return { href, protocol, pathname };
  },
  now: () => performance.now(),
  random: (bytes: Uint8Array<ArrayBuffer>) => void crypto.getRandomValues(bytes),
  setTimeout: (done: () => void, ms: number) => Number(setTimeout(done, ms)),
  clearTimeout: (timer: number) => clearTimeout(timer),
  log: (line: string) => process.stdout.write(`${line}\n`),
  error: (line: string) => process.stderr.write(`${line}\n`),
};
const context = vm.createContext({ HOST });
vm.runInContext(
  `{
    const { encode, encodeInto, decode, url, now, random, setTimeout, clearTimeout, log, error } = HOST;
    delete globalThis.HOST;
    Object.assign(globalThis, {
      TextEncoder: class {
        encode(text = "") { return new Uint8Array(encode(String(text))); }
        encodeInto(text, bytes) { return encodeInto(text, bytes); }
      },
      TextDecoder: class {
        constructor(label = "utf-8", { ignoreBOM = false, fatal = false } = {}) { Object.assign(this, { ignoreBOM, fatal }); }
        decode(bytes = new Uint8Array()) { return decode(bytes, this.ignoreBOM, this.fatal); }
      },
      URL: class {
        constructor(text, base) { Object.freeze(Object.assign(this, url(String(text), base == null ? undefined : String(base)))); }
        toString() { return this.href; }
      },
      performance: { now },
      crypto: { getRandomValues: (bytes) => { random(bytes); return bytes; } },
      console: { log, error },
      setTimeout, clearTimeout,
    });
  }`,
  context,
);
/** Bytes of the context: a `Uint8Array` of this file is another class there. */
const bytesOf: (bytes: Uint8Array) => Uint8Array = vm.runInContext("(bytes) => new Uint8Array(bytes)", context);
const files: Files = vm.runInContext("new Map()", context);

const add = (folder: string, at: string): void => {
  for (const entry of readdirSync(folder, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile()) continue;
    const file = path.join(entry.parentPath, entry.name);
    files.set(path.posix.join(at, path.relative(folder, file)), bytesOf(readFileSync(file)));
  }
};
add(repository, "/repository");
add(release, "/aula");

/** The URL that `specifier` names in the module at `from`. */
const resolved = (specifier: string, from: string): string =>
  /^[a-z-]+:/.test(specifier) ? specifier : new URL(specifier, from).href;

const modules = new Map<string, vm.SourceTextModule>();
async function importModule(url: string, source: (url: string) => string): Promise<vm.SourceTextModule> {
  const at = (one: string): vm.SourceTextModule => {
    const known = modules.get(one);
    if (known != null) return known;
    const made = new vm.SourceTextModule(source(one), {
      context,
      identifier: one,
      initializeImportMeta: (meta) => void Object.assign(meta, { url: one }),
      importModuleDynamically: (specifier) => importModule(resolved(specifier, one), source),
    });
    modules.set(one, made);
    return made;
  };
  const module = at(url);
  if (module.status === "unlinked") await module.link((specifier, from) => at(resolved(specifier, from.identifier)));
  await module.evaluate();
  return module;
}

const host: BuildHost = {
  repository: "/repository",
  importModule: async (url, source) => (await importModule(url, source)).namespace,
};
const text = (url: string): string => readFileSync(path.join(release, url.slice("file:///aula/".length)), "utf8");
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the exports of scripts/build-files.ts
const entry = (await importModule("file:///aula/dist/src/build-files.js", text)).namespace as unknown as Entry;

const cache = assetCache(process.env, os.homedir());
for (const { key, sha256 } of await entry.cdnFiles(files, host)) {
  files.set(`/aula-cdn/${key}`, bytesOf(readFileSync(path.join(cache, sha256, path.basename(key)))));
}
const built = await entry.build(files, host);
const write = (folder: string, written: Files): void => {
  for (const [name, bytes] of written) {
    const file = path.join(folder, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, bytes);
  }
};
mkdirSync(out, { recursive: true });
write(path.join(out, "site"), built.site);
write(path.join(out, "thumbnails"), built.thumbnails);
writeFileSync(path.join(out, "aula-build.json"), JSON.stringify(built.metadata));
