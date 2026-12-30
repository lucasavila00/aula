// A test fixture of a playlist: the first video of the section "Playlist" (fixtures/aula.json).
import { AulaDrawing, m } from "@beff/aula";

export default AulaDrawing((theme) => m.Circle({ radius: 1.5, color: theme.picture.ink }));
