// A helper in another folder draws the file of its caller: an asset passes across files, and a
// string starts at the file of the helper.
import { defineProject } from "@beff/aula";
import { theme } from "../../errors/theme.ts";
import { asAsset, asString, madeElsewhere } from "./chapters.ts";

export default defineProject({
  id: "across",
  music: false,
  title: "Across files",
  theme,
  chapters: [asAsset, asString, madeElsewhere],
});
