// A test fixture of issue #338: a cup grows by a pure scale, then morphs into a cup of another shape.
import { AulaThumbnail, m } from "@beff/aula";

export default AulaThumbnail((theme) => m.Square({ sideLength: 3, color: theme.picture.ink }));
