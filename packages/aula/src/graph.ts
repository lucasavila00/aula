// Manim CE's network graphs: Graph and DiGraph, with the layouts of networkx that Manim names.
// The engine computes the layouts (no networkx): "spring" and "kamada_kawai" start from a
// circle, so they are the same on every run.
import { engine } from "./run-engine.ts";
import {
  type StyleOptions,
  BLACK,
  MathTex,
  Mobject,
  ORIGIN,
  VGroup,
  add,
  mul,
  norm,
  oneOf,
  sub,
  wrong,
} from "./engine.ts";
import type { Color, GraphLayout, Point, MobjectHandle } from "aula-engine";
import { Dot, Line } from "./geometry.ts";

/** A vertex name. */
export type Vertex = string | number;
/** An edge: two vertex names. */
export type Edge = readonly [Vertex, Vertex];

/** The style of a vertex: the options of `vertexType` (by default those of `m.Dot`). */
export type VertexConfig = StyleOptions & { radius?: number | null | undefined };
/** What `vertexType` gets: the style, and the label when `labels` gives one. */
export type VertexTypeConfig = VertexConfig & { label?: Mobject | null | undefined };
/** The style of an edge, with `tipConfig` for DiGraph (the options of `addTip`). */
export type EdgeConfig = StyleOptions & {
  buff?: number | null | undefined;
  pathArc?: number | null | undefined;
  tipConfig?: { tipLength?: number | null | undefined; tipWidth?: number | null | undefined } | null | undefined;
};

/** The config of every vertex; a key that is a vertex name gives the config of that vertex. */
export type VertexConfigs = VertexConfig & {
  readonly [vertex: string]: VertexConfig | VertexConfig[keyof VertexConfig];
};
/** An edge as a key: `"u,v"`. In a `Graph`, `"v,u"` is the same edge. */
export type EdgeKey = `${string},${string}`;
/** The config of every edge; a key `"u,v"` gives the config of that edge. */
export type EdgeConfigs = EdgeConfig & Readonly<Record<EdgeKey, EdgeConfig>>;

/** A layout name of Manim (from networkx). */
export type LayoutName =
  | "circular"
  | "kamada_kawai"
  | "partite"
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
  /** On the `edgeConfig` of the graph: the config of every new edge; a key `"u,v"` gives the config
   * of that edge. */
  edgeConfig?: EdgeConfigs | null | undefined;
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
export interface GraphLayoutOptions {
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
export interface GraphOptions extends GraphLayoutOptions {
  /** True: a `MathTex` of each name. An object: the label of each vertex. */
  labels?: boolean | Readonly<Record<string, Mobject>> | null | undefined;
  labelFillColor?: Color | null | undefined;
  /** Makes a vertex from its config (default: `m.Dot`, or a labelled dot with a label). */
  vertexType?: ((config: VertexTypeConfig) => Mobject) | null | undefined;
  /** The config of every vertex; a key that is a vertex name gives the config of that vertex. */
  vertexConfig?: VertexConfigs | null | undefined;
  /** Mobjects to use as vertices, by name. */
  vertexMobjects?: Readonly<Record<string, Mobject>> | null | undefined;
  /** Makes an edge (default: `m.Line`). */
  edgeType?: ((start: Point, end: Point, config: EdgeConfig) => Mobject) | null | undefined;
  /** The config of every edge; a key `"u,v"` gives the config of that edge. */
  edgeConfig?: EdgeConfigs | null | undefined;
}

const edgeKey = (u: Vertex, v: Vertex): EdgeKey => `${String(u)},${String(v)}`;

/** A dot with a label in its centre (Manim `LabeledDot`), black on white. */
function labeledDot(config: VertexTypeConfig): Mobject {
  const { label, radius, ...style } = config;
  const size = label == null ? 0 : Math.max(label.width, label.height);
  const dot = Dot(ORIGIN, { radius: radius ?? 0.1 + size / 2, ...style });
  if (label != null) dot.add(label.moveTo(dot.getCenter()));
  return dot;
}

/** The positions `p` that the author gave, by the name of the vertex. Each of `vs` has one, and no other name has one. */
function positionsOf(
  vs: readonly Vertex[],
  p: ReadonlyMap<Vertex, Point> | Readonly<Record<string, Point>>,
): Map<string, Point> {
  const given = new Map(p instanceof Map ? [...p].map(([v, at]) => [String(v), at]) : Object.entries(p));
  const names = new Set(vs.map(String));
  checkVertexNames("Graph", "layout", given.keys(), names);
  for (const v of names) {
    if (!given.has(v)) {
      wrong("Graph", `layout has no position for the vertex ${JSON.stringify(v)}`, "give the position of each vertex");
    }
  }
  return given;
}

/** The engine's names of the layouts. */
const LAYOUTS: Readonly<Record<string, GraphLayout>> = {
  circular: "circular",
  kamada_kawai: "kamada-kawai",
  partite: "partite",
  random: "random",
  shell: "shell",
  spectral: "spectral",
  spiral: "spiral",
  spring: "spring",
  tree: "tree",
} satisfies Record<LayoutName, GraphLayout>;

/** The position of each vertex, by its name, in `layout` (Manim `_determine_graph_layout`). The engine
 * computes the named layouts. */
function layoutOf(vs: readonly Vertex[], es: readonly Edge[], o: GraphLayoutOptions): Map<string, Point> {
  const { layout: layoutValue, layoutScale, layoutConfig: layoutConfigValue, partitions, rootVertex } = o;
  const layout = layoutValue ?? "spring";
  const layoutConfig = layoutConfigValue ?? {};
  if (typeof layout === "function")
    return positionsOf(vs, layout(vs, es, { scale: layoutScale ?? 2, ...layoutConfig }));
  if (typeof layout !== "string") return positionsOf(vs, layout);
  const name =
    LAYOUTS[layout] ??
    wrong(
      "Graph",
      `the "${layout}" layout is not available`,
      `write one of ${Object.keys(LAYOUTS).join(", ")}, or give the position of each vertex`,
    );
  const index = new Map(vs.map((v, i) => [v, i]));
  const indexOf = (field: string, v: Vertex): number =>
    index.get(v) ?? wrong("Graph", `${field} has ${JSON.stringify(v)}, which is not a vertex of the graph`);
  const indexes = (field: string, sets: readonly (readonly Vertex[])[]): Uint32Array[] =>
    sets.map((set) => Uint32Array.from(set, (v) => indexOf(field, v)));
  const { nlist } = layoutConfig;
  const alone = nlist == null ? undefined : vs.find((v) => !nlist.some((shell) => shell.includes(v)));
  if (name === "shell" && alone != null) {
    wrong("Graph", `nlist has no shell for the vertex ${JSON.stringify(alone)}`, "put each vertex in one shell");
  }
  const root = rootVertex ?? layoutConfig.rootVertex;
  const { rotate, vertexSpacing } = layoutConfig;
  const chosenPartitions = partitions ?? layoutConfig.partitions;
  const positions = engine().graphPositions(
    vs.length,
    es.map(([u, v]): [number, number] => [indexOf("the list of edges", u), indexOf("the list of edges", v)]),
    name,
    {
      layoutScale,
      ...(nlist == null ? {} : { shells: indexes("nlist", nlist) }),
      ...(rotate == null ? {} : { rotate }),
      resolution: layoutConfig.resolution,
      up: oneOf("Graph", "orientation", layoutConfig.orientation ?? "down", ["up", "down"]) === "up",
      ...(vertexSpacing == null ? {} : { vertexSpacing: [vertexSpacing[0], vertexSpacing[1]] }),
      ...(chosenPartitions == null ? {} : { partitions: indexes("partitions", chosenPartitions) }),
      ...(root == null ? {} : { root: indexOf("rootVertex", root) }),
      iterations: layoutConfig.iterations,
    },
  );
  return new Map(vs.map((v, i) => [String(v), positions[i] ?? ORIGIN]));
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
    handle: MobjectHandle,
    vertices: readonly Vertex[],
    edges: readonly Edge[],
    o: GraphOptions,
    directed: boolean,
  ) {
    super(handle);
    this.#directed = directed;
    const names = new Set(vertices.map(String));
    this.#defaultVertexConfig = sharedVertexConfig(o.vertexConfig, names);
    if (o.edgeType != null) this.#edgeType = o.edgeType;
    const call = directed ? "DiGraph" : "Graph";
    this.#defaultEdgeConfig = edgeConfigs(call, o.edgeConfig, edges, directed, o.edgeType != null).shared;
    checkVertexKeys(call, o.vertexConfig, names, o.vertexType != null);
    checkVertexParts(call, o, names);
    for (const [u, v] of edges) {
      const unknown = [u, v].find((end) => !vertices.includes(end));
      if (unknown == null) continue;
      wrong(
        call,
        `the edge ${JSON.stringify([u, v])} has ${JSON.stringify(unknown)}, which is not one of its vertices`,
      );
    }
    this.addVertices(...vertices, {
      ...(o.labels == null ? {} : { labels: o.labels }),
      labelFillColor: o.labelFillColor ?? BLACK,
      ...(o.vertexType == null ? {} : { vertexType: o.vertexType }),
      ...(o.vertexConfig == null ? {} : { vertexConfig: o.vertexConfig }),
      ...(o.vertexMobjects == null ? {} : { vertexMobjects: o.vertexMobjects }),
    });
    this.#moveTo(layoutOf(vertices, edges, o));
    this.addEdges(...edges, o.edgeConfig == null ? {} : { edgeConfig: o.edgeConfig });
    this.addUpdater((g) => g.updateEdges());
  }

  #moveTo(positions: ReadonlyMap<string, Point>): void {
    for (const [v, mob] of this.vertices) mob.moveTo(positions.get(String(v)) ?? ORIGIN);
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
          vertexType?: ((config: VertexTypeConfig) => Mobject) | null | undefined;
          /** On the `vertexConfig` of the graph: the config of every new vertex; a key that is a
           * vertex name gives the config of that vertex. */
          vertexConfig?: VertexConfigs | null | undefined;
          vertexMobjects?: Readonly<Record<string, Mobject>> | null | undefined;
        }
    )[]
  ): Mobject[] {
    const vertices = args.filter((a): a is Vertex => typeof a !== "object");
    const o = args.find((a) => typeof a === "object") ?? {};
    const names = new Set(vertices.map(String));
    checkVertexKeys("addVertices", o.vertexConfig, names, o.vertexType != null);
    checkVertexNames("addVertices", "positions", Object.keys(o.positions ?? {}), names);
    checkVertexParts("addVertices", o, names);
    const shared = sharedVertexConfig(o.vertexConfig, names);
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
        ...shared,
        ...vertexConfigOf(o.vertexConfig, v),
        ...(label == null ? {} : { label }),
      };
      const make = o.vertexType ?? (label == null ? (c: VertexTypeConfig) => Dot(ORIGIN, c) : labeledDot);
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
    const { shared, own } = edgeConfigs("addEdges", o?.edgeConfig, edges, this.#directed, o?.edgeType != null);
    for (const [u, v] of edges) {
      const key = edgeKey(u, v);
      const config = { ...this.#defaultEdgeConfig, ...shared, ...own.get(key) };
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
  changeLayout(opts: GraphLayoutOptions = {}): this {
    this.#moveTo(layoutOf([...this.vertices.keys()], [...this.#ends.values()], opts));
    return this.updateEdges();
  }
}

/** The options of a VertexConfig. */
const VERTEX_OPTIONS: Readonly<Record<keyof VertexConfig, true>> = {
  color: true,
  fillColor: true,
  fillOpacity: true,
  strokeColor: true,
  strokeWidth: true,
  strokeOpacity: true,
  radius: true,
};

/** The options of an EdgeConfig. */
const EDGE_OPTIONS: Readonly<Record<keyof EdgeConfig, true>> = {
  color: true,
  fillColor: true,
  fillOpacity: true,
  strokeColor: true,
  strokeWidth: true,
  strokeOpacity: true,
  buff: true,
  pathArc: true,
  tipConfig: true,
};

/** An error for the first of `keys` of `field` that is not one of the vertices `names`. */
function checkVertexNames(call: string, field: string, keys: Iterable<string>, names: ReadonlySet<string>): void {
  for (const key of keys) {
    if (names.has(key)) continue;
    wrong(
      call,
      `${field} has ${JSON.stringify(key)}, which is not one of its vertices`,
      `the vertices are ${[...names].map((name) => JSON.stringify(name)).join(", ")}`,
    );
  }
}

/** An error for a label or a mobject of a vertex that is not one of `names`. */
function checkVertexParts(
  call: string,
  o: Pick<GraphOptions, "labels" | "vertexMobjects">,
  names: ReadonlySet<string>,
): void {
  const { labels, vertexMobjects } = o;
  if (typeof labels === "object") checkVertexNames(call, "labels", Object.keys(labels ?? {}), names);
  checkVertexNames(call, "vertexMobjects", Object.keys(vertexMobjects ?? {}), names);
}

/** An error for a key of `config` that is not an option and names no vertex: a type cannot tell
 * a wrong option from the name of a vertex. A vertex type of the author (`ownType`) has its own options. */
function checkVertexKeys(
  call: string,
  config: VertexConfigs | undefined | null,
  names: ReadonlySet<string>,
  ownType: boolean,
): void {
  for (const [key, value] of Object.entries(config ?? {})) {
    if (names.has(key)) {
      if (value == null || typeof value === "object") continue;
      wrong(
        call,
        `vertexConfig has ${key}: ${JSON.stringify(value)}, and ${JSON.stringify(key)} is a vertex of the graph`,
        "a key that names a vertex takes an object of options: for an option of every vertex, give the vertex another name",
      );
    }
    if (ownType || Object.hasOwn(VERTEX_OPTIONS, key)) continue;
    wrong(
      call,
      `vertexConfig has the key ${JSON.stringify(key)}, which is not an option and not one of its vertices`,
      `the options are ${Object.keys(VERTEX_OPTIONS).join(", ")}`,
    );
  }
}

/** The options of `config` for all of `edges` (`shared`), and those of one edge by its key (`own`). A key that is not an
 * option and names none of the edges is an error. An edge type of the author (`ownType`) has its own options. */
function edgeConfigs(
  call: string,
  config: EdgeConfigs | undefined | null,
  edges: readonly Edge[],
  directed: boolean,
  ownType: boolean,
): { shared: EdgeConfig; own: ReadonlyMap<EdgeKey, EdgeConfig> } {
  const keys = new Set(edges.map(([u, v]) => edgeKey(u, v)));
  const reversed = new Map(edges.map(([u, v]) => [edgeKey(v, u), edgeKey(u, v)]));
  const own = new Map<EdgeKey, EdgeConfig>();
  const shared: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(config ?? {})) {
    if (!isEdgeKey(key)) {
      if (!ownType && !Object.hasOwn(EDGE_OPTIONS, key)) {
        wrong(
          call,
          `edgeConfig has the key ${JSON.stringify(key)}, which is not an option and not an edge`,
          `the options are ${Object.keys(EDGE_OPTIONS).join(", ")}; an edge is "u,v", with no space`,
        );
      }
      shared[key] = value;
      continue;
    }
    const other = reversed.get(key);
    const edge = keys.has(key) ? key : directed ? undefined : other;
    if (edge == null) {
      wrong(
        call,
        `edgeConfig has ${JSON.stringify(key)}, which is not one of its edges`,
        other == null
          ? `the edges are ${[...keys].map((one) => JSON.stringify(one)).join(", ")}`
          : `the edge goes in the other direction: write ${JSON.stringify(other)}`,
      );
    }
    if (own.has(edge)) wrong(call, `edgeConfig has the edge ${JSON.stringify(edge)} two times, one in each direction`);
    own.set(edge, typeof value === "object" && value != null ? value : {});
  }
  return { shared, own };
}

const isEdgeKey = (key: string): key is EdgeKey => key.includes(",");

/** The options of `config` for all the vertices: those that are not the config of one of `names`. */
function sharedVertexConfig(config: VertexConfigs | undefined | null, names: ReadonlySet<string>): VertexConfig {
  return Object.fromEntries(Object.entries(config ?? {}).filter(([k]) => !names.has(k)));
}

function vertexConfigOf(config: VertexConfigs | undefined | null, v: Vertex): VertexConfig {
  const own = config?.[String(v)];
  return typeof own === "object" && own != null ? own : {};
}

/** Manim's `Graph(vertices, edges, opts)`: dots joined by lines, in the `"spring"` layout by
 * default. */
export function Graph(vertices: readonly Vertex[], edges: readonly Edge[], opts: GraphOptions = {}): GraphMobject {
  return new GraphMobject(engine().vGroup([]), vertices, edges, opts, false);
}

/** Manim's `DiGraph(vertices, edges, opts)`: a Graph with a tip on each edge, from the border of
 * one vertex to the border of the other. */
export function DiGraph(vertices: readonly Vertex[], edges: readonly Edge[], opts: GraphOptions = {}): GraphMobject {
  return new GraphMobject(engine().vGroup([]), vertices, edges, opts, true);
}
