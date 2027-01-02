// The storyboard rules of the method (RULES.md, Storyboards): each reads the text of a chapter
// (its paragraphs, says, moves and embeds) after the order pass has written it.

import { count, endsSentence, type NoOptions, type ParagraphFacts, type Rule } from "@beff/aula";

/** True when say `say` of `p` has a picture change: a move or an embed under it. */
const hasPicture = (p: ParagraphFacts, say: number): boolean =>
  p.moves.some((move) => move.say === say) || p.embeds.some((e) => e.say === say);

/** `no-intro`: a video with more than one chapter has only its title before chapter 1. */
export const noIntro: Rule<NoOptions> = {
  summary: "A video with more than one chapter has no hook after its title.",
  options: {},
  create: () => ({
    chapter(chapter, report) {
      if (chapter.number === 0 && chapter.count > 1 && chapter.paragraphs.length === 0)
        report({
          message: "the video has no hook after its title",
          hint: 'write one with AulaIntro in intro.ts, and name it in aula.json: "intro": "<localId>/intro.ts" (Scripts 9 of RULES.md)',
        });
    },
  }),
};

/** `no-metaphor`: the chapter names no recurring picture. An intro with only the title has no picture. */
export const noMetaphor: Rule<NoOptions> = {
  summary: "A chapter names no recurring picture.",
  options: {},
  create: () => ({
    chapter(chapter, report) {
      if (chapter.metaphor.trim() === "" && chapter.paragraphs.length > 0)
        report({ message: "the chapter has no metaphor", hint: "name the one recurring picture of the chapter" });
    },
  }),
};

/** `paragraph-no-move`: a paragraph with no move and no embed shows nothing new. */
export const paragraphNoMove: Rule<NoOptions> = {
  summary: "A paragraph has no move and no embed.",
  options: {},
  create: () => ({
    paragraph(p, _, report) {
      if (p.moves.length === 0 && p.embeds.length === 0)
        report({ message: "the paragraph has no move", hint: "add a show`…` with what changes on screen" });
    },
  }),
};

/** `held-picture-says`: more than `maxBareSays` spoken lines in a row with no new picture. */
export const heldPictureSays: Rule<{ maxBareSays: number }> = {
  summary: "More than the maximum spoken lines in a row have no new picture.",
  options: { maxBareSays: 1 },
  create: ({ maxBareSays }) => ({
    paragraph(p, _, report) {
      let bare = 0;
      p.says.forEach((say, i) => {
        if (hasPicture(p, i)) {
          bare = 0;
          return;
        }
        bare += 1;
        if (bare === maxBareSays + 1)
          report({
            message: `${count(bare)} spoken lines in a row have no new picture`,
            at: say.place,
            hint: "add a show under a spoken line, or join lines that share one still picture",
          });
      });
    },
  }),
};

/** `sparse-pictures`: a chapter with more than `maxSaysPerPicture` spoken lines for each picture
 * change. */
export const sparsePictures: Rule<{ maxSaysPerPicture: number }> = {
  summary: "A chapter has more spoken lines per picture change than the maximum.",
  options: { maxSaysPerPicture: 2 },
  create: ({ maxSaysPerPicture }) => ({
    chapter(chapter, report) {
      const says = chapter.paragraphs.reduce((n, p) => n + p.says.length, 0);
      const pictures = chapter.paragraphs.reduce((n, p) => n + p.moves.length + p.embeds.length, 0);
      if (pictures === 0) return;
      const ratio = says / pictures;
      if (ratio > maxSaysPerPicture)
        report({
          message: `this chapter has ${count(says)} spoken lines for ${count(pictures)} picture changes (${ratio.toFixed(1)} lines each)`,
          hint: "write about one spoken line for each picture change; split long holds into new shows",
        });
    },
  }),
};

/** `embed-no-sentence`: an embed under a say that does not end a sentence: the narration stops
 * in the middle of it. */
export const embedNoSentence: Rule<NoOptions> = {
  summary: "An embed is under a say that does not end a sentence.",
  options: {},
  create: () => ({
    paragraph(p, _, report) {
      for (const embed of p.embeds) {
        const say = p.says[embed.say];
        if (say == null || !endsSentence(say))
          report({
            message: "embed: the say above does not end a sentence",
            at: embed.place,
            hint: "the narration stops after that say: end it with a period, or put the embed after a say that ends a sentence",
          });
      }
    },
  }),
};
