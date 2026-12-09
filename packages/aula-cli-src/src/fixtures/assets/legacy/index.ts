// Paths that had a file only under the rules before 0.18: an embed from the project folder in a
// chapter of a subfolder, and an m.Image from the chapter file in a helper of another folder.
import { defineProject } from "@beff/aula";
import { theme } from "../../errors/theme.ts";
import clip from "./chapters/clip.ts";
import picture from "./picture.ts";

export default defineProject({ id: "legacy", music: false, title: "Old paths", theme, chapters: [clip, picture] });
