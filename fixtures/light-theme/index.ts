import { AulaVideo, m, say } from "@beff/aula";
import inkOnPaper from "./ink-on-paper.ts";

export default AulaVideo({
  id: "light-theme",
  music: false,
  title: say`A light theme`,
  theme: {
    picture: { background: "#F6F1E7", ink: "#1E2630", heading: "#1E2630", accent: "#B4432C", docked: "#616B76" },
    page: { accent: { light: "#B4432C", dark: "#F0A080" } },
  },
  storyboard: `A small example of a light theme: a light background, a dark ink, and its own heading and accent. The texts, the formula and the shapes give no colour, so they take the ink; one shape gives the accent colour, which wins. The page takes the accent too, with a lighter one for the dark page, and the player box takes the background.`,
  thumbnail: (theme) => m.Circle({ radius: 2, color: theme.picture.ink }),
  chapters: [inkOnPaper],
});
