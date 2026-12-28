import { m } from "@beff/aula";
import { method } from "@beff/aula-method";
import { theme } from "example-kit";

// The videos use the same few chapters, which are in shared/.
export default m.mergeTheme(method, theme, { music: { track: "major-125" }, rules: { "project-layout": "off" } });
