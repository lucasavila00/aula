// A test fixture: a long narrated video with a music bed, made for the web tests and the audio tests.
import { AulaThumbnail, m } from "@beff/aula";

export default AulaThumbnail((theme) => m.RegularPolygon(6, { radius: 2, color: theme.picture.accent }));
