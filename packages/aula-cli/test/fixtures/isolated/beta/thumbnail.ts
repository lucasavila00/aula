// A module of another video: a command about `alpha` must not load it.
import { AulaThumbnail } from "@beff/aula";

const loaded = (): never => {
  throw new Error("beta/thumbnail.ts loaded");
};

export default AulaThumbnail(loaded());
