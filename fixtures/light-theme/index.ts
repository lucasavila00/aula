import { AulaVideo, say } from "@beff/aula";

export default AulaVideo({
  id: "light-theme",
  linkId: "XgfT1tg_qsMftYE4Nl8-ow",
  music: false,
  title: say`A light theme`,
  theme: {
    picture: { background: "#F6F1E7", ink: "#1E2630", heading: "#1E2630", accent: "#B4432C", noticeColor: "#616B76" },
  },
  storyboard: `A small example of a light theme: a light background, a dark ink, and its own heading and accent. The texts, the formula and the shapes give no colour, so they take the ink; one shape gives the accent colour, which wins. The player box takes the background.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./ink-on-paper.ts")],
});
