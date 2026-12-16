// The card of #922: a card in the project file draws a picture on the title card (chapter 0),
// a file that the project file imports.
import { AulaVideo, m, say } from "@beff/aula";
import { theme } from "../../errors/theme.ts";
import ayLogo from "./brand/ay-logo.svg";

const card: m.Card = (s, heading) => {
  if (heading.chapter === 0) {
    const logo = m.Image(ayLogo, { height: 0.55 }).toEdge(m.DOWN, { buff: 0.6 });
    s.add(logo);
    m.card(s, { ...heading, chrome: (...items) => heading.chrome(logo, ...items) });
    return;
  }
  m.card(s, heading);
};

export default AulaVideo({
  thumbnail: () => m.Circle(),
  id: "title-logo",
  music: false,
  title: say`A title logo`,
  theme: m.mergeTheme(theme, { picture: { card } }),
  chapters: [],
});
