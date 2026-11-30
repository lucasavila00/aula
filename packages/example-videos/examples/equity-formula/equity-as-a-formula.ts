import { m, defineScene } from "@beff/lonim";
import { kit } from "example-kit";
const README = "packages/lonim/README.md";

export default defineScene(
  {
    heading: "Equity as a formula",
    metaphor: "the balance sheet as one line of algebra.",
  },
  (s) => {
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

    kit.paragraph(s, {
      sources: [README],
      mechanism: "what a bank owns pays for what it owes, and the rest is equity.",
      labels: [],
    });
    s.say("What a bank owns equals what it owes plus its equity.");
    s.show("the formula writes itself, each word in the colour of its block");
    s.play(m.Write(owns), { runTime: 1.5 });

    kit.paragraph(s, {
      sources: ["recap"],
      mechanism: "equity is the difference between the columns.",
      labels: [],
    });
    s.say("Move the debts across, and equity is the gap between them.");
    s.show("the words slide to their new places; the plus turns into a minus");
    s.play(m.TransformMatchingTex(owns, gap, { pathArc: m.PI / 2 }), { runTime: 1.5 });
  },
);
