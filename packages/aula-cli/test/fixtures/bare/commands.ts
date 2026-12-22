// The commands of aula with no Node (`run(args, host)`) are the commands of the Node CLI: this runs each
// command line on a host and in Node, and compares stdout, stderr, the exit code and the files: the
// pictures by their pixels, and each other file by its bytes. The host
// is a program: `<host> <package> <arg> …` is `aula <arg> …`. bare.test.ts gives the host in Node
// (host.ts), and the tests of crates/aula-build give theirs: `node commands.ts <host>`.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { assetCache } from "aula-voice/node";

import { writeBare } from "../../../scripts/build-bare.ts";
import { decodePng, diff } from "../../png.ts";

/** A program and its first arguments. */
type Command = readonly [string, ...string[]];

const ROOT = fileURLToPath(new URL("../../../../..", import.meta.url));
const CLI = fileURLToPath(new URL("../../../src/cli.ts", import.meta.url));

/** The largest difference of a channel of a pixel (of 255) between two renderers that draw the same. The
 * native one uses the vector instructions of the CPU, which can round in another way than WebAssembly.
 * The largest that we measured is 1, on x86-64. */
const ROUNDING = 2;

/** An ffmpeg that encodes with no loss, with the next one on the PATH: the encoder can make a difference
 * of 1 in a frame a difference of 40 in the video. */
const LOSSLESS = `#!/bin/sh
for arg; do
  shift
  if [ "$last" = -crf ]; then set -- "$@" 0; else set -- "$@" "$arg"; fi
  last=$arg
done
PATH="\${PATH#*:}" exec ffmpeg "$@"
`;

/** The result of a command. */
interface Ran {
  code: number | null | undefined;
  stdout: string;
  stderr: string;
  /** Each file that it wrote, by its path. */
  files: Map<string, Buffer>;
}

/** Makes the repository of two-columns in `folder`. The chapter of `broken` has one say with no text, and
 * the chapter of `undrawable` has a picture file that ends too early. */
async function repositoryIn(folder: string, kind: "good" | "broken" | "undrawable"): Promise<string> {
  await fs.cp(path.join(ROOT, "fixtures/two-columns"), folder, { recursive: true });
  await fs.mkdir(path.join(folder, "node_modules"));
  await fs.symlink(path.join(ROOT, "examples/example-kit"), path.join(folder, "node_modules/example-kit"));
  await fs.writeFile(
    path.join(folder, "aula.json"),
    JSON.stringify({ entry: "./index.ts", theme: "./theme.ts", language: "en" }),
  );
  await fs.writeFile(path.join(folder, "theme.ts"), "export default {};\n");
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

/** The files under `folder`. The times of the metadata of a build are not compared. */
async function filesOf(folder: string): Promise<Map<string, Buffer>> {
  const found = new Map<string, Buffer>();
  for await (const file of fs.glob("**/*", { cwd: folder, withFileTypes: true })) {
    if (!file.isFile()) continue;
    const at = path.join(file.parentPath, file.name);
    let bytes = await fs.readFile(at);
    if (file.name === "aula-build.json") bytes = Buffer.from(String(bytes).replace(/"times":\{[^}]*\}/, ""));
    found.set(path.relative(folder, at), bytes);
  }
  return found;
}

/** Compares the files `actual` of the command `name` with the files `expected` of the Node CLI. */
function compareFiles(name: string, actual: Map<string, Buffer>, expected: Map<string, Buffer>): void {
  assert.deepEqual([...actual.keys()].toSorted(), [...expected.keys()].toSorted(), `the files of ${name}`);
  for (const [file, bytes] of expected) {
    const own = actual.get(file);
    if (own == null || own.equals(bytes)) continue;
    assert.ok(file.endsWith(".png"), `${file} of ${name} has other bytes`);
    const [drawn, wanted] = [decodePng(own), decodePng(bytes)];
    assert.deepEqual([drawn.width, drawn.height], [wanted.width, wanted.height], `the size of ${file} of ${name}`);
    assert.equal(diff(drawn, wanted, ROUNDING).count, 0, `the other pixels of ${file} of ${name}`);
  }
}

type Env = Readonly<Record<string, string>>;

/** Makes the package of the commands in the folder `work`, and gives how a command runs in Node and on
 * `host`: it writes its files to `out`. */
async function commandsOf(host: Command, work: string) {
  const at = (name: string): string => path.join(work, name);
  const out = at("out");
  await writeBare(at("package"));
  const ran = async ([program, ...given]: Command, cwd: string, input: string, env: Env): Promise<Ran> => {
    await fs.mkdir(out);
    const { status, stdout, stderr } = spawnSync(program, given, {
      cwd,
      input,
      encoding: "utf8",
      env: { ...process.env, ...env },
    });
    const files = await filesOf(out);
    await fs.rm(out, { recursive: true });
    return { code: status, stdout, stderr, files };
  };
  const inNode = (args: readonly string[], cwd: string, input: string, env: Env) =>
    ran([process.execPath, CLI, ...args], cwd, input, env);
  const inBare = (args: readonly string[], cwd: string, input: string, env: Env) =>
    ran([...host, at("package"), ...args], cwd, input, { AULA_CACHE: at("cache"), ...env });
  /** Gives the host the files that the Node CLI put in the asset cache, and no kept cue times: it times
   * the cues itself. */
  const linkCache = async (): Promise<void> => {
    const cache = assetCache(process.env, os.homedir());
    await fs.mkdir(at("cache"));
    for (const name of await fs.readdir(cache)) {
      if (name !== "cues") await fs.symlink(path.join(cache, name), path.join(at("cache"), name));
    }
  };
  return { at, out, inNode, inBare, linkCache };
}

/** Compares the commands on `host` with those of the Node CLI. It throws at the first difference. */
export async function compareCommands(host: Command): Promise<void> {
  await using work = await fs.mkdtempDisposable(path.join(await fs.realpath(os.tmpdir()), "aula-bare-"));
  const { at, out, inNode, inBare, linkCache } = await commandsOf(host, work.path);
  const good = await repositoryIn(at("good"), "good");
  const broken = await repositoryIn(at("broken"), "broken");
  const undrawable = await repositoryIn(at("undrawable"), "undrawable");

  // The first command of the CLI puts the files of the voice in the asset cache.
  await inNode(["check"], good, "", {});
  await linkCache();
  const snapshot = at("snapshot.json");
  await inNode(["check", "--snapshot", snapshot], good, "", {});

  const site = ["--json-metadata", path.join(out, "aula-build.json"), "--thumbnails", path.join(out, "thumbnails")];
  const cases: { args: string[]; cwd: string; input?: string | null | undefined; code: number; files: number }[] = [
    { args: [], cwd: good, code: 1, files: 0 },
    { args: ["--version"], cwd: good, code: 0, files: 0 },
    { args: ["check", "--help"], cwd: good, code: 0, files: 0 },
    { args: ["check", "--snapshot", path.join(out, "snapshot.json")], cwd: good, code: 0, files: 1 },
    { args: ["check"], cwd: broken, code: 1, files: 0 },
    { args: ["check", "--video", "none", "--json"], cwd: good, code: 1, files: 0 },
    { args: ["timeline"], cwd: good, code: 0, files: 0 },
    { args: ["preview", out], cwd: good, code: 0, files: 40 },
    { args: ["preview", out, "1"], cwd: undrawable, code: 1, files: 0 },
    { args: ["diff", snapshot], cwd: good, code: 0, files: 0 },
    { args: ["diff", at("none.json")], cwd: good, code: 1, files: 0 },
    { args: ["build", path.join(out, "site"), ...site], cwd: good, code: 0, files: 80 },
    { args: ["build", path.join(out, "site"), ...site], cwd: broken, code: 0, files: 1 },
    {
      args: ["tokens", "--language", "en"],
      cwd: good,
      input: '{"id":"a","text":"It costs $3.50."}\n',
      code: 0,
      files: 0,
    },
  ];
  for (const { args, cwd, input, code, files } of cases) {
    const name = `aula ${args.join(" ")}`;
    const expected = await inNode(args, cwd, input ?? "", {});
    assert.equal(expected.code, code, `the exit code of ${name}`);
    assert.ok(expected.files.size >= files, `the number of files of ${name}`);
    const actual = await inBare(args, cwd, input ?? "", {});
    assert.deepEqual({ name, ...actual, files: null }, { name, ...expected, files: null });
    compareFiles(name, actual.files, expected.files);
  }

  assert.deepEqual(await inBare(["check", "--nope"], good, "", {}), {
    code: 1,
    stdout: "",
    stderr: "error[wrong-argument]: unknown option --nope\nfix: run `aula check --help`\n",
    files: new Map(),
  });
}

/** The output of `program` with `args`. */
function outputOf(program: string, args: readonly string[]): string {
  const { status, stdout, stderr, error } = spawnSync(program, args, { encoding: "utf8", maxBuffer: 1 << 28 });
  if (status !== 0) throw new Error(`${program}: ${stderr}`, { cause: error });
  return stdout;
}

/** What is the same in two videos of one export: the streams with their lengths, the decoded sound and
 * the captions. */
function videoOf(file: string): unknown {
  const stream = "codec_type,codec_name,profile,width,height,r_frame_rate,pix_fmt,sample_rate,channels,duration_ts";
  const entries = `stream=${stream},nb_frames:stream_tags:stream_disposition=default:format=duration:format_tags`;
  const read = (...args: string[]): string => outputOf("ffmpeg", ["-v", "error", "-i", file, ...args]);
  const probed = outputOf("ffprobe", ["-v", "error", "-of", "json", "-show_entries", entries, file]);
  const tracked = probed.includes('"subtitle"');
  return {
    streams: JSON.parse(probed),
    sound: read("-map", "0:a", "-f", "md5", "-"),
    captions: tracked ? read("-map", "0:s", "-f", "srt", "-") : null,
  };
}

/** The largest difference of a value of the decoded frames (of 255) of two videos. */
function videoDifference(one: string, other: string): number {
  const filter = "[0:v][1:v]blend=all_mode=difference,signalstats,metadata=mode=print:file=-";
  const lines = outputOf("ffmpeg", [
    "-v",
    "error",
    "-i",
    one,
    "-i",
    other,
    "-filter_complex",
    filter,
    "-f",
    "null",
    "-",
  ]);
  const values = [...lines.matchAll(/signalstats\.[YUV]MAX=(\d+)/g)].map(([, value]) => Number(value));
  assert.ok(values.length > 0, "the frames are compared");
  return Math.max(...values);
}

/** `text` with each line one time, from its error when it has one: each worker of the Node CLI says that
 * it loads the model of Phonon, and the Node CLI of a checkout names the source line of an error. */
const linesOf = (text: string): string[] => [...new Set(text.slice(Math.max(0, text.indexOf("error["))).split("\n"))];

/** Compares `aula export` on `host` with that of the Node CLI. It throws at the first difference. */
export async function compareExports(host: Command): Promise<void> {
  await using work = await fs.mkdtempDisposable(path.join(await fs.realpath(os.tmpdir()), "aula-bare-"));
  const { at, out, inNode, inBare, linkCache } = await commandsOf(host, work.path);
  // An ffmpeg that reads no frame and fails, none, and one with no loss.
  for (const folder of ["none", "failing", "lossless"]) {
    await fs.mkdir(at(folder));
    await fs.symlink(process.execPath, path.join(at(folder), "node"));
  }
  const failing = '#!/bin/sh\nfor arg; do [ "$arg" = -version ] && exit 0; done\necho "no codec" >&2\nexit 3\n';
  await fs.writeFile(path.join(at("failing"), "ffmpeg"), failing, { mode: 0o755 });
  await fs.writeFile(path.join(at("lossless"), "ffmpeg"), LOSSLESS, { mode: 0o755 });

  const mp4 = path.join(out, "a.mp4");
  const cases: {
    args: string[];
    path?: string | null | undefined;
    files: string[];
    error?: RegExp | null | undefined;
  }[] = [
    // A voice of aula, a voice of Phonon, and the captions in the picture with each kind of clip.
    { args: ["--video", "one-frame-streak"], files: ["a.mp4"] },
    { args: ["--video", "voice-phonon", "--captions", "srt"], files: ["a.mp4", "a.srt"] },
    { args: ["--video", "embed-clip", "--captions", "picture"], files: ["a.mp4"] },
    { args: ["--video", "one-frame-streak"], path: "none", files: [], error: /ffmpeg is not on the PATH/ },
    { args: ["--video", "one-frame-streak"], path: "failing", files: [], error: /ffmpeg failed: no codec/ },
  ];
  const runs = cases.map((one) => ({
    ...one,
    args: ["export", mp4, "--fps", "30", ...one.args],
    env: { PATH: one.path == null ? `${at("lossless")}:${process.env["PATH"] ?? ""}` : at(one.path) },
  }));
  const fixtures = path.join(ROOT, "fixtures");
  const expected: Ran[] = [];
  for (const { args, env } of runs) expected.push(await inNode(args, fixtures, "", env));
  await linkCache();
  for (const [index, { args, env, files, error }] of runs.entries()) {
    const name = `aula ${args.join(" ")}`;
    const wanted = expected[index];
    assert.ok(wanted != null);
    assert.equal(wanted.code, error == null ? 0 : 1, `${name}: ${wanted.stderr}`);
    assert.deepEqual([...wanted.files.keys()].toSorted(), files);
    if (error != null) assert.match(wanted.stderr, error);
    const actual = await inBare(args, fixtures, "", env);
    const { code, stdout } = wanted;
    assert.deepEqual(
      { name, code: actual.code, stdout: actual.stdout, stderr: linesOf(actual.stderr) },
      { name, code, stdout, stderr: linesOf(wanted.stderr) },
    );
    const video = wanted.files.get("a.mp4");
    if (video != null) {
      const [own, node] = [at("own.mp4"), at("node.mp4")];
      await fs.writeFile(own, actual.files.get("a.mp4") ?? "");
      await fs.writeFile(node, video);
      assert.deepEqual(videoOf(own), videoOf(node), `the video of ${name}`);
      const difference = videoDifference(own, node);
      assert.ok(difference <= ROUNDING, `the frames of ${name} differ by ${String(difference)}`);
      actual.files.delete("a.mp4");
      wanted.files.delete("a.mp4");
    }
    compareFiles(name, actual.files, wanted.files);
  }
}

if (import.meta.main) {
  const [host] = process.argv.slice(2);
  if (host == null) throw new Error("usage: node commands.ts <host>");
  await compareCommands([host]);
  await compareExports([host]);
  console.log("each command gives the output, the files and the exit code of the Node CLI");
}
