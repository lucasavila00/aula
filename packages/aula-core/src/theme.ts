// The default theme (`m.theme`): the colours, the fonts and the text sizes of the card and the
// docked heading, and the colour of the frame. The default theme of a project.
import type { Color } from "./engine.ts";

/** The colours, the fonts and the text sizes of the chrome (the title card, the chapter cards and
 * the docked heading), and the colour of the frame. A project gives it to
 * `defineProject({ theme })`; the default is `m.theme`. The card reads it (`Heading.theme`). */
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
  /** The font family of the big heading and the docked heading, drawn `m.BOLD` (weight 700): a
   * family of the project's fonts (`defineProject({ fonts })`) with a file of weight 700, or a
   * built-in family. The default is the house font. */
  headingFont?: string;
  /** The default font family: the family of every text that gives no `font` (each `m.Text`,
   * `m.MarkupText`, `m.Paragraph`, `m.DecimalNumber` and label of the chapters, the kicker and
   * the docked chapter number). It needs a file of weight 400. The default is the house font. */
  bodyFont?: string;
  /** The monospace font family: the family of `m.Code` and of `font: "Monospace"`. It needs a
   * file of weight 400. The default is JetBrains Mono. */
  monoFont?: string;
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
