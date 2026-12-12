import { AulaVideo, m, say } from "@beff/aula";
import { method } from "@beff/aula-method";
import { theme } from "example-kit";
import everyText from "./every-text.ts";
import fontsOnScreen from "./fonts-on-screen.ts";
import monoRegular from "./fonts/NotoSansMono-Regular.ttf";
import serifBold from "./fonts/NotoSerif-Bold.ttf";
import serifItalic from "./fonts/NotoSerif-Italic.ttf";
import serifRegular from "./fonts/NotoSerif-Regular.ttf";

export default AulaVideo({
  base: method(),
  id: "video-fonts",
  music: false,
  title: say`Project Fonts`,
  theme: m.mergeTheme(theme, {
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
  }),
  storyboard: `An example of project fonts: the files in \`fonts/\` (subsets of Noto Serif and Noto Sans Mono, SIL OFL, in \`fonts/OFL.txt\`) are two families. The theme gives Noto Serif to the body and the heading, and Noto Sans Mono to the mono role, so the cards, every text and the code use the project's fonts.`,
  chapters: [fontsOnScreen, everyText],
});
