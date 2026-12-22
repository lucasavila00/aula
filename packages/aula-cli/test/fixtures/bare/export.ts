// `aula export` of `run(args, host)`: this runs each export on a host and in Node, and compares stdout,
// stderr, the exit code and the video. The tests of crates/aula-cli give the aula program: `node export.ts
// <program>`. No sound plays: ffmpeg writes files.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { buffer } from "node:stream/consumers";
import { fileURLToPath } from "node:url";

import { type BuildBuilt, cueHash } from "aula-cloud-core";

import { type Command, NODE_CLI } from "../../program.ts";
import { startServer, type TestServer } from "./server.ts";
import { compareRan, NO_PROGRAMS, type Ran, ran, repositoryIn, ROUNDING } from "./ways.ts";

const FIXTURES = fileURLToPath(new URL("../../../../../fixtures", import.meta.url));

/** The output of `program` with `args`. */
function outputOf(program: string, args: readonly string[]): string {
  const { status, stdout, stderr, error } = spawnSync(program, args, { encoding: "utf8", maxBuffer: 1 << 28 });
  if (status !== 0) throw new Error(`${program}: ${stderr}`, { cause: error });
  return stdout;
}

/** The text of a program named ffmpeg that is the ffmpeg of this machine, but it encodes with no loss: the
 * encoder can make a difference of 1 in a frame a difference of 40 in the video. */
const lossless = (): string => `#!/bin/sh
last=
for arg; do
  shift
  if [ "$last" = -crf ]; then set -- "$@" 0; else set -- "$@" "$arg"; fi
  last=$arg
done
exec '${outputOf("sh", ["-c", "command -v ffmpeg"]).trim()}' "$@"
`;

/** The text of a program named ffmpeg that has a version, reads no frame and fails. */
const FAILING = `#!/bin/sh
for arg; do [ "$arg" = -version ] && exit 0; done
echo "no codec" >&2
exit 3
`;

/** What is the same in two videos of one export: the streams with their lengths, the decoded sound and
 * the captions. */
function videoOf(file: string): unknown {
  const stream = "codec_type,codec_name,profile,width,height,r_frame_rate,pix_fmt,sample_rate,channels,duration_ts";
  const entries = `stream=${stream},nb_frames:stream_tags:stream_disposition=default:format=duration:format_tags`;
  const read = (...args: string[]): string => outputOf("ffmpeg", ["-v", "error", "-i", file, ...args]);
  const probed = outputOf("ffprobe", ["-v", "error", "-of", "json", "-show_entries", entries, file]);
  return {
    streams: JSON.parse(probed),
    sound: read("-map", "0:a", "-f", "md5", "-"),
    captions: probed.includes('"subtitle"') ? read("-map", "0:s", "-f", "srt", "-") : null,
  };
}

/** The largest difference of a value of the decoded frames (of 255) of two videos. */
function videoDifference(one: string, other: string): number {
  const filter = "[0:v][1:v]blend=all_mode=difference,signalstats,metadata=mode=print:file=-";
  const inputs = ["-v", "error", "-i", one, "-i", other];
  const lines = outputOf("ffmpeg", [...inputs, "-filter_complex", filter, "-f", "null", "-"]);
  const values = [...lines.matchAll(/signalstats\.[YUV]MAX=(\d+)/g)].map(([, value]) => Number(value));
  assert.ok(values.length > 0, "the frames are compared");
  return Math.max(...values);
}

/** `text` from its error when it has one, and each line one time: the Node CLI of a checkout names the
 * source line of an error, and each worker of the Node CLI says that it loads the model of Phonon. */
const linesOf = (text: string): string =>
  [...new Set(text.slice(Math.max(0, text.indexOf("error["))).split("\n"))].join("\n");

/** A host of `--host-url`: it gives the finished cues of a folder, and it keeps the chapter videos. */
interface VideoHost extends TestServer {
  /** The method and the kind of each request, sorted: the order of parallel requests is not fixed. The hash
   * of a chapter is not the same for two renderers. */
  taken(): string[];
  forget(): void;
}

async function startHost(cues: string): Promise<VideoHost> {
  const chapters = new Map<string, Buffer>();
  let requests: string[] = [];
  const server = await startServer(async (request, response) => {
    const [, kind = "", hash = ""] = (request.url ?? "").split("/");
    const body = await buffer(request);
    requests.push(`${request.method ?? ""} ${kind}`);
    if (request.method === "PUT") {
      chapters.set(hash, body);
      response.writeHead(204).end();
      return;
    }
    const found = kind === "aula-cue" ? await fs.readFile(path.join(cues, hash)) : chapters.get(hash);
    if (found == null) response.writeHead(404).end("not found");
    else response.end(found);
  });
  return {
    ...server,
    taken: () => {
      const taken = requests.toSorted();
      requests = [];
      return taken;
    },
    forget: () => chapters.clear(),
  };
}

/** Compares `aula export` on `host` with that of the Node CLI. It throws at the first difference. */
export async function compareExports(host: Command): Promise<void> {
  await using work = await fs.mkdtempDisposable(path.join(await fs.realpath(os.tmpdir()), "aula-bare-"));
  const at = (name: string): string => path.join(work.path, name);
  const out = at("out");
  const mp4 = path.join(out, "a.mp4");
  for (const [folder, text] of [
    ["lossless", lossless()],
    ["failing", FAILING],
  ] as const) {
    await fs.mkdir(at(folder));
    await fs.writeFile(path.join(at(folder), "ffmpeg"), text, { mode: 0o755 });
  }
  // The Node CLI starts Node for esbuild. The host gets no Node.
  await fs.mkdir(at("node"));
  await fs.symlink(process.execPath, path.join(at("node"), "node"));
  const LOSSLESS = { PATH: at("lossless") };

  const inNode = (cwd: string, args: readonly string[], env: { PATH: string }): Promise<Ran> =>
    ran(NODE_CLI, args, { cwd, out, input: "", env: { PATH: `${env.PATH}:${at("node")}` } });
  const onHost = (cwd: string, args: readonly string[], env: { PATH: string }): Promise<Ran> =>
    ran(host, args, { cwd, out, input: "", env });
  /** Compares the two results of `aula <args>`, with their videos. */
  const compare = async (args: readonly string[], actual: Ran, expected: Ran): Promise<void> => {
    const name = `aula ${args.join(" ")}`;
    const [own, wanted] = [actual, expected].map((one) => ({
      ...one,
      stderr: linesOf(one.stderr),
      files: new Map([...one.files].filter(([file]) => file !== "a.mp4")),
    }));
    assert.ok(own != null && wanted != null);
    compareRan(name, own, wanted);
    const [video, node] = [actual.files.get("a.mp4"), expected.files.get("a.mp4")];
    assert.equal(video == null, node == null, `the video of ${name}`);
    if (video == null || node == null) return;
    await fs.writeFile(at("own.mp4"), video);
    await fs.writeFile(at("node.mp4"), node);
    assert.deepEqual(videoOf(at("own.mp4")), videoOf(at("node.mp4")), `the video of ${name}`);
    const difference = videoDifference(at("own.mp4"), at("node.mp4"));
    assert.ok(difference <= ROUNDING, `the frames of ${name} differ by ${String(difference)}`);
  };
  const both = async (cwd: string, args: readonly string[], env: { PATH: string }): Promise<Ran> => {
    const expected = await inNode(cwd, args, env);
    await compare(args, await onHost(cwd, args, env), expected);
    return expected;
  };
  const exported = ["export", mp4, "--fps", "30"];

  // A voice of Phonon, and the captions in the picture with each kind of clip.
  const phonon = await both(FIXTURES, [...exported, "--video", "voice-phonon", "--captions", "srt"], LOSSLESS);
  assert.deepEqual([phonon.code, [...phonon.files.keys()].toSorted()], [0, ["a.mp4", "a.srt"]], phonon.stderr);
  const clips = await both(FIXTURES, [...exported, "--video", "embed-clip", "--captions", "picture"], LOSSLESS);
  assert.deepEqual([clips.code, [...clips.files.keys()]], [0, ["a.mp4"]], clips.stderr);

  const short = await repositoryIn(at("short"), "short");
  const missing = await both(short, exported, NO_PROGRAMS);
  assert.match(missing.stderr, /ffmpeg is not on the PATH/);
  const failed = await both(short, exported, { PATH: at("failing") });
  assert.match(failed.stderr, /ffmpeg failed: no codec/);

  // `--host-url`: the host has the finished cues, which `narrate` writes, and it keeps the chapters.
  const metadataFile = at("aula-build.json");
  const built = await inNode(short, ["build", at("site"), "--json-metadata", metadataFile], NO_PROGRAMS);
  assert.equal(built.code, 0, built.stderr);
  const { cues }: BuildBuilt = JSON.parse(await fs.readFile(metadataFile, "utf8"));
  const voice = "aula/george";
  const entries = await Promise.all(cues.map(async ({ key }) => ({ hash: await cueHash(voice, key), voice, key })));
  await fs.writeFile(at("missing.json"), JSON.stringify(entries));
  await using server = await startHost(at("aula-cue"));
  // A voice of aula asks nothing of the narrator.
  const narrate = ["narrate", at("missing.json"), at("aula-cue"), "--narrator-url", server.url];
  const narrated = await inNode(short, narrate, NO_PROGRAMS);
  assert.equal(narrated.code, 0, narrated.stderr);

  const hosted = [...exported, "--host-url", server.url];
  const expected = await inNode(short, hosted, LOSSLESS);
  assert.equal(expected.code, 0, expected.stderr);
  const requests = server.taken();
  assert.ok(requests.includes("GET aula-cue") && requests.includes("PUT chapter"), requests.join());
  server.forget();
  await compare(hosted, await onHost(short, hosted, LOSSLESS), expected);
  assert.deepEqual(server.taken(), requests, "the requests of the first export");
  // The host has the chapters now: none is drawn or sent again.
  await compare(hosted, await onHost(short, hosted, LOSSLESS), expected);
  assert.deepEqual(
    server.taken(),
    requests.filter((request) => request !== "PUT chapter"),
    "the requests of the second export",
  );
}

if (import.meta.main) {
  const [host] = process.argv.slice(2);
  if (host == null) throw new Error("usage: node export.ts <program>");
  await compareExports([host]);
  console.log("the exports are those of the Node CLI");
}
