import { defineProject } from "@beff/aula";
import { theme } from "example-kit";
import { fonts, makeCard } from "logo-kit";
import theLogo from "./the-logo.ts";

export default defineProject({
  music: false,
  title: "A Kit Logo",
  theme: { ...theme, bodyFont: "Logo Mono" },
  card: makeCard(),
  fonts: [...fonts],
  storyboard: `An example of a kit that ships its own files (#922): the kit \`logo-kit\` (in \`../logo-kit\`) draws its logo on the title card and on each chapter card, and gives its font. The paths start at the file of the kit, so the logo of this project (\`brand/logo.svg\`, with the same path) is not used.`,
  chapters: [theLogo],
});
