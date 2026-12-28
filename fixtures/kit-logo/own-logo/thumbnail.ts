// An example of a project that replaces a file of a kit (#922): `makeCard({ logo })`, with `import logo from "./brand/logo.svg"`, gives the kit `logo-kit` the logo of this project.
import { AulaThumbnail, m } from "@beff/aula";

export default AulaThumbnail((theme) => m.Triangle({ radius: 2, color: theme.picture.accent }));
