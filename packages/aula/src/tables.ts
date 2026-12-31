// Manim CE's tables and matrices: Table, MathTable, MobjectTable, IntegerTable, DecimalTable,
// Matrix, DecimalMatrix, IntegerMatrix, MobjectMatrix, matrixToTexString, matrixToMobject and
// getDetText.
import { engine } from "./run-engine.ts";
import {
  type Animation,
  type DecimalNumberOptions,
  type StyleOptions,
  type TexOptions,
  BLACK,
  DecimalNumber,
  Integer,
  LEFT,
  MathTex,
  Mobject,
  PURE_YELLOW,
  RIGHT,
  Tex,
  VGroup,
  raw,
  wrap,
  wrong,
} from "./engine.ts";
import type { Color, Point, MobjectHandle } from "aula-engine";
import { AnimationGroup, Create, FadeIn, Write } from "./animations.ts";
import { BackgroundRectangle, Polygon } from "./geometry.ts";

import { type ParagraphOptions, Paragraph } from "./text-layouts.ts";

/** An entry of a table or a matrix: a string, a number or a mobject. */
export type Entry = string | number | Mobject;

/** The options of an entry that `elementToMobject` of the author makes: those of any text, formula
 * or number. */
export type ElementConfig = ParagraphOptions & TexOptions & DecimalNumberOptions;

/** Manim's `element_to_mobject`: makes the mobject of an entry, with `elementToMobjectConfig`. */
export type ElementToMobject<Config> = {
  bivariance(item: Entry, config: Config): Mobject;
}["bivariance"];

/** The function that makes the entries, when it is not the one of the table: it takes the options
 * of any entry. */
interface OwnEntries {
  elementToMobject: ElementToMobject<ElementConfig>;
}

/** Puts `rect` behind the other submobjects of `mob` (Manim `add_to_back`). */
function addToBack(mob: Mobject, rect: Mobject): void {
  const children = mob.submobjects;
  mob.remove(...children);
  mob.add(rect, ...children);
}

/** Manim's `add_background_rectangle`: a BackgroundRectangle behind `mob`. */
function addBackground(mob: Mobject, color: Color): void {
  addToBack(mob, BackgroundRectangle(mob, { color }));
}

/** The options of the grid of a Table (Manim's `arrange_in_grid` keyword arguments). */
export interface GridConfig {
  /** The edge or corner of each cell that its entry goes to (default the center). */
  cellAlignment?: Point | null | undefined;
  /** One letter for each row: `"u"` (up), `"c"` (center) or `"d"` (down). */
  rowAlignments?: string | null | undefined;
  /** One letter for each column: `"l"` (left), `"c"` (center) or `"r"` (right). */
  colAlignments?: string | null | undefined;
  /** The height of each row; undefined gives the tallest entry. */
  rowHeights?: readonly (number | undefined | null)[] | null | undefined;
  /** The width of each column; undefined gives the widest entry. */
  colWidths?: readonly (number | undefined | null)[] | null | undefined;
}

/** The style options as the engine's record. */
function styleOptionsRecord(style: StyleOptions) {
  return {
    ...(style.color == null ? {} : { color: style.color }),
    ...(style.fillColor == null ? {} : { fillColor: style.fillColor }),
    ...(style.fillOpacity == null ? {} : { fillOpacity: style.fillOpacity }),
    ...(style.strokeColor == null ? {} : { strokeColor: style.strokeColor }),
    ...(style.strokeWidth == null ? {} : { strokeWidth: style.strokeWidth }),
    ...(style.strokeOpacity == null ? {} : { strokeOpacity: style.strokeOpacity }),
  };
}

/** The options of Table (Manim's keyword arguments). */
export interface TableOptions<Config> {
  rowLabels?: readonly Mobject[] | null | undefined;
  colLabels?: readonly Mobject[] | null | undefined;
  topLeftEntry?: Mobject | null | undefined;
  vBuff?: number | null | undefined;
  hBuff?: number | null | undefined;
  includeOuterLines?: boolean | null | undefined;
  includeInnerLines?: boolean | null | undefined;
  addBackgroundRectanglesToEntries?: boolean | null | undefined;
  entriesBackgroundColor?: Color | null | undefined;
  includeBackgroundRectangle?: boolean | null | undefined;
  backgroundRectangleColor?: Color | null | undefined;
  elementToMobject?: ElementToMobject<Config> | null | undefined;
  /** The options that `elementToMobject` gets for each entry. */
  elementToMobjectConfig?: Config | null | undefined;
  arrangeInGridConfig?: GridConfig | null | undefined;
  lineConfig?: StyleOptions | null | undefined;
}

/** What Table keeps besides its node. */
interface TableParts {
  mobTable: Mobject[][];
  elements: Mobject;
  elementsWithoutLabels: Mobject;
  rowLabels: readonly Mobject[] | undefined | null;
  colLabels: readonly Mobject[] | undefined | null;
  topLeftEntry: Mobject | undefined | null;
  colDim: number;
  horizontalLines: Mobject;
  verticalLines: Mobject;
  backgrounds: Map<Mobject, Mobject>;
}

/** A table: Manim's `Table`. Rows and columns count from 1, labels included. */
export class TableMobject extends Mobject {
  hBuff: number;
  vBuff: number;
  readonly #p: TableParts;

  constructor(handle: MobjectHandle, parts: TableParts, hBuff: number, vBuff: number) {
    super(handle);
    this.#p = parts;
    this.hBuff = hBuff;
    this.vBuff = vBuff;
  }
  /** The entries, labels included (Manim `elements`). */
  get elements(): Mobject {
    return this.#p.elements;
  }
  /** The grid of entries, labels included (Manim `mob_table`). */
  get mobTable(): Mobject[][] {
    return this.#p.mobTable;
  }
  getHorizontalLines(): Mobject {
    return this.#p.horizontalLines;
  }
  getVerticalLines(): Mobject {
    return this.#p.verticalLines;
  }
  /** One VGroup for each column. */
  getColumns(): Mobject {
    const t = this.#p.mobTable;
    return VGroup((t[0] ?? []).map((_, j) => VGroup(t.flatMap((row) => row[j] ?? []))));
  }
  /** One VGroup for each row. */
  getRows(): Mobject {
    return VGroup(this.#p.mobTable.map((row) => VGroup(row)));
  }
  setColumnColors(...colors: Color[]): this {
    this.getColumns().submobjects.forEach((c, i) => colors[i] != null && c.setColor(colors[i]));
    return this;
  }
  setRowColors(...colors: Color[]): this {
    this.getRows().submobjects.forEach((r, i) => colors[i] != null && r.setColor(colors[i]));
    return this;
  }
  /** All the entries with the labels, or the entry at `pos` (`[row, column]`, from 1). */
  getEntries(pos?: readonly [number, number] | null | undefined): Mobject {
    if (pos == null) return this.#p.elements;
    const width = this.#p.mobTable[0]?.length ?? 0;
    const noCorner = this.#p.rowLabels != null && this.#p.colLabels != null && this.#p.topLeftEntry == null;
    const index = width * (pos[0] - 1) + pos[1] - (noCorner ? 2 : 1);
    return this.#p.elements.submobjects[index] ?? wrong("getEntries", `the table has no entry at [${pos.join(", ")}]`);
  }
  /** The entries without the labels, or the one at `pos` (`[row, column]`, from 1). */
  getEntriesWithoutLabels(pos?: readonly [number, number] | null | undefined): Mobject {
    if (pos == null) return this.#p.elementsWithoutLabels;
    const index = this.#p.colDim * (pos[0] - 1) + pos[1] - 1;
    const entry = this.#p.elementsWithoutLabels.submobjects[index];
    return entry ?? wrong("getEntriesWithoutLabels", `the table has no entry at [${pos.join(", ")}]`);
  }
  getRowLabels(): Mobject {
    return VGroup(this.#p.rowLabels ?? []);
  }
  getColLabels(): Mobject {
    return VGroup(this.#p.colLabels ?? []);
  }
  /** The top-left entry, the column labels and the row labels. */
  getLabels(): Mobject {
    const { topLeftEntry, colLabels: colLabelsValue, rowLabels: rowLabelsValue } = this.#p;
    const colLabels = colLabelsValue ?? [];
    const rowLabels = rowLabelsValue ?? [];
    return VGroup(topLeftEntry ?? [], colLabels, rowLabels);
  }
  /** A BackgroundRectangle behind each entry. */
  addBackgroundToEntries(color: Color = BLACK): this {
    for (const mob of this.getEntries()) addBackground(mob, color);
    return this;
  }
  /** The rectangle of the cell at `pos` (`[row, column]`, from 1), with half the buffs around the
   * entries, as a Polygon with the style options. */
  getCell(pos: readonly [number, number] = [1, 1], opts: StyleOptions = {}): Mobject {
    const cells = this.#p.mobTable.flat().map(raw);
    const rowLengths = Uint32Array.from(this.#p.mobTable, (row) => row.length);
    const corners = engine().tableCell(cells, rowLengths, [pos[0], pos[1]], this.hBuff, this.vBuff);
    return Polygon(...corners, opts);
  }
  /** A BackgroundRectangle on the cell at `pos`, in `color` (Manim's `PURE_YELLOW`). */
  getHighlightedCell(
    pos: readonly [number, number] = [1, 1],
    color: Color = PURE_YELLOW,
    opts: { fillOpacity?: number | null | undefined; buff?: number | null | undefined } = {},
  ): Mobject {
    return BackgroundRectangle(this.getCell(pos), { color, ...opts });
  }
  /** Puts `getHighlightedCell(pos, color)` behind the table. */
  addHighlightedCell(
    pos: readonly [number, number] = [1, 1],
    color: Color = PURE_YELLOW,
    opts: { fillOpacity?: number | null | undefined; buff?: number | null | undefined } = {},
  ): this {
    const cell = this.getHighlightedCell(pos, color, opts);
    addToBack(this, cell);
    this.#p.backgrounds.set(this.getEntries(pos), cell);
    return this;
  }
  /** Draws the lines, then the entries, the labels and the highlighted cells, one after the
   * other by `lagRatio` (Manim `Table.create`). */
  create(
    opts: {
      lagRatio?: number | null | undefined;
      lineAnimation?: ((m: Mobject) => Animation) | null | undefined;
      labelAnimation?: ((m: Mobject) => Animation) | null | undefined;
      elementAnimation?: ((m: Mobject) => Animation) | null | undefined;
      entryAnimation?: ((m: Mobject) => Animation) | null | undefined;
    } = {},
  ): Animation {
    const {
      lagRatio: lagRatioValue,
      lineAnimation: lineAnimationValue,
      labelAnimation: labelAnimationValue,
      elementAnimation: elementAnimationValue,
      entryAnimation: entryAnimationValue,
    } = opts;
    const lagRatio = lagRatioValue ?? 1;
    const lineAnimation = lineAnimationValue ?? ((m: Mobject) => Create(m));
    const labelAnimation = labelAnimationValue ?? ((m: Mobject) => Write(m));
    const elementAnimation = elementAnimationValue ?? ((m: Mobject) => Create(m));
    const entryAnimation = entryAnimationValue ?? ((m: Mobject) => FadeIn(m));
    const animations = [
      lineAnimation(VGroup(this.#p.verticalLines, this.#p.horizontalLines)),
      elementAnimation(this.#p.elementsWithoutLabels),
    ];
    const labels = this.getLabels();
    if (labels.length > 0) animations.push(labelAnimation(labels));
    for (const entry of this.#p.elementsWithoutLabels) {
      const bg = this.#p.backgrounds.get(entry);
      if (bg != null) animations.push(entryAnimation(bg));
    }
    return AnimationGroup(...animations, { lagRatio });
  }
  /** Scales the table and its buffs. With `scaleStroke`, the stroke widths scale too. */
  override scale(
    scaleFactor: number,
    opts: {
      aboutPoint?: Point | null | undefined;
      aboutEdge?: Point | null | undefined;
      scaleStroke?: boolean | null | undefined;
    } = {},
  ): this {
    const { scaleStroke: scaleStrokeValue, ...rest } = opts;
    const scaleStroke = scaleStrokeValue ?? false;
    this.hBuff *= scaleFactor;
    this.vBuff *= scaleFactor;
    super.scale(scaleFactor, rest);
    if (scaleStroke) for (const m of this.getFamily()) m.setStroke({ width: m.getStrokeWidth() * scaleFactor });
    return this;
  }
  override copy(): TableMobject {
    return new TableMobject(raw(this).copy(), this.#p, this.hBuff, this.vBuff);
  }
}

function entryText<Config>(make: (s: string, c: Config) => Mobject): ElementToMobject<Config> {
  return (i, c) => (i instanceof Mobject ? i : make(String(i), c));
}

/** Manim's `Table(table, opts)`: each entry becomes `elementToMobject(entry, elementToMobjectConfig)`
 * (a `Paragraph` by default), in a grid with lines between the rows and the columns. */
export function Table(
  table: readonly (readonly Entry[])[],
  opts: TableOptions<ElementConfig> & OwnEntries,
): TableMobject;
export function Table(
  table: readonly (readonly Entry[])[],
  opts?: TableOptions<ParagraphOptions> | null | undefined,
): TableMobject;
export function Table(
  table: readonly (readonly Entry[])[],
  opts?: TableOptions<ElementConfig> | null | undefined,
): TableMobject {
  const {
    rowLabels,
    colLabels,
    topLeftEntry,
    vBuff: vBuffValue,
    hBuff: hBuffValue,
    includeOuterLines: includeOuterLinesValue,
    includeInnerLines: includeInnerLinesValue,
    addBackgroundRectanglesToEntries: addBackgroundRectanglesToEntriesValue,
    entriesBackgroundColor: entriesBackgroundColorValue,
    includeBackgroundRectangle: includeBackgroundRectangleValue,
    backgroundRectangleColor: backgroundRectangleColorValue,
    elementToMobject: elementToMobjectValue,
    elementToMobjectConfig: elementToMobjectConfigValue,
    arrangeInGridConfig: arrangeInGridConfigValue,
    lineConfig: lineConfigValue,
  } = opts ?? {};
  const addBackgroundRectanglesToEntries = addBackgroundRectanglesToEntriesValue ?? false;
  const entriesBackgroundColor = entriesBackgroundColorValue ?? BLACK;
  const includeBackgroundRectangle = includeBackgroundRectangleValue ?? false;
  const backgroundRectangleColor = backgroundRectangleColorValue ?? BLACK;
  const elementToMobject = elementToMobjectValue ?? entryText((s, c) => Paragraph(s, c));
  const elementToMobjectConfig = elementToMobjectConfigValue ?? {};
  const arrangeInGridConfig = arrangeInGridConfigValue ?? {};
  const lineConfig = lineConfigValue ?? {};
  const colDim = table[0]?.length ?? 0;
  const originalRowLengths = Uint32Array.from(table, (row) => row.length);
  const mobTable = table.map((row) => row.map((item) => elementToMobject(item, elementToMobjectConfig)));
  const withoutLabels = mobTable.flat();
  const rows = rowLabels == null || rowLabels.length === 0 ? undefined : rowLabels;
  const cols = colLabels == null || colLabels.length === 0 ? undefined : colLabels;
  if (rows != null) rows.forEach((label, k) => mobTable[k]?.unshift(label));
  if (cols != null) mobTable.unshift(rows == null ? [...cols] : [topLeftEntry ?? VGroup(), ...cols]);
  const mobRowLengths = Uint32Array.from(mobTable, (row) => row.length);
  const [root, elementsHandle, withoutLabelsHandle, horizontalHandle, verticalHandle, hBuff, vBuff] = engine().table(
    mobTable.flat().map(raw),
    mobRowLengths,
    originalRowLengths,
    withoutLabels.map(raw),
    hBuffValue,
    vBuffValue,
    {
      cellAlignment: arrangeInGridConfig.cellAlignment,
      ...(arrangeInGridConfig.rowAlignments == null ? {} : { rowAlignments: arrangeInGridConfig.rowAlignments }),
      ...(arrangeInGridConfig.colAlignments == null ? {} : { colAlignments: arrangeInGridConfig.colAlignments }),
      ...(arrangeInGridConfig.rowHeights == null ? {} : { rowHeights: [...arrangeInGridConfig.rowHeights] }),
      ...(arrangeInGridConfig.colWidths == null ? {} : { colWidths: [...arrangeInGridConfig.colWidths] }),
    },
    includeOuterLinesValue,
    includeInnerLinesValue,
    styleOptionsRecord(lineConfig),
  );
  const elements = wrap(elementsHandle);
  const elementsWithoutLabels = wrap(withoutLabelsHandle);
  const parts: TableParts = {
    mobTable,
    elements,
    elementsWithoutLabels,
    rowLabels: rows,
    colLabels: cols,
    topLeftEntry,
    colDim,
    horizontalLines: wrap(horizontalHandle),
    verticalLines: wrap(verticalHandle),
    backgrounds: new Map(),
  };
  const t = new TableMobject(root, parts, hBuff, vBuff);
  if (addBackgroundRectanglesToEntries) t.addBackgroundToEntries(entriesBackgroundColor);
  if (includeBackgroundRectangle) addBackground(t, backgroundRectangleColor);
  return t;
}

/** A Table of `MathTex` entries (Manim `MathTable`). */
export function MathTable(
  table: readonly (readonly Entry[])[],
  opts: TableOptions<ElementConfig> & OwnEntries,
): TableMobject;
export function MathTable(
  table: readonly (readonly Entry[])[],
  opts?: TableOptions<TexOptions> | null | undefined,
): TableMobject;
export function MathTable(
  table: readonly (readonly Entry[])[],
  opts?: TableOptions<ElementConfig> | null | undefined,
): TableMobject {
  return Table(table, { elementToMobject: entryText((s, c) => MathTex(s, c)), ...opts });
}
/** A Table of mobjects as they are (Manim `MobjectTable`). */
export function MobjectTable(
  table: readonly (readonly Mobject[])[],
  opts: TableOptions<ElementConfig> & OwnEntries,
): TableMobject;
export function MobjectTable(
  table: readonly (readonly Mobject[])[],
  opts?: TableOptions<TexOptions> | null | undefined,
): TableMobject;
export function MobjectTable(
  table: readonly (readonly Mobject[])[],
  opts?: TableOptions<ElementConfig> | null | undefined,
): TableMobject {
  return Table(table, { elementToMobject: entryText((s) => Tex(s)), ...opts });
}
/** A Table of `Integer` entries (Manim `IntegerTable`). */
export function IntegerTable(
  table: readonly (readonly Entry[])[],
  opts: TableOptions<ElementConfig> & OwnEntries,
): TableMobject;
export function IntegerTable(
  table: readonly (readonly Entry[])[],
  opts?: TableOptions<DecimalNumberOptions> | null | undefined,
): TableMobject;
export function IntegerTable(
  table: readonly (readonly Entry[])[],
  opts?: TableOptions<ElementConfig> | null | undefined,
): TableMobject {
  return Table(table, { elementToMobject: numberEntry(Integer), ...opts });
}
/** A Table of `DecimalNumber` entries with one decimal place (Manim `DecimalTable`). */
export function DecimalTable(
  table: readonly (readonly Entry[])[],
  opts: TableOptions<ElementConfig> & OwnEntries,
): TableMobject;
export function DecimalTable(
  table: readonly (readonly Entry[])[],
  opts?: TableOptions<DecimalNumberOptions> | null | undefined,
): TableMobject;
export function DecimalTable(
  table: readonly (readonly Entry[])[],
  opts?: TableOptions<ElementConfig> | null | undefined,
): TableMobject {
  return Table(table, {
    elementToMobject: numberEntry(DecimalNumber),
    elementToMobjectConfig: { numDecimalPlaces: 1 },
    ...opts,
  });
}

function numberEntry(make: (n: number, o: DecimalNumberOptions) => Mobject): ElementToMobject<DecimalNumberOptions> {
  return (item, config) => (item instanceof Mobject ? item : make(Number(item), config));
}

/** The options of Matrix (Manim's keyword arguments). */
export interface MatrixOptions<Config> {
  vBuff?: number | null | undefined;
  hBuff?: number | null | undefined;
  bracketHBuff?: number | null | undefined;
  bracketVBuff?: number | null | undefined;
  addBackgroundRectanglesToEntries?: boolean | null | undefined;
  includeBackgroundRectangle?: boolean | null | undefined;
  elementToMobject?: ElementToMobject<Config> | null | undefined;
  /** The options that `elementToMobject` gets for each entry. */
  elementToMobjectConfig?: Config | null | undefined;
  elementAlignmentCorner?: Point | null | undefined;
  leftBracket?: string | null | undefined;
  rightBracket?: string | null | undefined;
  stretchBrackets?: boolean | null | undefined;
  bracketConfig?: { fontSize?: number | null | undefined; color?: Color | null | undefined } | null | undefined;
}

/** A matrix: Manim's `Matrix`. Its submobjects are the entries (one VGroup) and the brackets. */
export class MatrixMobject extends Mobject {
  readonly #mobMatrix: Mobject[][];
  readonly #elements: Mobject;
  readonly #brackets: Mobject;

  constructor(handle: MobjectHandle, mobMatrix: Mobject[][], elements: Mobject, brackets: Mobject) {
    super(handle);
    this.#mobMatrix = mobMatrix;
    this.#elements = elements;
    this.#brackets = brackets;
  }
  getColumns(): Mobject {
    const t = this.#mobMatrix;
    return VGroup((t[0] ?? []).map((_, j) => VGroup(t.flatMap((row) => row[j] ?? []))));
  }
  getRows(): Mobject {
    return VGroup(this.#mobMatrix.map((row) => VGroup(row)));
  }
  setColumnColors(...colors: Color[]): this {
    this.getColumns().submobjects.forEach((c, i) => colors[i] != null && c.setColor(colors[i]));
    return this;
  }
  setRowColors(...colors: Color[]): this {
    this.getRows().submobjects.forEach((r, i) => colors[i] != null && r.setColor(colors[i]));
    return this;
  }
  /** A BackgroundRectangle behind each entry. */
  addBackgroundToEntries(): this {
    for (const mob of this.#elements) addBackground(mob, BLACK);
    return this;
  }
  /** The entries as rows of mobjects (Manim `mob_matrix`). */
  getMobMatrix(): Mobject[][] {
    return this.#mobMatrix;
  }
  getEntries(): Mobject {
    return this.#elements;
  }
  /** The left and the right bracket. */
  getBrackets(): Mobject {
    return this.#brackets;
  }
  override copy(): MatrixMobject {
    return new MatrixMobject(raw(this).copy(), this.#mobMatrix, this.#elements, this.#brackets);
  }
}

/** Manim's `Matrix(matrix, opts)`: each entry is `elementToMobject(entry, elementToMobjectConfig)`
 * (a `MathTex` by default), between brackets that `\\left` and `\\right` draw. */
export function Matrix(
  matrix: readonly (readonly Entry[])[],
  opts: MatrixOptions<ElementConfig> & OwnEntries,
): MatrixMobject;
export function Matrix(
  matrix: readonly (readonly Entry[])[],
  opts?: MatrixOptions<TexOptions> | null | undefined,
): MatrixMobject;
export function Matrix(
  matrix: readonly (readonly Entry[])[],
  opts?: MatrixOptions<ElementConfig> | null | undefined,
): MatrixMobject {
  const {
    vBuff: vBuffValue,
    hBuff: hBuffValue,
    bracketHBuff: bracketHBuffValue,
    bracketVBuff: bracketVBuffValue,
    addBackgroundRectanglesToEntries: addBackgroundRectanglesToEntriesValue,
    includeBackgroundRectangle: includeBackgroundRectangleValue,
    elementToMobject: elementToMobjectValue,
    elementToMobjectConfig: elementToMobjectConfigValue,
    elementAlignmentCorner: elementAlignmentCornerValue,
    leftBracket: leftBracketValue,
    rightBracket: rightBracketValue,
    stretchBrackets: stretchBracketsValue,
    bracketConfig: bracketConfigValue,
  } = opts ?? {};
  const addBackgroundRectanglesToEntries = addBackgroundRectanglesToEntriesValue ?? false;
  const includeBackgroundRectangle = includeBackgroundRectangleValue ?? false;
  const elementToMobject = elementToMobjectValue ?? entryText((s, c) => MathTex(s, c));
  const elementToMobjectConfig = elementToMobjectConfigValue ?? {};
  const leftBracket = leftBracketValue ?? "[";
  const rightBracket = rightBracketValue ?? "]";
  const bracketConfig = bracketConfigValue ?? {};
  const mobMatrix = matrix.map((row) => row.map((item) => elementToMobject(item, elementToMobjectConfig)));
  const rowLengths = Uint32Array.from(mobMatrix, (row) => row.length);
  const [elementsHandle, height, n] = engine().matrixArrange(
    mobMatrix.flat().map(raw),
    rowLengths,
    hBuffValue,
    vBuffValue,
    elementAlignmentCornerValue,
  );
  const elements = wrap(elementsHandle);
  const empty = `\\begin{array}{c}${"\\quad \\\\".repeat(n)}\\end{array}`;
  const left = MathTex(`\\left${leftBracket}${empty}\\right.`, bracketConfig);
  const right = MathTex(`\\left.${empty}\\right${rightBracket}`, bracketConfig);
  const brackets = VGroup(left, right);
  const root = engine().matrixBrackets(
    raw(elements),
    raw(left),
    raw(right),
    raw(brackets),
    height,
    stretchBracketsValue,
    bracketVBuffValue,
    bracketHBuffValue,
  );
  const m = new MatrixMobject(root, mobMatrix, elements, brackets);
  if (addBackgroundRectanglesToEntries) m.addBackgroundToEntries();
  if (includeBackgroundRectangle) addBackground(m, BLACK);
  return m;
}

/** A Matrix of `DecimalNumber` entries with one decimal place (Manim `DecimalMatrix`). */
export function DecimalMatrix(
  matrix: readonly (readonly Entry[])[],
  opts: MatrixOptions<ElementConfig> & OwnEntries,
): MatrixMobject;
export function DecimalMatrix(
  matrix: readonly (readonly Entry[])[],
  opts?: MatrixOptions<DecimalNumberOptions> | null | undefined,
): MatrixMobject;
export function DecimalMatrix(
  matrix: readonly (readonly Entry[])[],
  opts?: MatrixOptions<ElementConfig> | null | undefined,
): MatrixMobject {
  return Matrix(matrix, {
    elementToMobject: numberEntry(DecimalNumber),
    elementToMobjectConfig: { numDecimalPlaces: 1 },
    ...opts,
  });
}
/** A Matrix of `Integer` entries (Manim `IntegerMatrix`). */
export function IntegerMatrix(
  matrix: readonly (readonly Entry[])[],
  opts: MatrixOptions<ElementConfig> & OwnEntries,
): MatrixMobject;
export function IntegerMatrix(
  matrix: readonly (readonly Entry[])[],
  opts?: MatrixOptions<DecimalNumberOptions> | null | undefined,
): MatrixMobject;
export function IntegerMatrix(
  matrix: readonly (readonly Entry[])[],
  opts?: MatrixOptions<ElementConfig> | null | undefined,
): MatrixMobject {
  return Matrix(matrix, { elementToMobject: numberEntry(Integer), ...opts });
}
/** A Matrix of mobjects as they are (Manim `MobjectMatrix`). */
export function MobjectMatrix(
  matrix: readonly (readonly Mobject[])[],
  opts: MatrixOptions<ElementConfig> & OwnEntries,
): MatrixMobject;
export function MobjectMatrix(
  matrix: readonly (readonly Mobject[])[],
  opts?: MatrixOptions<TexOptions> | null | undefined,
): MatrixMobject;
export function MobjectMatrix(
  matrix: readonly (readonly Mobject[])[],
  opts?: MatrixOptions<ElementConfig> | null | undefined,
): MatrixMobject {
  return Matrix(matrix, { elementToMobject: entryText((s) => Tex(s)), ...opts });
}

/** The LaTeX of a matrix (a list is one column) in brackets (Manim `matrix_to_tex_string`). */
export function matrixToTexString(matrix: readonly (readonly Entry[])[] | readonly Entry[]): string {
  const rows = matrix.map((row) => (Array.isArray(row) ? row : [row]) as readonly Entry[]);
  const cols = rows[0]?.length ?? 0;
  const body = rows.map((row) => row.map(String).join(" & ")).join(" \\\\ ");
  return `\\left[ \\begin{array}{${"c".repeat(cols)}}${body}\\end{array} \\right]`;
}

/** `MathTex(matrixToTexString(matrix))` (Manim `matrix_to_mobject`). */
export function matrixToMobject(matrix: readonly (readonly Entry[])[] | readonly Entry[]): Mobject {
  return MathTex(matrixToTexString(matrix));
}

/** `det(…)` around a Matrix, and `= determinant` with a determinant (Manim `get_det_text`). */
export function getDetText(
  matrix: Mobject,
  opts: {
    determinant?: number | string | null | undefined;
    backgroundRect?: boolean | null | undefined;
    initialScaleFactor?: number | null | undefined;
  } = {},
): Mobject {
  const { determinant, backgroundRect: backgroundRectValue, initialScaleFactor: initialScaleFactorValue } = opts;
  const backgroundRect = backgroundRectValue ?? false;
  const initialScaleFactor = initialScaleFactorValue ?? 2;
  const parens = MathTex("(", ")").scale(initialScaleFactor);
  parens.stretchToFitHeight(matrix.height);
  const [l, r] = parens.submobjects;
  if (l == null || r == null) return wrong("getDetText", "the parentheses have no parts");
  l.nextTo(matrix, LEFT, { buff: 0.1 });
  r.nextTo(matrix, RIGHT, { buff: 0.1 });
  const det = Tex("det").scale(initialScaleFactor).nextTo(l, LEFT, { buff: 0.1 });
  if (backgroundRect) addBackground(det, BLACK);
  const text = VGroup(det, l, r);
  if (determinant != null) {
    const eq = MathTex("=").nextTo(r, RIGHT, { buff: 0.1 });
    text.add(eq, MathTex(String(determinant)).nextTo(eq, RIGHT, { buff: 0.2 }));
  }
  return text;
}
