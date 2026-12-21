// The data of a top bar: Beff makes its parser in ../generated (`pnpm build:parsers`). A host
// makes it; the bar adds nothing.

import parse from "../generated/parser.js";

/** The type of a level: the bar shows its icon, and the menu shows its word. */
export type TopBarKind = "projects" | "project" | "draft" | "video";

/** A level of the path of a page: its type, its name and its link. */
export interface TopBarLevel {
  readonly kind: TopBarKind;
  readonly name: string;
  readonly href: string;
}

/** A project of the "Switch project" group: its name and its link. */
export interface TopBarProject {
  readonly name: string;
  readonly href: string;
}

/** The commit that an app was built from: its full hash and its link. */
export interface TopBarCommit {
  readonly hash: string;
  readonly href: string;
}

/** The app of the bar, for the About dialog of the profile menu. */
export interface TopBarAbout {
  readonly name: string;
  readonly version: string;
  /** The commit, or null for a local build. */
  readonly commit: TopBarCommit | null | undefined;
}

/** What a top bar shows. A host makes it; the bar adds nothing. */
export interface TopBarData {
  /** The link of the home button and of "All projects": the list of the projects. */
  readonly home: string;
  /** The project of the page, then its video on a page of a video. A video of a draft has its draft
   * between them. The bar shows the icon and the name of the last level, and the menu lists all. The home pages have one level of the type "projects". */
  readonly path: readonly TopBarLevel[];
  /** The other projects, for the "Switch project" group of the menu. */
  readonly projects: readonly TopBarProject[];
  /** The signed-in user, or null. */
  readonly user: string | null | undefined;
  /** The email of the signed-in user, or null. */
  readonly email: string | null | undefined;
  /** Whether the signed-in person sees the code of the videos: off by default. */
  readonly codeMode: boolean;
  readonly about: TopBarAbout;
  /** The link to sign in, when there is no user and the host has a sign-in. */
  readonly signIn: string | null | undefined;
}

export const Parsers = parse.buildParsers<{
  TopBarData: TopBarData;
}>();
