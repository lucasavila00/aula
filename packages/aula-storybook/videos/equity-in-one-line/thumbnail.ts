import { AulaThumbnail, m } from "@beff/aula";
import { kit } from "example-kit";

const equityFormula = () =>
  m.MathTex("\\text{equity}", "=", "\\text{assets}", "-", "\\text{debts}", {
    fontSize: 96,
    texToColorMap: { "\\text{equity}": kit.EQUITY, "\\text{assets}": kit.ASSET, "\\text{debts}": kit.LIAB },
  });

export default AulaThumbnail(equityFormula);
