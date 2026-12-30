// Runs the aula program of this checkout on a project in a temporary folder, for the tests of the program.
import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import * as consumers from "node:stream/consumers";
import { fileURLToPath } from "node:url";

import type { NarrationLanguage } from "aula-engine";
import { onTestFinished } from "vitest";
import { ASSET_CACHE, narratorFiles } from "aula-engine/test";

import { copiedFixture } from "../copied-fixture.ts";
import { aulaJson, LINK_ID } from "../aula-json.ts";
import { AULA } from "../program.ts";

export const ROOT = fileURLToPath(new URL("../../../..", import.meta.url));

/** `PATH` is a folder that is not there: the program needs no Node and no other program. */
export const NO_PROGRAMS = { PATH: "/nonexistent" };

/** Root can write in a closed folder: a test that needs one cannot pass as root. */
export const AS_ROOT = process.getuid?.() === 0;

/** The largest difference of a channel of a pixel (of 255) of two pictures that are the same. The program uses
 * the vector instructions of the CPU, which can round in another way on another CPU. */
export const ROUNDING = 2;

/** The result of a command. */
export interface Ran {
  code: number | null | undefined;
  /** The output, with `<out>` in place of the folder of the results. */
  stdout: string;
  stderr: string;
  /** Each file that it wrote, by its path. */
  files: Map<string, Buffer>;
}

/** A new temporary folder. */
export const temporary = () => temporaryIn(os.tmpdir());

/** A new temporary folder in `parent`. */
export async function temporaryIn(parent: string) {
  const folder = await fs.mkdtempDisposable(path.join(await fs.realpath(parent), "aula-program-"));
  return {
    at: (...names: string[]): string => path.join(folder.path, ...names),
    [Symbol.asyncDispose]: () => folder[Symbol.asyncDispose](),
  };
}

/** The `localId` of the one video of `projectIn`, and of that of `short`. */
export const GOOD = "two-columns";
export const SHORT = "one-frame-streak";

/** The `aula.json` of the project of `projectIn` whose video is `localId`, with `fields`. */
export function fixtureJson(localId: string, fields: Readonly<Record<string, unknown>>): string {
  const { playlists }: { playlists: { videos: ({ localId: string } & Parameters<typeof aulaJson>[0][string])[] }[] } =
    JSON.parse(readFileSync(path.join(ROOT, "fixtures/aula.json"), "utf8"));
  const video = playlists.flatMap(({ videos }) => videos).find((one) => one.localId === localId);
  if (video == null) throw new Error(`fixtures/aula.json has no video ${localId}`);
  const own = (file: string): string => path.posix.relative(localId, file);
  const { title, thumbnail, chapters } = video;
  return aulaJson(
    { [localId]: { title, linkId: LINK_ID, thumbnail: own(thumbnail), chapters: chapters.map(own) } },
    fields,
  );
}

/** Makes a project of one video in `folder`: one-frame-streak for `short`, else two-columns. The chapter of
 * `broken` has one say with no text, and the chapter of `undrawable` has a picture file that ends too
 * early. */
export async function projectIn(folder: string, kind: "good" | "broken" | "undrawable" | "short"): Promise<string> {
  const fixture = kind === "short" ? SHORT : GOOD;
  await copiedFixture(fixture, folder, path.join(folder, "shared/example-kit"));
  await fs.writeFile(path.join(folder, "aula.json"), fixtureJson(fixture, {}));
  await fs.writeFile(path.join(folder, "theme.ts"), 'import "@beff/aula";\nexport default {};\n');
  if (kind === "good" || kind === "short") return folder;
  const chapter = path.join(folder, "a-bank-in-two-columns.ts");
  const text = await fs.readFile(chapter, "utf8");
  if (kind === "broken") await fs.writeFile(chapter, text.replace("say`it owes deposits.`", "say``"));
  if (kind === "undrawable") {
    const photo = await fs.readFile(path.join(ROOT, "fixtures/image-scene/pictures/photo.png"));
    await fs.writeFile(path.join(folder, "photo.png"), photo.subarray(0, photo.length / 2));
    const drawn = text.replace("s.add(sheet);", "s.add(sheet, m.Image(photo, { height: 1 }));");
    await fs.writeFile(chapter, `import photo from "./photo.png";\n${drawn}`);
  }
  return folder;
}

/** Writes `files` in `folder`: their texts by their paths. */
export async function writeFiles(folder: string, files: Readonly<Record<string, string>>): Promise<void> {
  for (const [file, text] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(folder, file)), { recursive: true });
    await fs.writeFile(path.join(folder, file), text);
  }
}

/** The files under `folder`. */
async function filesOf(folder: string): Promise<Map<string, Buffer>> {
  const found = new Map<string, Buffer>();
  for await (const file of fs.glob("**/*", { cwd: folder, withFileTypes: true })) {
    if (!file.isFile()) continue;
    const at = path.join(file.parentPath, file.name);
    found.set(path.relative(folder, at), await fs.readFile(at));
  }
  return found;
}

/** Gives a function that makes an asset cache in a new folder, with the files of the cache of this machine, and with no
 * speech, no times and no drawing. The cache of this machine first gets the narrators of `languages`: call it at the top of a file,
 * where a download is not in the time of a test. */
export async function cachesWith(
  ...languages: readonly NarrationLanguage[]
): Promise<(folder: string) => Promise<string>> {
  for (const language of languages) await narratorFiles(language);
  return async (folder) => {
    await fs.mkdir(folder);
    for (const name of await fs.readdir(ASSET_CACHE))
      if (
        !["aula-speech", "aula-measured", "aula-check", "aula-draw", "aula-mix", "aula-render", "aula-sound"].includes(
          name,
        )
      )
        await fs.symlink(path.join(ASSET_CACHE, name), path.join(folder, name));
    return folder;
  };
}

/** The exit code of a command and all its text. */
export const said = ({ code, stdout, stderr }: Ran): string => `${stdout}${stderr}exit ${String(code)}\n`;

/** Ends `child` with the test, also when the test fails: a command that stays would use the process that all commands share. */
function endsWithTest(child: ChildProcess): void {
  onTestFinished(() => {
    child.kill();
  });
}

/** Starts `aula <args>` in `cwd`, and waits until its stdout has `text`: a test does something while it runs. */
export async function startAula(
  args: readonly string[],
  { cwd, env, text }: { cwd: string; env: Readonly<Record<string, string>>; text: string },
) {
  const child = spawn(AULA, args, { cwd, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  endsWithTest(child);
  const closed = once(child, "close");
  const stderr = consumers.text(child.stderr);
  let stdout = "";
  for await (const chunk of child.stdout.iterator({ destroyOnReturn: false })) {
    stdout += String(chunk);
    if (stdout.includes(text)) break;
  }
  child.stdout.resume();
  return {
    child,
    /** Its exit code and its stderr, when no process has its stdout and its stderr. */
    ended: async () => {
      const [code] = await closed;
      return { code, stderr: await stderr };
    },
  };
}

/** Runs `aula <args>` in `cwd` with `input` on its stdin. It writes its files in `out`, which is not there
 * before the call and after it. `signal` ends it when no test runs: in a hook. */
export async function aula(
  args: readonly string[],
  {
    cwd,
    out,
    input,
    env,
    program,
    signal,
  }: {
    cwd: string;
    out: string;
    input: string;
    env: Readonly<Record<string, string>>;
    program?: string | null | undefined;
    signal?: AbortSignal | null | undefined;
  },
): Promise<Ran> {
  await fs.mkdir(out);
  const child = spawn(program ?? AULA, args, { cwd, env: { ...process.env, ...env } });
  if (signal == null) endsWithTest(child);
  else signal.addEventListener("abort", () => child.kill());
  child.stdin.on("error", () => undefined);
  child.stdin.end(input);
  const [stdout, stderr, [code]] = await Promise.all([
    consumers.text(child.stdout),
    consumers.text(child.stderr),
    once(child, "close"),
  ]);
  const files = await filesOf(out);
  await fs.rm(out, { recursive: true });
  return { code, stdout: stdout.replaceAll(out, "<out>"), stderr: stderr.replaceAll(out, "<out>"), files };
}

/** A daemon for the commands with `env`, in a folder of its own. It stops at the end. With no `XDG_RUNTIME_DIR`, a daemon
 * makes its folder in the temporary folder, and stays there. The folder is in `/tmp`: the path of a socket is short. */
export async function ownDaemon() {
  const temp = await temporaryIn("/tmp");
  const env = { XDG_RUNTIME_DIR: temp.at() };
  return {
    env,
    [Symbol.asyncDispose]: async () => {
      await aula(["daemon", "stop"], { cwd: temp.at(), out: temp.at("out"), input: "", env });
      await temp[Symbol.asyncDispose]();
    },
  };
}

/** An ffmpeg that encodes only the first 3 frames of each video of a chapter and reads the others, with the next ffmpeg on the
 * PATH. It is for an export whose pictures the test does not look at: ffmpeg takes most of the time of an export. */
export const FIRST_FRAMES = `#!/bin/sh
PATH="\${PATH#*:}"
case "$*" in *rawvideo*) ;; *) exec ffmpeg "$@" ;; esac
for arg; do
  shift
  set -- "$@" "$arg"
  if [ "$arg" = libx264 ]; then set -- "$@" -frames:v 3; fi
done
ffmpeg "$@"
code=$?
cat > /dev/null
exit $code
`;

/** The files of the player that only a page whose browser speaks loads: the voice and its worker. */
export async function liveFiles(): Promise<string[]> {
  const list = path.join(ROOT, "packages/aula-cli/web/site/.player.json");
  const { live }: { live: string[] } = JSON.parse(await fs.readFile(list, "utf8"));
  return live;
}
