import { m, AulaChapter, paragraph, say, show } from "@beff/aula";

export default AulaChapter({
  id: "a-quiet-arrival",
  heading: say`A quiet arrival`,
  metaphor: "a quiet arrival at the start of the day.",
  camera: "drift",
  timeline: () => {
    const squares = [-3, -1.8, -0.6, 0.6, 1.8, 3].map((x, i) =>
      m
        .Square({ sideLength: 0.7 })
        .setFill(["#57C4AD", "#4C9AFF", "#FFC24C", "#F28B82", "#B39DDB", "#57C4AD"][i] ?? "#57C4AD")
        .moveTo([x, 1.3]),
    );
    const dot = m.Dot([-3.4, -0.9], { radius: 0.14 }).setFill("#FFC24C");
    let bar: m.Mobject = m
      .Rectangle({ width: 0.4, height: 0.35 })
      .setFill("#4C9AFF", { opacity: 0.85 })
      .moveTo([-3.2, -1.7]);
    const wider = (width: number): m.Mobject =>
      m
        .Rectangle({ width, height: 0.35 })
        .setFill("#4C9AFF", { opacity: 0.85 })
        .moveTo([-3.2 + width / 2 - 0.2, -1.7]);

    return [
      paragraph({}, {}),
      say`The path runs beside the soft grass beside it while the road leads onward.`,
      show`a square grows at the top and the gold dot steps right, while the blue bar stretches below``25%`((s) => {
        s.add(bar, dot);
        s.play(m.FadeIn(squares[0]), m.FadeIn(dot));
      }),
      say`The gate stretches along the green rows to the horizon and the day continues calmly.`,
      show`the next square grows, the dot steps on, and the bar stretches a little further``25%`((s) => {
        const grown = wider(1.15);
        s.play(m.Transform(bar, grown));
        bar = grown;
      }),

      paragraph({}, {}),
      say`The cart follows the worn stones at its edge while the work proceeds without haste.`,
      show`another square appears above, the dot moves on, and the bar grows under it``25%`((s) => {
        s.play(m.GrowFromCenter(squares[1]), dot.animate.shift([0.85, 0]));
      }),
      say`The basket crosses the picked fruit in its shade before the light begins to fade.`,
      show`the row fills one square at a time as the dot travels along the bar``25%`((s) => {
        const grown = wider(1.9);
        s.play(m.Transform(bar, grown));
        bar = grown;
      }),

      paragraph({}, {}),
      say`The field winds through the leaves along its length as the season turns toward autumn.`,
      show`a new square grows into the row while the bar reaches further right``25%`((s) => {
        s.play(m.GrowFromCenter(squares[2]), dot.animate.shift([0.85, 0]));
      }),
      say`The row cuts through the wheels on the packed earth and the field prepares for rest.`,
      show`the last square grows to complete the row above the finished bar``25%`((s) => {
        const grown = wider(2.65);
        s.play(m.Transform(bar, grown));
        bar = grown;
      }),

      paragraph({}, {}),
      say`The furrow passes the deep cuts in the earth while the road leads onward.`,
      show`a square grows at the top and the gold dot steps right, while the blue bar stretches below``25%`((s) => {
        s.play(m.GrowFromCenter(squares[3]), dot.animate.shift([0.85, 0]));
      }),
      say`The hedge runs beside the tall posts at its side and the day continues calmly.`,
      show`the next square grows, the dot steps on, and the bar stretches a little further``25%`((s) => {
        const grown = wider(3.4);
        s.play(m.Transform(bar, grown));
        bar = grown;
      }),
    ];
  },
});
