import { AulaVideo, say } from "@beff/aula";

export default AulaVideo({
  id: "talk",
  linkId: "TmtAEJnW9k563_s4uvk8eQ",
  music: false,
  title: say`A Kit Logo`,
  storyboard: `An example of a kit that ships its own files (#922): the kit \`logo-kit\` (in \`fixtures/shared/logo-kit\`) draws its logo on the title card and on each chapter card, and gives its font. The playlist of fixtures/kit-logo/index.ts gives this video the theme of the kit: its card, its font and its font file: run it with \`aula preview out --video talk\` in fixtures. The kit imports its files from its own folder, so the logo of this project (\`brand/logo.svg\`, with the same path) is not used.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./the-logo.ts")],
});
