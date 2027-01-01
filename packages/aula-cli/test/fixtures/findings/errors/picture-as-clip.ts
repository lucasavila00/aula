import { AulaChapter, embed, paragraph, say } from "@beff/aula";

import shot from "./shot.png";

export default AulaChapter({
  id: "picture-as-clip",
  heading: say`Picture as a clip`,
  metaphor: "a sheet",
  ambientMotion: "off",
  timeline: () => [paragraph({}, {}), say`Words.`, embed`a picture`(shot)],
});
