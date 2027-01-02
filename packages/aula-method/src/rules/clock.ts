// The rules of the narrator's clock (RULES.md, Scripts): each reads the seconds of the moves and
// of the speech of a chapter, on the clock of `aula check`, `timeline`, `preview` and `export`.

import { count, durationText, type Rule } from "@beff/aula";

/** `slow-move`: a move that runs `factor` times its length in Manim, or more. A move whose
 * plays are all at the floor of half a second is not the choice of the move. */
export const slowMove: Rule<{ factor: number }> = {
  summary: "A move that runs its factor times its length in Manim or more.",
  options: { factor: 3 },
  create: ({ factor }) => ({
    timedMove(move, report) {
      const { seconds, manim } = move;
      if (move.atFloor || manim <= 0 || seconds < factor * manim) return;
      report({
        message: `this move runs ${durationText(seconds, 1)}, ${(seconds / manim).toFixed(1)} times its ${durationText(manim, 1)} in Manim: it moves slowly`,
        hint: "give the move a smaller share of its say, as show`note``10%`; for a slow motion on purpose, write its run times in Manim, as { runTime: 3 }",
      });
    },
  }),
};

/** `narration-waits`: the narration waits `seconds` or more for a move. */
export const narrationWaits: Rule<{ seconds: number }> = {
  summary: "The narration waits the given seconds or more for a move.",
  options: { seconds: 1 },
  create: ({ seconds }) => ({
    timedMove(move, report) {
      if (move.narrationWaits < seconds) return;
      report({
        message: `the narration waits ${durationText(move.narrationWaits, 1)} for this move`,
        hint: "give its say more words, or give the move fewer parts or a smaller share",
      });
    },
  }),
};

/** `long-paragraph`: a paragraph that speaks more than `maxWords` words with no pause. A
 * narration that the narrator did not count (an estimate) has no finding. */
export const longParagraph: Rule<{ maxWords: number }> = {
  summary: "A paragraph that the narrator counted speaks more than the maximum words with no pause.",
  options: { maxWords: 45 },
  languages: { "pt-BR": { maxWords: 40 }, es: { maxWords: 40 } },
  create: ({ maxWords }) => ({
    timedChapter(chapter, report) {
      chapter.timed.forEach((p, i) => {
        const words = p.spokenWords;
        if (words == null || words <= maxWords) return;
        report({
          message: `this paragraph speaks ${count(words)} words (${durationText(p.seconds, 0)}) with no pause`,
          at: chapter.paragraphs[i]?.place,
          hint: `split it: 2 to 4 sentences, one idea, then a pause (a new paragraph); at most ${count(maxWords)} words`,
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
  summary: "One picture holds over two or more spoken lines for more than the given seconds of speech.",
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
          const lines = until - from + 1;
          if (lines < 2) return;
          const seconds = (timed.says[until + 1] ?? 0) - (timed.says[from] ?? 0);
          if (seconds > options.seconds)
            report({
              message: `this picture holds for ${durationText(seconds, 0)} of speech across ${count(lines)} spoken lines`,
              at: p.says[until]?.place,
              hint: "add a show for a later spoken line, or shorten the words on this still picture",
            });
        });
      });
    },
  }),
};

/** `heavy-object`: the objects that one line shows take more than `maxBytes` bytes of the scene
 * after gzip. A chapter has a limit too (`limit-scene`). */
export const heavyObject: Rule<{ maxBytes: number }> = {
  summary: "The objects that one line shows take more bytes of the scene, after gzip, than the maximum.",
  options: { maxBytes: 250_000 },
  create: ({ maxBytes }) => ({
    timedChapter(chapter, report) {
      const scene = chapter.scene;
      if (scene == null) return;
      for (const line of scene.lines) {
        if (line.bytes <= maxBytes) continue;
        report({
          message: `the objects of this line take ${line.size} of the scene after gzip, and a chapter can have ${scene.limit}: ${line.cause}`,
          at: line.place,
          hint: line.fix,
        });
      }
    },
  }),
};

/** `fast-chapter`: a chapter that speaks more than `maxWordsAMinute` words a minute, over its
 * length on the narrator's clock (its heading, paragraphs, pauses and waits). */
export const fastChapter: Rule<{ maxWordsAMinute: number }> = {
  summary: "A chapter speaks more words a minute than the maximum over its length on the narrator's clock.",
  options: { maxWordsAMinute: 185 },
  languages: { "pt-BR": { maxWordsAMinute: 165 }, es: { maxWordsAMinute: 165 } },
  create: ({ maxWordsAMinute }) => ({
    timedChapter(chapter, report) {
      const pace = chapter.pace;
      if (pace == null || pace.seconds <= 0) return;
      const rate = pace.wordsAMinute;
      if (Math.round(rate) <= maxWordsAMinute) return;
      report({
        message: `this chapter speaks ${count(Math.round(rate))} words a minute (${count(pace.words)} words in ${durationText(pace.seconds, 0)})`,
        hint: `cut words, not pauses: remove words, or split a long paragraph; at most ${count(maxWordsAMinute)} words a minute`,
      });
    },
  }),
};
