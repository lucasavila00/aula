import { AulaVideo, m, say } from "@beff/aula";
import { makeCard } from "logo-kit";
import logo from "./brand/logo.svg";
import ourLogo from "./our-logo.ts";

export default AulaVideo({
  id: "own-logo",
  music: false,
  title: say`Our Own Logo`,
  // The project replaces the logo of the kit with its own file, imported in this file. The other
  // fields of the theme come from the series.
  theme: { picture: { card: makeCard({ logo }) } },
  storyboard: `An example of a project that replaces a file of a kit (#922): \`makeCard({ logo })\`, with \`import logo from "./brand/logo.svg"\`, gives the kit \`logo-kit\` the logo of this project.`,
  thumbnail: (theme) => m.Triangle({ radius: 2, color: theme.picture.accent }),
  chapters: [ourLogo],
});
