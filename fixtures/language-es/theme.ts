import { m } from "@beff/aula";
import { method } from "@beff/aula-method";
import { theme } from "example-kit";

// The language of aula.json gives the method's limits for Spanish.
// The word list of the kit is English: this repository takes only its look.
export default m.mergeTheme(method, { picture: theme.picture }, { music: { track: "major-125" } });
