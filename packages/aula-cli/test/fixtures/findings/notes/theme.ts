import type { m } from "@beff/aula";
import { missingGlyph } from "../shared/missing-glyph.ts";

export default {
  narration: { lexicon: { Lottie: { say: "lotty" } } },
  rules: { "test-missing-glyph": missingGlyph },
} satisfies m.ThemePart;
