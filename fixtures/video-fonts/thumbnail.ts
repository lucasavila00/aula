// An example of project fonts: the files in `fonts/` (subsets of Noto Serif and Noto Sans Mono, SIL OFL, in `fonts/OFL.txt`) are two families. The theme gives Noto Serif to the body and the heading, and Noto Sans Mono to the mono role, so the cards, every text and the code use the project's fonts.
import { AulaThumbnail, m } from "@beff/aula";

export default AulaThumbnail(() => m.Text("Fonts", { fontSize: 96 }));
