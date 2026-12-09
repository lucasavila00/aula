// A project with a paragraph that is too long to narrate (narration-limit.test.ts).
import { AulaVideo } from "@beff/aula";
import long from "./long.ts";
import { theme } from "../errors/theme.ts";

export default AulaVideo({ id: "long-paragraph", music: false, title: "Long", theme, chapters: [long] });
