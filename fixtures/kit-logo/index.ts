import { AulaSeries, m } from "@beff/aula";
import { theme } from "../../examples/example-kit/index.ts";
import { theme as logoTheme } from "../shared/logo-kit/card.ts";
import ownLogo from "./own-logo/index.ts";
import talk from "./talk/index.ts";

// The look of the two kits for its videos: `talk` sets none and uses it; `own-logo` sets its own
// card, which wins. fixtures/index.ts lists this series in its library.
export default AulaSeries({
  id: "kit-logo",
  title: "Kit logo",
  description: "The look of two kits: one video takes it, and one sets its own card.",
  theme: m.mergeTheme(theme, logoTheme),
  videos: [ownLogo, talk],
});
