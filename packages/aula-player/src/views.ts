// The labels and titles of the views of a video (#1260, #1459): the one list of the views
// (`VIEWS` of aula-project), the label of a view in the language of the site, its page title and
// the labels of its chapters.

import type { Video, ViewName } from "aula-engine";
import { VIEWS } from "aula-project";

/** The label of the view `view` for display, as the caller resolved it in the language of its
 * repository (#1459). Display only: no bundle, page or route names a view by its label, and the name
 * and path of a view stay the English machine ids. */
export function viewLabel(view: ViewName, label: string): string {
  return label;
}

/** The view `name`. */
export function viewOf(name: ViewName): (typeof VIEWS)[number] {
  const view = VIEWS.find((one) => one.name === name);
  if (view == null) throw new Error(`no view ${name}`);
  return view;
}

/** The title of the page of the view `view` of a video on the site with the title `site`, which
 * the app sets when it starts and as it moves: the player has the title of its video (the site's
 * title for the list, `video` null), and another view the title of the video and its label
 * `label` (resolved by the caller in the language of its repository, #1459). `site-files` of the engine
 * writes only the title of the video in the pages of a site. */
export function viewTitle(
  site: string,
  video: Pick<Video, "title"> | null | undefined,
  view: ViewName,
  label: string,
): string {
  if (video == null) return site;
  if (view === "video") return video.title;
  return `${video.title} · ${viewLabel(view, label)}`;
}

/** The number of the chapter `index`: the number on its card, and 0 for the title card (`c0`). */
export const chapterNumber = (index: number): string => `${String(index)}.`;

/** The name of the row of the chapter `index`: its number, its start (in the player) and its
 * title. */
export const chapterLabel = (index: number, title: string, at: string | null | undefined): string =>
  [chapterNumber(index), at ?? "", title].filter((part) => part !== "").join(" ");
