import { method } from "@beff/aula-method";

// The method theme of this root, with the limits of Latin American Spanish (#1418): Spanish
// words are longer than English ones, so the same seconds hold fewer words. English: 185 words
// a minute and 45 words a paragraph (RULES.md, Scripts 8).
export default method({
  rules: {
    "fast-chapter": ["warn", { maxWordsAMinute: 165 }],
    "long-paragraph": ["warn", { maxWords: 40 }],
  },
});
