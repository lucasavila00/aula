// A test fixture: a short narrated video with no music bed.
import { AulaThumbnail, m } from "@beff/aula";

export default AulaThumbnail((theme) => m.Arc({ radius: 2, angle: Math.PI, color: theme.picture.accent }));
