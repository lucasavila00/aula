import type { ThemePart } from "@beff/aula";

import { INK, PAPER, RED } from "./first-week-colors.ts";

const theme: ThemePart = {
  picture: { background: PAPER, ink: INK, heading: INK, accent: RED, noticeColor: "#616B76" },
};
export default theme;
