// `aula export-cloud` of the aula program: the MP4 file of a video from the saved files of a build, with no project.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import path from "node:path";

import type { PlayerVideo, VideoTimes } from "aula-engine/contract";
import type { PageData } from "aula-engine/site";
import { expect, test } from "vitest";

import { outputOf } from "./output-of.ts";
import { aula, cachesWith, FIRST_FRAMES, NO_PROGRAMS, projectIn, ROOT, SHORT, temporary } from "./run.ts";

const newCache = await cachesWith("en");

/** A chapter that plays a video, and a sound with a picture, below a red logo. */
const CLIPS = `import { AulaChapter, embed, m, paragraph, say, show } from "@beff/aula";
import demo from "./clips/clips/demo.mp4";
import tonePng from "./clips/samples/tone.png";
import tone from "./clips/samples/tone.wav";

export default AulaChapter({
  id: "clips",
  heading: say\`Clips\`,
  metaphor: "a square",
  ambientMotion: "off",
  timeline: () => [
    paragraph(),
    say\`Look.\`,
    show\`a square\`\`25%\`((s) => {
      s.addFixedInFrameMobjects(m.Rectangle({ width: 2, height: 1 }).setFill(m.PURE_RED, { opacity: 1 }).shift([-5, 2]));
      s.play(m.FadeIn(m.Square({ sideLength: 1.5 })));
    }),
    embed\`a test pattern with a tone\`(demo),
    say\`Go.\`,
    embed\`a green picture while a tone plays\`(tone, { image: tonePng }),
  ],
});
`;

/** A frame of `CLIPS` (`layersOf`) with the green picture. */
const GREEN = "200 010 000";

/** A short chapter that plays a video: an export draws and encodes each of its frames. */
const SHORT_CLIP = `import { AulaChapter, embed, m, paragraph, say, show } from "@beff/aula";
import demo from "./clips/clips/demo.mp4";

export default AulaChapter({
  id: "clip",
  heading: say\`Clip\`,
  metaphor: "a square",
  ambientMotion: "off",
  timeline: () => [
    paragraph(),
    say\`Go.\`,
    show\`a square\`\`25%\`((s) => s.play(m.FadeIn(m.Square()))),
    embed\`a test pattern with a tone\`(demo),
  ],
});
`;

/** Writes the clips of the fixture in `folder`, each with only its first 0.4 s: the videos of the tests are short. */
async function shortClips(folder: string): Promise<void> {
  const fixture = path.join(ROOT, "fixtures/embed-clip");
  await fs.cp(fixture, folder, { recursive: true });
  for (const clip of ["clips/demo.mp4", "samples/tone.wav"])
    outputOf("ffmpeg", ["-v", "error", "-y", "-i", path.join(fixture, clip), "-t", "0.4", path.join(folder, clip)]);
}

/** The samples of the sound of `file`, from -1 to 1. */
function soundOf(file: string): Float32Array {
  const args = ["-v", "error", "-i", file, "-map", "0:a", "-f", "f32le", "-"];
  const { stdout } = spawnSync("ffmpeg", args, { maxBuffer: 1 << 28 });
  return new Float32Array(new Uint8Array(stdout).buffer);
}

const power = (samples: Float32Array): number =>
  samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length;

/** How much weaker the difference of `one` and `other` is than `one`, in dB. */
const distance = (one: Float32Array, other: Float32Array): number =>
  10 * Math.log10(power(one) / power(one.map((sample, at) => sample - (other[at] ?? 0))));

/** The SHA-256 of the frames of `file`, with the time of each one. */
const framesOf = (file: string): string =>
  outputOf("ffmpeg", ["-v", "error", "-i", file, "-map", "0:v", "-f", "framehash", "-"]);

/** The colours of the logo of `CLIPS`, of the middle of the picture and of the notice band in each frame of `file`: each
 * channel is 0 (dark), 1 or 2 (bright). */
function layersOf(file: string): string[] {
  const args = ["-v", "error", "-i", file, "-vf", "scale=128:72:flags=neighbor,format=rgb24", "-f", "rawvideo", "-"];
  const { stdout } = spawnSync("ffmpeg", args, { maxBuffer: 1 << 28 });
  const size = 128 * 72 * 3;
  const places = [
    [19, 18],
    [64, 36],
    [64, 71],
  ] as const;
  return Array.from({ length: stdout.length / size }, (_, k) =>
    places
      .map(([x, y]) => {
        const at = k * size + (y * 128 + x) * 3;
        return [...stdout.subarray(at, at + 3)].map((channel) => Math.min(2, Math.floor(channel / 85))).join("");
      })
      .join(" "),
  );
}

/** The captions of the subtitle track of `file`, with their times: none with no track. */
const captionsOf = (file: string): string =>
  outputOf("ffprobe", [
    "-v",
    "error",
    "-select_streams",
    "s",
    "-show_entries",
    "packet=pts_time,data",
    "-show_data",
    file,
  ]);

/** A project, a cache, and the folder of the saved files of its video. */
async function building() {
  const temp = await temporary();
  const { at } = temp;
  const out = at("out");
  const env = { AULA_CACHE: await newCache(at("cache")) };
  const cwd = await projectIn(at("project"), "short");
  // A title of one word: an export draws and encodes each frame of the title card.
  const json = path.join(cwd, "aula.json");
  await fs.writeFile(json, (await fs.readFile(json, "utf8")).replace("One Frame Streak", "Clip"));
  const exportWith = (variables: Readonly<Record<string, string>>, ...options: string[]) =>
    aula(["export", at("exported/a.mp4"), "--video", SHORT, ...options], {
      cwd,
      out: at("exported"),
      input: "",
      env: { ...env, ...variables },
    });
  return {
    at,
    export: (...options: string[]) => exportWith({}, ...options),
    exportWith,
    /** Builds the site of the project, and writes what its page plays in the folder `video`. */
    save: async (...options: string[]): Promise<PlayerVideo> => {
      const done = await aula(["build", path.join(out, "site"), ...options], {
        cwd,
        out,
        input: "",
        env: { ...env, ...NO_PROGRAMS },
      });
      expect([done.code, done.stderr]).toEqual([0, ""]);
      const page = String(done.files.get(`site/${SHORT}/index.html`));
      const data: PageData = JSON.parse(
        /<script id="aula-page" type="application\/json">(.*?)<\/script>/s.exec(page)?.[1] ?? "",
      );
      const [video] = Object.values(data.videos);
      if (video == null) throw new Error("the page names no saved video");
      await fs.mkdir(at("video"));
      await fs.writeFile(at("video/video.json"), JSON.stringify(video));
      const mix = "site/aula-mix/";
      for (const [file, bytes] of done.files)
        if (file.startsWith(mix)) await fs.writeFile(at("video", file.slice(mix.length)), bytes);
      return video;
    },
    /** Runs `aula export-cloud` in a folder that has no project, with an asset cache of its own. */
    exportCloud: (options: readonly string[], variables: Readonly<Record<string, string>>) =>
      aula(["export-cloud", at("video"), path.join(out, "a.mp4"), ...options], {
        cwd: at(),
        out,
        input: "",
        env: { AULA_CACHE: at("cloud-cache"), ...variables },
      }),
    [Symbol.asyncDispose]: temp[Symbol.asyncDispose],
  };
}

test.each(["track", "picture"])(
  "with the captions %s, the file from the saved files is that of aula export",
  { tags: ["program"], timeout: 30_000 },
  async (captions) => {
    await using made = await building();
    await shortClips(made.at("project/clips"));
    await fs.writeFile(made.at("project/a-cup-shrinks.ts"), CLIPS);
    await made.save("--prebuilt");
    const options = ["--resolution", "720", "--fps", "30", "--captions", captions];
    const [exported, done] = await Promise.all([made.export(...options), made.exportCloud(options, {})]);
    expect([exported.code, exported.stderr]).toEqual([0, ""]);
    expect([done.code, done.stderr, [...done.files.keys()]]).toEqual([0, "", ["a.mp4"]]);
    await fs.writeFile(made.at("exported.mp4"), exported.files.get("a.mp4") ?? "");
    await fs.writeFile(made.at("saved.mp4"), done.files.get("a.mp4") ?? "");
    const [one, other] = [made.at("exported.mp4"), made.at("saved.mp4")];
    expect(framesOf(other)).toBe(framesOf(one));
    // The green picture of the sound takes the place of the square, below the logo and above the notice band.
    const layers = layersOf(one);
    expect(layers).toContain(GREEN);
    // From its first frame, the logo is in each one.
    const first = layers.findIndex((colors) => colors.startsWith("200"));
    expect(layers.slice(first).filter((colors) => !/^200 \d+ 000$/.test(colors))).toEqual([]);
    // The saved sound is Opus, which is not lossless.
    const [sound, saved] = [soundOf(one), soundOf(other)];
    expect(saved.length).toBe(sound.length);
    expect(distance(sound, saved)).toBeGreaterThan(20);
    expect(captionsOf(other)).toBe(captionsOf(one));
    expect(captionsOf(other) === "").toBe(captions === "picture");
    const frames = outputOf("ffprobe", [
      "-v",
      "error",
      "-select_streams",
      "v",
      "-show_entries",
      "stream=nb_frames",
      "-of",
      "csv=p=0",
      other,
    ]).trim();
    expect(done.stdout).toMatch(
      new RegExp(
        String.raw`^reading the saved files\n(drew \d+/${frames} frames\n)*drew ${frames}/${frames} frames\nwriting the MP4 file\n<out>/a.mp4: [\d.]+ s, voice aula/george\n$`,
      ),
    );
    // A clip whose content is not of the format of its name.
    const [clip] = (await fs.readdir(made.at("video"))).filter((name) => name.endsWith(".mp4"));
    const list = `#EXTM3U\n#EXT-X-TARGETDURATION:1\n#EXTINF:1,\n${other}\n#EXT-X-ENDLIST\n`;
    await fs.writeFile(made.at("video", clip ?? ""), list);
    // The name of a clip has the hash of its content, so aula does not look at a clip whose video it has.
    await fs.rm(made.at("cloud-cache"), { recursive: true });
    const refused = await made.exportCloud(options, {});
    expect([refused.code, [...refused.files.keys()]]).toEqual([1, []]);
    expect(refused.stderr).toBe(
      `error[api-error]: ffmpeg cannot read the clip ${made.at("video", clip ?? "")} as an MP4, WebM, WAV or MP3 file\nfix: save the clip again as MP4\n`,
    );
  },
);

test(
  "export-cloud encodes 1080p at 60 frames each second by default, and a wrong voice, file or sound is an error",
  { tags: ["program"], timeout: 30_000 },
  async () => {
    await using made = await building();
    const video = await made.save("--prebuilt");
    const refused = async (options: readonly string[], variables: Readonly<Record<string, string>>) => {
      const { code, stderr, files } = await made.exportCloud(options, variables);
      expect([code, [...files.keys()]]).toEqual([1, []]);
      return stderr.replaceAll(made.at(), "<temp>");
    };
    expect(await refused(["--narrator", "aula/nobody"], {})).toMatchInlineSnapshot(`
      "error[wrong-argument]: the video has no prebuilt voice aula/nobody
      fix: give one of its voices: aula/george
      "
    `);
    // An ffmpeg that writes the arguments of a video as its error, and encodes nothing.
    const script =
      '#!/bin/sh\nfor out; do [ "$out" = -version ] && exit 0; done\ncase "$*" in *rawvideo*) echo "$@" >&2; exit 3;; esac\n: > "$out"\n';
    await fs.mkdir(made.at("bin"));
    await fs.writeFile(made.at("bin/ffmpeg"), script, { mode: 0o755 });
    expect(await refused([], { PATH: made.at("bin") })).toMatch(
      /ffmpeg failed: .* -pix_fmt rgba -s 1920x1080 -r 60 -i - -c:v libx264 /,
    );
    const name = Object.values(video.times)[0] ?? "";
    const times: VideoTimes = JSON.parse(await fs.readFile(made.at("video", name), "utf8"));
    await fs.rm(made.at("video", times.chapters[0]?.scene.scene.name ?? ""));
    expect(await refused([], {})).toMatch(/cannot read <temp>\/video\/[0-9a-f]{64}: No such file or directory/);
    await fs.rm(made.at("video"), { recursive: true });
    await made.save();
    expect(await refused([], {})).toMatchInlineSnapshot(`
      "error[api-error]: the video has no final sound: the browser speaks it
      fix: build it with prebuilt sound
      "
    `);
  },
);

test(
  "an export makes only the parts of the file that changed, with their clips, and the last ffmpeg copies",
  { tags: ["program"], timeout: 30_000 },
  async () => {
    await using made = await building();
    await shortClips(made.at("project/clips"));
    await fs.writeFile(made.at("project/a-cup-shrinks.ts"), SHORT_CLIP);
    const clip = made.at("project/clips/clips/demo.mp4");
    outputOf("ffmpeg", ["-v", "error", "-i", clip, "-vf", "negate", "-c:a", "copy", made.at("other.mp4")]);
    // An ffmpeg that writes down its arguments, with the next one on the PATH.
    const script = `#!/bin/sh\necho "$*" >> "${made.at("calls")}"\nPATH="\${PATH#*:}" exec ffmpeg "$@"\n`;
    await fs.mkdir(made.at("bin"));
    await fs.writeFile(made.at("bin/ffmpeg"), script, { mode: 0o755 });
    await fs.mkdir(made.at("first-frames"));
    await fs.writeFile(made.at("first-frames/ffmpeg"), FIRST_FRAMES, { mode: 0o755 });
    /** Exports the video, with the ffmpeg of `before` in front of the one of this machine: how many videos of a chapter and sounds
     * ffmpeg encoded, and the SHA-256 of the file. */
    const runWith = async (before: readonly string[], fps: string, ...options: string[]) => {
      const PATH = [made.at("bin"), ...before, process.env["PATH"] ?? ""].join(":");
      await fs.writeFile(made.at("calls"), "");
      const done = await made.exportWith({ PATH }, "--resolution", "720", "--fps", fps, ...options);
      expect([done.code, done.stderr]).toEqual([0, ""]);
      const calls = (await fs.readFile(made.at("calls"), "utf8")).split("\n");
      const callsWith = (text: string) => calls.filter((call) => call.includes(text)).length;
      expect(callsWith("-c:v copy -c:a copy")).toBe(1);
      const file = createHash("sha256")
        .update(done.files.get("a.mp4") ?? "")
        .digest("hex");
      return { videos: callsWith("-c:v libx264"), sounds: callsWith("-c:a aac"), file };
    };
    const run = (fps: string) => runWith([], fps);
    /** For an export whose file the test does not compare. */
    const count = (fps: string, ...options: string[]) => runWith([made.at("first-frames")], fps, ...options);
    const first = await run("30");
    // The title card and the chapter.
    expect(first).toMatchObject({ videos: 2, sounds: 1 });
    expect(await count("30", "--captions", "picture")).toMatchObject({ videos: 2, sounds: 0 });
    expect(await count("60")).toMatchObject({ videos: 2, sounds: 0 });
    expect(await run("30")).toEqual({ ...first, videos: 0, sounds: 0 });
    // Another picture in the clip, with the same sound.
    await fs.copyFile(made.at("other.mp4"), clip);
    const edited = await run("30");
    expect(edited).toMatchObject({ videos: 1, sounds: 1 });
    expect(edited.file).not.toBe(first.file);
  },
);
