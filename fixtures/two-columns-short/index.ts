import { AulaVideo, m, say } from "@beff/aula";
import { theme } from "../../examples/example-kit/index.ts";

export default AulaVideo({
  id: "two-columns-short",
  music: false,
  title: say`Two Columns Short`,
  theme: m.mergeTheme(theme, { narration: { paragraphPauseSeconds: 0, sentencePauseSeconds: 0 } }),
  storyboard: `A test fixture: the chapter of fixtures/two-columns, with no pauses between paragraphs and sentences. The web tests play it to its end (packages/web-tests/tests/first-play.spec.ts), so a short video is a short test. fixtures/two-columns keeps its pauses: its golden frames depend on them. Colours: assets teal, liabilities blue, equity gold.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./a-bank-in-two-columns.ts")],
});
