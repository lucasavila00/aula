// The data of a top bar, as the player reads it from another server: Beff makes its parser in
// ../generated (`pnpm build:parsers`). A host makes it; the bar adds nothing.

import parse from "../generated/parser.js";

/** A link of the trail of a top bar: its label and where it goes. */
export interface TopBarCrumb {
  readonly label: string;
  readonly href: string;
}

/** What a top bar shows. A host makes it; the bar adds nothing. */
export interface TopBarData {
  /** The name at the left, and where it goes: "aula-cloud", the home page. */
  readonly name: string;
  readonly home: string;
  /** The breadcrumbs after the name, in order: label and link. */
  readonly trail: readonly TopBarCrumb[];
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
