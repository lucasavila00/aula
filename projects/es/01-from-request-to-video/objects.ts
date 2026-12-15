// The recurring objects of From Request to Video, as functions, so each chapter draws them the same.
// The meaning of each is in the `storyboard` of index.ts. Each function returns its mobjects and the
// handles a move needs. Nothing is added to a scene here: a move adds and animates what it takes.
import { m } from "@beff/aula";

import { kit } from "example-kit";

const { arrow, label, segment, tick, timeLine, timelineColumn } = kit.aula;

/** Teal is text, amber is code that runs, green is narration audio, blue is the browser, violet is aula,
 * red is a finding, white is an actor, grey is structure. */
export const colors = {
  TEXT: kit.ASSET,
  CODE: kit.EQUITY,
  AUDIO: kit.CASH,
  HOST: kit.LIAB,
  ENGINE: kit.VIOLET,
  ERROR: kit.LOSS,
  GREY: kit.DIM,
  INK: kit.INK,
  /** White: an actor (the person, the agents). */
  ACTOR: "#FFFFFF",
} as const;
const { TEXT, CODE, HOST, ENGINE, ERROR, GREY, INK, ACTOR } = colors;

/** The chain: the largest layout that fits the safe area (x from -6.83 to 6.83) is 12.4 wide at scale 1.
 * A name may hold a line break, to stay as narrow as its tile. */
const CHAIN_NAMES = ["Fuentes", "Guion", "Guion\ngráfico", "Animación"] as const;
/** The size of the tile names, at every scale of the chain. */
const NAME_SIZE = 28;

/** The person: a white circle head over a rounded body, `height` tall, centered at `center`.
 * `body` and `head` are the parts; `group` is the figure. */
export function person(center: m.Point, height = 1.5): { group: m.Mobject; head: m.Mobject; body: m.Mobject } {
  const [x, y] = center;
  const head = m
    .Circle({ radius: height * 0.19 })
    .setStroke(ACTOR, { width: 0 })
    .setFill(ACTOR, { opacity: 1 })
    .moveTo([x, y + height * 0.31]);
  const body = m
    .RoundedRectangle({ width: height * 0.62, height: height * 0.55, cornerRadius: height * 0.2 })
    .setStroke(ACTOR, { width: 0 })
    .setFill(ACTOR, { opacity: 1 })
    .moveTo([x, y - height * 0.22]);
  return { group: m.VGroup(head, body), head, body };
}

/** An agent: a white rounded square with two dark dot eyes, `size` wide, centered at `center`. The reviewer
 * is a second call of the same function. `body` and `eyes` are the parts; `group` is the figure. */
export function agent(center: m.Point, size = 1.0): { group: m.Mobject; body: m.Mobject; eyes: m.Mobject } {
  const [x, y] = center;
  const body = m
    .RoundedRectangle({ width: size, height: size, cornerRadius: size * 0.22 })
    .setStroke(ACTOR, { width: 0 })
    .setFill(ACTOR, { opacity: 1 })
    .moveTo([x, y]);
  const eyes = m.VGroup(
    ...[-1, 1].map((side) =>
      m
        .Circle({ radius: size * 0.07 })
        .setStroke(kit.BG, { width: 0 })
        .setFill(kit.BG, { opacity: 1 })
        .moveTo([x + side * size * 0.2, y + size * 0.08]),
    ),
  );
  return { group: m.VGroup(body, eyes), body, eyes };
}

/** The request: a short teal line of words (three word dashes) centered at `center`, `width` wide. Move the
 * returned group from the person to the agent. */
export function request(center: m.Point, width = 1.1): m.Mobject {
  const [x, y] = center;
  const parts = [0.45, 0.25, 0.3];
  const gap = width * 0.05;
  let cursor = x - width / 2;
  const words = parts.map((p) => {
    const w = p * width;
    const line = m.Line([cursor, y], [cursor + w, y]).setStroke(TEXT, { width: 5 });
    cursor += w + gap;
    return line;
  });
  return m.VGroup(...words);
}

/** The source stack: `pages` grey pages (rounded outlines, each a little to the right and up of the one before),
 * centered at `center`, `width` wide. `pages` is the list of page frames, back first; a thread ends on one. */
export function sourceStack(center: m.Point, pages = 3, width = 0.9): { group: m.Mobject; pages: m.Mobject[] } {
  const [x, y] = center;
  const h = width * 1.2;
  const step = width * 0.14;
  const frames = Array.from({ length: pages }, (_, i) => {
    const o = (i - (pages - 1) / 2) * step;
    const page = m
      .RoundedRectangle({ width, height: h, cornerRadius: width * 0.1 })
      .setStroke(GREY, { width: 2.5 })
      .setFill(kit.BG, { opacity: 1 })
      .moveTo([x + o, y + o]);
    const rules = [0.25, 0, -0.25].map((f) =>
      m.Line([x + o - width * 0.3, y + o + h * f], [x + o + width * 0.3, y + o + h * f]).setStroke(GREY, { width: 2 }),
    );
    return m.VGroup(page, ...rules);
  });
  return { group: m.VGroup(...frames), pages: frames };
}

/** A thin grey thread from `from` (a paragraph) to the center of a page of a source stack. */
export function thread(from: m.Point, page: m.Mobject): m.Mobject {
  return m.Line(from, page.getCenter()).setStroke(GREY, { width: 1.5 });
}

/** One tile of the chain. */
export interface ChainTile {
  /** The name under the tile: shown only in a chain made with `named`. */
  name: m.Mobject;
  /** The rounded frame: an outline when missing, filled when made. */
  frame: m.Mobject;
  /** What the made tile holds (pages, lines, frames or a plug), hidden while the tile is an outline. */
  content: m.Mobject;
  /** The tile and its content, without the name. */
  group: m.Mobject;
  /** The color of the tile when filled. */
  color: m.Color;
  /** The center of the tile. */
  center: m.Point;
  /** Animations that fill the tile: its frame turns solid and its content shows. */
  fill: () => m.Animation[];
  /** Animations that empty the tile back to an outline. */
  empty: () => m.Animation[];
}

/** The chain of four tiles, Sources, Script, Storyboard and Animation, left to right, joined by grey arrows.
 * With `named`, each tile has its name under it, at size 28 whatever the scale: the scale must leave room
 * for the names side by side (0.64 or more). Every tile starts as an outline (its content hidden). At
 * `scale` 1 it is 12.4 wide and fits the safe area. `checks[i]` is the check bar after tile i: across the arrow after tile i, and at the
 * right of the Animation tile for the last. A check starts dropped (or lifted, with `lifted`); `lift()` and `drop()` move it. `chain` is
 * the whole group (tiles, names and arrows, not the checks). */
export function chain(
  opts: {
    center?: m.Point;
    scale?: number;
    /** How many tiles, from the left, start made (filled). */
    made?: number;
    /** How many checks, from the left, start lifted. */
    lifted?: number;
    /** Whether each tile has its name under it. */
    named?: boolean;
  } = {},
): {
  group: m.Mobject;
  tiles: ChainTile[];
  arrows: m.Mobject[];
  checks: { bar: m.Mobject; lift: () => m.Animation; drop: () => m.Animation }[];
} {
  const k = opts.scale ?? 1;
  const [cx, cy] = opts.center ?? [0, 0];
  const w = 2.3 * k;
  const h = 1.5 * k;
  const gap = 0.9 * k;
  const tileColors = [GREY, TEXT, TEXT, CODE];
  const x0 = cx - (4 * w + 3 * gap) / 2 + w / 2;
  const tiles: ChainTile[] = CHAIN_NAMES.map((name, i) => {
    const center: m.Point = [x0 + i * (w + gap), cy];
    const color = tileColors[i] ?? GREY;
    const frame = m
      .RoundedRectangle({ width: w, height: h, cornerRadius: 0.14 * k })
      .setStroke(color, { width: 3 })
      .setFill(color, { opacity: 0 })
      .moveTo(center);
    const content = tileContent(i, center, k).setOpacity(0);
    const lines = name.split("\n").map((line) => label(line, INK, NAME_SIZE));
    const title = m
      .VGroup(...lines)
      .arrange(m.DOWN, { buff: 0.06 })
      .nextTo(frame, m.DOWN, { buff: 0.15 });
    const tile: ChainTile = {
      name: title,
      frame,
      content,
      group: m.VGroup(frame, content),
      color,
      center,
      fill: () => [frame.animate.setFill(color, { opacity: 0.22 }), content.animate.setOpacity(1)],
      empty: () => [frame.animate.setFill(color, { opacity: 0 }), content.animate.setOpacity(0)],
    };
    return tile;
  });
  const arrows = [0, 1, 2].map((i) => {
    const a = tiles[i]?.center ?? [0, 0];
    const b = tiles[i + 1]?.center ?? [0, 0];
    return arrow([a[0] + w / 2 + 0.05 * k, cy], [b[0] - w / 2 - 0.05 * k, cy], GREY);
  });
  // Lifted clear of the arrow: more than the bar's own height (1.2 * k), so open and shut read at 480p.
  const lift = 1.3 * k;
  const checks = [0, 1, 2, 3].map((i) => {
    const at = tiles[i]?.center ?? [0, 0];
    const x = i < 3 ? at[0] + w / 2 + gap / 2 : at[0] + w / 2 + 0.3 * k;
    const bar = m
      .RoundedRectangle({ width: 0.14 * k, height: h * 0.8, cornerRadius: 0.05 * k })
      .setStroke(GREY, { width: 0 })
      .setFill(GREY, { opacity: 1 })
      .moveTo([x, cy]);
    return {
      bar,
      lift: () => bar.animate.moveTo([x, cy + lift]).setOpacity(0.4),
      drop: () => bar.animate.moveTo([x, cy]).setOpacity(1),
    };
  });
  tiles.slice(0, opts.made ?? 0).forEach((t) => {
    t.frame.setFill(t.color, { opacity: 0.22 });
    t.content.setOpacity(1);
  });
  checks.slice(0, opts.lifted ?? 0).forEach((c) => {
    c.bar.shift([0, lift]).setOpacity(0.4);
  });
  return {
    group: m.VGroup(...tiles.map((t) => (opts.named === true ? m.VGroup(t.group, t.name) : t.group)), ...arrows),
    tiles,
    arrows,
    checks,
  };
}

/** The content of chain tile `i`, centered at `c`: pages, teal lines, small frames with lines, or a plug. */
function tileContent(i: number, c: m.Point, k: number): m.Mobject {
  const [x, y] = c;
  if (i === 0) return sourceStack(c, 3, 0.8 * k).group;
  if (i === 1) {
    return m.VGroup(
      ...[0.3, 0, -0.3].map((f, j) =>
        m.Line([x - 0.7 * k, y + f * k], [x + (j === 2 ? 0.2 : 0.7) * k, y + f * k]).setStroke(TEXT, { width: 4 }),
      ),
    );
  }
  if (i === 2) {
    return m.VGroup(
      ...[-0.55, 0.55].map((o) => {
        const frame = m
          .RoundedRectangle({ width: 0.9 * k, height: 0.7 * k, cornerRadius: 0.06 * k })
          .setStroke(TEXT, { width: 2.5 })
          .setFill(TEXT, { opacity: 0 })
          .moveTo([x + o * k, y]);
        const lines = [0.15, -0.1].map((f) =>
          m.Line([x + (o - 0.3) * k, y + f * k], [x + (o + 0.3) * k, y + f * k]).setStroke(TEXT, { width: 3 }),
        );
        return m.VGroup(frame, ...lines);
      }),
    );
  }
  // The plug of the timeline column, as the kit draws it.
  const plug = timelineColumn(["show"], { top: [0, 0] }).tiles[0]?.plug ?? m.VGroup();
  return plug.scale(2 * k).moveTo(c);
}

/** A finding: a red dot with a dark cross, so its shape and not only its colour tells it from the white dots
 * (Storyboards 5). Roll it back with `dot.animate.moveTo(tile.center)` and fade it out. */
export function finding(center: m.Point, radius = 0.14): m.Mobject {
  const [x, y] = center;
  const d = radius * 0.5;
  const stroke = Math.max(2, radius * 30);
  return m.VGroup(
    m.Circle({ radius }).setStroke(ERROR, { width: 0 }).setFill(ERROR, { opacity: 1 }).moveTo(center),
    m.Line([x - d, y - d], [x + d, y + d]).setStroke(kit.BG, { width: stroke }),
    m.Line([x - d, y + d], [x + d, y - d]).setStroke(kit.BG, { width: stroke }),
  );
}

/** The video frame inside the blue browser window, `width` wide, centered at `center`. The window has a title
 * bar with three dots. The video frame is 16:9 with a grey play bar under it. `window` is the blue outline,
 * `screen` the video frame, `bar` the grey play bar, `played` the same bar in white (create it to fill the
 * bar), `playhead` the white dot at the start of the bar. `progress(p)` moves the playhead to a fraction of
 * the bar (0 to 1). */
export function browser(
  center: m.Point,
  width = 4.4,
): {
  group: m.Mobject;
  window: m.Mobject;
  screen: m.Mobject;
  bar: m.Mobject;
  played: m.Mobject;
  playhead: m.Mobject;
  progress: (p: number) => m.Animation;
} {
  const [x, y] = center;
  const barH = 0.34;
  const inner = width * 0.88;
  const screenH = (inner * 9) / 16;
  const windowH = 0.4 + screenH + 0.5;
  const win = m
    .RoundedRectangle({ width, height: windowH, cornerRadius: 0.16 })
    .setStroke(HOST, { width: 3 })
    .setFill(HOST, { opacity: 0.1 })
    .moveTo([x, y]);
  const top = y + windowH / 2;
  const dots = m.VGroup(
    ...[0, 1, 2].map((i) =>
      m
        .Circle({ radius: 0.05 })
        .setStroke(HOST, { width: 0 })
        .setFill(HOST, { opacity: 1 })
        .moveTo([x - width / 2 + 0.25 + i * 0.16, top - barH / 2]),
    ),
  );
  const screen = m
    .Rectangle({ width: inner, height: screenH })
    .setStroke(INK, { width: 2 })
    .setFill(kit.BG, { opacity: 1 })
    .moveTo([x, top - 0.4 - screenH / 2]);
  const by = top - 0.4 - screenH - 0.25;
  const x0 = x - inner / 2 + 0.2;
  const x1 = x + inner / 2 - 0.1;
  const bar = m.Line([x0, by], [x1, by]).setStroke(GREY, { width: 4 });
  const played = m.Line([x0, by], [x1, by]).setStroke(INK, { width: 4 });
  const playhead = m
    .Circle({ radius: 0.07 })
    .setStroke(INK, { width: 0 })
    .setFill(INK, { opacity: 1 })
    .moveTo([x0, by]);
  return {
    group: m.VGroup(win, dots, screen, bar, playhead),
    window: win,
    screen,
    bar,
    played,
    playhead,
    progress: (p) => playhead.animate.moveTo([x0 + p * (x1 - x0), by]),
  };
}

/** The time line of a chapter: a horizontal line from `x0` to `x1` at height `y`, with green spoken bars
 * (`[from, to]` in x), white word ticks (x of each) and amber move bars under the line (`[from, to]`).
 * `bars`, `ticks` and `moves` are the lists to animate. */
export function chapterTimeLine(
  x0: number,
  x1: number,
  y: number,
  spec: {
    spoken?: readonly (readonly [number, number])[] | null | undefined;
    ticks?: readonly number[] | null | undefined;
    moves?: readonly (readonly [number, number])[] | null | undefined;
  },
): { group: m.Mobject; line: m.Mobject; bars: m.Mobject[]; ticks: m.Mobject[]; moves: m.Mobject[] } {
  const line = timeLine(x0, x1, y);
  const bars = (spec.spoken ?? []).map(([a, b]) => segment(a, b, y, 0.32));
  const ticks = (spec.ticks ?? []).map((t) => tick(t, y, 0.32));
  const moves = (spec.moves ?? []).map(([a, b]) =>
    m
      .Rectangle({ width: b - a, height: 0.2 })
      .setStroke(CODE, { width: 2 })
      .setFill(CODE, { opacity: 0.45 })
      .moveTo([(a + b) / 2, y - 0.2]),
  );
  return { group: m.VGroup(line, ...bars, ...ticks, ...moves), line, bars, ticks, moves };
}

/** aula: one violet box, `width` by `height`, with its name above it, centered at `center`. */
export function aulaBox(
  center: m.Point,
  width = 2.4,
  height = 1.4,
): { group: m.Mobject; frame: m.Mobject; name: m.Mobject } {
  const b = kit.aula.box("aula", ENGINE, { width, height, fill: 0.16 });
  b.group.shift(m.sub(center, b.frame.getCenter()));
  return b;
}
