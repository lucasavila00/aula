// The values of the actions and the pages of aula-cloud's web app (app.ts): the JSON body of each
// action, the query (`search`) of a page, and the path parameters (`params`) of a page that has a
// number or a union in its path. Beff makes their parsers (parsers.ts). No I/O.

import type { PipelineKind } from "./pages.ts";

/** `/actions/project/create`: makes the repository with the id `repository` and the name `name`. */
export interface CreateProject {
  readonly repository: string;
  readonly name: string;
}

/** `/actions/project/rename`: gives the repository the name `name`, then shows the page `back`
 * again. Its id never changes. */
export interface RenameProject {
  readonly repository: string;
  readonly name: string;
  readonly back: string;
}

/** `/actions/project/archive`: archives the repository. */
export interface ArchiveProject {
  readonly repository: string;
}

/** `/actions/draft/rename`: gives the draft `branch` the name `name`. */
export interface RenameDraft {
  readonly repository: string;
  readonly branch: string;
  readonly name: string;
}

/** `/actions/draft/publish`: publishes the draft at its head `commit`. */
export interface PublishDraft {
  readonly base: string;
  readonly repository: string;
  readonly branch: string;
  readonly commit: string;
}

/** `/actions/draft/close`: closes the draft at its head `commit`. */
export interface CloseDraft {
  readonly repository: string;
  readonly branch: string;
  readonly commit: string;
}

/** `/actions/pipeline/retry`: starts a new pipeline of the input of a pipeline, then shows the new pipeline or the
 * commit. */
export interface RetryPipeline {
  readonly from?: "site" | "narration" | null | undefined;
  readonly project: string;
  readonly commit: string;
  readonly kind: PipelineKind;
  readonly n: number;
  readonly redirect: "pipeline" | "commit";
}

/** `/actions/code-mode`: turns code mode on or off, then shows the page `back` again. */
export interface SetCodeMode {
  readonly codeMode: boolean;
  readonly back: string;
}

/** `/actions/sign-out`: ends the session in the app and at the issuer. */
export interface SignOut {
  readonly [name: string]: never;
}

/** The query of the history of a branch: how many commits come before the page. */
export interface CommitsSearch {
  readonly offset?: number | null | undefined;
}

/** The query of a draft page and of a version page: the tab that it shows. */
export interface ViewSearch {
  readonly view?: "changes" | "videos" | null | undefined;
}

/** The query of the code browser: the tab, and the commit of the commits tab. */
export interface CodeSearch {
  readonly tab?: "files" | "commits" | null | undefined;
  readonly commit?: string | null | undefined;
}

/** The query of a list of pipelines: the pipelines before this time. */
export interface PipelinesSearch {
  readonly before?: string | null | undefined;
}

/** The query of a video link: the second where the video starts. */
export interface VideoSearch {
  readonly t?: number | null | undefined;
}

/** The path of the page of a version. */
export interface VersionParams {
  readonly repository: string;
  readonly version: number;
}

/** The path of the page of the diff of one video of a version. */
export interface VersionVideoParams {
  readonly repository: string;
  readonly version: number;
  readonly video: string;
}

/** The path of the page of a pipeline. */
export interface PipelineParams {
  readonly project: string;
  readonly commit: string;
  readonly kind: PipelineKind;
  readonly n: number;
}
