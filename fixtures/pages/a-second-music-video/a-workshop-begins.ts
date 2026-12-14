import { m, AulaChapter, paragraph, say, show } from "@beff/aula";

export default AulaChapter({
  id: "a-workshop-begins",
  heading: say`A workshop begins`,
  metaphor: "a workshop opening with tools laid out in a row.",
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
      say`The bench shows the steel tools in their row as the afternoon light lengthens.`,
      show`a square grows at the top and the gold dot steps right, while the blue bar stretches below``25%`((s) => {
        s.add(bar, dot);
        s.play(m.FadeIn(squares[0]), m.FadeIn(dot));
      }),
      say`The hammer waits beside the first mark of the pencil and every tool finds its place.`,
      show`the next square grows, the dot steps on, and the bar stretches a little further``25%`((s) => {
        const grown = wider(1.15);
        s.play(m.Transform(bar, grown));
        bar = grown;
      }),

      paragraph({}, {}),
      say`The frame leans against the pale timber on the bench while the frame stands square.`,
      show`another square appears above, the dot moves on, and the bar grows under it``25%`((s) => {
        s.play(m.GrowFromCenter(squares[1]), dot.animate.shift([0.85, 0]));
      }),
      say`The joint keeps the small parts in a tray and the work moves one step onward.`,
      show`the row fills one square at a time as the dot travels along the bar``25%`((s) => {
        const grown = wider(1.9);
        s.play(m.Transform(bar, grown));
        bar = grown;
      }),

      paragraph({}, {}),
      say`The board rests by the square edge of the frame while the room stays quiet and ready.`,
      show`a new square grows into the row while the bar reaches further right``25%`((s) => {
        s.play(m.GrowFromCenter(squares[2]), dot.animate.shift([0.85, 0]));
      }),
      say`The screw keeps near the clean edge of the board before the next piece is lifted.`,
      show`the last square grows to complete the row above the finished bar``25%`((s) => {
        const grown = wider(2.65);
        s.play(m.Transform(bar, grown));
        bar = grown;
      }),

      paragraph({}, {}),
      say`The handle holds the fresh shavings on the floor as the afternoon light lengthens.`,
      show`a square grows at the top and the gold dot steps right, while the blue bar stretches below``25%`((s) => {
        s.play(m.GrowFromCenter(squares[3]), dot.animate.shift([0.85, 0]));
      }),
      say`The workshop shows the corner joint of the frame and every tool finds its place.`,
      show`the next square grows, the dot steps on, and the bar stretches a little further``25%`((s) => {
        const grown = wider(3.4);
        s.play(m.Transform(bar, grown));
        bar = grown;
      }),

      paragraph({}, {}),
      say`The bench waits beside the handle worn smooth while the frame stands square.`,
      show`another square appears above, the dot moves on, and the bar grows under it``25%`((s) => {
        s.play(m.GrowFromCenter(squares[4]), dot.animate.shift([0.85, 0]));
      }),
      say`The hammer leans against the steel tools in their row and the work moves one step onward.`,
      show`the row fills one square at a time as the dot travels along the bar``25%`((s) => {
        const grown = wider(4.15);
        s.play(m.Transform(bar, grown));
        bar = grown;
      }),

      paragraph({}, {}),
      say`The frame keeps the first mark of the pencil while the room stays quiet and ready.`,
      show`a new square grows into the row while the bar reaches further right``25%`((s) => {
        s.play(m.GrowFromCenter(squares[5]), dot.animate.shift([0.85, 0]));
      }),
      say`The joint rests by the pale timber on the bench before the next piece is lifted.`,
      show`the last square grows to complete the row above the finished bar``25%`((s) => {
        const grown = wider(4.9);
        s.play(m.Transform(bar, grown));
        bar = grown;
      }),
    ];
  },
});
