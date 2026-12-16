import { AulaVideo, m, say } from "@beff/aula";
import { theme } from "example-kit";
import aBankInTwoColumns from "../two-columns/a-bank-in-two-columns.ts";

export default AulaVideo({
  id: "two-columns-short",
  music: false,
  title: say`Two Columns Short`,
  theme: m.mergeTheme(theme, { narration: { paragraphPauseSeconds: 0, sentencePauseSeconds: 0 } }),
  storyboard: `A test fixture: the chapter of fixtures/two-columns, with no pauses between paragraphs and sentences. The web tests of \`aula web\` play it to its end and edit its chapter (packages/web-tests/tests/node.spec.ts), so a short video is a short test. fixtures/two-columns keeps its pauses: its golden frames depend on them. Colours: assets teal, liabilities blue, equity gold.`,
  thumbnail: (theme) => m.Rectangle({ width: 4, height: 6, color: theme.picture.accent }),
  chapters: [aBankInTwoColumns],
});
