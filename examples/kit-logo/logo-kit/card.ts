// A kit that ships its own files: the logo of its cards and a font. An import starts at the folder
// of the file that has it, so `import LOGO from "./brand/logo.svg"` is the file of this package, in
// every project that uses the kit. The kit exports its part of a theme (`theme`); a project gives
// its own logo with `makeCard({ logo })`.
import { m, type Asset, type FontFile } from "@beff/aula";
import LOGO from "./brand/logo.svg";
import mono from "./fonts/NotoSansMono-Regular.ttf";

/** The font of the kit: a file of this package. */
const fonts: FontFile[] = [{ family: "Logo Mono", file: mono }];

/** The card of the kit: the logo under the title on the title card, and small in a corner of
 * each chapter card. `logo` replaces the logo of the kit. */
export const makeCard =
  (o: { logo?: Asset | null | undefined } = {}): m.Card =>
  (s, heading) => {
    const file = o.logo ?? LOGO;
    const logo =
      heading.chapter === 0
        ? m.Image(file, { height: 0.55 }).toEdge(m.DOWN, { buff: 0.6 })
        : m.Image(file, { height: 0.3 }).toCorner(m.DR, { buff: 0.3 });
    s.add(logo);
    // The logo stays chrome with the parts of the card: each call of `chrome` replaces the list.
    m.card(s, { ...heading, chrome: (...items) => heading.chrome(logo, ...items) });
  };

/** The part of a theme of the kit: its font for the body texts, and its card. */
export const theme: m.ThemePart = { picture: { bodyFont: "Logo Mono", fonts, card: makeCard() } };
