import { defineSeries } from "@beff/aula";
import { theme } from "example-kit";
import { fonts, makeCard } from "logo-kit";
import ownLogo from "./own-logo/index.ts";
import talk from "./talk/index.ts";

// The kit's look for its videos: `talk` sets none and uses it; `own-logo` sets its own card, which
// wins. examples/index.ts lists this series as its section "Kit logo".
export default defineSeries({
  id: "kit-logo",
  title: "Kit logo",
  theme: { ...theme, bodyFont: "Logo Mono" },
  card: makeCard(),
  fonts: [...fonts],
  sections: [ownLogo, talk],
});
