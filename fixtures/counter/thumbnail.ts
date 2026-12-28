// A test fixture: numbers that count in place. A counter is one text that stays on screen while its value changes.
import { AulaThumbnail, m } from "@beff/aula";

export default AulaThumbnail((theme) =>
  m.DecimalNumber(9, { numDecimalPlaces: 0, fontSize: 96, color: theme.picture.ink }),
);
