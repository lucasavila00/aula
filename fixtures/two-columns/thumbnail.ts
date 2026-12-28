// A tiny example project for tests: one balance sheet, a few seconds of video. Colours: assets teal, liabilities blue, equity gold.
import { AulaThumbnail, m } from "@beff/aula";

export default AulaThumbnail((theme) => m.Rectangle({ width: 8, height: 4, color: theme.picture.accent }));
