// The rules of the narrator's clock (RULES.md, Scripts): each reads the seconds of the moves and
// of the speech of a chapter, on the clock of `aula check`, `timeline`, `preview` and `export`.

import type { Rule } from "@beff/aula";

/** `slow-move`: a move that runs `factor` times its length in Manim, or more. A move whose
 * plays are all at the floor of half a second is not the choice of the move. */
export const slowMove: Rule<{ factor: number }> = {
  id: "slow-move",
  options: { factor: 3 },
  create: ({ factor }) => ({
    timedMove(move, report) {
      const { seconds, manim } = move;
      if (move.atFloor || manim <= 0 || seconds < factor * manim) return;
      report({
        message: `this move runs ${seconds.toFixed(1)} s, ${(seconds / manim).toFixed(1)} times its ${manim.toFixed(1)} s in Manim: it moves slowly`,
        hint: "give the move a smaller share of its say, as show`note``10%`; for a slow motion on purpose, write its run times in Manim, as { runTime: 3 }",
      });
    },
  }),
};

/** The seconds that a viewer needs to read `words` words (BCAP, "Duration of hold"): 2 s and
 * 0.2 s for each word, or 3 s and 0.2 s for each word from 10 words. */
const readingSeconds = (words: number): number => (words >= 10 ? 3 : 2) + 0.2 * words;

/** `text-brief`: a text that is on screen for less than its reading time, from the frame where
 * it is fully shown to the frame where it starts to leave or to change. The words are those of
 * all the texts that the same move shows. Without a clock, `layout-brief` finds a text that
 * leaves in the move that shows it. */
export const textBrief: Rule = {
  id: "text-brief",
  options: {},
  create: () => ({
    timedMove(move, report) {
      const words = move.texts.reduce((sum, t) => sum + t.words, 0);
      const needed = readingSeconds(words);
      for (const t of move.texts) {
        if (t.seconds >= needed) continue;
        report({
          message: `${JSON.stringify(t.content)} is on screen for ${t.seconds.toFixed(1)} s: ${String(words)} ${words === 1 ? "word needs" : "words need"} ${needed.toFixed(1)} s`,
          hint: "keep it until a later move, or show it earlier in its say",
        });
      }
    },
  }),
};

/** `narration-waits`: the narration waits `seconds` or more for a move. */
export const narrationWaits: Rule<{ seconds: number }> = {
  id: "narration-waits",
  options: { seconds: 1 },
  create: ({ seconds }) => ({
    timedMove(move, report) {
      if (move.narrationWaits < seconds) return;
      report({
        message: `the narration waits ${move.narrationWaits.toFixed(1)} s for this move`,
        hint: "give its say more words, or give the move fewer parts or a smaller share",
      });
    },
  }),
};

/** `long-paragraph`: a paragraph that speaks more than `maxWords` words with no pause. A
 * narration that the narrator did not count (an estimate) has no finding. */
export const longParagraph: Rule<{ maxWords: number }> = {
  id: "long-paragraph",
  options: { maxWords: 45 },
  create: ({ maxWords }) => ({
    timedChapter(chapter, report) {
      chapter.timed.forEach((p, i) => {
        const words = p.spokenWords;
        if (words == null || words <= maxWords) return;
        report({
          message: `this paragraph speaks ${String(words)} words (${p.seconds.toFixed(0)} s) with no pause`,
          at: chapter.paragraphs[i]?.place,
          hint: `split it: 2 to 4 sentences, one idea, then a pause (a new paragraph); at most ${String(maxWords)} words`,
        });
      });
    },
  }),
};

/** `held-picture-speech`: one picture that stays over two or more spoken lines for more than
 * `seconds` of their speech. A picture is a move or an embed under a say; it holds from that say
 * to the say before the next picture of the paragraph. A narration with no word times (an
 * estimate) has no finding. */
export const heldPictureSpeech: Rule<{ seconds: number }> = {
  id: "held-picture-speech",
  options: { seconds: 14 },
  create: (options) => ({
    timedChapter(chapter, report) {
      chapter.paragraphs.forEach((p, i) => {
        const timed = chapter.timed[i];
        if (timed == null || !timed.wordTimes) return;
        const pictures = p.says
          .map((_, k) => k)
          .filter((k) => p.moves.some((m) => m.say === k) || p.embeds.some((e) => e.say === k));
        pictures.forEach((from, n) => {
          const until = (pictures[n + 1] ?? p.says.length) - 1;
          const count = until - from + 1;
          if (count < 2) return;
          const seconds = (timed.says[until + 1] ?? 0) - (timed.says[from] ?? 0);
          if (seconds > options.seconds)
            report({
              message: `this picture holds for ${seconds.toFixed(0)} s of speech across ${String(count)} spoken lines`,
              at: p.says[until]?.place,
              hint: "add a show for a later spoken line, or shorten the words on this still picture",
            });
        });
      });
    },
  }),
};

/** `fast-chapter`: a chapter that speaks more than `maxWordsAMinute` words a minute, over its
 * length on the narrator's clock (its heading, paragraphs, pauses and waits). */
export const fastChapter: Rule<{ maxWordsAMinute: number }> = {
  id: "fast-chapter",
  options: { maxWordsAMinute: 185 },
  create: ({ maxWordsAMinute }) => ({
    timedChapter(chapter, report) {
      const pace = chapter.pace;
      if (pace == null || pace.seconds <= 0) return;
      const rate = pace.wordsAMinute;
      if (Math.round(rate) <= maxWordsAMinute) return;
      report({
        message: `this chapter speaks ${rate.toFixed(0)} words a minute (${String(pace.words)} words in ${pace.seconds.toFixed(0)} s)`,
        hint: `cut words, not pauses: remove words, or split a long paragraph; at most ${String(maxWordsAMinute)} words a minute`,
      });
    },
  }),
};
