// `aula export` of the aula program: the video, its sound, its captions, and the errors of ffmpeg.
import { spawnSync } from "node:child_process";
import * as fs from "node:fs/promises";
import path from "node:path";

import { expect, test } from "vitest";

import { AULA } from "../support/program.ts";
import { outputOf } from "./output-of.ts";
import { SHORT, aula, cachesWith, type Ran, projectIn, startAula, temporary } from "../support/run.ts";

const newCache = await cachesWith("en");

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

/** A test that starts the program some times. */
const LIMITS = { tags: ["program"], timeout: 30_000 };

/** The streams of the video in `file`, by their kinds. */
function streamsOf(file: string): Record<string, unknown> {
  const entries = "stream=codec_type,codec_name,width,height,r_frame_rate,pix_fmt,sample_rate,channels,nb_frames";
  const probed: { streams: { codec_type: string }[] } = JSON.parse(
    outputOf("ffprobe", ["-v", "error", "-of", "json", "-show_entries", entries, file]),
  );
  return Object.fromEntries(probed.streams.map((stream) => [stream.codec_type, stream]));
}

/** The texts of the caption track of `file`, as a player gets them: each one has its length in bytes before it, and the
 * time between two of them is a text with no bytes. */
function captionsOf(file: string): string[] {
  const { stdout } = spawnSync("ffmpeg", ["-v", "error", "-i", file, "-map", "0:s", "-c", "copy", "-f", "data", "-"]);
  const texts = [];
  for (let at = 0; at < stdout.length;) {
    const from = at + 2;
    at = from + stdout.readUInt16BE(at);
    if (at > from) texts.push(stdout.toString("utf8", from, at));
  }
  return texts;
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

/** The frames of an export at 30 frames each second. The voice gives the length of the video. */
const FRAMES = 278;
/** The streams of that export. */
const VIDEO = {
  video: {
    codec_name: "h264",
    width: 1920,
    height: 1080,
    r_frame_rate: "30/1",
    pix_fmt: "yuv420p",
    nb_frames: String(FRAMES),
  },
  audio: { codec_name: "aac", sample_rate: "48000", channels: 1 },
};

/** Exports the video of ten seconds of one project with an ffmpeg that encodes with no loss. */
async function exporting() {
  const temp = await temporary();
  const { at } = temp;
  const out = at("out");
  await fs.mkdir(at("lossless"));
  await fs.writeFile(at("lossless/ffmpeg"), LOSSLESS, { mode: 0o755 });
  const PATH = `${at("lossless")}:${process.env["PATH"] ?? ""}`;
  const cwd = await projectIn(at("project"), "short");
  const AULA_CACHE = await newCache(at("cache"));
  const run = (args: readonly string[], program?: string | null | undefined) =>
    aula(args, { cwd, out, input: "", env: { AULA_CACHE, PATH }, program });
  return {
    at,
    run,
    export: (...args: string[]) => run(["export", path.join(out, "a.mp4"), "--video", SHORT, "--fps", "30", ...args]),
    /** Exports the video on a terminal: `stdout` has all that the terminal gets. */
    onTerminal: () => {
      const command = `${AULA} export ${path.join(out, "a.mp4")} --video ${SHORT} --resolution 720 --fps 30`;
      const env = { AULA_CACHE, PATH };
      return aula(["-qec", command, "/dev/null"], { cwd, out, input: "", env, program: "script" });
    },
    /** Writes the video of `ran` in a file. */
    video: async (ran: Ran): Promise<string> => {
      await fs.writeFile(at("video.mp4"), ran.files.get("a.mp4") ?? "");
      return at("video.mp4");
    },
    /** The picture of the chapter that `aula preview` draws. */
    still: async (): Promise<string> => {
      const { files } = await run(["preview", out, "--video", SHORT, "--no-guides"]);
      await fs.writeFile(at("chapter.png"), files.get("a-cup-shrinks/stills/L0029.png") ?? "");
      return at("chapter.png");
    },
    [Symbol.asyncDispose]: temp[Symbol.asyncDispose],
  };
}

test(
  "export writes a video with the voice, the frames and the captions, and a second export speaks nothing",
  { tags: ["program"], timeout: 30_000 },
  async () => {
    await using made = await exporting();
    const done = await made.export();
    expect({ ...done, files: [...done.files.keys()] }).toEqual({
      code: 0,
      stdout: `project: 1 video, 0 errors, 0 warnings\n<out>/a.mp4: ${(FRAMES / 30).toFixed(1)} s, voice aula/george\n`,
      stderr: "",
      files: ["a.mp4"],
    });
    // `aula timeline` gives about the length of the file, with no audio: its predicted times are near those of the
    // audio. Each of the four sentences is at most about 0.17 s longer or shorter.
    const { length }: { length: { seconds: number } } = JSON.parse(
      (await made.run(["timeline", "--video", SHORT, "--json"])).stdout,
    );
    expect(Math.abs(length.seconds - FRAMES / 30)).toBeLessThan(0.5);
    const video = await made.video(done);
    expect(streamsOf(video)).toMatchObject({ ...VIDEO, subtitle: { codec_name: "mov_text" } });
    expect(loudest(video)).toBeGreaterThan(-12);
    expect(outputOf("ffmpeg", ["-v", "error", "-i", video, "-map", "0:s", "-f", "srt", "-"])).toMatchInlineSnapshot(`
      "1
      00:00:00,150 --> 00:00:01,420
      One Frame Streak.

      2
      00:00:02,383 --> 00:00:03,513
      A cup shrinks.

      3
      00:00:04,813 --> 00:00:07,363
      A cup appears and waits.

      4
      00:00:07,363 --> 00:00:09,253
      Then it shrinks to the upper right.

      "
    `);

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
  },
);

test("the caption track has each character that ffmpeg reads as a tag", LIMITS, async () => {
  await using made = await exporting();
  const chapter = made.at("project/a-cup-shrinks.ts");
  const text = await fs.readFile(chapter, "utf8");
  const said = [
    "42",
    "A Vec<T> holds it.",
    "So a < b and c > d.",
    "The set {1, 2} is R&D text.",
    String.raw`The mark {\1} is a number.`,
  ];
  // No rule of aula reads these words, so each one has its sounds.
  const sounds = new Map([
    ["Vec<T>", "ˈvɛk"],
    ["<", "ɪz ˈlɛs ðən"],
    [">", "ɪz ˈmɔː ðən"],
    ["{1,", "ˈwʌn"],
    ["2}", "ˈtu"],
    [String.raw`{\1}`, "ˈwʌn"],
  ]);
  const [number, ...sentences] = said;
  const spoken = (word: string): string => {
    const ipa = sounds.get(word);
    return ipa == null ? word : `\${pronounce(${JSON.stringify(word)}, { ipa: "${ipa}" })}`;
  };
  const says = sentences.map((sentence) => `say\`${sentence.split(" ").map(spoken).join(" ")}\`,`);
  const source = text
    .replace("say`A cup appears and waits.`,", () => `say\`${number}\`, paragraph(), ${says.join(" ")}`)
    .replace("say`Then it shrinks to the upper right.`,", "")
    .replace("say, show", "pronounce, say, show");
  await fs.writeFile(chapter, source);
  const args = ["--resolution", "720"];
  const done = await made.export(...args);
  expect(done).toMatchObject({ code: 0, stderr: "" });
  // The first one is the title, and the second one is the heading.
  const shown = captionsOf(await made.video(done)).slice(2);
  // An invisible character (U+2060) keeps `<` and `{\` from ffmpeg.
  expect(shown.map((one) => one.replaceAll("\u2060", ""))).toEqual(said);
  // Only the caption track of the MP4 file has it.
  const srt = (await made.export(...args, "--captions", "srt")).files.get("a.srt")?.toString("utf8") ?? "";
  expect(srt.split("\n").filter((line) => said.includes(line))).toEqual(said);
});

test("a new video has the rights of the umask of the person, and an old file keeps its own", LIMITS, async () => {
  await using made = await exporting();
  const file = made.at("a.mp4");
  const args = ["export", file, "--video", SHORT, "--resolution", "720", "--fps", "30"];
  /** The rights of the video that the person with this umask makes. */
  const rights = async (umask: string): Promise<string> => {
    const { code, stderr } = await made.run(["-c", `umask ${umask} && exec "$0" "$@"`, AULA, ...args], "sh");
    expect([code, stderr]).toEqual([0, ""]);
    return ((await fs.stat(file)).mode & 0o777).toString(8);
  };
  expect(await rights("077")).toBe("600");
  await fs.rm(file);
  expect(await rights("022")).toBe("644");
  await fs.chmod(file, 0o640);
  expect(await rights("022")).toBe("640");
});

// `script` gives the program a terminal. The one of macOS has other arguments.
test.runIf(process.platform === "linux")("on a terminal, export says how many frames it drew", LIMITS, async () => {
  await using made = await exporting();
  const { code, stdout } = await made.onTerminal();
  expect([code, stdout]).toEqual([0, expect.stringContaining(`drew ${FRAMES}/${FRAMES} frames`)]);
  expect(stdout).toContain("writing the MP4 file");
});

test(
  "a video with a voice of aula-cloud: export gives an error, and with --narrator it speaks the voice of aula",
  { tags: ["program"], timeout: 30_000 },
  async () => {
    await using made = await exporting();
    const theme = 'export default { narration: { narrator: "acme/hugh" } };\n';
    await fs.writeFile(made.at("project/theme.ts"), theme);
    const refused = await made.export();
    expect([refused.code, [...refused.files.keys()]]).toEqual([1, []]);
    expect(refused.stderr).toMatchInlineSnapshot(`
      "aula.json
        1:142 error[voice-not-live]: theme.narration.narrator: "acme/hugh" is not a voice of aula, and the command has no --speech-server
              fix: add --speech-server <url>, the URL of the speech server that has acme/hugh, or give --narrator aula/george
                   For a voice of aula-cloud, its MCP tool make_narration_url gives this URL
      "
    `);
    const errors = [];
    for (const voice of ["aula/jorge", "george"]) errors.push((await made.export("--narrator", voice)).stderr);
    expect(errors.join("")).toMatchInlineSnapshot(`
      "error[voice-language]: --narrator: "aula/jorge" speaks es-419, and the project is in en
      fix: give a voice that speaks en: aula/george, or a voice of a speech server
      error[voice-unknown]: --narrator: "george" is not the id of a voice: an id is <family>/<speaker>
      fix: give a voice that speaks en: aula/george, or a voice of a speech server
      "
    `);
    const done = await made.export("--narrator", "aula/george", "--resolution", "720");
    expect([done.code, done.stderr, [...done.files.keys()]]).toEqual([0, "", ["a.mp4"]]);
    expect(done.stdout).toContain(`<out>/a.mp4: ${(FRAMES / 30).toFixed(1)} s, voice aula/george\n`);
    expect(loudest(await made.video(done))).toBeGreaterThan(-12);
  },
);

test("export --captions picture draws the captions, also with the captions off in the theme", LIMITS, async () => {
  await using made = await exporting();
  await fs.writeFile(made.at("project/theme.ts"), "export default { captions: { on: false } };\n");
  const done = await made.export("--captions", "picture", "--resolution", "720");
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
  {
    name: "an ffmpeg that the system stops",
    script: '#!/bin/sh\nfor arg; do [ "$arg" = -version ] && exit 0; done\nkill -9 $$\n',
    error:
      /^error\[ffmpeg-stopped\]: the system stopped ffmpeg\. .* the memory was full\.\nfix: close other programs, use a lower --resolution, or give the container more memory$/m,
  },
])("$name is an error", { tags: ["program"], timeout: 10_000 }, async ({ script, error }) => {
  await using temp = await temporary();
  await fs.mkdir(temp.at("bin"));
  if (script != null) await fs.writeFile(temp.at("bin/ffmpeg"), script, { mode: 0o755 });
  const cwd = await projectIn(temp.at("project"), "short");
  const out = temp.at("out");
  const args = ["export", path.join(out, "a.mp4"), "--video", SHORT, "--fps", "30"];
  const done = await aula(args, { cwd, out, input: "", env: { PATH: temp.at("bin") } });
  expect([done.code, [...done.files.keys()]]).toEqual([1, []]);
  expect(done.stderr).toMatch(error);
});

/** An ffmpeg that writes its process id in the folder `$IDS`, and does not end. */
const ENDLESS = `#!/bin/sh
for arg; do [ "$arg" = -version ] && exit 0; done
echo > "$IDS/$$"
exec sleep 600
`;

/** A folder with an ffmpeg that does not end, and a background process of its own: such an ffmpeg keeps its core, and the
 * commands of the other tests use the cores of their shared process. */
async function endless() {
  const temp = await temporary();
  const { at } = temp;
  for (const folder of ["bin", "ids", "run"]) await fs.mkdir(at(folder), { mode: 0o700 });
  await fs.writeFile(at("bin/ffmpeg"), ENDLESS, { mode: 0o755 });
  const env = {
    AULA_CACHE: await newCache(at("cache")),
    IDS: at("ids"),
    PATH: `${at("bin")}:${process.env["PATH"] ?? ""}`,
    XDG_CONFIG_HOME: at("config"),
    XDG_RUNTIME_DIR: at("run"),
  };
  /** Runs `aula <args>` in the folder `cwd`. */
  const run = async (cwd: string, ...args: string[]) => aula(args, { cwd, out: at("out"), input: "", env });
  return {
    at,
    env,
    run,
    /** The process ids of the ffmpegs that started. */
    started: () => fs.readdir(at("ids")),
    [Symbol.asyncDispose]: async () => {
      await run(at(), "daemon", "stop");
      await temp[Symbol.asyncDispose]();
    },
  };
}

/** Whether the process `id` runs. */
const runs = (id: string): boolean => spawnSync("kill", ["-0", id]).status === 0;

test("each ffmpeg ends with the export", { tags: ["program"], timeout: 30_000 }, async () => {
  await using made = await endless();
  const { at, env, started } = made;
  const cwd = await projectIn(at("project"), "short");
  const { child, ended } = await startAula(["export", at("a.mp4"), "--video", SHORT], { cwd, env, text: "0 warnings" });
  // Two encode at the same time on a computer with two cores. With more cores, a third one can come.
  await expect.poll(async () => (await started()).length, { timeout: 10_000 }).toBeGreaterThanOrEqual(2);
  child.kill("SIGINT");
  await ended();
  const ids = await started();
  await expect.poll(() => ids.filter(runs), { timeout: 5000 }).toEqual([]);
});

test("an export with no end stops no other command, also when the process uses all its memory", LIMITS, async () => {
  await using made = await endless();
  const { at, env, run, started } = made;
  await fs.mkdir(at("config/aula"), { recursive: true });
  await fs.writeFile(at("config/aula/config.jsonc"), JSON.stringify({ limits: { maxMemoryGigabytes: 1.1 } }));
  const other = await projectIn(at("other"), "good");
  const large = await projectIn(at("large"), "short");
  // The first isolate of the export has the memory until the end.
  await fs.appendFile(
    path.join(large, "theme.ts"),
    "\nReflect.set(globalThis, 'held', new Uint8Array(1e9).fill(1));\n",
  );
  const args = ["export", at("a.mp4"), "--video", SHORT, "--resolution", "720"];
  await startAula(args, { cwd: large, env, text: "0 warnings" });
  await expect.poll(started, { timeout: 5000 }).not.toEqual([]);
  expect((await run(other, "check")).code).toBe(0);
});
