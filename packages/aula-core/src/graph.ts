// Manim CE's network graphs: Graph and DiGraph, with the layouts of networkx that Manim names.
// aula computes the layouts itself (no networkx): "spring" and "kamada_kawai" start from a
// circle, so they are the same on every run.
import { type StyleOptions, BLACK, MathTex, Mobject, ORIGIN, VGroup, add, mul, norm, sub, wrong } from "./engine.ts";
import type { Color, Point } from "./generated/interfaces/aula-engine-types.js";
import { Dot, Line } from "./geometry.ts";
import type { Mobject as RawMobject } from "./generated/interfaces/aula-engine-engine.js";
import { engine } from "./load.ts";

/** A vertex name. */
export type Vertex = string | number;
/** An edge: two vertex names. */
export type Edge = readonly [Vertex, Vertex];

/** The style of a vertex: the options of `vertexType` (by default those of `m.Dot`). */
export type VertexConfig = StyleOptions & { radius?: number | null | undefined; label?: Mobject | null | undefined };
/** The style of an edge, with `tipConfig` for DiGraph (the options of `addTip`). */
export type EdgeConfig = StyleOptions & {
  buff?: number | null | undefined;
  pathArc?: number | null | undefined;
  tipConfig?: { tipLength?: number | null | undefined; tipWidth?: number | null | undefined } | null | undefined;
};

/** A layout name of Manim (from networkx). */
export type LayoutName =
  | "circular"
  | "kamada_kawai"
  | "partite"
  | "planar"
  | "random"
  | "shell"
  | "spectral"
  | "spiral"
  | "spring"
  | "tree";
/** The options of a layout (Manim `layout_config`, networkx's keyword arguments). */
export interface LayoutConfig {
  /** `"shell"`: the vertices of each shell. */
  nlist?: readonly (readonly Vertex[])[] | null | undefined;
  /** `"shell"`: the turn between shells. */
  rotate?: number | null | undefined;
  /** `"spiral"`: the distance between turns. */
  resolution?: number | null | undefined;
  /** `"tree"`: `"down"` (the default) or `"up"`. */
  orientation?: "up" | "down" | null | undefined;
  /** `"tree"`: the space between vertices, `[x, y]`. */
  vertexSpacing?: readonly [number, number] | null | undefined;
  /** `"partite"`: the vertex sets. */
  partitions?: readonly (readonly Vertex[])[] | null | undefined;
  /** `"tree"`: the root. */
  rootVertex?: Vertex | null | undefined;
  /** `"spring"`: the number of steps. */
  iterations?: number | null | undefined;
}

/** The options of `addEdges`. */
export interface AddEdgesOptions {
  edgeType?: ((start: Point, end: Point, config: EdgeConfig) => Mobject) | null | undefined;
  edgeConfig?: (EdgeConfig & Readonly<Record<string, unknown>>) | null | undefined;
}

/** A layout function: the position of each vertex. */
export type LayoutFunction = (
  vertices: readonly Vertex[],
  edges: readonly Edge[],
  opts: { scale: number } & LayoutConfig,
) => ReadonlyMap<Vertex, Point> | Readonly<Record<string, Point>>;
/** A layout: a name, the positions of the vertices, or a function. */
export type Layout = LayoutName | ReadonlyMap<Vertex, Point> | Readonly<Record<string, Point>> | LayoutFunction;

/** The options of `changeLayout`. */
export interface LayoutOptions {
  layout?: Layout | null | undefined;
  layoutScale?: number | null | undefined;
  /** Options of the layout, such as `nlist` (shell), `resolution` (spiral), `vertexSpacing`
   * and `orientation` (tree). */
  layoutConfig?: LayoutConfig | null | undefined;
  /** The vertex sets of the `"partite"` layout. */
  partitions?: readonly (readonly Vertex[])[] | null | undefined;
  /** The root of the `"tree"` layout. */
  rootVertex?: Vertex | null | undefined;
}

/** The options of Graph and DiGraph (Manim's keyword arguments). */
export interface GraphOptions extends LayoutOptions {
  /** True: a `MathTex` of each name. An object: the label of each vertex. */
  labels?: boolean | Readonly<Record<string, Mobject>> | null | undefined;
  labelFillColor?: Color | null | undefined;
  /** Makes a vertex from its config (default: `m.Dot`, or a labelled dot with a label). */
  vertexType?: ((config: VertexConfig) => Mobject) | null | undefined;
  /** The config of every vertex; a key that is a vertex name gives the config of that vertex. */
  vertexConfig?: (VertexConfig & Readonly<Record<string, unknown>>) | null | undefined;
  /** Mobjects to use as vertices, by name. */
  vertexMobjects?: Readonly<Record<string, Mobject>> | null | undefined;
  /** Makes an edge (default: `m.Line`). */
  edgeType?: ((start: Point, end: Point, config: EdgeConfig) => Mobject) | null | undefined;
  /** The config of every edge; a key `"u,v"` gives the config of that edge. */
  edgeConfig?: (EdgeConfig & Readonly<Record<string, unknown>>) | null | undefined;
}

const edgeKey = (u: Vertex, v: Vertex): string => `${String(u)},${String(v)}`;

/** A dot with a label in its centre (Manim `LabeledDot`), black on white. */
function labeledDot(config: VertexConfig): Mobject {
  const { label, radius, ...style } = config;
  const size = label == null ? 0 : Math.max(label.width, label.height);
  const dot = Dot(ORIGIN, { radius: radius ?? 0.1 + size / 2, ...style });
  if (label != null) dot.add(label.moveTo(dot.getCenter()));
  return dot;
}

/** networkx's `rescale_layout`: centred, with the largest coordinate `scale`. */
function rescale(pos: Map<Vertex, Point>, scale: number): Map<Vertex, Point> {
  const ps = [...pos.values()];
  if (ps.length === 0) return pos;
  const mean: Point = [ps.reduce((a, p) => a + p[0], 0) / ps.length, ps.reduce((a, p) => a + p[1], 0) / ps.length];
  const lim = Math.max(...ps.map((p) => Math.max(Math.abs(p[0] - mean[0]), Math.abs(p[1] - mean[1]))));
  const k = lim > 0 ? scale / lim : 1;
  return new Map([...pos].map(([v, p]) => [v, mul(sub(p, mean), k)]));
}

function circular(vs: readonly Vertex[], scale: number): Map<Vertex, Point> {
  if (vs.length === 1) return new Map([[vs[0] ?? 0, [0, 0]]]);
  return rescale(
    new Map(vs.map((v, i) => [v, [Math.cos((2 * Math.PI * i) / vs.length), Math.sin((2 * Math.PI * i) / vs.length)]])),
    scale,
  );
}

/** A seeded random number from 0 to 1 (mulberry32). */
function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The shortest path lengths between all vertices (breadth first). */
function distances(vs: readonly Vertex[], es: readonly Edge[]): number[][] {
  const index = new Map(vs.map((v, i) => [v, i]));
  const next = vs.map(() => [] as number[]);
  for (const [u, v] of es) {
    const [a, b] = [index.get(u), index.get(v)];
    if (a == null || b == null) continue;
    next[a]?.push(b);
    next[b]?.push(a);
  }
  return vs.map((_, s) => {
    const d = vs.map(() => Infinity);
    d[s] = 0;
    const queue = [s];
    for (let q = 0; q < queue.length; q++) {
      const x = queue[q] ?? 0;
      for (const y of next[x] ?? []) {
        if (d[y] === Infinity) {
          d[y] = (d[x] ?? 0) + 1;
          queue.push(y);
        }
      }
    }
    return d;
  });
}

/** Fruchterman-Reingold, as networkx's `spring_layout`, from a circle. */
function spring(vs: readonly Vertex[], es: readonly Edge[], scale: number, iterations: number): Map<Vertex, Point> {
  const n = vs.length;
  if (n <= 1) return circular(vs, scale);
  const index = new Map(vs.map((v, i) => [v, i]));
  const pos = vs.map((_, i): Point => [
    Math.cos((2 * Math.PI * i) / n) * 0.5 + 0.5,
    Math.sin((2 * Math.PI * i) / n) * 0.5 + 0.5,
  ]);
  const k = Math.sqrt(1 / n);
  let t = 0.1;
  const dt = t / (iterations + 1);
  for (let it = 0; it < iterations; it++) {
    const disp = pos.map((): Point => [0, 0]);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        if (i === j) continue;
        const d = sub(pos[i] ?? [0, 0], pos[j] ?? [0, 0]);
        const dist = Math.max(norm(d), 0.01);
        disp[i] = add(disp[i] ?? [0, 0], mul(d, (k * k) / (dist * dist)));
      }
    }
    for (const [u, v] of es) {
      const [a, b] = [index.get(u) ?? 0, index.get(v) ?? 0];
      const d = sub(pos[a] ?? [0, 0], pos[b] ?? [0, 0]);
      const dist = Math.max(norm(d), 0.01);
      const f = mul(d, dist / k);
      disp[a] = sub(disp[a] ?? [0, 0], f);
      disp[b] = add(disp[b] ?? [0, 0], f);
    }
    for (let i = 0; i < n; i++) {
      const d = disp[i] ?? [0, 0];
      const length = Math.max(norm(d), 0.01);
      pos[i] = add(pos[i] ?? [0, 0], mul(d, t / length));
    }
    t -= dt;
  }
  return rescale(new Map(vs.map((v, i) => [v, pos[i] ?? [0, 0]])), scale);
}

/** Stress majorization on the path lengths (the energy of networkx's `kamada_kawai_layout`). */
function kamadaKawai(vs: readonly Vertex[], es: readonly Edge[], scale: number): Map<Vertex, Point> {
  const n = vs.length;
  if (n <= 2) return circular(vs, scale);
  const raw0 = distances(vs, es);
  const finite = raw0.flat().filter((d) => Number.isFinite(d));
  const far = Math.max(1, ...finite) + 1;
  const d = raw0.map((row) => row.map((x) => (Number.isFinite(x) ? x : far)));
  const pos = vs.map((_, i): Point => [Math.cos((2 * Math.PI * i) / n), Math.sin((2 * Math.PI * i) / n)]);
  for (let it = 0; it < 200; it++) {
    for (let i = 0; i < n; i++) {
      let [sx, sy, sw] = [0, 0, 0];
      for (let j = 0; j < n; j++) {
        if (i === j) continue;
        const dij = d[i]?.[j] ?? 1;
        const w = 1 / (dij * dij);
        const pj = pos[j] ?? [0, 0];
        const delta = sub(pos[i] ?? [0, 0], pj);
        const dist = Math.max(norm(delta), 1e-9);
        sx += w * (pj[0] + (dij * delta[0]) / dist);
        sy += w * (pj[1] + (dij * delta[1]) / dist);
        sw += w;
      }
      pos[i] = [sx / sw, sy / sw];
    }
  }
  return rescale(new Map(vs.map((v, i) => [v, pos[i] ?? [0, 0]])), scale);
}

/** `x[i][j]`, or 0. */
function at(x: number[][], i: number, j: number): number {
  return x[i]?.[j] ?? 0;
}

/** Sets `x[i][j]`. */
function set(x: number[][], i: number, j: number, value: number): void {
  const row = x[i];
  if (row != null) row[j] = value;
}

/** The eigenvectors of a symmetric matrix (Jacobi), sorted by eigenvalue. */
function eigenvectors(a: number[][]): { value: number; vector: number[] }[] {
  const n = a.length;
  const m = a.map((r) => [...r]);
  const v = Array.from({ length: n }, (_r, i) => Array.from({ length: n }, (_c, j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < 100; sweep++) {
    let off = 0;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += at(m, p, q) ** 2;
    if (off < 1e-18) break;
    for (let p = 0; p < n; p++) {
      for (let q = p + 1; q < n; q++) {
        if (Math.abs(at(m, p, q)) < 1e-15) continue;
        const theta = (at(m, q, q) - at(m, p, p)) / (2 * at(m, p, q));
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < n; k++) {
          const [mkp, mkq] = [at(m, k, p), at(m, k, q)];
          set(m, k, p, c * mkp - s * mkq);
          set(m, k, q, s * mkp + c * mkq);
        }
        for (let k = 0; k < n; k++) {
          const [mpk, mqk] = [at(m, p, k), at(m, q, k)];
          set(m, p, k, c * mpk - s * mqk);
          set(m, q, k, s * mpk + c * mqk);
        }
        for (let k = 0; k < n; k++) {
          const [vkp, vkq] = [at(v, k, p), at(v, k, q)];
          set(v, k, p, c * vkp - s * vkq);
          set(v, k, q, s * vkp + c * vkq);
        }
      }
    }
  }
  return Array.from({ length: n }, (_, i) => ({ value: at(m, i, i), vector: v.map((row) => row[i] ?? 0) })).toSorted(
    (x, y) => x.value - y.value,
  );
}

/** The eigenvectors of the second and third smallest eigenvalues of the Laplacian (networkx's
 * `spectral_layout`). */
function spectral(vs: readonly Vertex[], es: readonly Edge[], scale: number): Map<Vertex, Point> {
  const n = vs.length;
  if (n <= 2) return circular(vs, scale);
  const index = new Map(vs.map((v, i) => [v, i]));
  const l = vs.map(() => vs.map(() => 0));
  for (const [u, v] of es) {
    const [a, b] = [index.get(u), index.get(v)];
    if (a == null || b == null || a === b) continue;
    for (const [i, j, w] of [
      [a, b, -1],
      [b, a, -1],
      [a, a, 1],
      [b, b, 1],
    ] as const) {
      const row = l[i];
      if (row != null) row[j] = (row[j] ?? 0) + w;
    }
  }
  const e = eigenvectors(l);
  const [x, y] = [e[1]?.vector ?? [], e[2]?.vector ?? []];
  return rescale(new Map(vs.map((v, i) => [v, [x[i] ?? 0, y[i] ?? 0]])), scale);
}

function shell(vs: readonly Vertex[], scale: number, config: LayoutConfig): Map<Vertex, Point> {
  const nlist = config.nlist ?? [vs];
  if (vs.length === 1) return new Map([[vs[0] ?? 0, [0, 0]]]);
  const bump = scale / nlist.length;
  const rotate = config.rotate ?? Math.PI / nlist.length;
  let radius = (nlist[0]?.length ?? 0) === 1 ? 0 : bump;
  let first = rotate;
  const pos = new Map<Vertex, Point>();
  for (const nodes of nlist) {
    nodes.forEach((v, i) => {
      const theta = (2 * Math.PI * i) / nodes.length + first;
      pos.set(v, [radius * Math.cos(theta), radius * Math.sin(theta)]);
    });
    radius += bump;
    first += rotate;
  }
  return pos;
}

function spiral(vs: readonly Vertex[], scale: number, config: LayoutConfig): Map<Vertex, Point> {
  const resolution = config.resolution ?? 0.35;
  return rescale(new Map(vs.map((v, i) => [v, [i * Math.cos(resolution * i), i * Math.sin(resolution * i)]])), scale);
}

function partite(
  vs: readonly Vertex[],
  scale: number,
  partitions: readonly (readonly Vertex[])[] | undefined | null,
): Map<Vertex, Point> {
  if (partitions == null || partitions.length === 0) {
    return wrong("Graph", 'the "partite" layout needs the partitions', "give partitions: [[...], [...]]");
  }
  const rest = vs.filter((v) => !partitions.some((p) => p.includes(v)));
  const layers = rest.length > 0 ? [...partitions, rest] : [...partitions];
  const pos = new Map<Vertex, Point>();
  layers.forEach((layer, i) => {
    layer.forEach((v, j) => pos.set(v, [i - (layers.length - 1) / 2, j - (layer.length - 1) / 2]));
  });
  return rescale(pos, scale);
}

/** Manim's `_tree_layout`: the root on top, each level one unit down. */
function tree(
  vs: readonly Vertex[],
  es: readonly Edge[],
  scale: number,
  root: Vertex | undefined | null,
  config: LayoutConfig,
): Map<Vertex, Point> {
  if (root == null) return wrong("Graph", 'the "tree" layout needs the root vertex', "give rootVertex");
  if (es.length !== vs.length - 1) return wrong("Graph", 'the "tree" layout needs a tree');
  const neighbours = new Map<Vertex, Vertex[]>(vs.map((v) => [v, []]));
  for (const [u, v] of es) {
    neighbours.get(u)?.push(v);
    neighbours.get(v)?.push(u);
  }
  const o = config.orientation === "up" ? 1 : -1;
  const children = new Map<Vertex, Vertex[]>([[root, [...(neighbours.get(root) ?? [])]]]);
  const stack: Vertex[][] = [[...(children.get(root) ?? [])]];
  const stick: Vertex[] = [root];
  const parent = new Map<Vertex, Vertex>((children.get(root) ?? []).map((c) => [c, root]));
  const pos = new Map<Vertex, [number, number]>();
  const obstruction = new Map<number, number>();
  const slide = (v: Vertex, dx: number): void => {
    let level = [v];
    while (level.length > 0) {
      const next: Vertex[] = [];
      for (const u of level) {
        const [x, y] = pos.get(u) ?? [0, 0];
        pos.set(u, [x + dx, y]);
        obstruction.set(y, Math.max(x + dx + 1, obstruction.get(y) ?? 0));
        next.push(...(children.get(u) ?? []));
      }
      level = next;
    }
  };
  while (stack.length > 0) {
    const top = stack.at(-1) ?? [];
    if (top.length === 0) {
      const p = stick.pop() ?? root;
      stack.pop();
      const cp = children.get(p) ?? [];
      const y = o * stack.length;
      if (cp.length === 0) pos.set(p, [obstruction.get(y) ?? 0, y]);
      else {
        let x = cp.reduce<number>((a, c) => a + (pos.get(c)?.[0] ?? 0), 0) / cp.length;
        pos.set(p, [x, y]);
        const ox = obstruction.get(y) ?? 0;
        if (x < ox) {
          slide(p, ox - x);
          x = ox;
        }
        obstruction.set(y, x + 1);
        continue;
      }
      obstruction.set(y, (pos.get(p)?.[0] ?? 0) + 1);
      continue;
    }
    const t = top.pop() ?? root;
    const pt = parent.get(t);
    const ct = (neighbours.get(t) ?? []).filter((u) => u !== pt);
    for (const c of ct) parent.set(c, t);
    children.set(t, [...ct]);
    stack.push(ct);
    stick.push(t);
  }
  const ps = [...pos.values()];
  const [xMin, xMax] = [Math.min(...ps.map((p) => p[0])), Math.max(...ps.map((p) => p[0]))];
  const [yMin, yMax] = [Math.min(...ps.map((p) => p[1])), Math.max(...ps.map((p) => p[1]))];
  const center: Point = [(xMin + xMax) / 2, (yMin + yMax) / 2];
  const [width, height] = [xMax - xMin, yMax - yMin];
  const spacing = config.vertexSpacing;
  const sf: Point =
    spacing != null
      ? [spacing[0], spacing[1]]
      : width > 0 || height > 0
        ? [(2 * scale) / Math.max(width, height), (2 * scale) / Math.max(width, height)]
        : [1, 1];
  return new Map([...pos].map(([v, [x, y]]) => [v, [(x - center[0]) * sf[0], (y - center[1]) * sf[1]]]));
}

function positionsOf(p: ReadonlyMap<Vertex, Point> | Readonly<Record<string, Point>>): Map<Vertex, Point> {
  return p instanceof Map ? new Map(p) : new Map(Object.entries(p));
}

/** The position of each vertex in `layout` (Manim `_determine_graph_layout`). */
function layoutOf(vs: readonly Vertex[], es: readonly Edge[], o: LayoutOptions): Map<Vertex, Point> {
  const {
    layout: layoutValue = "spring",
    layoutScale: layoutScaleValue = 2,
    layoutConfig: layoutConfigValue = {},
    partitions,
    rootVertex,
  } = o;
  const layout = layoutValue ?? "spring";
  const layoutScale = layoutScaleValue ?? 2;
  const layoutConfig = layoutConfigValue ?? {};
  if (typeof layout === "function") return positionsOf(layout(vs, es, { scale: layoutScale, ...layoutConfig }));
  if (typeof layout !== "string") return positionsOf(layout);
  switch (layout) {
    case "circular":
      return circular(vs, layoutScale);
    case "kamada_kawai":
      return kamadaKawai(vs, es, layoutScale);
    case "partite":
      return partite(vs, layoutScale, partitions ?? layoutConfig.partitions);
    case "random": {
      const r = random(0);
      return new Map(vs.map((v) => [v, [(2 * r() - 1) * layoutScale, (2 * r() - 1) * layoutScale]]));
    }
    case "shell":
      return shell(vs, layoutScale, layoutConfig);
    case "spectral":
      return spectral(vs, es, layoutScale);
    case "spiral":
      return spiral(vs, layoutScale, layoutConfig);
    case "spring":
      return spring(vs, es, layoutScale, layoutConfig.iterations ?? 50);
    case "tree":
      return tree(vs, es, layoutScale, rootVertex ?? layoutConfig.rootVertex, layoutConfig);
    default:
      return wrong("Graph", `the "${layout}" layout is not available`, "use another layout or give the positions");
  }
}

/** A graph of vertices and edges: Manim's `Graph` (undirected) and `DiGraph` (directed, with a
 * tip on each edge). An updater keeps the edges on their vertices. */
export class GraphMobject extends Mobject {
  /** The vertices by name (Manim `vertices`). */
  readonly vertices: Map<Vertex, Mobject> = new Map();
  /** The edges by `"u,v"` (Manim `edges`). */
  readonly edges: Map<string, Mobject> = new Map();
  readonly #ends = new Map<string, Edge>();
  readonly #edgeConfig = new Map<string, EdgeConfig>();
  #defaultVertexConfig: VertexConfig = {};
  #defaultEdgeConfig: EdgeConfig = {};
  #directed = false;
  #edgeType: (start: Point, end: Point, config: EdgeConfig) => Mobject = (a, b, c) => Line(a, b, c);

  /** Sets up a new graph: the defaults, the vertices, the layout and the edges (Manim
   * `GenericGraph.__init__`). */
  constructor(
    handle: RawMobject,
    vertices: readonly Vertex[],
    edges: readonly Edge[],
    o: GraphOptions,
    directed: boolean,
  ) {
    super(handle);
    this.#directed = directed;
    const names = new Set(vertices.map(String));
    this.#defaultVertexConfig = Object.fromEntries(Object.entries(o.vertexConfig ?? {}).filter(([k]) => !names.has(k)));
    this.#defaultEdgeConfig = Object.fromEntries(Object.entries(o.edgeConfig ?? {}).filter(([k]) => !k.includes(",")));
    if (o.edgeType != null) this.#edgeType = o.edgeType;
    this.addVertices(...vertices, {
      ...(o.labels == null ? {} : { labels: o.labels }),
      labelFillColor: o.labelFillColor ?? BLACK,
      ...(o.vertexType == null ? {} : { vertexType: o.vertexType }),
      ...(o.vertexConfig == null ? {} : { vertexConfig: o.vertexConfig }),
      ...(o.vertexMobjects == null ? {} : { vertexMobjects: o.vertexMobjects }),
    });
    const pos = layoutOf(vertices, edges, o);
    for (const [v, mob] of this.vertices) mob.moveTo(pos.get(v) ?? pos.get(String(v)) ?? ORIGIN);
    this.addEdges(...edges, o.edgeConfig == null ? {} : { edgeConfig: o.edgeConfig });
    this.addUpdater((g) => g.updateEdges());
  }

  /** A vertex by name, or an edge by its two names (Manim `graph[k]`). */
  get(k: Vertex | Edge): Mobject {
    const mob = typeof k === "object" ? this.edges.get(edgeKey(k[0], k[1])) : this.vertices.get(k);
    return mob ?? wrong("Graph", `could not find ${JSON.stringify(k)} in the vertices or the edges`);
  }
  /** Moves each edge onto its vertices (Manim `update_edges`). */
  updateEdges(graph: GraphMobject = this): this {
    for (const [key, edge] of graph.edges) {
      const [u, v] = graph.#ends.get(key) ?? ["", ""];
      edge.become(graph.#edgeMobject(u, v, graph.#edgeConfig.get(key) ?? {}));
    }
    return this;
  }
  #edgeMobject(u: Vertex, v: Vertex, config: EdgeConfig): Mobject {
    const [a, b] = [this.get(u), this.get(v)];
    let [start, end] = [a.getCenter(), b.getCenter()];
    const { tipConfig, ...lineConfig } = config;
    if (this.#directed) {
      const d = sub(end, start);
      const n = norm(d);
      if (n > 0) {
        const unit = mul(d, 1 / n);
        start = add(start, mul(unit, Math.max(a.width, a.height) / 2));
        end = sub(end, mul(unit, Math.max(b.width, b.height) / 2));
      }
    }
    const edge = this.#edgeType(start, end, lineConfig);
    return this.#directed ? edge.addTip(tipConfig ?? {}) : edge;
  }
  /** Adds vertices at `positions` (by default the centre of the graph) and returns them. */
  addVertices(
    ...args: (
      | Vertex
      | {
          positions?: Readonly<Record<string, Point>> | null | undefined;
          labels?: boolean | Readonly<Record<string, Mobject>> | null | undefined;
          labelFillColor?: Color | null | undefined;
          vertexType?: ((config: VertexConfig) => Mobject) | null | undefined;
          vertexConfig?: (VertexConfig & Readonly<Record<string, unknown>>) | null | undefined;
          vertexMobjects?: Readonly<Record<string, Mobject>> | null | undefined;
        }
    )[]
  ): Mobject[] {
    const vertices = args.filter((a): a is Vertex => typeof a !== "object");
    const o = args.find((a) => typeof a === "object") ?? {};
    const center = this.length > 0 ? this.getCenter() : ORIGIN;
    return vertices.map((v) => {
      if (this.vertices.has(v)) wrong("addVertices", `the vertex ${JSON.stringify(v)} is already in the graph`);
      const labels = o.labels ?? false;
      const label =
        typeof labels === "boolean"
          ? labels
            ? MathTex(String(v), { color: o.labelFillColor ?? BLACK })
            : undefined
          : labels[String(v)];
      const config = {
        ...this.#defaultVertexConfig,
        ...vertexConfigOf(o.vertexConfig, v),
        ...(label == null ? {} : { label }),
      };
      const make = o.vertexType ?? (label == null ? (c: VertexConfig) => Dot(ORIGIN, c) : labeledDot);
      const mob = (o.vertexMobjects?.[String(v)] ?? make(config)).moveTo(o.positions?.[String(v)] ?? center);
      this.vertices.set(v, mob);
      this.add(mob);
      return mob;
    });
  }
  /** Removes vertices and their edges, and returns them as a VGroup. */
  removeVertices(...vertices: Vertex[]): Mobject {
    const removed: Mobject[] = [];
    for (const v of vertices) {
      const mob = this.vertices.get(v) ?? wrong("removeVertices", `the graph has no vertex ${JSON.stringify(v)}`);
      for (const [key, [a, b]] of this.#ends) {
        if (a === v || b === v) removed.push(this.#removeEdge(key));
      }
      this.vertices.delete(v);
      this.remove(mob);
      removed.push(mob);
    }
    return VGroup(removed);
  }
  /** Adds edges (and their missing vertices), and returns the new mobjects as a VGroup. */
  addEdges(...args: (Edge | AddEdgesOptions)[]): Mobject {
    const edges = args.filter((a): a is Edge => Array.isArray(a));
    const o = args.find((a): a is AddEdgesOptions => !Array.isArray(a));
    const added: Mobject[] = [];
    const missing = [...new Set(edges.flat())].filter((v) => !this.vertices.has(v));
    added.push(...this.addVertices(...missing));
    if (o?.edgeType != null) this.#edgeType = o.edgeType;
    for (const [u, v] of edges) {
      const key = edgeKey(u, v);
      const config = { ...this.#defaultEdgeConfig, ...edgeConfigOf(o?.edgeConfig, key) };
      const edge = this.#edgeMobject(u, v, config);
      this.#ends.set(key, [u, v]);
      this.#edgeConfig.set(key, config);
      this.edges.set(key, edge);
      this.add(edge);
      added.push(edge);
    }
    return VGroup(added);
  }
  #removeEdge(key: string): Mobject {
    const edge = this.edges.get(key) ?? wrong("removeEdges", `the graph has no edge ${key}`);
    this.edges.delete(key);
    this.#ends.delete(key);
    this.#edgeConfig.delete(key);
    this.remove(edge);
    return edge;
  }
  /** Removes edges and returns them as a VGroup. */
  removeEdges(...edges: Edge[]): Mobject {
    return VGroup(edges.map(([u, v]) => this.#removeEdge(edgeKey(u, v))));
  }
  /** Moves the vertices to a new layout (Manim `change_layout`). */
  changeLayout(opts: LayoutOptions = {}): this {
    const pos = layoutOf([...this.vertices.keys()], [...this.#ends.values()], opts);
    for (const [v, mob] of this.vertices) mob.moveTo(pos.get(v) ?? pos.get(String(v)) ?? ORIGIN);
    return this.updateEdges();
  }
}

function vertexConfigOf(
  config: (VertexConfig & Readonly<Record<string, unknown>>) | undefined | null,
  v: Vertex,
): VertexConfig {
  const own = config?.[String(v)];
  return typeof own === "object" && own != null ? own : {};
}

function edgeConfigOf(
  config: (EdgeConfig & Readonly<Record<string, unknown>>) | undefined | null,
  key: string,
): EdgeConfig {
  const own = config?.[key];
  return typeof own === "object" && own != null ? own : {};
}

/** Manim's `Graph(vertices, edges, opts)`: dots joined by lines, in the `"spring"` layout by
 * default. */
export function Graph(vertices: readonly Vertex[], edges: readonly Edge[], opts: GraphOptions = {}): GraphMobject {
  return new GraphMobject(engine.vGroup([]), vertices, edges, opts, false);
}

/** Manim's `DiGraph(vertices, edges, opts)`: a Graph with a tip on each edge, from the border of
 * one vertex to the border of the other. */
export function DiGraph(vertices: readonly Vertex[], edges: readonly Edge[], opts: GraphOptions = {}): GraphMobject {
  return new GraphMobject(engine.vGroup([]), vertices, edges, opts, true);
}
