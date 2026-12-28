// An example of `embed`: prepared clips that play between two say items while the narration is silent. The files are in `clips/` (video) and `samples/` (sound and pictures).
import { AulaThumbnail, m } from "@beff/aula";

export default AulaThumbnail((theme) => m.Circle({ radius: 2, color: theme.picture.accent }));
