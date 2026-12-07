// The default theme (`m.theme`): the colours and the text sizes of the card and the docked
// heading, and the colour of the frame. The default theme of a project.
import type { Color } from "./engine.ts";

/** The colours and the text sizes of the chrome (the title card, the chapter cards and the docked
 * heading), and the colour of the frame. A project gives it to `defineProject({ music: false, theme })`; the
 * default is `m.theme`. The card reads it (`Heading.theme`). */
export interface Theme {
  /** The colour of the frame. */
  background: Color;
  /** The big heading of the card. */
  heading: Color;
  /** The kicker and the rule of the card, and the docked chapter number. */
  accent: Color;
  /** The docked heading. */
  docked: Color;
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
 * give its own colours: `{ ...m.theme, background: BG }`. */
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
