import { asset, defineProject } from "@beff/aula";
import { theme } from "example-kit";
import { makeCard } from "logo-kit";
import ourLogo from "./our-logo.ts";

export default defineProject({
  id: "own-logo",
  music: false,
  title: "Our Own Logo",
  theme,
  // The project replaces the logo of the kit with its own file: an asset from this file.
  card: makeCard({ logo: asset("./brand/logo.svg") }),
  storyboard: `An example of a project that replaces a file of a kit (#922): \`makeCard({ logo: asset("./brand/logo.svg") })\` gives the kit \`logo-kit\` the logo of this project.`,
  chapters: [ourLogo],
});
