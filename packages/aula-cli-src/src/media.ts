// ffmpeg, and the assembly of the video of `aula export` from its chapter videos and the
// narration audio, with the sync check. The ffmpeg binary is `ffmpeg` on the PATH.

import path from "node:path";
import type { Writable } from "node:stream";

import type { Capabilities } from "@beff/diy";

import type { FsCapability, LogCapability, SpawnCapability } from "./capabilities.ts";
import { run } from "./process.ts";

/** The one format of `aula export`: H.264 at 1280×720 and 60 fps, with AAC-LC audio at 48 kHz,
 * 256 kb/s, mono. */
export const VIDEO = { width: 1280, height: 720, fps: 60 } as const;

/** The one resample of the audio to 48 kHz, with a long filter (swresample, in every ffmpeg). A
 * filter of 64 taps with the cutoff at 0.97 makes a tone at 11 kHz 0.12 dB weaker; 256 taps with
 * the cutoff at 0.99 keep it. */
const RESAMPLE = "aresample=48000:filter_size=256:phase_shift=10:cutoff=0.99";

/** The audio codec of `aula export`: AAC-LC at 48 kHz, 256 kb/s, one channel. */
const AUDIO = ["-c:a", "aac", "-b:a", "256k", "-ar", "48000", "-ac", "1"];

/** Runs ffmpeg quietly with `args`; the error has ffmpeg's message. A missing ffmpeg is the
 * error `ffmpeg is not on the PATH`. */
export async function ffmpeg(capabilities: Capabilities<SpawnCapability>, args: readonly string[]): Promise<void> {
  const ran = await run(capabilities, "ffmpeg", ["-hide_banner", "-loglevel", "error", "-nostdin", "-y", ...args]);
  if (ran.code !== 0) throw new Error(`ffmpeg failed: ${ran.stderr.trim()}`);
}

/** Runs ffmpeg quietly with `args`, writing `input` to its stdin; the error has ffmpeg's message.
 * When `input` throws, ffmpeg stops and the error of `input` comes out. */
export async function ffmpegFed(
  capabilities: Capabilities<SpawnCapability>,
  args: readonly string[],
  input: (stdin: Writable) => Promise<void>,
): Promise<void> {
  const child = capabilities.spawn("ffmpeg", ["-hide_banner", "-loglevel", "error", "-nostdin", "-y", ...args], {
    stdio: ["pipe", "ignore", "pipe"],
  });
  // When `input` throws, ffmpeg stops. ffmpeg that waits on a read of its stdin does not stop on a
  // SIGTERM alone: the end of its stdin wakes the read. The SIGTERM comes first, so ffmpeg takes
  // that end as a stop and does not finish the output file. After a normal exit, both do nothing.
  using stop = {
    [Symbol.dispose]: () => {
      child.kill();
      child.stdin.destroy();
    },
  };
  let stderr = "";
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (d: string) => (stderr += d));
  // The exit gives its error, not a rejection: when `input` throws, nothing awaits the exit after
  // the SIGTERM.
  const exited = new Promise<Error | undefined>((resolve) => {
    child.on("error", (e) => {
      const missing = "code" in e && e.code === "ENOENT";
      resolve(new Error(missing ? "ffmpeg is not on the PATH: install ffmpeg" : `cannot run ffmpeg: ${e.message}`));
    });
    child.on("close", (code, signal) => {
      if (code === 0) resolve(undefined);
      else resolve(new Error(`ffmpeg failed: ${stderr.trim() || (signal ?? `exit status: ${String(code)}`)}`));
    });
  });
  // A write after ffmpeg stopped fails; the exit then has the reason.
  child.stdin.on("error", () => undefined);
  // ffmpeg can stop while the frames are still being drawn: the writes stop, and its exit has the
  // reason.
  await input(child.stdin);
  child.stdin.end();
  const failed = await exited;
  if (failed !== undefined) throw failed;
}

/** The length of a media file in seconds, as ffmpeg reports it. */
async function duration(capabilities: Capabilities<SpawnCapability>, file: string): Promise<number> {
  const { stderr } = await run(capabilities, "ffmpeg", ["-i", file]);
  const stamp = stderr.split("Duration: ")[1]?.split(",")[0];
  if (stamp === undefined) throw new Error(`${file}: ffmpeg reports no duration`);
  const [h, m, s, ...rest] = stamp.split(":").map((p) => Number(p.trim()));
  if (h === undefined || m === undefined || s === undefined || rest.length || [h, m, s].some(Number.isNaN)) {
    throw new Error(`${file}: unreadable duration ${stamp}`);
  }
  return h * 3600 + m * 60 + s;
}

/** True when ffmpeg finds an audio stream in `file`. */
export async function hasAudio(capabilities: Capabilities<SpawnCapability>, file: string): Promise<boolean> {
  const { stderr } = await run(capabilities, "ffmpeg", ["-i", file]);
  return /Stream #\S+: Audio:/.test(stderr);
}

/** A clip that plays in the video: its files (absolute paths), where it starts and how long it
 * covers. */
export interface Placed {
  /** The video or the sound. */
  file: string;
  /** The picture of a sound, when it has its own. */
  picture: string | undefined;
  /** True when the clip has a picture: a video, or a sound with its own picture. */
  seen: boolean;
  /** True when the clip has sound to mix in. */
  heard: boolean;
  at: number;
  seconds: number;
}

/** A colour for ffmpeg: `#RRGGBB` as it is; any other (a name or a short form) is black. */
const ffmpegColor = (color: string): string => (/^#[0-9a-fA-F]{6}$/.test(color) ? color : "black");

/** The ffmpeg arguments that lay `placed` over the joined chapter videos (input 0) and mix their
 * sound into the narration audio (input 1). The captions are input 2, so the clips are inputs 3
 * and up. Each picture fits 1280x720 on `background`. The narration and the sound of each clip
 * are resampled to 48 kHz mono before the mix. */
function overlayArgs(placed: readonly Placed[], background: string): string[] {
  const { width, height, fps } = VIDEO;
  const fit = [
    `fps=${String(fps)}`,
    `scale=${String(width)}:${String(height)}:force_original_aspect_ratio=decrease`,
    `pad=${String(width)}:${String(height)}:(ow-iw)/2:(oh-ih)/2:color=${ffmpegColor(background)}`,
    "setsar=1",
  ].join(",");
  const inputs: string[] = [];
  const graph: string[] = [];
  const sounds: string[] = [];
  let count = 3;
  let video = "0:v";
  placed.forEach((clip, i) => {
    const at = clip.at.toFixed(3);
    const end = (clip.at + clip.seconds).toFixed(3);
    const length = clip.seconds.toFixed(3);
    const main = count++;
    inputs.push("-t", length, "-i", clip.file);
    let picture = main;
    if (clip.picture !== undefined) {
      picture = count++;
      inputs.push("-loop", "1", "-framerate", String(fps), "-t", length, "-i", clip.picture);
    }
    if (clip.seen) {
      graph.push(
        `[${String(picture)}:v]${fit},setpts=PTS-STARTPTS+${at}/TB[o${String(i)}]`,
        `[${video}][o${String(i)}]overlay=eof_action=repeat:enable='between(t,${at},${end})'[v${String(i)}]`,
      );
      video = `v${String(i)}`;
    }
    if (clip.heard) {
      const ms = String(Math.round(clip.at * 1000));
      graph.push(`[${String(main)}:a]${RESAMPLE},aformat=channel_layouts=mono,adelay=${ms}:all=1[a${String(i)}]`);
      sounds.push(`[a${String(i)}]`);
    }
  });
  if (sounds.length > 0) {
    graph.push(
      `[1:a]${RESAMPLE}[narration]`,
      `[narration]${sounds.join("")}amix=inputs=${String(sounds.length + 1)}:duration=first:normalize=0[mix]`,
    );
  } else {
    graph.push(`[1:a]${RESAMPLE}[mix]`);
  }
  const maps = [video === "0:v" ? "0:v:0" : `[${video}]`, "[mix]"];
  return [...inputs, "-filter_complex", graph.join(";"), "-map", maps[0] ?? "", "-map", maps[1] ?? ""];
}

const signed = (x: number): string => `${x >= 0 ? "+" : ""}${x.toFixed(2)}`;

/** Joins the chapter videos `clips` (in the folder `work`), muxes the narration audio `audio`
 * (AAC-LC at 48 kHz, 256 kb/s, mono, resampled once from the float samples) and the captions `captions` (SRT text, as a `mov_text` subtitle track with the ISO 639-2
 * code `language` and the `default` disposition), and writes `out` with its index at the start (`+faststart`). The clips `placed` (the
 * `embed` rows) go over the picture and into the audio: with some, the video is encoded again
 * (H.264) and a picture that does not fill 16:9 sits on `background`. Checks that the video is as
 * long as the narration (`seconds`), within one frame. */
export async function assemble(
  capabilities: Capabilities<FsCapability | LogCapability | SpawnCapability>,
  options: {
    work: string;
    clips: readonly string[];
    audio: string;
    seconds: number;
    out: string;
    captions: string;
    language: string;
    placed?: readonly Placed[];
    background?: string;
  },
): Promise<void> {
  const concat = path.join(options.work, "concat.txt");
  await capabilities.fs.writeFile(concat, options.clips.map((v) => `file '${v}'\n`).join(""));
  const captions = path.join(options.work, "captions.srt");
  await capabilities.fs.writeFile(captions, options.captions, "utf8");
  const join = ["-f", "concat", "-safe", "0", "-i", concat, "-i", options.audio, "-i", captions];
  const placed = options.placed ?? [];
  const mapped =
    placed.length === 0
      ? ["-map", "0:v:0", "-map", "1:a:0", "-af", RESAMPLE]
      : overlayArgs(placed, options.background ?? "black");
  const video =
    placed.length === 0
      ? ["-c:v", "copy"]
      : ["-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p"];
  const subtitles = [
    "-map",
    "2:s:0",
    "-c:s",
    "mov_text",
    "-metadata:s:s:0",
    `language=${options.language}`,
    "-disposition:s:0",
    "default",
  ];
  const codecs = [...video, ...AUDIO, "-movflags", "+faststart"];
  await ffmpeg(capabilities, [...join, ...mapped, ...subtitles, ...codecs, options.out]);
  const length = await duration(capabilities, options.out);
  const diff = length - options.seconds;
  capabilities.log.out(`video ${length.toFixed(2)}s  narration ${options.seconds.toFixed(2)}s  diff ${signed(diff)}s`);
  if (Math.abs(diff) > 1 / VIDEO.fps) {
    throw new Error(`Out of sync: video and narration differ by more than one frame (${options.out})`);
  }
}
