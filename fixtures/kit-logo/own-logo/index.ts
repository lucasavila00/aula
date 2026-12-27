import { AulaVideo, say } from "@beff/aula";
import { makeCard } from "../../shared/logo-kit/card.ts";
import logo from "./brand/logo.svg";

export default AulaVideo({
  id: "own-logo",
  linkId: "FHm-95DIrsOWLDiGbHRBNg",
  music: false,
  title: say`Our Own Logo`,
  // The project replaces the logo of the kit with its own file, imported in this file. The other
  // fields of the theme come from the playlist.
  theme: { picture: { card: makeCard({ logo }) } },
  storyboard: `An example of a project that replaces a file of a kit (#922): \`makeCard({ logo })\`, with \`import logo from "./brand/logo.svg"\`, gives the kit \`logo-kit\` the logo of this project.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./our-logo.ts")],
});
