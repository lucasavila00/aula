import { AulaVideo, say } from "@beff/aula";
import { method } from "@beff/aula-method";
import theLogo from "./the-logo.ts";

export default AulaVideo({
  base: method(),
  id: "talk",
  music: false,
  title: say`A Kit Logo`,
  storyboard: `An example of a kit that ships its own files (#922): the kit \`logo-kit\` (in \`../logo-kit\`) draws its logo on the title card and on each chapter card, and gives its font. The series of examples/kit-logo/index.ts gives this video the theme of the kit: its card, its font and its font file: run it with \`aula preview examples/kit-logo out --video talk\`. The kit imports its files from its own folder, so the logo of this project (\`brand/logo.svg\`, with the same path) is not used.`,
  chapters: [theLogo],
});
