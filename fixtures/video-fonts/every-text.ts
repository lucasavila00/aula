import { m, AulaChapter, paragraph, say, show } from "@beff/aula";

/** One object of each kind of text of the engine, by name. A test makes them with the project's
 * fonts and with none, and checks that no glyph of a built-in face is in the first set
 * (packages/aula-video/test/fonts-parity.test.ts). Make them in the timeline: a text keeps the
 * fonts that were set when it was made. The test reads it by name, so knip cannot see the use.
 * @public */
export function everyKind() {
  const square = m.Square({ sideLength: 0.6 });
  const axes = m.Axes({ xRange: [0, 4, 1], yRange: [0, 2, 1], xLength: 3, yLength: 1.5 });
  return {
    text: m.Text("Café — “quoted” 3 × 4°…", { fontSize: 28 }),
    styled: m.Text("bold and italic", { fontSize: 28, t2w: { bold: m.BOLD }, t2s: { italic: m.ITALIC } }),
    markup: m.MarkupText("a <b>bold</b> and <i>slanted</i> word", { fontSize: 28 }),
    paragraph: m.Paragraph("two lines", "of a paragraph", { fontSize: 24 }),
    integer: m.Integer(42, { fontSize: 36 }),
    decimal: m.DecimalNumber(1.25, { numDecimalPlaces: 2, fontSize: 36 }),
    monoNumber: m.DecimalNumber(7, { numDecimalPlaces: 0, fontSize: 36, role: "mono" }),
    code: m.Code({ codeString: "const café = 1; // ok", language: "ts" }),
    table: m.Table(
      [
        ["1", "2"],
        ["3", "4"],
      ],
      { hBuff: 0.6, vBuff: 0.4 },
    ),
    numberLine: m.NumberLine({ xRange: [0, 4, 1], length: 4, includeNumbers: true }),
    tex: m.Tex("a \\textbf{bold} word, \\textit{slanted}, \\texttt{code} and $x^2$"),
    mathText: m.MathTex("\\text{area} = \\pi r^2"),
    title: m.Title("A title"),
    list: m.BulletedList("one point", "another point"),
    barChart: m.BarChart([1, 2], { barNames: ["left", "right"], yRange: [0, 2, 1] }),
    axisLabel: axes.getXAxisLabel("\\text{time}"),
    braceText: m.BraceText(square, "a side"),
    variable: m.Variable(3, "\\text{price}"),
  } satisfies Record<string, m.Mobject>;
}

export default AulaChapter({
  id: "every-kind-of-text",
  heading: say`Every kind of text`,
  metaphor: "a page set in one family.",
  camera: "off",
  timeline: () => {
    const kinds = everyKind();
    const { text, styled, markup, paragraph: lines, integer, decimal, monoNumber, code, table, numberLine } = kinds;
    const top = m
      .VGroup(text, styled, markup, lines, m.VGroup(integer, decimal, monoNumber).arrange(m.RIGHT, { buff: 0.6 }))
      .arrange(m.DOWN, { buff: 0.25 })
      .scale(0.8)
      .moveTo([-3.4, 1.3]);
    code.scale(0.6).moveTo([3.4, 2.6]);
    table.scale(0.45).moveTo([3.4, 1.4]);
    numberLine.scale(0.7).moveTo([-3.4, -0.9]);
    const { tex, mathText, title, list, barChart, axisLabel, braceText, variable } = kinds;
    const right = m
      .VGroup(tex, mathText, list, m.VGroup(braceText, variable).arrange(m.RIGHT, { buff: 0.5 }), axisLabel)
      .arrange(m.DOWN, { buff: 0.25 })
      .scale(0.55)
      .moveTo([3.2, -0.7]);
    barChart.scale(0.55).moveTo([-0.4, -1.7]);

    return [
      paragraph({}, {}),
      say`Every text of the page uses the family of the project.`,
      show`a title, text lines and numbers fade in on the left``25%`((s) => {
        s.play(m.FadeIn(title), m.FadeIn(top));
      }),

      paragraph({}, {}),
      say`The code, the table, the formulas and the charts use it too.`,
      show`code, a table, formulas, a list and charts fade in``50%`((s) => {
        s.play(m.FadeIn(code), m.FadeIn(table), m.FadeIn(numberLine), m.FadeIn(right), m.FadeIn(barChart));
        s.play(m.ChangeDecimalToValue(decimal, 2.5));
      }),
    ];
  },
});
