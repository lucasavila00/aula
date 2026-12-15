// The captions that `aula export` draws in the picture: the caption blocks of the player
// (`scriptSubtitles`, the same blocks and lines as the SRT file and the soft track) as an ASS
// file, which ffmpeg's `subtitles` filter (libass) draws over the finished picture, so a caption
// shows over an `embed` clip too. The style is the `.caption` line of the player
// (packages/aula-player/src/app.css), in the caption band, with the size and the colours of
// `theme.captions`.

import type { Captions } from "@beff/aula";
import type { Subtitle } from "aula-voice";

import type { VideoFormat } from "./media.ts";

/** The font size of the caption line of the player, in CSS pixels, for each size. */
const SIZE: Readonly<Record<Captions["size"], number>> = { small: 15, medium: 18, large: 24 };

/** The colour of the text for each preset, as `#RRGGBB`. */
const TEXT: Readonly<Record<Captions["colors"], string>> = {
  "white-on-dark": "#ffffff",
  "yellow-on-dark": "#ffe14d",
};

/** The box behind the text: black with the alpha 0xc7 (`--aula-caption-bg`). */
const BOX_ALPHA = 0xc7;

/** The height of the picture, in CSS pixels, that the caption sizes of the player are for: the
 * picture of the engine (854×480). A picture of another height scales them. */
const PLAYER_HEIGHT = 480;

/** An ASS colour (`&HAABBGGRR`, where alpha 0 is opaque) of `#RRGGBB` with the opacity `alpha`
 * (0 to 255). */
function assColor(hex: string, alpha: number): string {
  const [r, g, b] = [1, 3, 5].map((at) => hex.slice(at, at + 2).toUpperCase());
  const a = (255 - alpha).toString(16).toUpperCase().padStart(2, "0");
  return `&H${a}${b ?? "00"}${g ?? "00"}${r ?? "00"}`;
}

/** `n` with two digits. */
const pad = (n: number): string => String(n).padStart(2, "0");

/** `H:MM:SS.cc`, rounded to the centisecond. */
function assTime(seconds: number): string {
  const cs = Math.max(0, Math.round(seconds * 100));
  const s = Math.floor(cs / 100);
  return `${String(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}.${pad(cs % 100)}`;
}

/** The text of a caption block for ASS: a backslash and a brace stay text, and each line break
 * is `\N`. */
const assText = (text: string): string =>
  text
    .replace(/\\/g, "\\⁠")
    .replace(/[{}]/g, (brace) => `\\${brace}`)
    .replace(/\r?\n/g, "\\N");

/** The ASS file of the captions `subtitles` (seconds of the whole video) on a picture of
 * `format`, in the style of the caption line of the player with `captions` (its size and
 * colours): centred, its box at 8 % of the height above the bottom edge (16 CSS pixels at
 * least), the padding 4 by 12 CSS pixels. */
export function captionsAss(subtitles: readonly Subtitle[], captions: Captions, format: VideoFormat): string {
  const px = format.height / PLAYER_HEIGHT;
  const size = Math.round(SIZE[captions.size] * px);
  const [padX, padY] = [Math.round(12 * px), Math.round(4 * px)];
  const bottom = Math.round(Math.max(16 * px, 0.08 * format.height)) + padY;
  const box = assColor("#000000", BOX_ALPHA);
  const style = [
    "Caption",
    "Arial",
    String(size),
    assColor(TEXT[captions.colors], 255),
    assColor(TEXT[captions.colors], 255),
    box,
    box,
    "0,0,0,0,100,100,0,0",
    // BorderStyle 3: an opaque box in the outline colour; its padding is the border.
    "3",
    String(padY),
    "0",
    // Alignment 2: bottom centre.
    "2",
    "0",
    "0",
    String(bottom),
    "1",
  ].join(",");
  const events = subtitles.map(
    (sub) =>
      `Dialogue: 0,${assTime(sub.start)},${assTime(sub.end)},Caption,,0,0,0,,{\\xbord${String(padX)}\\ybord${String(padY)}}${assText(sub.text)}`,
  );
  return [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${String(format.width)}`,
    `PlayResY: ${String(format.height)}`,
    "WrapStyle: 2",
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: ${style}`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ...events,
    "",
  ].join("\n");
}
