// A kit that ships its own files: the logo of its cards, and a font (theme.ts). An import starts at the folder
// of the file that has it, so `import LOGO from "./brand/logo.svg"` is the file of this kit, in
// every project that uses the kit. `theme.ts` is its part of a theme; a project gives
// its own logo with `makeCard({ logo })`.
import { m, type Asset } from "@beff/aula";
import LOGO from "./brand/logo.svg";

/** The card of the kit: the logo under the title on the title card, and small in a corner of the
 * frame in each chapter, where it stays. `logo` replaces the logo of the kit. */
export const makeCard =
  (o: { logo?: Asset } = {}): m.Card =>
  (s, heading) => {
    const file = o.logo ?? LOGO;
    if (heading.chapter === 0) s.add(m.Image(file, { height: 0.55 }).toEdge(m.DOWN, { buff: 0.6 }));
    else s.addFixedInFrameMobjects(m.Image(file, { height: 0.3 }).toCorner(m.DR, { buff: 0.3 }));
    m.card(s, heading);
  };
