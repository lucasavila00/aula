// A first fixture: one chapter that uses only m and the chapter calls. Yellow unit squares on the default background.
import { AulaThumbnail, m } from "@beff/aula";

export default AulaThumbnail((theme) => m.Square({ sideLength: 4, color: theme.picture.accent }));
