// The page tokens, as the tests read them: from the CSS that each page has.
import { PAGE_STYLE } from "../src/page-tokens.ts";

/** The rule of each mode in `PAGE_STYLE`. */
const RULE = { light: /^:root\{(.*)\}$/m, dark: /^:root\[data-mode="dark"\]\{(.*)\}$/m };

/** The colour of each token in `mode`, as `PAGE_STYLE` declares it. */
export function pageTokens(mode: "light" | "dark"): ReadonlyMap<string, string> {
  const declarations = RULE[mode].exec(PAGE_STYLE)?.[1];
  if (declarations == null) throw new Error(`PAGE_STYLE has no rule of the ${mode} mode`);
  return new Map(
    declarations.split(";").map((one) => {
      const [token = "", colour = ""] = one.split(":");
      return [token, colour];
    }),
  );
}
