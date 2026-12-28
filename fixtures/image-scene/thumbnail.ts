// An example of `m.Image`: pictures that are objects of a scene. The files are in `pictures/`: PNG, JPEG, WebP, GIF (its first frame) and SVG. In chapter 2 an SVG zooms to 4 times its size.
import { AulaThumbnail, m } from "@beff/aula";
import diagram from "./pictures/diagram.svg";

export default AulaThumbnail(() => m.Image(diagram, { height: 5 }));
