// The captions that `aula export` draws in the picture: the caption blocks of the player
// (`scriptSubtitles`, the same blocks and lines that the player shows), each drawn by the
// renderer as the player's caption line (`.caption` in packages/aula-player/src/app.css), and
// laid over the finished picture by ffmpeg, so a caption shows over an `embed` clip too.

import type { Captions } from "@beff/aula";
import type { Subtitle } from "aula-voice";

import type { CaptionStyle } from "./capabilities.ts";
import type { VideoFormat } from "./media.ts";

/** The font size of the caption line of the player, in CSS pixels, for each size. */
const SIZE: Readonly<Record<Captions["size"], number>> = { small: 15, medium: 18, large: 24 };

/** The colour of the text for each preset (`--aula-caption-fg`), as `0xRRGGBBAA`. */
const TEXT: Readonly<Record<Captions["colors"], number>> = {
  "white-on-dark": 0xff_ff_ff_ff,
  "yellow-on-dark": 0xff_e1_4d_ff,
};

/** The box behind the text (`--aula-caption-bg`: `#000000c7`). */
const BOX = 0x00_00_00_c7;

/** The height of the picture, in CSS pixels, that the caption sizes of the player are for: the
 * picture of the engine (854×480). A picture of another height scales them. */
const PLAYER_HEIGHT = 480;

/** The caption line of the player with `captions` (its size and colours) on a picture of
 * `format`, in its pixels: the line height 1.35, the padding 4 by 12 CSS pixels, the radius 6,
 * and the box at 8 % of the height above the bottom edge (16 CSS pixels at least). */
export function captionStyle(captions: Captions, format: VideoFormat): CaptionStyle {
  const px = format.height / PLAYER_HEIGHT;
  const size = SIZE[captions.size] * px;
  return {
    size,
    lineHeight: 1.35 * size,
    paddingX: 12 * px,
    paddingY: 4 * px,
    radius: 6 * px,
    bottom: Math.max(16 * px, 0.08 * format.height),
    color: TEXT[captions.colors],
    background: BOX,
  };
}

/** The ffmpeg concat list (ffconcat) that shows the picture `files[i]` of caption `subtitles[i]`
 * from its start to its end (seconds of the whole video), and the transparent picture `blank`
 * between them and after them, a second past the end of the video (`seconds`): the overlay ends
 * with the video. */
export function captionsList(
  subtitles: readonly Subtitle[],
  files: readonly string[],
  blank: string,
  seconds: number,
): string {
  const lines = ["ffconcat version 1.0"];
  const show = (file: string, length: number): void => {
    lines.push(`file '${file}'`, `duration ${length.toFixed(6)}`);
  };
  let at = 0;
  subtitles.forEach((sub, i) => {
    if (sub.start > at) show(blank, sub.start - at);
    const end = Math.max(sub.end, Math.max(sub.start, at));
    show(files[i] ?? blank, end - Math.max(sub.start, at));
    at = end;
  });
  show(blank, Math.max(seconds - at, 0) + 1);
  // The concat demuxer drops the duration of the last file: the blank again holds it.
  lines.push(`file '${blank}'`, "");
  return lines.join("\n");
}
