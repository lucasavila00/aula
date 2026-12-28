// A project whose initial narrator speaks pt-BR, not the English language of the project

import { AulaVideo, say } from "@beff/aula";

export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  music: false,
  title: say`Wrong language`,
  theme: { narration: { narrator: "aula/dora-pt" } },
  chapters: [],
});
