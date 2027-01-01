import { m, AulaChapter, paragraph, say, show } from "@beff/aula";

/** One object of each kind of text of the engine, by name. A test makes them with the project's
 * fonts and with none, and checks that no glyph of a built-in face is in the first set
 * (packages/aula-project/test/fonts-parity.test.ts). Make them in the timeline: a text keeps the
 * fonts that were set when it was made. */
export function everyKind() {
  const square = m.Square({ sideLength: 0.6 });
  const axes = m.Axes({ xRange: [0, 4, 1], yRange: [0, 2, 1], xLength: 3, yLength: 1.5 });
  return {
    text: m.Text("Café — “quoted” 3 × 4°…", { fontSize: 28 }),
    styled: m.Text("bold and italic", { fontSize: 28, t2w: { bold: m.BOLD }, t2s: { italic: m.ITALIC } }),
    markup: m.MarkupText("a <b>bold</b> and <i>slanted</i> word", { fontSize: 28 }),
    paragraph: m.Paragraph("two lines", "of a paragraph", { fontSize: 28 }),
    integer: m.Integer(42, { fontSize: 36 }),
    decimal: m.DecimalNumber(1.25, { numDecimalPlaces: 2, fontSize: 36 }),
    monoNumber: m.DecimalNumber(7, { numDecimalPlaces: 0, fontSize: 36, role: "mono" }),
    code: m.Code({ codeString: "const café = 1; // ok", language: "ts", paragraphConfig: { fontSize: 28 } }),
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
    barChart: m.BarChart([1, 2], {
      barNames: ["left", "right"],
      yRange: [0, 2, 1],
      xLength: 3,
      yLength: 2.4,
      xAxisConfig: { fontSize: 28 },
      yAxisConfig: { fontSize: 28 },
    }),
    axisLabel: axes.getXAxisLabel("\\text{time}"),
    braceText: m.BraceText(square, "a side"),
    variable: m.Variable(3, "\\text{price}"),
  } satisfies Record<string, m.Mobject>;
}

export default AulaChapter({
  id: "every-kind-of-text",
  heading: say`Every kind of text`,
  metaphor: "a page set in one family.",
  ambientMotion: "off",
  timeline: () => {
    const kinds = everyKind();
    const { text, styled, markup, paragraph: lines, integer, decimal, monoNumber, title } = kinds;
    const top = m
      .VGroup(text, styled, markup, lines, m.VGroup(integer, decimal, monoNumber).arrange(m.RIGHT, { buff: 0.6 }))
      .arrange(m.DOWN, { buff: 0.25 })
      .moveTo([0, 0.3]);

    const { code, table, numberLine } = kinds;
    const blocks = m.VGroup(code, table, numberLine).arrange(m.DOWN, { buff: 0.35 }).moveTo([0, 0.4]);

    const { tex, mathText, list, axisLabel, braceText, variable, barChart } = kinds;
    const formulas = m
      .VGroup(tex, mathText, list, m.VGroup(braceText, variable, axisLabel).arrange(m.RIGHT, { buff: 0.6 }))
      .arrange(m.DOWN, { buff: 0.3 })
      .scale(0.8)
      .moveTo([-2.6, 0.3]);
    barChart.moveTo([4.4, 0.3]);
    const charts = m.VGroup(formulas, barChart);

    return [
      paragraph(),
      say`Every text of the page uses the family of the project.`,
      say`The title, the plain line, the styled words, the two lines of the paragraph and the three numbers are set in it.`,
      show`a title, text lines and numbers fade in``10%`((s) => {
        s.play(m.FadeIn(title), m.FadeIn(top));
      }),
      say`The decimal counts up, and its new digits keep the same family.`,
      show`the decimal counts up``25%`((s) => {
        s.play(m.ChangeDecimalToValue(decimal, 2.5));
      }),

      paragraph(),
      say`The code and the table use it too.`,
      say`The line of code, the four cells of the table and the numbers of the line are set in it.`,
      show`the text lines give way to code, a table and a number line``10%`((s) => {
        s.play(m.FadeOut(top), m.FadeIn(blocks));
      }),

      paragraph(),
      say`So do the formulas and the charts.`,
      say`The formula, the list, the label of the brace, the variable and the names of the bars are set in it.`,
      show`they give way to formulas, a list, a brace and a bar chart``10%`((s) => {
        s.play(m.FadeOut(blocks), m.FadeIn(charts));
      }),
    ];
  },
});
