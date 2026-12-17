// A module of another video: a command about `alpha` must not load it.
import { AulaChapter, say } from "@beff/aula";

const loaded = (): never => {
  throw new Error("beta/chapter.ts loaded");
};

export default AulaChapter({ id: loaded(), heading: say`Beta`, metaphor: "none", camera: "off", timeline: () => [] });
