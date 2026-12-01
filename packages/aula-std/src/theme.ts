// The theme of the standard library: the colours and the text sizes of the card and the docked
// heading, and the colour of the frame. The default theme of a project.
import type { m } from "@beff/aula";

/** The colours and the text sizes of the chrome (the title card, the chapter cards and the docked
 * heading), and the colour of the frame. A project gives it to `defineProject({ theme })`; the
 * default is `std.theme`. The card reads it (`Heading.theme`). */
export interface Theme {
  /** The colour of the frame. */
  background: m.Color;
  /** The big heading of the card. */
  heading: m.Color;
  /** The kicker and the rule of the card, and the docked chapter number. */
  accent: m.Color;
  /** The docked heading. */
  docked: m.Color;
  /** The font size of the big heading. */
  headingSize: number;
  /** The font size of the kicker above it. */
  kickerSize: number;
  /** The font size of the docked heading. */
  dockedSize: number;
  /** The font size of the docked chapter number. */
  numberSize: number;
}

/** The default theme: light text on a dark frame, with an amber accent. A kit can spread it and
 * give its own colours: `{ ...std.theme, background: BG }`. */
export const theme: Theme = {
  background: "#0F1318",
  heading: "#ECE7DC",
  accent: "#E9B04A",
  docked: "#7E8A96",
  headingSize: 52,
  kickerSize: 20,
  dockedSize: 24,
  numberSize: 16,
};
