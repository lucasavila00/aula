// The recurring objects of the videos about aula itself (`kit.aula`): the colours, the row
// column, the engine box, boxes for hosts, tags, code panels and the time line. Each of those
// videos gives their meaning in its storyboard header.
import { m } from "@beff/aula";

import * as palette from "./palette.ts";

/** Text: say words and notes. */
export const TEXT = palette.ASSET;
/** Code that runs: move functions and callbacks. */
export const CODE = palette.EQUITY;
/** The engine. */
export const ENGINE = palette.VIOLET;
/** Narration audio. */
export const AUDIO = palette.CASH;
/** A process or a host: Node, the server, the browser. */
export const HOST = palette.LIAB;
/** An error. */
export const ERROR = palette.LOSS;
/** Structure. */
export const GREY = palette.DIM;
export const FAINT = palette.FAINT;
export const INK = palette.INK;

/** The label size of the video. */
const LABEL = 22;

/** A label in the house font. */
export const label = (text: string, color: m.Color = INK, size = LABEL): m.Mobject =>
  m.Text(text, { fontSize: size, color });

/** A rounded box with a faint fill of its colour, and its name above it (none when `name` is ""). */
export function box(
  name: string,
  color: m.Color,
  opts: { width?: number; height?: number; fill?: number; size?: number } = {},
): { group: m.Mobject; frame: m.Mobject; name: m.Mobject } {
  const frame = m
    .RoundedRectangle({ width: opts.width ?? 2.4, height: opts.height ?? 1.4, cornerRadius: 0.14 })
    .setStroke(color, { width: 3 })
    .setFill(color, { opacity: opts.fill ?? 0.12 });
  const title = label(name === "" ? " " : name, color, opts.size ?? LABEL).nextTo(frame, m.UP, { buff: 0.12 });
  if (name === "") title.setOpacity(0);
  return { group: m.VGroup(frame, title), frame, name: title };
}

/** The violet engine box. */
export const engineBox = (width = 2.6, height = 2.2): ReturnType<typeof box> =>
  box("engine", ENGINE, { width, height, fill: 0.16 });

/** A small grey file-and-line tag, such as `chapter.ts:12`. */
export function tag(text: string, size = 16): m.Mobject {
  const words = label(text, INK, size);
  const frame = m
    .RoundedRectangle({ width: words.width + 0.24, height: words.height + 0.16, cornerRadius: 0.06 })
    .setStroke(GREY, { width: 1.5 })
    .setFill(FAINT, { opacity: 1 })
    .moveTo(words.getCenter());
  return m.VGroup(frame, words);
}

/** A code panel: a short excerpt of a real file. */
export const code = (codeString: string, size = 20): m.CodeMobject =>
  m.Code({
    codeString,
    language: "typescript",
    background: "rectangle",
    paragraphConfig: { fontSize: size },
  });

/** Lines `first` to `last` (from 1; the default is the last line) of `text`, without the
 * indentation that they all have: the part of a sample file that a code panel shows. The newline
 * at the end of a file does not make a line. Throws when the file has no such lines. */
export function lines(text: string, first: number, last?: number): string {
  const all = text.replace(/\n$/, "").split("\n");
  last ??= all.length;
  if (first < 1 || last < first || last > all.length) {
    throw new Error(`lines ${String(first)} to ${String(last)}: the text has ${String(all.length)} lines`);
  }
  const picked = all.slice(first - 1, last);
  const indents = picked.filter((l) => l.trim() !== "").map((l) => l.length - l.trimStart().length);
  const cut = Math.min(...indents);
  return picked.map((l) => l.slice(cut)).join("\n");
}

/** The kind of one row of the row column. */
export type Kind = "paragraph" | "say" | "show";

/** One tile of the row column. A show tile has a socket and, when it has a move, a plug. */
export interface Tile {
  kind: Kind;
  /** The tile: a bar, a teal tile with word lines, or an amber tile with its socket. */
  body: m.Mobject;
  /** The word lines of a say tile. */
  words?: m.Mobject;
  /** The socket of a show tile: an outline at its right. */
  socket?: m.Mobject;
  /** The move function of a show tile: an amber plug in its socket. */
  plug?: m.Mobject;
}

/** The row column: the rows of a chapter as a stack of tiles, top first. `moves[i]` says if the
 * i-th show tile has a move function (default: yes). The tiles are built, not added: a move
 * shows them. */
export function rowColumn(
  kinds: readonly Kind[],
  opts: { width?: number; top?: m.Point; moves?: readonly boolean[] } = {},
): { group: m.Mobject; tiles: Tile[] } {
  const width = opts.width ?? 2.2;
  const [x, y0] = opts.top ?? [0, 2];
  const tiles: Tile[] = [];
  let y = y0;
  let shows = 0;
  for (const kind of kinds) {
    if (kind === "paragraph") {
      const bar = m
        .Rectangle({ width, height: 0.07 })
        .setStroke(GREY, { width: 0 })
        .setFill(GREY, { opacity: 1 })
        .moveTo([x, y - 0.06]);
      tiles.push({ kind, body: bar });
      y -= 0.24;
      continue;
    }
    const h = 0.42;
    const color = kind === "say" ? TEXT : CODE;
    const body = m
      .RoundedRectangle({ width, height: h, cornerRadius: 0.06 })
      .setStroke(color, { width: 2.5 })
      .setFill(color, { opacity: 0.22 })
      .moveTo([x, y - h / 2]);
    const tile: Tile = { kind, body };
    if (kind === "say") {
      const wordLines = [0.62, 0.42].map((f, i) =>
        m
          .Line([x - width / 2 + 0.18, y - 0.14 - i * 0.14], [x - width / 2 + 0.18 + f * width, y - 0.14 - i * 0.14])
          .setStroke(TEXT, { width: 3 }),
      );
      tile.words = m.VGroup(...wordLines);
    } else {
      const sx = x + width / 2 + 0.2;
      tile.socket = m
        .RoundedRectangle({ width: 0.32, height: 0.3, cornerRadius: 0.04 })
        .setStroke(CODE, { width: 2 })
        .setFill(CODE, { opacity: 0 })
        .moveTo([sx, y - h / 2]);
      if (opts.moves?.[shows] ?? true) tile.plug = plug().moveTo([sx + 0.06, y - h / 2]);
      shows += 1;
    }
    tiles.push(tile);
    y -= h + 0.12;
  }
  return { group: m.VGroup(...tiles.map((t) => t.body)), tiles };
}

/** A move function: an amber plug with a prong at its left. */
function plug(): m.Mobject {
  const head = m
    .RoundedRectangle({ width: 0.3, height: 0.26, cornerRadius: 0.04 })
    .setStroke(CODE, { width: 0 })
    .setFill(CODE, { opacity: 1 });
  const prong = m
    .Rectangle({ width: 0.14, height: 0.08 })
    .setStroke(CODE, { width: 0 })
    .setFill(CODE, { opacity: 1 })
    .nextTo(head, m.LEFT, { buff: 0 });
  return m.VGroup(head, prong);
}

/** A horizontal time line from `x0` to `x1` at height `y`. */
export const timeLine = (x0: number, x1: number, y: number): m.Mobject =>
  m.Line([x0, y], [x1, y]).setStroke(GREY, { width: 2 });

/** A green audio segment on a time line, from `x0` to `x1` at height `y`. */
export const segment = (x0: number, x1: number, y: number, height = 0.3): m.Mobject =>
  m
    .Rectangle({ width: x1 - x0, height })
    .setStroke(AUDIO, { width: 2 })
    .setFill(AUDIO, { opacity: 0.35 })
    .moveTo([(x0 + x1) / 2, y + height / 2]);

/** A white word tick at `x` on a time line at height `y`. */
export const tick = (x: number, y: number, height = 0.22): m.Mobject =>
  m.Line([x, y - 0.06], [x, y + height]).setStroke(INK, { width: 2.5 });

/** An arrow in a colour. */
export const arrow = (from: m.Point, to: m.Point, color: m.Color = GREY): m.Mobject =>
  m.Arrow(from, to, { buff: 0.08 }).setColor(color);
