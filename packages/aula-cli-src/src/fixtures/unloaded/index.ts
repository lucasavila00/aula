// A project with one chapter that does not load (unloaded.test.ts).
import { defineProject } from "@beff/aula";
import good from "./good.ts";
import broken from "./broken.ts";
import { theme } from "../errors/theme.ts";

export default defineProject({ id: "unloaded", music: false, title: "Unloaded", theme, chapters: [good, broken] });
