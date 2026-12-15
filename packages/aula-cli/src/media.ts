// ffmpeg, and the assembly of the video of `aula export` from its chapter videos and the
// narration audio, with the sync check. The ffmpeg binary is `ffmpeg` on the PATH.

import path from "node:path";
import type { Writable } from "node:stream";

import type { Capabilities } from "@beff/diy";

import type { LogCapability, SpawnCapability } from "./capabilities.ts";
import type { FsCapability } from "aula-voice/node";
import { aulaError } from "aula-engine";

import { run } from "./process.ts";

/** The picture and rate of `aula export`: its width and height in pixels, and its frames a second. */
export interface VideoFormat {
  width: number;
  height: number;
  fps: number;
}

/** The default format of `aula export`: H.264 at 1280×720 and 60 fps, with AAC-LC audio at 48 kHz,
 * 256 kb/s, mono. */
export const VIDEO: VideoFormat = { width: 1280, height: 720, fps: 60 };

/** The format of `aula export` at the height `height` (its width is the height × 16 / 9) and the
 * rate `fps`: by default the default format (`VIDEO`). */
export function videoFormat(height: number, fps: number): VideoFormat {
  return { width: (height * 16) / 9, height, fps };
}

/** The one resample of the audio to 48 kHz, with a long filter (swresample, in every ffmpeg). A
 * filter of 64 taps with the cutoff at 0.97 makes a tone at 11 kHz 0.12 dB weaker; 256 taps with
 * the cutoff at 0.99 keep it. */
const RESAMPLE = "aresample=48000:filter_size=256:phase_shift=10:cutoff=0.99";

/** The audio codec of `aula export`: AAC-LC at 48 kHz, 256 kb/s, one channel. */
const AUDIO = ["-c:a", "aac", "-b:a", "256k", "-ar", "48000", "-ac", "1"];

/** Runs ffmpeg quietly with `args` (with `input` writing its stdin, when given, through
 * `run` of process.ts); the error has ffmpeg's message. A missing ffmpeg is the same error on
 * both paths: `ffmpeg is not on the PATH`, with the hint to install it. When `input` throws,
 * ffmpeg stops and the error of `input` comes out. */
async function ffmpegRun(
  capabilities: Capabilities<SpawnCapability>,
  args: readonly string[],
  input?: ((stdin: Writable) => Promise<void>) | null | undefined,
  cwd?: string | null | undefined,
): Promise<void> {
  const options = { ...(input == null ? {} : { feed: input }), ...(cwd == null ? {} : { cwd }) };
  const ran = await run(
    capabilities,
    "ffmpeg",
    ["-hide_banner", "-loglevel", "error", "-nostdin", "-y", ...args],
    options,
  );
  if (ran.code !== 0) {
    const why = ran.stderr.trim() || ran.signal || `exit status: ${String(ran.code)}`;
    throw new Error(`ffmpeg failed: ${why}`);
  }
}

/** Runs ffmpeg quietly with `args`; the error has ffmpeg's message. */
export const ffmpeg: (capabilities: Capabilities<SpawnCapability>, args: readonly string[]) => Promise<void> =
  ffmpegRun;

/** Runs ffmpeg quietly with `args`, writing `input` to its stdin; the error has ffmpeg's message.
 * When `input` throws, ffmpeg stops and the error of `input` comes out. */
export const ffmpegFed: (
  capabilities: Capabilities<SpawnCapability>,
  args: readonly string[],
  input: (stdin: Writable) => Promise<void>,
) => Promise<void> = ffmpegRun;

/** Stops with a clear error when ffmpeg has no `subtitles` filter (an ffmpeg built without
 * libass): `aula export` draws the captions in the picture with it. */
export async function needsSubtitlesFilter(capabilities: Capabilities<SpawnCapability>): Promise<void> {
  const { stdout } = await run(capabilities, "ffmpeg", ["-hide_banner", "-filters"], {});
  if (!/^\s*\S+\s+subtitles\s/m.test(stdout)) {
    throw aulaError(
      "ffmpeg has no subtitles filter (libass): aula export draws the captions in the picture with it",
      "install an ffmpeg built with libass, or give --captions track",
    );
  }
}

/** The length of a media file in seconds, as ffmpeg reports it. */
async function duration(capabilities: Capabilities<SpawnCapability>, file: string): Promise<number> {
  const { stderr } = await run(capabilities, "ffmpeg", ["-i", file], {});
  const stamp = stderr.split("Duration: ")[1]?.split(",")[0];
  if (stamp == null) throw new Error(`${file}: ffmpeg reports no duration`);
  const [h, m, s, ...rest] = stamp.split(":").map((p) => Number(p.trim()));
  if (h == null || m == null || s == null || rest.length || [h, m, s].some(Number.isNaN)) {
    throw new Error(`${file}: unreadable duration ${stamp}`);
  }
  return h * 3600 + m * 60 + s;
}

/** True when ffmpeg finds an audio stream in `file`. */
export async function hasAudio(capabilities: Capabilities<SpawnCapability>, file: string): Promise<boolean> {
  const { stderr } = await run(capabilities, "ffmpeg", ["-i", file], {});
  return /Stream #\S+: Audio:/.test(stderr);
}

/** A clip that plays in the video: its files (absolute paths), where it starts and how long it
 * covers. */
export interface Placed {
  /** The video or the sound. */
  file: string;
  /** The picture of a sound, when it has its own. */
  picture: string | undefined | null;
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
 * and up. Each picture fits the size of `format` on `background`, less the notice band at the
 * bottom edge (the share `noticeShare` of the height, 0 for none): the notice of the video shows
 * under a clip too. The narration and the sound of each clip are resampled to 48 kHz mono before
 * the mix. */
function overlayArgs(
  placed: readonly Placed[],
  background: string,
  noticeShare: number,
  format: VideoFormat,
  last: string | null | undefined,
): string[] {
  const { width, height: fullHeight, fps } = format;
  const height = fullHeight - Math.round(noticeShare * fullHeight);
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
    if (clip.picture != null) {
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
  if (last != null) {
    graph.push(`[${video}]${last}[drawn]`);
    video = "drawn";
  }
  const maps = [video === "0:v" ? "0:v:0" : `[${video}]`, "[mix]"];
  return [...inputs, "-filter_complex", graph.join(";"), "-map", maps[0] ?? "", "-map", maps[1] ?? ""];
}

const signed = (x: number): string => `${x >= 0 ? "+" : ""}${x.toFixed(2)}`;

/** Joins the chapter videos `clips` (in the folder `work`), muxes the narration audio `audio`
 * (AAC-LC at 48 kHz, 256 kb/s, mono, resampled once from the float samples) and the captions `captions` (SRT text, as a `mov_text` subtitle track with the ISO 639-2
 * code `language` and the `default` disposition), and writes `out` with its index at the start (`+faststart`). The clips `placed` (the
 * `embed` items) go over the picture and into the audio: with some, the video is encoded again
 * (H.264) and a picture that does not fill 16:9 sits on `background`, above the notice band
 * (the share `noticeShare` of the height), at the size and rate of `format` (the default
 * format, `VIDEO`). The file has `notice`, the notice of the video, in its `comment`
 * and `copyright` tags. Checks that the video is as long as the narration (`seconds`), within
 * one frame at the rate of `format`. With `burned` (an ASS file, `captionsAss`), the captions are
 * drawn in the picture, after the clips, and the file has no subtitle track: the video is
 * encoded again. */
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
    placed?: readonly Placed[] | null | undefined;
    background?: string | null | undefined;
    notice?: string | undefined | null;
    noticeShare?: number | null | undefined;
    format?: VideoFormat | null | undefined;
    burned?: string | null | undefined;
  },
): Promise<void> {
  const format = options.format ?? VIDEO;
  const concat = path.join(options.work, "concat.txt");
  await capabilities.fs.writeFile(concat, options.clips.map((v) => `file '${v}'\n`).join(""));
  const captions = path.join(options.work, "captions.srt");
  await capabilities.fs.writeFile(captions, options.captions, "utf8");
  const join = ["-f", "concat", "-safe", "0", "-i", concat, "-i", options.audio, "-i", captions];
  const placed = options.placed ?? [];
  // ffmpeg runs in `work`, so the filter names the ASS file with no path to escape.
  const burned = options.burned == null ? null : "subtitles=captions.ass";
  if (options.burned != null)
    await capabilities.fs.writeFile(path.join(options.work, "captions.ass"), options.burned, "utf8");
  const mapped =
    placed.length === 0
      ? [...(burned == null ? [] : ["-vf", burned]), "-map", "0:v:0", "-map", "1:a:0", "-af", RESAMPLE]
      : overlayArgs(placed, options.background ?? "black", options.noticeShare ?? 0, format, burned);
  const video =
    placed.length === 0 && burned == null
      ? ["-c:v", "copy"]
      : ["-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p"];
  const subtitles =
    burned != null
      ? []
      : [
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
  const tags =
    options.notice == null
      ? []
      : ["-metadata", `comment=${options.notice}`, "-metadata", `copyright=${options.notice}`];
  await ffmpegRun(
    capabilities,
    [...join, ...mapped, ...subtitles, ...codecs, ...tags, options.out],
    null,
    options.work,
  );
  const length = await duration(capabilities, options.out);
  const diff = length - options.seconds;
  capabilities.log.out(`video ${length.toFixed(2)}s  narration ${options.seconds.toFixed(2)}s  diff ${signed(diff)}s`);
  if (Math.abs(diff) > 1 / format.fps) {
    throw new Error(`Out of sync: video and narration differ by more than one frame (${options.out})`);
  }
}
