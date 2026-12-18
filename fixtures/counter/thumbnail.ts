import { AulaThumbnail, m } from "@beff/aula";

export default AulaThumbnail((theme) =>
  m.DecimalNumber(9, { numDecimalPlaces: 0, fontSize: 96, color: theme.picture.ink }),
);
