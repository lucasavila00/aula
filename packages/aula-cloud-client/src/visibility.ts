// The names of the values of Visibility of a project.
import type { Visibility } from "./generated/contract.ts";

/** In the order of the select. */
export const VISIBILITY: Readonly<Record<Visibility, string>> = {
  private: "Private",
  "public-unlisted": "Public, unlisted",
  "public-listed": "Public, listed",
};
