// Large SVG pictures that overlap. Together they are larger than the frame, so the player blends them on its hidden canvas in more than one turn. The files are in `pictures/`.
import { AulaDrawing, m } from "@beff/aula";
import diagram from "./pictures/diagram.svg";

export default AulaDrawing(() => m.Image(diagram, { height: 5 }));
