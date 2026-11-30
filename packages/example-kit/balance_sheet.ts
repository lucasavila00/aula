/** The balance sheet: two stacked columns on one floor, assets | liabilities, with equity
 * derived. Rows (bottom to top) come from `row(name, value, color)` or
 * `rowStyled(name, value, color, style)`. Styles:
 * - "solid": filled;
 * - "hole": a solid red outline with a faint red fill that keeps its height (a loss not
 *   yet recognised);
 * - "wiped": a solid red outline with a faint red fill (a claim that no longer exists);
 * - "outline": dashed in its own colour (a pending amount);
 * - "hidden": equity only, not drawn.
 * A name that starts with `_` has no label. You never set equity: the sheet draws it on
 * top of the liabilities as assets minus liabilities. When liabilities are more than
 * assets, a solid red shortfall sits on the assets, up to the liabilities line. A block
 * too thin for its label hides the label in place. */
import { m } from "@beff/lonim";

import { follower } from "./follow.ts";
import { ruler } from "./glyphs.ts";
import { DIM, EQUITY, INK, LOSS, LOSS_FILL, VIOLET } from "./palette.ts";

/** How a block is drawn (see the file comment). "hidden" is for the equity cap only. */
export type Style = "solid" | "hole" | "wiped" | "outline" | "hidden";

/** A column side: "a" (assets) or "l" (liabilities). */
export type Side = "a" | "l";

/** One row of a column, bottom to top. */
export interface Row {
  name: string;
  value: number;
  color: m.Color;
  style: Style;
}

const STYLES: readonly string[] = ["solid", "hole", "wiped", "outline", "hidden"];

const SIDES: readonly string[] = ["a", "l"];

function checkStyle(style: string, where: string): void {
  if (!STYLES.includes(style)) {
    m.fail("E-KIT-BLOCK-STYLE", `${where}: unknown block style "${style}"; use one of ${STYLES.join(", ")}`, {
      got: style,
      allowed: STYLES,
    });
  }
}

function checkSide(side: string, where: string): void {
  if (!SIDES.includes(side)) {
    m.fail("E-KIT-SIDE", `${where}: unknown side "${side}"; use "a" (assets) or "l" (liabilities)`, {
      got: side,
      allowed: SIDES,
    });
  }
}

// A plain object with a string name and a number value.
function isRowShape(u: unknown): boolean {
  return (
    typeof u === "object" &&
    u !== null &&
    "name" in u &&
    typeof u.name === "string" &&
    "value" in u &&
    typeof u.value === "number"
  );
}

// Copies rows (the sheet keeps its own rows, like Rust's `toVec`) and checks them.
function copyRows(rows: readonly Row[], where: string): Row[] {
  const given: unknown = rows;
  if (!Array.isArray(given)) {
    m.fail("E-KIT-ROWS", `${where}: rows must be an array of row(...) objects; got ${typeof given}`);
  }
  return rows.map((r) => {
    if (!isRowShape(r)) {
      m.fail(
        "E-KIT-ROWS",
        `${where}: a row must be row(name, value, color) or rowStyled(...); got ${JSON.stringify(r)}`,
      );
    }
    checkStyle(r.style, where);
    return { name: r.name, value: r.value, color: r.color, style: r.style };
  });
}

// Rust `{v}` for an amount: integers without a decimal point.
function fmtG(v: number): string {
  if (v % 1 === 0 && Math.abs(v) < 1e15) {
    return Object.is(v, -0) ? "-0" : v.toFixed(0);
  }
  return String(v);
}

// Rust `iter().sum()` of f64 starts at -0.0.
function total(rows: readonly Row[]): number {
  return rows.reduce((acc, r) => acc + r.value, -0);
}

type Block = [key: string, block: m.Mobject];

interface SheetState {
  unit: number;
  colW: number;
  gap: number;
  values: boolean;
  labelSize: number;
  cx: number;
  cy: number;
  base: number;
  columns: [number, number];
  assets: Row[];
  liabilities: Row[];
  equityStyle: Style;
  equityName: string;
  shortfallName: string;
  equityColor: m.Color;
  limit: [ratio: number, name: string, across: boolean] | null;
  blocks: Block[];
}

function equityOf(st: SheetState): number {
  return total(st.assets) - total(st.liabilities);
}

function get(st: SheetState, key: string): m.Mobject | null {
  const found = st.blocks.find((b) => b[0] === key);
  return found ? found[1] : null;
}

function makeBlock(
  st: SheetState,
  x: number,
  y0: number,
  name: string,
  value: number,
  color: m.Color,
  style: Style,
  show: boolean,
): m.Mobject {
  const h = Math.max(value * st.unit, 0.001);
  const filled = style === "solid";
  const pending = style === "outline";
  const edge = filled || pending ? color : LOSS;
  const fill = filled ? 0.32 : pending ? 0.0 : LOSS_FILL;
  const rect = m
    .Rectangle({ width: st.colW, height: h })
    .setStroke(edge, { width: 2.5, opacity: pending ? 0.0 : 1.0 })
    .setFill(edge, { opacity: fill })
    .moveTo([x, y0 + h / 2.0]);
  const outline = m.DashedVMobject(
    m.Rectangle({ width: st.colW, height: h }).setStroke(edge, { width: 2.5, opacity: 1.0 }).moveTo(rect),
    { numDashes: 36 },
  );
  // Only a pending amount is dashed; a measured loss is solid.
  outline.setStroke({ opacity: pending ? 1.0 : 0.0 });
  const text = name.replace(/^_+/, "");
  const content = st.values ? `${text}  ${fmtG(value)}` : text;
  const label = m
    .Text(content, { fontSize: st.labelSize, color: filled ? INK : edge })
    .fitWidth(st.colW - 0.2)
    .moveTo(rect);
  if (h < label.height + 0.12 || name.startsWith("_") || value <= 0.0) {
    // Too thin to hold its name: the label stays inside and hides.
    label.setOpacity(0.0);
  }
  const group = m.VGroup(rect, outline, label);
  if (!show) {
    group.setOpacity(0.0);
  }
  return group;
}

function build(st: SheetState): Block[] {
  const [left, right] = st.columns;
  const out: Block[] = [];
  let y = st.base;
  for (const r of st.assets) {
    out.push([r.name, makeBlock(st, left, y, r.name, r.value, r.color, r.style, true)]);
    y += r.value * st.unit;
  }
  const assetTop = y;
  y = st.base;
  for (const r of st.liabilities) {
    out.push([r.name, makeBlock(st, right, y, r.name, r.value, r.color, r.style, true)]);
    y += r.value * st.unit;
  }
  const equity = equityOf(st);
  const hidden = st.equityStyle === "hidden";
  const style = hidden ? "solid" : st.equityStyle;
  out.push(["equity", makeBlock(st, right, y, st.equityName, Math.max(equity, 0.0), st.equityColor, style, !hidden)]);
  out.push([
    "shortfall",
    makeBlock(st, left, assetTop, st.shortfallName, Math.max(-equity, 0.0), LOSS, "hole", equity < 0.0),
  ]);
  if (st.limit !== null) {
    const [ratio, name, across] = st.limit;
    const ly = st.base + ratio * total(st.assets) * st.unit;
    const half = st.colW / 2.0 + 0.15;
    const end = across ? right : left;
    const l = m.Line([left - half, ly], [end + half, ly]).setStroke(VIOLET, { width: 3.0, opacity: 1.0 });
    const label = m.Text(name, { fontSize: 17.0, color: VIOLET }).nextTo(l, m.LEFT, { buff: 0.1 });
    if (name.length === 0) {
      label.setOpacity(0.0);
    }
    out.push(["limit", m.VGroup(l, label)]);
  }
  return out;
}

// "unbalanced" or "gap" problems of the drawn columns, or null for a valid sheet.
function sheetProblem(st: SheetState): string | null {
  const tops: number[] = [];
  const problems: string[] = [];
  for (const x of st.columns) {
    const spans: [number, number][] = [];
    for (const [, block] of st.blocks) {
      const rect = block.submobjects[0]!;
      let shown = Math.max(rect.getFillOpacity(), rect.getStrokeOpacity());
      for (const d of block.submobjects[1]!.getFamily()) {
        if (d.hasPoints()) {
          shown = Math.max(shown, d.getStrokeOpacity());
        }
      }
      if (shown > 0.05 && rect.height > 0.01 && Math.abs(rect.getX() - x) < st.colW / 2.0) {
        spans.push([rect.bottom(), rect.top()]);
      }
    }
    if (spans.length === 0) {
      return null;
    }
    const sorted = spans.toSorted((a, b) => (a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1]));
    for (let i = 0; i + 1 < sorted.length; i++) {
      if (sorted[i + 1]![0] - sorted[i]![1] > 0.08) {
        problems.push("has a gap in a column");
      }
    }
    tops.push(sorted[sorted.length - 1]![1]);
  }
  const [a, b] = tops;
  if (a !== undefined && b !== undefined && Math.abs(a - b) > 0.08) {
    problems.push(`is unbalanced (column tops differ by ${Math.abs(a - b).toFixed(2)})`);
  }
  const unique = [...new Set(problems)];
  return unique.length > 0 ? unique.join("; ") : null;
}

// The value of row `key` in `rows`, 0 if there is none.
function valueOf(rows: readonly Row[], key: string): number {
  const r = rows.find((e) => e.name === key);
  return r === undefined ? 0.0 : r.value;
}

/** A solid row `{name, value, color, style: "solid"}` (`name` with a `_` prefix: no label). */
export function row(name: string, value: number, color: m.Color): Row {
  return { name, value, color, style: "solid" };
}

/**
 * A row with a style: "solid", "hole" (unrecognised loss), "wiped" (gone claim) or
 * "outline" (pending, dashed). A row in another colour: `{...r, color: ASSET}`.
 */
export function rowStyled(name: string, value: number, color: m.Color, style: Style): Row {
  checkStyle(style, "rowStyled");
  if (style === "hidden") {
    m.fail(
      "E-KIT-BLOCK-STYLE",
      `rowStyled: "hidden" is for the equity cap only; use one of solid, hole, wiped, outline`,
    );
  }
  return { name, value, color, style };
}

export interface BalanceSheetOptions {
  /** Height per amount. */
  unit: number;
  center: m.Point;
  /** The column width. */
  width: number;
  /** The gap between the columns. */
  gap: number;
  /** Labels show the amounts. */
  values: boolean;
  labelSize: number;
  /** "assets" and "claims" under the floor. */
  headers: boolean;
  /** The style of the equity cap ("hidden": not drawn). */
  equityStyle: Style;
  equityName: string;
  shortfallName: string;
  equityColor: m.Color;
}

const BALANCE_SHEET: BalanceSheetOptions = {
  unit: 0.045,
  center: [0.0, -0.3],
  width: 2.1,
  gap: 0.35,
  values: false,
  labelSize: 20.0,
  headers: true,
  equityStyle: "solid",
  equityName: "equity",
  shortfallName: "shortfall",
  equityColor: EQUITY,
};

/** A change for `to`: null keeps a side or the style. */
export interface BalanceSheetChange {
  assets: Row[] | null;
  liabilities: Row[] | null;
  equityStyle: Style | null;
  /** Animates only these block keys (the others stay, so a story can be staged). */
  only: string[] | null;
  /** These keys arrive with their labels hidden (show them later by animating
   * `sheet.block(key).submobjects[2]`). */
  quiet: string[];
}

const TO: BalanceSheetChange = {
  assets: null,
  liabilities: null,
  equityStyle: null,
  only: null,
  quiet: [],
};

/** What `cancel` needs of the other sheet. */
interface Counterparty {
  rows(side: Side): Row[];
  to(change: Partial<BalanceSheetChange>): m.Animation[];
}

/**
 * A balance sheet with `assets` and `liabilities` rows (bottom to top) drawn at once.
 * Children: floor line, headers group, then one block per key (each a group: rect,
 * dashed outline, label). Methods: equity(), x(side), top(side), span(name),
 * point(name, direction), rows(side), block(key), to(change), limit(ratio, name,
 * across), floor(), snapshot(), withdraw(keys, change, shift, carriers), base(),
 * colW(), unit(), total(side), cushionRuler(offset, color), cancel(other,
 * assetKey, liabilityKey), recolor(key, name, color), detach(key), attach(key,
 * block), problem(). A side is "a" (assets) or "l" (liabilities).
 */
export function BalanceSheet(
  assets: readonly Row[],
  liabilities: readonly Row[],
  given: Partial<BalanceSheetOptions> = {},
) {
  const o = { ...BALANCE_SHEET, ...given };
  checkStyle(o.equityStyle, "BalanceSheet");
  const [cx, cy] = o.center;
  const left = cx - (o.width + o.gap) / 2.0;
  const right = cx + (o.width + o.gap) / 2.0;
  const base = cy - 2.2;
  const headers = o.headers
    ? m.VGroup(
        m.Text("assets", { fontSize: 17.0, color: DIM }).moveTo([left, base - 0.3]),
        m.Text("claims", { fontSize: 17.0, color: DIM }).moveTo([right, base - 0.3]),
      )
    : m.VGroup();
  const floor = m.Line([left - o.width / 2.0 - 0.15, base], [right + o.width / 2.0 + 0.15, base]).setStroke(DIM, {
    width: 2.0,
    opacity: 1.0,
  });
  const st: SheetState = {
    unit: o.unit,
    colW: o.width,
    gap: o.gap,
    values: o.values,
    labelSize: o.labelSize,
    cx,
    cy,
    base,
    columns: [left, right],
    assets: copyRows(assets, "BalanceSheet assets"),
    liabilities: copyRows(liabilities, "BalanceSheet liabilities"),
    equityStyle: o.equityStyle,
    equityName: o.equityName,
    shortfallName: o.shortfallName,
    equityColor: o.equityColor,
    limit: null,
    blocks: [],
  };
  const group = m.VGroup(floor, headers);
  const blocks = build(st);
  for (const [, b] of blocks) {
    group.add(b);
  }
  st.blocks = blocks;
  // A recap scales and moves the drawing: the numbers follow the floor.
  const sync = follower(floor, (scale, old, nw) => {
    const place = (x: number, y: number): m.Point => [(x - old[0]) * scale + nw[0], (y - old[1]) * scale + nw[1]];
    [st.cx, st.cy] = place(st.cx, st.cy);
    st.base = place(0.0, st.base)[1];
    st.columns = [place(st.columns[0], 0.0)[0], place(st.columns[1], 0.0)[0]];
    st.unit *= scale;
    st.colW *= scale;
    st.gap *= scale;
    st.labelSize *= scale;
  });
  group.setCheck(() => {
    sync();
    const p = sheetProblem(st);
    return p === null ? null : `balance sheet ${p}`;
  });

  const x = (side: Side): number => {
    sync();
    checkSide(side, "BalanceSheet.x");
    return side === "a" ? st.columns[0] : st.columns[1];
  };

  const span = (name: string): [number, number] => {
    sync();
    for (const rows of [st.assets, st.liabilities]) {
      let y = st.base;
      for (const r of rows) {
        if (r.name === name) {
          return [y, y + r.value * st.unit];
        }
        y += r.value * st.unit;
      }
    }
    if (name === "equity") {
      const y = st.base + total(st.liabilities) * st.unit;
      return [y, y + Math.max(equityOf(st), 0.0) * st.unit];
    }
    const allowed = [...st.assets, ...st.liabilities].map((r) => r.name).concat(["equity"]);
    return m.fail(
      "E-KIT-UNKNOWN-ROW",
      `BalanceSheet.span: no row "${name}" on the balance sheet; rows: ${allowed.join(", ")}`,
      { got: name, allowed },
    );
  };

  const rows = (side: Side): Row[] => {
    checkSide(side, "BalanceSheet.rows");
    return copyRows(side === "a" ? st.assets : st.liabilities, "BalanceSheet.rows");
  };

  const block = (key: string): m.Mobject => {
    const b = get(st, key);
    if (b === null) {
      const allowed = st.blocks.map((e) => e[0]);
      return m.fail(
        "E-KIT-UNKNOWN-BLOCK",
        `BalanceSheet.block: no block "${key}" on the balance sheet; blocks: ${allowed.join(", ")}`,
        { got: key, allowed },
      );
    }
    return b;
  };

  const to = (change: Partial<BalanceSheetChange>): m.Animation[] => {
    sync();
    const c = { ...TO, ...change };
    if (c.assets !== null) {
      st.assets = copyRows(c.assets, "BalanceSheet.to assets");
    }
    if (c.liabilities !== null) {
      st.liabilities = copyRows(c.liabilities, "BalanceSheet.to liabilities");
    }
    if (c.equityStyle !== null) {
      checkStyle(c.equityStyle, "BalanceSheet.to");
      st.equityStyle = c.equityStyle;
    }
    const wanted = (key: string): boolean => c.only === null || c.only.includes(key);
    const anims: m.Animation[] = [];
    for (const [key, target] of build(st)) {
      if (!wanted(key)) {
        continue;
      }
      let current = get(st, key);
      if (current === null) {
        const start = target.copy().setOpacity(0.0);
        start.stretch(0.001, 1, { aboutEdge: m.DOWN });
        st.blocks.push([key, start]);
        group.add(start);
        current = start;
      }
      if (c.quiet.includes(key)) {
        target.submobjects[2]!.setOpacity(0.0);
      }
      anims.push(m.Transform(current, target));
    }
    const present = [...st.assets, ...st.liabilities].map((r) => r.name);
    present.push("equity", "shortfall");
    if (st.limit !== null) {
      present.push("limit");
    }
    for (const [key, b] of st.blocks) {
      if (!present.includes(key) && wanted(key)) {
        // A dropped row collapses where it stands.
        anims.push(b.animate.setOpacity(0.0).stretchToFitHeight(0.001, { aboutEdge: m.DOWN }));
      }
    }
    return anims;
  };

  const detach = (key: string): m.Mobject => {
    const b = block(key);
    st.blocks = st.blocks.filter((e) => e[0] !== key);
    st.assets = st.assets.filter((r) => r.name !== key);
    st.liabilities = st.liabilities.filter((r) => r.name !== key);
    group.remove(b);
    return b;
  };

  return m.component("BalanceSheet", group, {
    /** The group of the sheet. */
    mob(): m.Mobject {
      return group;
    },
    /** Assets minus liabilities. */
    equity(): number {
      return equityOf(st);
    },
    /** Column centre x: side "a" (assets) or "l" (liabilities). */
    x,
    /** Top of a column now (equity included on the right): side "a" or "l". */
    top(side: Side): number {
      sync();
      checkSide(side, "BalanceSheet.top");
      const a = total(st.assets);
      const l = total(st.liabilities);
      return st.base + (side === "a" ? a : Math.max(a, l)) * st.unit;
    },
    /** `[bottom, top]` of a row now; "equity" works too. */
    span,
    /** A point on a row's rectangle now: the centre (`ORIGIN`), or an edge or corner
     * (`UP`, `DR`, ...). */
    point(name: string, direction: m.Point): m.Point {
      const side = st.assets.some((r) => r.name === name) ? "a" : "l";
      const [y0, y1] = span(name);
      return [x(side) + (direction[0] * st.colW) / 2.0, (y0 + y1) / 2.0 + (direction[1] * (y1 - y0)) / 2.0];
    },
    /** The current rows of side "a" or "l" (copies), to restore later with `to`. */
    rows,
    /** The block of `key` (a group: rect, dashed outline, label). Keys are row names,
     * "equity", "shortfall" and "limit". */
    block,
    /** Animations (an array) to a new state: new rows grow from their place, removed
     * rows collapse. Equity still comes from the rows. */
    to,
    /** Animations that draw the violet limit line at `ratio` of the asset value, over the
     * assets column or, with `across`, over both columns; `name` labels it ("" for none). */
    limit(ratio: number, name: string, across: boolean): m.Animation[] {
      st.limit = [ratio, name, across];
      return to({ only: ["limit"] });
    },
    /** The floor line. */
    floor(): m.Mobject {
      return group.submobjects[0]!;
    },
    /** `[assets, liabilities, equityStyle]` now, to restore later with `to`. */
    snapshot(): [Row[], Row[], Style] {
      return [copyRows(st.assets, "snapshot"), copyRows(st.liabilities, "snapshot"), st.equityStyle];
    },
    /** Coupled departure: the `keys` blocks (and `carriers`, Mobjects that pull them) move
     * by `shift` and fade while the sheet moves to `change` (as in `to`), so every frame
     * balances. Returns `[gone, anims]`: the departed blocks as a group (remove it and the
     * carriers after the move) and the animations. Takes the blocks off the sheet now:
     * call it when the move plays. */
    withdraw(
      keys: readonly string[],
      change: Partial<BalanceSheetChange>,
      shift: m.Point,
      carriers: readonly m.Mobject[],
    ): [m.Mobject, m.Animation[]] {
      const gone = m.VGroup(...keys.map((key) => detach(key)));
      const movers = m.VGroup(gone, ...carriers);
      const anims: m.Animation[] = [movers.animate.shift(shift).setOpacity(0.0)];
      return [gone, anims.concat(to(change))];
    },
    /** The floor y. */
    base(): number {
      sync();
      return st.base;
    },
    /** The column width. */
    colW(): number {
      sync();
      return st.colW;
    },
    /** Units of height per amount. */
    unit(): number {
      sync();
      return st.unit;
    },
    /** The sum of one side's rows: "a" or "l". */
    total(side: Side): number {
      return total(rows(side));
    },
    /** A ruler (`ruler`) that measures the equity cap now, `offset` to the right of the
     * right-hand column (usual: 0.35, EQUITY). */
    cushionRuler(offset: number, color: m.Color): m.Mobject {
      const [y0, y1] = span("equity");
      return ruler(y0, y1, x("l") + st.colW / 2.0 + offset, color, 0.14);
    },
    /** Animations: this sheet's `assetKey` (a claim on `other`) and `other`'s
     * `liabilityKey` both shrink by the smaller amount; a row at zero goes. */
    cancel(other: Counterparty, assetKey: string, liabilityKey: string): m.Animation[] {
      const amount = Math.min(valueOf(rows("a"), assetKey), valueOf(other.rows("l"), liabilityKey));
      const cut = (rs: Row[], key: string): Row[] => {
        const out: Row[] = [];
        for (const r of rs) {
          if (r.name === key) {
            r.value -= amount;
            if (r.value <= 1e-9) {
              continue;
            }
          }
          out.push(r);
        }
        return out;
      };
      const mine = cut(rows("a"), assetKey);
      const theirs = cut(other.rows("l"), liabilityKey);
      return to({ assets: mine }).concat(other.to({ liabilities: theirs }));
    },
    /** Animations that rename or recolour one block in place, with the same height
     * (reserves become bills). `name` or `color` null keeps it. */
    recolor(key: string, name: string | null, color: m.Color | null): m.Animation[] {
      const nm = name ?? key;
      for (const r of [...st.assets, ...st.liabilities]) {
        if (r.name === key) {
          r.name = nm;
          if (color !== null) {
            r.color = color;
          }
        }
      }
      for (const e of st.blocks) {
        if (e[0] === key) {
          e[0] = nm;
        }
      }
      return to({ only: [nm] });
    },
    /** Removes the block of `key` (and its row) from the sheet and returns it; the
     * caller adds it to the chapter. */
    detach,
    /** Gives a detached block back; the next `to` that lists its row moves it back. */
    attach(key: string, b: m.Mobject): void {
      st.blocks.push([key, b]);
      group.add(b);
    },
    /** The balance audit now: "balance sheet has a gap ..."/"... is unbalanced ...", or
     * null for a valid picture (the lint calls the same check at each still). */
    problem(): string | null {
      const p = sheetProblem(st);
      return p === null ? null : `balance sheet ${p}`;
    },
  });
}

/** A balance sheet component (`BalanceSheet(...)`). */
export type BalanceSheet = ReturnType<typeof BalanceSheet>;
