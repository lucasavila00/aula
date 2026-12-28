// A test fixture: the chapter of fixtures/two-columns, with no pauses between paragraphs and sentences. The web tests play it to its end (packages/web-tests/tests/first-play.spec.ts), so a short video is a short test. fixtures/two-columns keeps its pauses: its golden frames depend on them. Colours: assets teal, liabilities blue, equity gold.
import { AulaThumbnail, m } from "@beff/aula";

export default AulaThumbnail((theme) => m.Rectangle({ width: 4, height: 6, color: theme.picture.accent }));
