// A kit as npm installs it (plain JavaScript in node_modules): the cards of the error tests.
// The test copies this folder to node_modules/asset-error-kit/ of a fixture project.
import { m } from "@beff/aula";

/** A card that draws a file that the kit does not have, on the title card. */
export const missingLogo = (s, heading) => {
  if (heading.chapter === 0) s.add(m.Image("./brand/missing.svg", { height: 0.5 }));
  m.card(s, heading);
};

/** A card that throws on the title card. */
export const throwing = (s, heading) => {
  if (heading.chapter === 0) throw new Error("the card failed");
  m.card(s, heading);
};

/** A card that draws the logo of the kit on the title card. */
export const logo = (s, heading) => {
  if (heading.chapter === 0) s.add(m.Image("./brand/logo.svg", { height: 0.5 }).toEdge(m.DOWN, { buff: 0.6 }));
  m.card(s, heading);
};
