import { m, AulaChapter, paragraph, say, show } from "@beff/aula";
import { kit } from "../../examples/example-kit/index.ts";

export default AulaChapter({
  id: "equity-as-a-formula",
  heading: say`Equity as a formula`,
  metaphor: "the balance sheet as one line of algebra.",
  camera: "push-in",
  timeline: () => {
    const COLORS = {
      "\\text{assets}": kit.ASSET,
      "\\text{liabilities}": kit.LIAB,
      "\\text{equity}": kit.EQUITY,
    };
    const owns = m.MathTex("\\text{assets}", "=", "\\text{liabilities}", "+", "\\text{equity}", {
      fontSize: 72,
      texToColorMap: COLORS,
    });
    const gap = m.MathTex("\\text{equity}", "=", "\\text{assets}", "-", "\\text{liabilities}", {
      fontSize: 72,
      texToColorMap: COLORS,
    });

    return [
      paragraph(),
      say`What a bank owns equals what it owes plus its equity.`,
      show`the formula writes itself, each word in the colour of its block``25%`((s) => {
        s.play(m.Write(owns));
      }),

      paragraph(),
      say`Move the debts across, and equity is the difference.`,
      show`the words slide to their new places; the plus turns into a minus``25%`((s) => {
        s.play(m.TransformMatchingTex(owns, gap, { pathArc: m.PI / 2 }));
      }),
    ];
  },
});
