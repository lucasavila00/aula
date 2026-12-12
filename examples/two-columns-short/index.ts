import { AulaVideo, m, say } from "@beff/aula";
import { method } from "@beff/aula-method";
import { theme } from "example-kit";
import aBankInTwoColumns from "../two-columns/a-bank-in-two-columns.ts";

export default AulaVideo({
  base: method(),
  id: "two-columns-short",
  music: false,
  title: say`Two Columns Short`,
  theme: m.mergeTheme(theme, { narration: { paragraphPauseSeconds: 0, sentencePauseSeconds: 0 } }),
  storyboard: `A test fixture: the chapter of examples/two-columns, with no pauses between paragraphs and sentences. The web tests of \`aula web\` play it to its end and edit its chapter (packages/web-tests/tests/node.spec.ts), so a short video is a short test. examples/two-columns keeps its pauses: its golden frames depend on them. Units are schematic. Colours: assets teal, liabilities blue, equity gold.`,
  chapters: [aBankInTwoColumns],
});
