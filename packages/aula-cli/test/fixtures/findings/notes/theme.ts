import type { m } from "@beff/aula";
import { missingGlyph } from "../shared/missing-glyph.ts";

export default {
  narration: { lexicon: { Lottie: { ipa: "ˈlɒti" } } },
  rules: { "test-missing-glyph": missingGlyph },
} satisfies m.ThemePart;
