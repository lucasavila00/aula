// A project whose recommended narrator speaks pt-BR, not the English language of the repository
// (check-series.test.ts).
import { AulaVideo, say } from "@beff/aula";
import { theme } from "../errors/theme.ts";

export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "voice-language",
  music: false,
  title: say`Wrong language`,
  theme: { ...theme, narration: { narrator: "phonon/debora" } },
  chapters: [],
});
