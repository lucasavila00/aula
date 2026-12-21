// The views of a video (#1260): the player (`<site>/<video>/`) and the views beside it, such as the
// article (`<site>/<video>/article/`, #1261) and the slides (`<site>/<video>/slides/`, #1262). Each
// view is a route of the one app (#1281). `VIEWS` is the one list of them, plain data: the app makes
// its routes from it (aula-player's src/pages/router.tsx), `aula build` writes the page of each view
// that is on (`siteFiles`), and `aula dev` serves those files and no other path. A view reads the
// loaded video, as the player does (#1283): no view has a data file of its own. A new view is one
// more entry here, its field of `theme.page` and its component in the app.

import type { Theme } from "@beff/aula";
import type { ViewName } from "aula-engine";

/** A field of `theme.page` that turns a view on or off. */
type PageFlag = { [K in keyof Theme["page"]]: Theme["page"][K] extends boolean ? K : never }[keyof Theme["page"]];

/** A view of a video, as data. */
interface ViewSpec {
  /** Its name. */
  readonly name: ViewName;
  /** The path of its page below the folder of the video: `""` (the player) or a folder that ends
   * with `/`. */
  readonly path: string;
  /** The field of `theme.page` that turns it on; null: always on. */
  readonly flag: PageFlag | null | undefined;
}

/** The views, in the order of the switch. */
export const VIEWS = [
  { name: "video", path: "", flag: null },
  { name: "article", path: "article/", flag: "article" },
  { name: "slides", path: "slides/", flag: "slides" },
] as const satisfies readonly ViewSpec[];
