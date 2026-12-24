// `aula export` of the aula program: the video, its sound, its captions, and the errors of ffmpeg.
import { spawnSync } from "node:child_process";
import * as fs from "node:fs/promises";
import path from "node:path";
import { buffer } from "node:stream/consumers";

import type { BuildBuilt } from "aula-engine/contract";
import { siteSpeech } from "aula-engine/test";
import { expect, test } from "vitest";

import { aula, newCache, type Ran, repositoryIn, temporary } from "./run.ts";
import { startServer } from "./server.ts";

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

/** The streams of the video in `file`, by their kinds. */
function streamsOf(file: string): Record<string, unknown> {
  const entries = "stream=codec_type,codec_name,width,height,r_frame_rate,pix_fmt,sample_rate,channels,nb_frames";
  const probed: { streams: { codec_type: string }[] } = JSON.parse(
    outputOf("ffprobe", ["-v", "error", "-of", "json", "-show_entries", entries, file]),
  );
  return Object.fromEntries(probed.streams.map((stream) => [stream.codec_type, stream]));
}

/** The largest loudness of the sound of `file`, in dB. */
function loudest(file: string): number {
  const { stderr } = spawnSync("ffmpeg", ["-i", file, "-map", "0:a", "-af", "volumedetect", "-f", "null", "-"], {
    encoding: "utf8",
  });
  return Number(/max_volume: (\S+) dB/.exec(stderr)?.[1]);
}

/** How much the frame of `video` at `second` is as the picture `still` in the part `crop` of the frame: 1 for
 * the same pixels. */
function likeness(video: string, second: number, still: string, crop: string): number {
  const filter = `[0:v]scale=854:480,crop=${crop}[v];[1:v]format=yuv420p,crop=${crop}[s];[v][s]ssim=stats_file=-`;
  const given = ["-v", "error", "-ss", String(second), "-i", video, "-i", still, "-filter_complex", filter];
  return Number(/All:(\S+)/.exec(outputOf("ffmpeg", [...given, "-frames:v", "1", "-f", "null", "-"]))?.[1]);
}

/** The streams of an export at 30 frames each second. */
const VIDEO = {
  video: { codec_name: "h264", width: 1280, height: 720, r_frame_rate: "30/1", pix_fmt: "yuv420p", nb_frames: "303" },
  audio: { codec_name: "aac", sample_rate: "48000", channels: 1 },
};

/** Exports the video of ten seconds of one repository with an ffmpeg that encodes with no loss. */
async function exporting() {
  const temp = await temporary();
  const { at } = temp;
  const out = at("out");
  await fs.mkdir(at("lossless"));
  await fs.writeFile(at("lossless/ffmpeg"), LOSSLESS, { mode: 0o755 });
  const PATH = `${at("lossless")}:${process.env["PATH"] ?? ""}`;
  const cwd = await repositoryIn(at("repository"), "short");
  const AULA_CACHE = await newCache(at("cache"));
  const run = (args: readonly string[]) => aula(args, { cwd, out, input: "", env: { AULA_CACHE, PATH } });
  return {
    at,
    run,
    export: (...args: string[]) => run(["export", path.join(out, "a.mp4"), "--fps", "30", ...args]),
    /** Writes the video of `ran` in a file. */
    video: async (ran: Ran): Promise<string> => {
      await fs.writeFile(at("video.mp4"), ran.files.get("a.mp4") ?? "");
      return at("video.mp4");
    },
    /** The picture of the chapter that `aula preview` draws. */
    still: async (): Promise<string> => {
      const { files } = await run(["preview", out, "--no-guides"]);
      await fs.writeFile(at("chapter.png"), files.get("a-cup-shrinks/stills/L0029.png") ?? "");
      return at("chapter.png");
    },
    [Symbol.asyncDispose]: temp[Symbol.asyncDispose],
  };
}

test(
  "export writes a video with the voice, the frames and the captions",
  { tags: ["program"], timeout: 120_000 },
  async () => {
    await using made = await exporting();
    const done = await made.export();
    expect({ ...done, files: [...done.files.keys()] }).toEqual({
      code: 0,
      stdout: "one-frame-streak: 0 errors, 0 warnings, 0 open moves, 0 notes\n<out>/a.mp4: 10.1 s\n",
      stderr: "",
      files: ["a.mp4"],
    });
    // `aula timeline` gives the length of the file. It times the cues on the predicted clock, and the
    // voice can differ from it by a few frames: the title card and each pause are longer than that.
    const { length }: { length: { seconds: number } } = JSON.parse((await made.run(["timeline", "--json"])).stdout);
    expect(Math.abs(length.seconds - Number(VIDEO.video.nb_frames) / 30)).toBeLessThan(0.2);
    const video = await made.video(done);
    expect(streamsOf(video)).toMatchObject({ ...VIDEO, subtitle: { codec_name: "mov_text" } });
    expect(loudest(video)).toBeGreaterThan(-12);
    expect(outputOf("ffmpeg", ["-v", "error", "-i", video, "-map", "0:s", "-f", "srt", "-"])).toMatchInlineSnapshot(`
      "1
      00:00:00,150 --> 00:00:01,420
      One Frame Streak.

      2
      00:00:03,250 --> 00:00:04,350
      A cup shrinks.

      3
      00:00:05,650 --> 00:00:08,220
      A cup appears and waits.

      4
      00:00:08,220 --> 00:00:10,080
      Then it shrinks to the upper right.

      "
    `);
  },
);

test("a second export speaks nothing", { tags: ["program"], timeout: 120_000 }, async () => {
  await using made = await exporting();
  expect(loudest(await made.video(await made.export()))).toBeGreaterThan(-12);
  // The samples of each kept sentence become silence: the next video has the kept speech.
  const folder = made.at("cache/aula-speech");
  const kept = await fs.readdir(folder);
  expect(kept).toHaveLength(4);
  for (const name of kept) {
    const speech = await fs.readFile(path.join(folder, name));
    await fs.writeFile(path.join(folder, name), speech.fill(0, 12 + speech.readUInt32LE(8)));
  }
  expect(loudest(await made.video(await made.export()))).toBeLessThan(-80);
  expect(await fs.readdir(folder)).toEqual(kept);
});

test("export --captions picture draws the captions", { tags: ["program"], timeout: 120_000 }, async () => {
  await using made = await exporting();
  const done = await made.export("--captions", "picture");
  expect([done.code, [...done.files.keys()]]).toEqual([0, ["a.mp4"]]);
  const video = await made.video(done);
  expect(Object.keys(streamsOf(video)).toSorted()).toEqual(["audio", "video"]);
  // The end of the video has the picture of the last move, as `aula preview` draws it. The still has no
  // caption: the frame differs only at the bottom.
  const chapter = await made.still();
  expect(likeness(video, 9, chapter, "iw:ih*0.7:0:0")).toBeGreaterThan(0.998);
  expect(likeness(video, 9, chapter, "iw:ih*0.3:0:ih*0.7")).toBeLessThan(0.99);
});

test.each([
  { name: "no ffmpeg", script: null, error: /ffmpeg is not on the PATH/ },
  {
    name: "an ffmpeg that reads no frame and fails",
    script: '#!/bin/sh\nfor arg; do [ "$arg" = -version ] && exit 0; done\necho "no codec" >&2\nexit 3\n',
    error: /ffmpeg failed: no codec/,
  },
])("$name is an error", { tags: ["program"], timeout: 120_000 }, async ({ script, error }) => {
  await using temp = await temporary();
  await fs.mkdir(temp.at("bin"));
  if (script != null) await fs.writeFile(temp.at("bin/ffmpeg"), script, { mode: 0o755 });
  const cwd = await repositoryIn(temp.at("repository"), "short");
  const out = temp.at("out");
  const args = ["export", path.join(out, "a.mp4"), "--fps", "30"];
  const done = await aula(args, { cwd, out, input: "", env: { PATH: temp.at("bin") } });
  expect([done.code, [...done.files.keys()]]).toEqual([1, []]);
  expect(done.stderr).toMatch(error);
});

// The host of `--host-url` has the prepared speech, which `aula narrate` writes, and it keeps the chapter videos.
test("--host-url reads the speech and keeps the chapters", { tags: ["program"], timeout: 120_000 }, async () => {
  await using made = await exporting();
  const { at } = made;
  const chapters = new Map<string, Buffer>();
  let requests: string[] = [];
  await using server = await startServer(async (request, response) => {
    const [, kind = "", hash = ""] = (request.url ?? "").split("/");
    const body = await buffer(request);
    requests.push(`${request.method ?? ""} ${kind}`);
    if (request.method === "PUT") {
      chapters.set(hash, body);
      response.writeHead(204).end();
      return;
    }
    const found = kind === "aula-speech" ? await fs.readFile(at(`aula-speech/${hash}`)) : chapters.get(hash);
    if (found == null) response.writeHead(404).end("not found");
    else response.end(found);
  });
  /** The requests since the last call, sorted: the order of parallel requests is not fixed. */
  const taken = (): string[] => {
    const sorted = requests.toSorted();
    requests = [];
    return sorted;
  };

  expect((await made.run(["build", at("site"), "--json-metadata", at("aula-build.json")])).code).toBe(0);
  const built: BuildBuilt = JSON.parse(await fs.readFile(at("aula-build.json"), "utf8"));
  await fs.writeFile(at("missing.json"), JSON.stringify(await siteSpeech("aula/george", built)));
  const narrated = await made.run(["narrate", at("missing.json"), at("aula-speech"), "--narrator-url", server.url]);
  expect(narrated.code).toBe(0);
  // A voice of aula asks nothing of the narrator.
  expect(taken()).toEqual([]);

  const first = await made.export("--host-url", server.url);
  expect(first.code).toBe(0);
  expect(streamsOf(await made.video(first))).toMatchObject(VIDEO);
  const asked = taken();
  expect(asked).toMatchInlineSnapshot(`
    [
      "GET aula-speech",
      "GET aula-speech",
      "GET aula-speech",
      "GET aula-speech",
      "GET chapter",
      "GET chapter",
      "PUT chapter",
      "PUT chapter",
    ]
  `);
  // The host has the chapters now: none is drawn or sent again, and the video is the same.
  const second = await made.export("--host-url", server.url);
  expect(taken()).toEqual(asked.filter((request) => request !== "PUT chapter"));
  expect(second).toEqual(first);
});
