import { m, defineChapter, paragraph, say, show } from "@beff/aula";

// Each kind of text of the engine, for the test that no text of a project with its own fonts
// reaches a built-in face (packages/aula-project/src/fonts-parity.test.ts).
export default defineChapter({
  heading: "Every kind of text",
  metaphor: "a page set in one family.",
  camera: "off",
  rows: () => {
    const markup = m.MarkupText("a <b>bold</b> and <i>slanted</i> word", { fontSize: 28 });
    const lines = m.Paragraph("two lines", "of a paragraph", { fontSize: 24 });
    const count = m.Integer(42, { fontSize: 36 });
    const amount = m.DecimalNumber(1.25, { numDecimalPlaces: 2, fontSize: 36 });
    const listing = m.Code({ codeString: "const x = 1;", language: "ts" });
    const table = m.Table(
      [
        ["1", "2"],
        ["3", "4"],
      ],
      { hBuff: 0.6, vBuff: 0.4 },
    );
    const line = m.NumberLine({ xRange: [0, 4, 1], length: 4, includeNumbers: true });
    const top = m.VGroup(markup, lines, m.VGroup(count, amount).arrange(m.RIGHT, { buff: 0.6 })).arrange(m.DOWN, {
      buff: 0.35,
    });
    top.moveTo([-3.2, 1.2]);
    listing.scale(0.7).moveTo([3.2, 1.6]);
    table.scale(0.5).moveTo([3.2, -0.6]);
    line.moveTo([-3.2, -1.9]);

    return [
      paragraph(),
      say`Every text of the page uses the family of the project.`,
      show`a markup line, a paragraph and two numbers fade in on the left``25%`((s) => {
        s.play(m.FadeIn(top));
      }),

      paragraph(),
      say`The code, the table and the number line use it too.`,
      show`a code block, a table and a number line fade in``50%`((s) => {
        s.play(m.FadeIn(listing), m.FadeIn(table), m.FadeIn(line));
        s.play(m.ChangeDecimalToValue(amount, 2.5));
      }),
    ];
  },
});
