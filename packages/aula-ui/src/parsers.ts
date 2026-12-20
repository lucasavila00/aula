// The data of a top bar: Beff makes its parser in ../generated (`pnpm build:parsers`). A host
// makes it; the bar adds nothing.

import parse from "../generated/parser.js";

/** The type of a page: the bar shows its icon, and the menu shows its word. */
export type TopBarKind = "projects" | "project" | "draft" | "commit" | "build" | "version" | "video";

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

/** What a top bar shows. A host makes it; the bar adds nothing. */
export interface TopBarData {
  /** The link of the home icon and of "All projects": the list of the projects. */
  readonly home: string;
  /** The path of the page, from the project down. The last level is the page: the bar shows its
   * icon and its name. The home pages have one level of the type "projects". */
  readonly path: readonly TopBarLevel[];
  /** The other projects, for the "Switch project" group of the menu. */
  readonly projects: readonly TopBarProject[];
  /** The signed-in user, or null. */
  readonly user: string | null | undefined;
  /** The email of the signed-in user, or null. */
  readonly email: string | null | undefined;
  /** Whether the signed-in person sees the code of the videos: off by default. */
  readonly developerMode: boolean;
  /** The link to sign in, when there is no user and the host has a sign-in. */
  readonly signIn: string | null | undefined;
}

export const Parsers = parse.buildParsers<{
  TopBarData: TopBarData;
}>();
