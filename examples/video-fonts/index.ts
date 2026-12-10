import { AulaVideo, m, say } from "@beff/aula";
import { theme } from "example-kit";
import everyText from "./every-text.ts";
import fontsOnScreen from "./fonts-on-screen.ts";

export default AulaVideo({
  id: "video-fonts",
  music: false,
  title: say`Project Fonts`,
  theme: m.mergeTheme(theme, {
    picture: {
      headingFont: "Noto Serif",
      bodyFont: "Noto Serif",
      monoFont: "Noto Sans Mono",
      fonts: [
        { family: "Noto Serif", path: "fonts/NotoSerif-Regular.ttf" },
        { family: "Noto Serif", weight: 700, path: "fonts/NotoSerif-Bold.ttf" },
        { family: "Noto Serif", style: "italic", path: "fonts/NotoSerif-Italic.ttf" },
        { family: "Noto Sans Mono", path: "fonts/NotoSansMono-Regular.ttf" },
      ],
    },
  }),
  storyboard: `An example of project fonts: the files in \`fonts/\` (subsets of Noto Serif and Noto Sans Mono, SIL OFL, in \`fonts/OFL.txt\`) are two families. The theme gives Noto Serif to the body and the heading, and Noto Sans Mono to the mono role, so the cards, every text and the code use the project's fonts.`,
  chapters: [fontsOnScreen, everyText],
});
