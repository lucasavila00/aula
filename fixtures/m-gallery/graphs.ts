import { m, AulaChapter, paragraph, say, show } from "@beff/aula";

const vertices = [1, 2, 3, 4, 5, 6];
const edges: [number, number][] = [
  [1, 2],
  [1, 3],
  [2, 4],
  [2, 5],
  [3, 6],
];

const layouts: m.LayoutName[] = [
  "circular",
  "kamada_kawai",
  "partite",
  "random",
  "shell",
  "spectral",
  "spiral",
  "spring",
  "tree",
];

/** The graph of `layout`, with its name under it. */
function drawn(layout: m.LayoutName): m.Mobject {
  const graph = m.Graph(vertices, edges, {
    layout,
    layoutScale: 0.7,
    partitions: [
      [1, 2, 3],
      [4, 5, 6],
    ],
    rootVertex: 1,
    layoutConfig: { nlist: [[1], [2, 3, 4, 5, 6]], vertexSpacing: [0.5, 0.5] },
    vertexConfig: { radius: 0.06 },
  });
  const name = m.Text(layout, { fontSize: 28 }).nextTo(graph, m.DOWN, { buff: 0.15 });
  return m.VGroup(graph, name);
}

export default AulaChapter({
  id: "graphs",
  heading: say`Graphs`,
  metaphor: "one small tree in nine layouts.",
  ambientMotion: "off",
  timeline: () => {
    const grid = m
      .VGroup(...layouts.map(drawn))
      .arrangeInGrid({ rows: 2, cols: 5, buff: [0.7, 0.3] })
      .moveTo([0, 0.3]);
    return [
      paragraph(),
      say`One tree of six vertices, drawn in each of the nine layouts.`,
      show`nine graphs fade in, each with the name of its layout``25%`((s) => {
        s.play(m.FadeIn(grid));
      }),
    ];
  },
});
