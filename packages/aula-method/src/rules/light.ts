// The rule of the light and the focus of the camera (RULES.md, Storyboards 9): it reads the texts after each
// animation, and compares them with the says of the paragraph.

import type { Rule, TextFact } from "@beff/aula";

import { quote } from "./box.ts";

/** The words of `text` with one space around each: no marks, and no capital letters. */
const wordsOf = (text: string): string => ` ${(text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(" ")} `;

/** The texts after an animation, by content: whether each one is in the light and in the focus. */
type Texts = ReadonlyMap<string, boolean>;

/** `unlit-text`: a text whose words the narrator says is on the screen and dark or blurred, from the
 * start to the end of the say. */
export const unlitText: Rule<{ seenOpacity: number }> = {
  summary: "The narrator says a text that is on the screen and dark or blurred.",
  options: { seenOpacity: 0.2 },
  create({ seenOpacity }) {
    /** The texts after the last animation of the paragraphs before this one. */
    let before: Texts = new Map();
    /** The texts after each animation of this paragraph, with the number of its move. */
    let after: { move: number; texts: Texts }[] = [];
    /** The number of moves before this paragraph. */
    let moves = 0;
    const seen = (t: TextFact): boolean => t.opacity > seenOpacity;
    return {
      play(stage) {
        const texts = new Map<string, boolean>();
        // One of two equal texts is enough.
        for (const t of stage.texts.filter(seen)) texts.set(t.content, t.lit || texts.get(t.content) === true);
        after.push({ move: stage.move, texts });
      },
      paragraph(p, _, report) {
        p.says.forEach((say, index) => {
          const during: Texts[] = [before];
          p.moves.forEach((move, k) => {
            if (move.say !== index) return;
            during.push(...after.filter((one) => one.move === moves + k + 1).map((one) => one.texts));
          });
          before = during.at(-1) ?? before;
          const spoken = wordsOf(say.text);
          for (const content of new Set(during.flatMap((texts) => [...texts.keys()]))) {
            // A label of one letter is also a word ("a").
            const unlit = during.every((texts) => texts.get(content) !== true);
            if (!unlit || wordsOf(content).length < 4 || !spoken.includes(wordsOf(content))) continue;
            report({
              message: `the narrator says ${quote(content)}, which is on the screen and dark or blurred`,
              at: say.place,
              hint: "give the text too (`s.camera.autoLight([part, text])` or `s.camera.autoFocus([part, text])`), or end the light or the focus before this say (`m.Restore(s.camera.light)`, `m.Restore(s.camera.focus)`)",
            });
          }
        });
        moves += p.moves.length;
        after = [];
      },
    };
  },
};
