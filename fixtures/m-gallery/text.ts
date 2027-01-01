import { m, AulaChapter, paragraph, say, show } from "@beff/aula";

export default AulaChapter({
  id: "text",
  heading: say`Text`,
  metaphor: "a styled line over two labelled shapes.",
  ambientMotion: "off",
  timeline: () => {
    const markup = m.MarkupText(
      'a <b>bold <i>and slanted</i></b> word, <span foreground="#58C4DD">blue <b>and bold</b></span>, and a <gradient from="#FF0000" to="#FFFF00">gradient</gradient>',
      { fontSize: 30 },
    );
    const ring = m.LabeledPolygram(
      [
        [-2, -1],
        [2, -1],
        [2, 1.4],
        [-2, 1.4],
      ],
      [
        [-1.2, -0.4],
        [-0.2, -0.4],
        [-0.2, 0.8],
        [-1.2, 0.8],
      ],
      { label: "ring", color: m.GREEN },
    );
    const star = m.LabeledPolygram(
      [
        [0, 1.4],
        [0.4, 0.3],
        [1.5, 0.3],
        [0.6, -0.3],
        [0.9, -1.3],
        [0, -0.7],
        [-0.9, -1.3],
        [-0.6, -0.3],
        [-1.5, 0.3],
        [-0.4, 0.3],
      ],
      { label: "star", color: m.ORANGE },
    );
    const shapes = m.VGroup(ring, star).arrange(m.RIGHT, { buff: 1.2 });
    const all = m.VGroup(markup, shapes).arrange(m.DOWN, { buff: 0.6 }).moveTo([0, -0.5]);
    return [
      paragraph(),
      say`A line of markup has nested tags, a coloured span and a gradient.`,
      show`a styled line and two labelled shapes fade in``40%`((s) => {
        s.play(m.FadeIn(all));
      }),
      say`Under it, two shapes each have a label in the middle.`,
    ];
  },
});
