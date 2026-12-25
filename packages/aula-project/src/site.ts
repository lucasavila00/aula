// The functions of the site crate (crates/aula-site) that only a command uses, as the native code of the
// aula program gives them (`host.site`, crates/aula-build/src/site.rs). The page does not use them, so
// they are not in the engine component. The types of their data are those of the crate.

import type { Capability } from "@beff/diy";

import type { Diagnostic, Either } from "aula-engine";
import type {
  AulaJsonFields,
  NarrationLanguage,
  RepositoryInput,
  RepositoryPlan,
  RunVoice,
  SiteFiles,
  SiteFilesOptions,
  SiteRemoval,
  SiteSource,
  SiteSourceVideo,
} from "aula-engine/site";

/** The functions. Left is the diagnostic of the problem. */
export interface Site {
  /** The `aula.json` `shown` from its text: null when the file cannot be read. */
  readonly aulaJson: (shown: string, text: string | null | undefined) => Either<Diagnostic, AulaJsonFields>;
  readonly planRepository: (input: RepositoryInput) => RepositoryPlan;
  /** The voice of a run: `--voice` (`given`), or the voice of the theme (`recommended`), and its notice
   * when its licence needs one. Only a run whose host gives the speech (`hosted`) can have a voice
   * that the engine does not speak. */
  readonly runVoice: (
    given: string | null | undefined,
    recommended: string,
    language: NarrationLanguage,
    hosted: boolean,
  ) => Either<Diagnostic, RunVoice>;
  /** `voice-not-on-cloud`: the error of the first prebuilt voice of the video that an install of aula-cloud
   * in `language` does not make. Null when it makes each one. */
  readonly notOnCloud: (
    video: string,
    prebuiltVoices: readonly string[],
    language: NarrationLanguage,
  ) => Diagnostic | null | undefined;
  /** `voice-not-live`: the error of the first prebuilt voice that the engine does not speak, for
   * `aula build --prebuilt`. Null when it speaks each one. */
  readonly unspoken: (prebuiltVoices: readonly string[], language: NarrationLanguage) => Diagnostic | null | undefined;
  /** For each of the imports `specifiers` of `module`, the error of a path that leaves the folder `folder` of
   * `aula.json` (ADR 58), or null. The paths are from the root of the tree. */
  readonly outsideImports: (
    folder: string,
    module: string,
    specifiers: readonly string[],
  ) => readonly (Diagnostic | null | undefined)[];
  /** `code`, a file of a bundle, with each package that the player provides linked to its module: `player`
   * gives the name and the URL of each one. Each line stays at its place, for the source map. */
  readonly linkBundle: (code: string, player: readonly (readonly [name: string, url: string])[]) => string;
  /** The files of the site of `videos`. `page` is the built page, and `pageFiles` are its files. `media`
   * has the path and the bytes of each file that a scene imports. */
  readonly siteFiles: (
    videos: readonly SiteSourceVideo[],
    source: SiteSource,
    page: string,
    pageFiles: readonly string[],
    options: SiteFilesOptions,
    media: readonly (readonly [path: string, bytes: Uint8Array])[],
  ) => Either<Diagnostic, SiteFiles>;
  /** Left when the output folder and the repository folder hold each other. */
  readonly siteOut: (repository: string, out: string) => Either<Diagnostic, null>;
  /** The files that an earlier `aula build` wrote in the folder `out`, and their parent folders, deepest
   * first: each is removed only when it is empty. */
  readonly earlierFiles: (out: string) => Either<Diagnostic, SiteRemoval>;
  /** The last line of `aula build`: `<out>: N videos, N files, N kB`, with the path from `repository` of a folder in it. */
  readonly siteLine: (repository: string, out: string, videos: number, files: number, bytes: number) => string;
}
export type SiteCapability = Capability<"site", Site>;
