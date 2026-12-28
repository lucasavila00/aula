import type { FontFile, m } from "@beff/aula";
import { makeCard } from "./card.ts";
import mono from "./fonts/NotoSansMono-Regular.ttf";

/** The font of the kit: a file of its folder. */
const fonts: FontFile[] = [{ family: "Logo Mono", file: mono }];

/** The part of a theme of the kit: its font for the body texts, and its card. A playlist gives it in `aula.json`. */
const theme: m.ThemePart = { picture: { bodyFont: "Logo Mono", fonts, card: makeCard() } };
export default theme;
