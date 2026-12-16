import { AulaVideo, say } from "@beff/aula";
import { theme } from "example-kit";
import aPictureThatZooms from "./a-picture-that-zooms.ts";
import picturesInAScene from "./pictures-in-a-scene.ts";

export default AulaVideo({
  id: "image-scene",
  music: false,
  title: say`Image Scene`,
  theme,
  storyboard: `An example of \`m.Image\`: pictures that are objects of a scene. The files are in \`pictures/\`: PNG, JPEG, WebP, GIF (its first frame) and SVG. In chapter 2 an SVG zooms to 4 times its size.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [picturesInAScene, aPictureThatZooms],
});
