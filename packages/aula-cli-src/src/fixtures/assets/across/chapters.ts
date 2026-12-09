import { asset, defineChapter, m, paragraph, say, show, type AssetPath } from "@beff/aula";
import { framed } from "./helpers/framed.ts";

const chapter = (id: string, heading: string, file: () => AssetPath) =>
  defineChapter({
    id,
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

export const asAsset = chapter("an-asset", "An asset", () => asset("./pictures/p.png"));
export const asString = chapter("a-string", "A string", () => "pictures/p.png");
const missing = asset("./pictures/missing.png");
export const madeElsewhere = chapter("made-elsewhere", "Made elsewhere", () => missing);
