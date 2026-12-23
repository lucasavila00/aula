// The functions of the site crate (crates/aula-site) that only a command uses, as the native code of the
// aula program gives them (`host.site`, crates/aula-build/src/site.rs). The page does not use them, so
// they are not in the engine component.

import type { Capability } from "@beff/diy";

import type { Diagnostic, Either, HostedFile, NarrationLanguage, SiteHost, SiteRoot } from "aula-engine";

/** The fields of an `aula.json`. */
interface AulaJsonFields {
  readonly entry: string;
  readonly theme: string;
  /** True when `theme` is a package specifier (#1444), not a relative path. */
  readonly themeIsPackage: boolean;
  readonly language: NarrationLanguage;
  /** `bundle.voices`: null when the file has no `bundle`. */
  readonly bundleVoices: { readonly tag: "all" } | { readonly tag: "ids"; readonly val: string[] } | null | undefined;
  readonly warningsAreErrors: boolean;
  /** The URL of the aula-cloud install, with no `/` at its end. */
  readonly cloud: string | null | undefined;
}

/** What the repository of a folder declares. The paths are absolute. */
interface RepositoryInput {
  /** The display path of `aula.json` from the working directory. */
  readonly shown: string;
  /** The working directory: display paths are from it. */
  readonly repository: string;
  /** The folder of `aula.json`. */
  readonly folder: string;
  readonly entry: string;
  readonly entryWritten: string;
  /** Null for a package specifier. */
  readonly theme: string | null | undefined;
  readonly themeWritten: string;
  /** The `theme` field when it is a package specifier (#1444). */
  readonly themeSpecifier: string | null | undefined;
  readonly entryExists: boolean;
  readonly themeExists: boolean;
}

/** The plan of the bundle of a repository. */
interface RepositoryPlan {
  /** The folder of the tree of the bundle: the working directory, or a folder of `aula.json` outside it. */
  readonly treeRoot: string;
  /** The path of the entry module from `treeRoot`. */
  readonly entryPath: string;
  /** The path of the theme module from `treeRoot`, or its package specifier. */
  readonly themePath: string;
  /** The display path of the entry module. */
  readonly entryName: string;
  /** The `bad-entry` diagnostic of the first module that does not exist. */
  readonly missing: Diagnostic | null | undefined;
}

/** What the repository of a site is. */
export interface SiteSource {
  readonly root: SiteRoot;
  readonly title: string;
  readonly description: string | null | undefined;
  /** True when the site list has a `description` key (a null, not an absent field). */
  readonly descriptionPresent: boolean;
  readonly language: NarrationLanguage;
  readonly series: readonly (Pick<SiteSource, "title" | "description" | "descriptionPresent"> & {
    readonly id: string;
  })[];
}

/** A video of the repository of a site. */
export interface SiteSourceVideo {
  readonly id: string;
  readonly title: string;
  /** The id of its series. */
  readonly series: string;
  readonly description: string | null | undefined;
  /** The module of each of its chapters, from the repository. */
  readonly chapters: readonly string[];
  /** Whether its theme shows its article page and its slides page. */
  readonly article: boolean;
  readonly slides: boolean;
  readonly notice: string | null | undefined;
  readonly language: NarrationLanguage;
  readonly narrator: string;
  readonly preNarrators: readonly string[];
  /** The track of its bed, and the seed that picks its takes. */
  readonly music: readonly [track: string, seed: string] | null | undefined;
  /** The module of its `AulaVideo` call. */
  readonly file: string;
}

/** The code of the bundle of a repository. */
export interface SiteCode {
  /** The entry file. */
  readonly entry: string;
  readonly files: readonly {
    /** Its path in the bundle. */
    readonly path: string;
    /** The module whose `import()` it is the entry of: null for the entry file and for shared code. */
    readonly module: string | null | undefined;
    /** The files of the bundle that it imports with an `import` statement. */
    readonly imports: readonly string[];
    /** The modules of the repository in it. */
    readonly inputs: readonly string[];
    readonly code: string;
    readonly map: string;
  }[];
  /** Each module of the repository, and the modules that it imports with `import()`. */
  readonly lazy: readonly (readonly [module: string, imports: readonly string[]])[];
  /** Each package that the player provides, and the names that it exports. */
  readonly provided: readonly (readonly [name: string, exports: readonly string[]])[];
}

/** What a site is made with besides its videos and its page. */
interface SiteFilesOptions {
  /** The base path: null when each page has its own. */
  readonly base: string | null | undefined;
  readonly code: SiteCode;
  /** The voices that the site bundles: null for every voice. */
  readonly bundled: readonly string[] | null | undefined;
  /** Whether the page loads the hosted files from the copies in the site. */
  readonly localAssets: boolean;
  /** The aula-cloud install that the hosted files come from. */
  readonly cloud: string | null | undefined;
  /** The program that serves the site. */
  readonly host: SiteHost;
  /** The version of aula. */
  readonly aula: string;
}

/** Where the bytes of a file of a site come from: a text, a copy of a file of the page or of the
 * repository, a copy of a hosted file, or the text of the result's `code` at this path. */
export type SiteContent =
  | { readonly tag: "text"; readonly val: string }
  | { readonly tag: "copy"; readonly val: { readonly source: "page" | "repository"; readonly file: string } }
  | { readonly tag: "hosted"; readonly val: HostedFile }
  | { readonly tag: "code"; readonly val: string };

/** What a site is: `aula build` writes it in its metadata file. */
export interface SiteBuilt {
  readonly root: SiteRoot;
  /** Each series that has a video, with the ids of its videos, in order. */
  readonly series: readonly (readonly [title: string, videos: readonly string[]])[];
  readonly videos: readonly {
    readonly id: string;
    readonly title: string;
    readonly description: string | null | undefined;
    /** How many chapters it has. */
    readonly chapters: number;
    /** The path of the page of its player, from the site root. */
    readonly page: string;
  }[];
  /** Each hosted file that a player of the site can load. */
  readonly hosted: readonly HostedFile[];
}

/** The files of a site. */
export interface SiteFiles {
  readonly files: readonly { readonly path: string; readonly contentType: string; readonly content: SiteContent }[];
  /** The path and the text of each file of the code (`SiteContent`). */
  readonly code: readonly (readonly [path: string, text: string])[];
  /** How many files are copies of a file of the repository or of a host. */
  readonly copied: number;
  readonly built: SiteBuilt;
}

/** The functions. Left is the diagnostic of the problem. */
export interface Site {
  /** The `aula.json` `shown` from its text: null when the file cannot be read. */
  readonly aulaJson: (shown: string, text: string | null | undefined) => Either<Diagnostic, AulaJsonFields>;
  readonly planRepository: (input: RepositoryInput) => RepositoryPlan;
  /** The error of a repository whose bundle failed with `errors` because its theme package is not there:
   * null when no error is about it. */
  readonly repositoryThemeError: (
    errors: readonly Diagnostic[],
    shown: string,
    themeWritten: string,
    themeSpecifier: string | null | undefined,
  ) => Diagnostic | null | undefined;
  /** The voice of a run: `--voice` (`given`), or the voice of the theme (`recommended`), and its notice
   * when its licence needs one. Only a run whose host gives the finished cues (`hosted`) can have a voice
   * that the engine does not speak. */
  readonly runVoice: (
    given: string | null | undefined,
    recommended: string,
    language: NarrationLanguage,
    hosted: boolean,
  ) => Either<Diagnostic, { readonly id: string; readonly notice: string | null | undefined }>;
  /** `voice-not-prepared`: the error of the first pre-narrator of the video that an install of aula-cloud
   * in `language` does not prepare. Null when it prepares each one. */
  readonly unprepared: (
    video: string,
    preNarrators: readonly string[],
    language: NarrationLanguage,
  ) => Diagnostic | null | undefined;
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
  readonly earlierFiles: (
    out: string,
  ) => Either<Diagnostic, { readonly files: readonly string[]; readonly folders: readonly string[] }>;
  /** The last line of `aula build`: `<out>: N videos, N files, N kB`. */
  readonly siteLine: (out: string, videos: number, copied: number, bytes: number) => string;
}
export type SiteCapability = Capability<"site", Site>;
