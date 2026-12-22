// A host of `run(args, host)` in a bare V8 context, for bare.test.ts:
// `node --experimental-vm-modules host.ts <package> <arg> …` is `aula <arg> …`. The context has only
// JavaScript, WebAssembly and the functions of `HOST` below.
import * as fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";

import { nodeEngine } from "@beff/aula/node";

import { nodeListen } from "../../../src/dev/node-listen.ts";
import type { Host } from "../../../src/bare/host.ts";
import { pictures } from "../../../src/render-task.ts";
import { testFs } from "../capabilities.ts";
import { testDrawing, testFfmpeg } from "../drawing.ts";

const [release, ...args] = process.argv.slice(2);
if (release == null) throw new Error("give the folder of the package");

/** The globals of the context (scripts/build-bare.ts lists them). */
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
  digest: async (name: string, bytes: Uint8Array<ArrayBuffer>) =>
    new Uint8Array(await crypto.subtle.digest(name, new Uint8Array(bytes))),
  setTimeout: (done: () => void, ms: number) => Number(setTimeout(done, ms)),
  clearTimeout: (timer: number) => clearTimeout(timer),
  log: (line: string) => process.stdout.write(`${line}\n`),
  error: (line: string) => process.stderr.write(`${line}\n`),
};
const context = vm.createContext({ HOST });
vm.runInContext(
  `{
    const { encode, encodeInto, decode, url, now, random, digest, setTimeout, clearTimeout, log, error } = HOST;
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
      crypto: {
        getRandomValues: (bytes) => { random(bytes); return bytes; },
        subtle: { digest: async (name, bytes) => new Uint8Array(await digest(name, bytes)).buffer },
      },
      console: { log, error },
      setTimeout, clearTimeout,
    });
  }`,
  context,
);
/** Bytes of the context: a `Uint8Array` of this file is another class there. */
const bytesOf: (bytes: Uint8Array) => Uint8Array = vm.runInContext("(bytes) => new Uint8Array(bytes)", context);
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

/** `call` with an error of the context: an `Error` of this file is another class there. */
const inContext: <A extends unknown[], R>(call: (...args: A) => R) => (...args: A) => R = vm.runInContext(
  `(call) => (...args) => {
    try { return call(...args); }
    catch (error) { throw Object.assign(new Error(error.message), { code: error.code }); }
  }`,
  context,
);
/** As `inContext`, of a promise. */
const later: <A extends unknown[], R>(call: (...args: A) => Promise<R>) => (...args: A) => Promise<R> = vm.runInContext(
  `(call) => async (...args) => {
      try { return await call(...args); }
      catch (error) { throw Object.assign(new Error(error.message), { code: error.code }); }
    }`,
  context,
);
/** What the contact sheets of the Node CLI use: they draw for this host. */
const drawing = { ...(await nodeEngine()), fs: testFs };
/** `call`, which gives a promise, with an error of the context, which has the same cause. */
const inContextLater: <A extends unknown[], R>(call: (...args: A) => Promise<R>) => (...args: A) => Promise<R> =
  vm.runInContext(
    `(call) => async (...args) => {
      try { return await call(...args); }
      catch ({ message, code, cause }) {
        if (cause == null) throw Object.assign(new Error(message), { code });
        throw new TypeError(message, { cause: Object.assign(new Error(cause?.message), { code: cause?.code }) });
      }
    }`,
    context,
  );
const kindOf = (entry: fs.Dirent | fs.Stats): "file" | "folder" | "link" => {
  if (entry.isSymbolicLink()) return "link";
  return entry.isDirectory() ? "folder" : "file";
};
let stdin: AsyncIterator<string> | null | undefined;
const host: Host = {
  env: {
    cwd: process.cwd(),
    home: os.homedir(),
    temp: os.tmpdir(),
    cores: os.availableParallelism(),
    terminal: process.stderr.isTTY,
    variables: Object.fromEntries(Object.entries(process.env).map(([name, value]) => [name, value ?? ""])),
    freeMemory: () => os.freemem(),
  },
  stdout: (text) => fs.writeSync(1, text),
  stderr: (text) => fs.writeSync(2, text),
  readLine: async () => {
    stdin ??= createInterface({ input: process.stdin, crlfDelay: Infinity })[Symbol.asyncIterator]();
    const line = await stdin.next();
    return line.done === true ? null : line.value;
  },
  fs: {
    readFile: inContext((at) => bytesOf(fs.readFileSync(at))),
    writeFile: inContext((at, bytes) => fs.writeFileSync(at, bytes)),
    readdir: inContext((at) =>
      fs.readdirSync(at, { withFileTypes: true }).map((one) => ({ name: one.name, kind: kindOf(one) })),
    ),
    stat: inContext((at) => {
      const found = fs.statSync(at, { throwIfNoEntry: false });
      return found == null ? null : { kind: kindOf(found), size: found.size };
    }),
    mkdir: inContext((at) => void fs.mkdirSync(at, { recursive: true })),
    rm: inContext((at) => fs.rmSync(at, { recursive: true, force: true })),
    rename: inContext((from, to) => fs.renameSync(from, to)),
    realpath: inContext((at) => fs.realpathSync(at)),
  },
  install: inContext(() => {
    throw new Error("this host does not install");
  }),
  draw: {
    pictures: later((job) => pictures(drawing, job)),
    firstFrame: later(async (scene) => bytesOf(await testDrawing.firstFrame(scene))),
    clip: later((job) =>
      testDrawing.clip({
        ...job,
        frames: Uint32Array.from(job.frames),
        captions: job.captions.map(({ from, to, commands, geometry }) => ({
          from,
          to,
          over: { commands: Uint32Array.from(commands), geometry: Uint32Array.from(geometry) },
        })),
      }),
    ),
    renderer: later(async () => bytesOf(await testDrawing.renderer())),
  },
  ffmpeg: later(testFfmpeg),
  fetch: inContextLater(async (url, { method, headers, body }) => {
    const response = await fetch(url, { method, headers, body: body == null ? null : new Uint8Array(body) });
    return {
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: bytesOf(new Uint8Array(await response.arrayBuffer())),
    };
  }),
  listen: inContextLater(nodeListen),
  watch: (folder, changed) => {
    if (!fs.existsSync(folder)) return { close: () => undefined };
    const watcher = fs.watch(folder, (_event, file) => changed(file == null ? folder : path.join(folder, file)));
    watcher.on("error", () => changed(folder));
    return { close: () => watcher.close() };
  },
  stopped: () => new Promise((resolve) => void process.once("SIGINT", () => resolve())),
  importModule: async (url, source) => (await importModule(url, source)).namespace,
};

const url = pathToFileURL(path.join(release, "dist/src/run.js")).href;
const entry = await importModule(url, (one) => fs.readFileSync(fileURLToPath(one), "utf8"));
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the export of scripts/build-bare.ts
const { run } = entry.namespace as unknown as { run: (args: readonly string[], host: Host) => Promise<number> };
// The end of `run` ends the work that still runs: a request, a chapter after an error.
process.exit(await run(args, host));
