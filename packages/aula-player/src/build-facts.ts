// What made this page, for Info and for the bug report. vite.ts writes the values in the code.

/** The versions and the commit of the player. */
export interface BuildFacts {
  /** The version of aula. */
  aula: string;
  /** The version of aula-voice. */
  voice: string;
  /** The full hash of the git commit. */
  commit: string;
}

/** The facts of this player. A test has no build, so its values are empty. */
export const BUILD_FACTS: BuildFacts = {
  aula: String(import.meta.env["AULA_VERSION"] ?? ""),
  voice: String(import.meta.env["AULA_VOICE_VERSION"] ?? ""),
  commit: String(import.meta.env["AULA_COMMIT"] ?? ""),
};
