// A rule that reads the clock. It is not in shared/: `repository-layout` and `repository-import` find that.
import type { Rule } from "@beff/aula";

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
