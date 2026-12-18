// Rules of the tests of the CLI (#1392): the CLI runs the rules of the theme of a video, and
// prints their findings. The rules of the method are in @beff/aula-method, which the CLI does not
// import; these read the same facts.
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

/** A warning at each move with its seconds, and at each paragraph with the words that the
 * narrator spoke and the seconds of its speech (from the first word of each say). */
export const clock: Rule = {
  summary: "A move or a chapter reports its timing.",
  options: {},
  create: () => ({
    timedMove(move, report) {
      report({ message: `the move runs ${move.seconds.toFixed(1)} s, ${move.manim.toFixed(1)} s in Manim` });
    },
    timedChapter(chapter, report) {
      if (chapter.pace != null) report({ message: `the chapter speaks ${String(chapter.pace.words)} words` });
      chapter.timed.forEach((p, i) => {
        const says = [...p.says].map((s) => s.toFixed(1)).join(" ");
        report({
          message: `${String(p.spokenWords)} words in ${p.seconds.toFixed(0)} s, word times ${String(p.wordTimes)}, says at ${says}`,
          at: chapter.paragraphs[i]?.place,
        });
      });
    },
  }),
};
