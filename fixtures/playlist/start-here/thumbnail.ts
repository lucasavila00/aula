// A test fixture of a playlist: the first video of the section "Playlist" (fixtures/playlist/index.ts).
import { AulaThumbnail, m } from "@beff/aula";

export default AulaThumbnail((theme) => m.Circle({ radius: 1.5, color: theme.picture.ink }));
