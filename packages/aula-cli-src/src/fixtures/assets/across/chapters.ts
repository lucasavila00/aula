import { asset, defineChapter, m, paragraph, say, show, type AssetPath } from "@beff/aula";
import { framed } from "./helpers/framed.ts";

const chapter = (heading: string, file: () => AssetPath) =>
  defineChapter({
    heading,
    metaphor: "a frame on a wall.",
    camera: "off",
    rows: () => [
      paragraph(),
      say`A framed picture shows.`,
      show`the picture fades in``25%`((s) => {
        s.play(m.FadeIn(framed(file())));
      }),
    ],
  });

export const asAsset = chapter("An asset", () => asset("./pictures/p.png"));
export const asString = chapter("A string", () => "pictures/p.png");
const missing = asset("./pictures/missing.png");
export const madeElsewhere = chapter("Made elsewhere", () => missing);
