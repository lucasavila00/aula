// The default theme (`m.theme`): the colours, the fonts and the text sizes of the card and the
// docked heading, and the colour of the frame. The default theme of a project.
import type { Color, Weight } from "./engine.ts";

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
  /** The font family of the heading role: the big heading of the cards, the docked heading, and
   * each text with `role: "heading"`. A family of the project's fonts
   * (`defineProject({ fonts })`) or a built-in family. The default is the house font. */
  headingFont?: string;
  /** The weight of the heading role (a Pango name or 1 to 1000): the weight of a heading text that
   * gives none. The family needs a face of it. The default is 700 (`m.BOLD`). */
  headingWeight?: Weight;
  /** The font family of the body role: the family of every text that gives no `font` and no other
   * role (each `m.Text`, `m.MarkupText`, `m.Paragraph`, `m.DecimalNumber`, the text parts of
   * `m.Tex` and `m.MathTex`, the kicker and the docked chapter number). The default is the house
   * font. */
  bodyFont?: string;
  /** The weight of the body role. The default is 400 (`m.NORMAL`). */
  bodyWeight?: Weight;
  /** The font family of the mono role: the family of `m.Code`, of `\texttt` in `m.Tex`, and of
   * `font: "Monospace"`. The default is JetBrains Mono. */
  monoFont?: string;
  /** The weight of the mono role. The default is 400. */
  monoWeight?: Weight;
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
