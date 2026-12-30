// A test fixture: a short narrated video with no music bed.
import { AulaDrawing, m } from "@beff/aula";

export default AulaDrawing((theme) => m.Arc({ radius: 2, angle: Math.PI, color: theme.picture.accent }));
