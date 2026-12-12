import { AulaSeries, m } from "@beff/aula";
import { method } from "@beff/aula-method";
import { theme } from "example-kit";
import { theme as logoTheme } from "logo-kit";
import ownLogo from "./own-logo/index.ts";
import talk from "./talk/index.ts";

// The look of the two kits for its videos: `talk` sets none and uses it; `own-logo` sets its own
// card, which wins. examples/index.ts lists this series as its section "Kit logo".
export default AulaSeries({
  id: "kit-logo",
  title: "Kit logo",
  base: method(),
  theme: m.mergeTheme(theme, logoTheme),
  videos: [ownLogo, talk],
});
