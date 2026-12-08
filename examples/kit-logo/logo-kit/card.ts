// A kit that ships its own files: the logo of its cards and a font. A path starts at the folder
// of the file that has the call, so `asset("./brand/logo.svg")` is the file of this package, in
// every project that uses the kit. A project gives its own logo with `makeCard({ logo })`.
import { asset, m, type Asset, type ProjectFont } from "@beff/aula";

const LOGO = asset("./brand/logo.svg");

/** The font of the kit: a file of this package. */
export const fonts: ProjectFont[] = [{ family: "Logo Mono", path: asset("./fonts/NotoSansMono-Regular.ttf") }];

/** The card of the kit: the logo under the title on the title card, and small in a corner of
 * each chapter card. `logo` replaces the logo of the kit. */
export const makeCard =
  (o: { logo?: Asset } = {}): m.Card =>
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
