// A test fixture of a playlist: the second video of the section "Playlist" (fixtures/playlist/index.ts).
import { AulaThumbnail, m } from "@beff/aula";

export default AulaThumbnail((theme) => m.Arrow([-3, 0], [3, 0], { color: theme.picture.accent }));
