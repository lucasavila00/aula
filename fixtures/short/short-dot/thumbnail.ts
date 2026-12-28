// A test fixture: the first video of the section "Short" (fixtures/aula.json). The web tests play it to its end with the real narrator.
import { AulaThumbnail, m } from "@beff/aula";

export default AulaThumbnail((theme) => m.Dot(m.ORIGIN, { radius: 1, color: theme.picture.accent }));
