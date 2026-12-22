import type { Rule } from "@beff/aula";

/** An error at each text with a character that no font has. */
export const missingGlyph: Rule = {
  summary: "A text has a character that no font has.",
  severity: "error",
  options: {},
  create: () => ({
    play(stage, report) {
      for (const t of stage.texts)
        if (t.missingGlyphs.length > 0) report({ message: `no glyph for ${t.missingGlyphs.join("")}: ${t.content}` });
    },
  }),
};
