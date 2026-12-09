// The data of a site that `aula site` writes and `aula web` serves (ADR 04): `bundle.json` and the
// title of each page. The CLI writes them, and the page reads them: one shape, one function.

import type { Either } from "@beff/aula-core/errors";
import type { Diagnostic } from "@beff/aula-core/text";
import type { WorkspaceBundle } from "@beff/aula-bundle";

import type { Video } from "./video-types.ts";

/** The workspace of a site: the canonical `WorkspaceBundle`, the site's title, the list of its
 * videos (so the page lists them before the engine loads) and the path of each static media file
 * (`media/<path>`). */
export interface SiteBundle extends WorkspaceBundle {
  title: string;
  videos: Video[];
  media: string[];
}

/** `bundle.json`: the site's workspace, or the diagnostics of its code. `aula site` stops on
 * diagnostics, so a site always has a `Right`; `aula web` shows a `Left` in the page. */
export type SiteBundleJson = Either<Diagnostic[], SiteBundle>;

/** The title of a page of a site: the title of its video, or the site's title for the list. */
export const pageTitle = (site: string, video: Pick<Video, "title"> | null): string => video?.title ?? site;
