import { AulaVideo, m, say } from "@beff/aula";
import { theme } from "../theme.ts";

export default AulaVideo({ thumbnail: () => m.Circle(), id: "ok", music: false, title: say`Ok`, theme, chapters: [] });
