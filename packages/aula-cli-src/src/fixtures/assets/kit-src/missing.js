// A module of the kit that imports a file that the kit does not have (`asset-error-kit/missing`).
import { m } from "@beff/aula";
import missing from "./brand/missing.svg";

/** A card that draws the missing file on the title card. */
export const missingLogo = (s, heading) => {
  if (heading.chapter === 0) s.add(m.Image(missing, { height: 0.5 }));
  m.card(s, heading);
};
