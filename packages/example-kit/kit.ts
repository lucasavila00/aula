// Every kit file, as the namespace `kit` of index.ts: aula.ts whole as `kit.aula`, the other
// files flattened as `kit.<name>`.
import * as aula from "./aula.ts";
import * as balance_sheet from "./balance_sheet.ts";
import * as flows from "./flows.ts";
import * as glyphs from "./glyphs.ts";
import * as layouts from "./layouts.ts";
import * as palette from "./palette.ts";
import * as recap from "./recap.ts";
import * as slots from "./slots.ts";

/** Every export of the kit files: `kit.aula` is aula.ts, the rest is flattened. */
export const kit = {
  aula,
  ...balance_sheet,
  ...flows,
  ...glyphs,
  ...layouts,
  ...palette,
  ...recap,
  ...slots,
};
