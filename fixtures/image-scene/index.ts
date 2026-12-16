import { AulaVideo, m, say } from "@beff/aula";
import { theme } from "example-kit";
import aPictureThatZooms from "./a-picture-that-zooms.ts";
import picturesInAScene from "./pictures-in-a-scene.ts";

export default AulaVideo({
  id: "image-scene",
  music: false,
  title: say`Image Scene`,
  theme,
  storyboard: `An example of \`m.Image\`: pictures that are objects of a scene. The files are in \`pictures/\`: PNG, JPEG, WebP, GIF (its first frame) and SVG. In chapter 2 an SVG zooms to 4 times its size.`,
  thumbnail: (theme) => m.Ellipse({ width: 6, height: 3, color: theme.picture.accent }),
  chapters: [picturesInAScene, aPictureThatZooms],
});
