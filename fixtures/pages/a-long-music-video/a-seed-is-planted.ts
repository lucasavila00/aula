import { m, AulaChapter, paragraph, say, show } from "@beff/aula";

export default AulaChapter({
  id: "a-seed-is-planted",
  heading: say`A seed is planted`,
  metaphor: "a seed taking root in prepared soil, with a row of squares above a growing bar.",
  camera: "push-in",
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
      say`The sprout drinks the steady air through the field and the work begins again.`,
      show`a square grows at the top and the gold dot steps right, while the blue bar stretches below``25%`((s) => {
        s.add(bar, dot);
        s.play(m.FadeIn(squares[0]), m.FadeIn(dot));
      }),
      say`The leaf turns toward the cool water under the surface while light falls across the field.`,
      show`the next square grows, the dot steps on, and the bar stretches a little further``25%`((s) => {
        const grown = wider(1.15);
        s.play(m.Transform(bar, grown));
        bar = grown;
      }),

      paragraph({}, {}),
      say`The stem finds the quiet shade of the row and waits for the next bright day.`,
      show`another square appears above, the dot moves on, and the bar grows under it``25%`((s) => {
        s.play(m.GrowFromCenter(squares[1]), dot.animate.shift([0.85, 0]));
      }),
      say`The rain settles into the long warmth of the afternoon while the whole row grows stronger.`,
      show`the row fills one square at a time as the dot travels along the bar``25%`((s) => {
        const grown = wider(1.9);
        s.play(m.Transform(bar, grown));
        bar = grown;
      }),

      paragraph({}, {}),
      say`The sun takes in the gentle rain on its leaves before the next rain arrives.`,
      show`a new square grows into the row while the bar reaches further right``25%`((s) => {
        s.play(m.GrowFromCenter(squares[2]), dot.animate.shift([0.85, 0]));
      }),
      say`The seed holds the clear sky above it as the season moves onward.`,
      show`the last square grows to complete the row above the finished bar``25%`((s) => {
        const grown = wider(2.65);
        s.play(m.Transform(bar, grown));
        bar = grown;
      }),

      paragraph({}, {}),
      say`The soil spreads through the soft earth around it and the work begins again.`,
      show`a square grows at the top and the gold dot steps right, while the blue bar stretches below``25%`((s) => {
        s.play(m.GrowFromCenter(squares[3]), dot.animate.shift([0.85, 0]));
      }),
      say`The root drinks the rich bed it rests in while light falls across the field.`,
      show`the next square grows, the dot steps on, and the bar stretches a little further``25%`((s) => {
        const grown = wider(3.4);
        s.play(m.Transform(bar, grown));
        bar = grown;
      }),

      paragraph({}, {}),
      say`The sprout turns toward the warm light of the morning and waits for the next bright day.`,
      show`another square appears above, the dot moves on, and the bar grows under it``25%`((s) => {
        s.play(m.GrowFromCenter(squares[4]), dot.animate.shift([0.85, 0]));
      }),
      say`The leaf finds the steady air through the field while the whole row grows stronger.`,
      show`the row fills one square at a time as the dot travels along the bar``25%`((s) => {
        const grown = wider(4.15);
        s.play(m.Transform(bar, grown));
        bar = grown;
      }),

      paragraph({}, {}),
      say`The stem settles into the cool water under the surface before the next rain arrives.`,
      show`a new square grows into the row while the bar reaches further right``25%`((s) => {
        s.play(m.GrowFromCenter(squares[5]), dot.animate.shift([0.85, 0]));
      }),
      say`The rain takes in the quiet shade of the row as the season moves onward.`,
      show`the last square grows to complete the row above the finished bar``25%`((s) => {
        const grown = wider(4.9);
        s.play(m.Transform(bar, grown));
        bar = grown;
      }),
    ];
  },
});
