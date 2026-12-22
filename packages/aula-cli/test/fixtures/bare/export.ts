// `aula export` of `run(args, host)`: this exports videos on a host and in Node, and compares the output, the
// exit code, the captions, the sound and the frames. commands.ts says who gives the host. Only
// the tests of the aula program compare `--host-url` too.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { buffer } from "node:stream/consumers";

import { type BuildBuilt, cueHash } from "aula-cloud-core";

import { type Command, NODE_CLI } from "../../program.ts";
import { startServer } from "./server.ts";
import { compareFiles, linkCache, type Ran, ran, repositoryIn, ROOT, ROUNDING } from "./ways.ts";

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

/** The files of an export but its video. */
const others = ({ files }: Ran): Map<string, Buffer> => new Map([...files].filter(([file]) => file !== "a.mp4"));

/** Compares what the export `name` gave on a host with what it gave in the Node CLI. */
async function compareExport(name: string, actual: Ran, expected: Ran): Promise<void> {
  const { code, stdout } = expected;
  assert.deepEqual(
    { name, code: actual.code, stdout: actual.stdout, stderr: linesOf(actual.stderr) },
    { name, code, stdout, stderr: linesOf(expected.stderr) },
  );
  compareFiles(name, others(actual), others(expected));
  const video = expected.files.get("a.mp4");
  assert.equal(actual.files.has("a.mp4"), video != null, `the video of ${name}`);
  if (video == null) return;
  await using work = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-videos-"));
  const [own, node] = [path.join(work.path, "own.mp4"), path.join(work.path, "node.mp4")];
  await fs.writeFile(own, actual.files.get("a.mp4") ?? "");
  await fs.writeFile(node, video);
  assert.deepEqual(videoOf(own), videoOf(node), `the video of ${name}`);
  const difference = videoDifference(own, node);
  assert.ok(difference <= ROUNDING, `the frames of ${name} differ by ${String(difference)}`);
}

/** Compares `aula export` on `host` with that of the Node CLI. It throws at the first difference. */
export async function compareExports(host: Command): Promise<void> {
  await using work = await fs.mkdtempDisposable(path.join(await fs.realpath(os.tmpdir()), "aula-bare-"));
  const at = (name: string): string => path.join(work.path, name);
  const out = at("out");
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
  const given = { cwd: fixtures, out, input: "" };
  const expected: Ran[] = [];
  for (const { args, env } of runs) expected.push(await ran(NODE_CLI, args, { ...given, env }));
  await linkCache(at("cache"));
  for (const [index, { args, env, files, error }] of runs.entries()) {
    const name = `aula ${args.join(" ")}`;
    const wanted = expected[index];
    assert.ok(wanted != null);
    assert.equal(wanted.code, error == null ? 0 : 1, `${name}: ${wanted.stderr}`);
    assert.deepEqual([...wanted.files.keys()].toSorted(), files);
    if (error != null) assert.match(wanted.stderr, error);
    const actual = await ran(host, args, { ...given, env: { AULA_CACHE: at("cache"), ...env } });
    await compareExport(name, actual, wanted);
  }
}

/** Compares `aula export --host-url` on `host` with that of the Node CLI. The host of the URL has the finished
 * cues, which `aula narrate` writes, and it keeps the chapter videos. */
async function compareHosted(host: Command): Promise<void> {
  await using work = await fs.mkdtempDisposable(path.join(await fs.realpath(os.tmpdir()), "aula-bare-"));
  const at = (name: string): string => path.join(work.path, name);
  const chapters = new Map<string, Buffer>();
  let requests: string[] = [];
  await using server = await startServer(async (request, response) => {
    const [, kind = "", hash = ""] = (request.url ?? "").split("/");
    const body = await buffer(request);
    // The hash of a chapter is not the same for two renderers.
    requests.push(`${request.method ?? ""} ${kind}`);
    if (request.method === "PUT") {
      chapters.set(hash, body);
      response.writeHead(204).end();
      return;
    }
    const found = kind === "aula-cue" ? await fs.readFile(at(`aula-cue/${hash}`)) : chapters.get(hash);
    if (found == null) response.writeHead(404).end("not found");
    else response.end(found);
  });
  /** The requests since the last call, sorted: the order of parallel requests is not fixed. */
  const taken = (): string[] => {
    const sorted = requests.toSorted();
    requests = [];
    return sorted;
  };

  await fs.mkdir(at("lossless"));
  await fs.writeFile(at("lossless/ffmpeg"), LOSSLESS, { mode: 0o755 });
  const env = { PATH: `${at("lossless")}:${process.env["PATH"] ?? ""}` };
  const given = { cwd: await repositoryIn(at("short"), "short"), out: at("out"), input: "", env };
  const prepare = async (args: readonly string[]): Promise<void> => {
    const { code, stderr } = await ran(NODE_CLI, args, given);
    assert.equal(code, 0, `aula ${args.join(" ")}: ${stderr}`);
  };
  await prepare(["build", at("site"), "--json-metadata", at("aula-build.json")]);
  const { cues }: BuildBuilt = JSON.parse(await fs.readFile(at("aula-build.json"), "utf8"));
  const voice = "aula/george";
  const missing = await Promise.all(cues.map(async ({ key }) => ({ hash: await cueHash(voice, key), voice, key })));
  await fs.writeFile(at("missing.json"), JSON.stringify(missing));
  // A voice of aula asks nothing of the narrator.
  await prepare(["narrate", at("missing.json"), at("aula-cue"), "--narrator-url", server.url]);
  assert.deepEqual(taken(), []);

  const args = ["export", path.join(given.out, "a.mp4"), "--fps", "30", "--host-url", server.url];
  const name = `aula ${args.join(" ")}`;
  const expected = await ran(NODE_CLI, args, given);
  assert.equal(expected.code, 0, `${name}: ${expected.stderr}`);
  const first = taken();
  assert.ok(first.includes("GET aula-cue") && first.includes("PUT chapter"), first.join());
  chapters.clear();
  await compareExport(name, await ran(host, args, given), expected);
  assert.deepEqual(taken(), first, "the requests of the first export");
  // The host has the chapters now: none is drawn or sent again.
  await compareExport(name, await ran(host, args, given), expected);
  const second = first.filter((request) => request !== "PUT chapter");
  assert.deepEqual(taken(), second, "the requests of the second export");
}

if (import.meta.main) {
  const [host] = process.argv.slice(2);
  if (host == null) throw new Error("usage: node export.ts <program>");
  await compareExports([host]);
  await compareHosted([host]);
  console.log("aula export is that of the Node CLI");
}
