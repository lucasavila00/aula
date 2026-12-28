import type { m } from "@beff/aula";
import monoRegular from "./fonts/NotoSansMono-Regular.ttf";
import serifBold from "./fonts/NotoSerif-Bold.ttf";
import serifItalic from "./fonts/NotoSerif-Italic.ttf";
import serifRegular from "./fonts/NotoSerif-Regular.ttf";

export default {
  picture: {
    headingFont: "Noto Serif",
    bodyFont: "Noto Serif",
    monoFont: "Noto Sans Mono",
    fonts: [
      { family: "Noto Serif", file: serifRegular },
      { family: "Noto Serif", weight: 700, file: serifBold },
      { family: "Noto Serif", style: "italic", file: serifItalic },
      { family: "Noto Sans Mono", file: monoRegular },
    ],
  },
} satisfies m.ThemePart;
