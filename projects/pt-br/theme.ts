import { m } from "@beff/aula";
import { method } from "@beff/aula-method";

// The language of aula.json gives the method's limits for pt-BR.
export default m.mergeTheme(method(), { music: { track: "major-107" } });
