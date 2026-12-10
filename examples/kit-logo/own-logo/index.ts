import { asset, AulaVideo, say } from "@beff/aula";
import { makeCard } from "logo-kit";
import ourLogo from "./our-logo.ts";

export default AulaVideo({
  id: "own-logo",
  music: false,
  title: say`Our Own Logo`,
  // The project replaces the logo of the kit with its own file: an asset from this file. The
  // other fields of the theme come from the series.
  theme: { picture: { card: makeCard({ logo: asset("./brand/logo.svg") }) } },
  storyboard: `An example of a project that replaces a file of a kit (#922): \`makeCard({ logo: asset("./brand/logo.svg") })\` gives the kit \`logo-kit\` the logo of this project.`,
  chapters: [ourLogo],
});
