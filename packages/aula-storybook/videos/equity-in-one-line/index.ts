import { m, say } from "@beff/aula";
import { kit } from "example-kit";

import { storyVideo } from "../shared/story-video.ts";

const equityFormula = () =>
  m.MathTex("\\text{equity}", "=", "\\text{assets}", "-", "\\text{debts}", {
    fontSize: 96,
    texToColorMap: { "\\text{equity}": kit.EQUITY, "\\text{assets}": kit.ASSET, "\\text{debts}": kit.LIAB },
  });

export default storyVideo({ title: say`Equity in One Line`, chapters: 1, picture: equityFormula });
