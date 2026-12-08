// A project with a paragraph that is too long to narrate (narration-limit.test.ts).
import { defineProject } from "@beff/aula";
import long from "./long.ts";
import { theme } from "../errors/theme.ts";

export default defineProject({ music: false, title: "Long", theme, chapters: [long] });
