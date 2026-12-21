// The names that people read, of the things that have an id: a repository (repository-names.ts)
// and a draft (drafts.ts). A thing with no stored name shows its id.

/** A name as one line: line breaks become spaces, and the ends are trimmed. */
export function cleanName(text: string): string {
  return text.replace(/\s*[\r\n]+\s*/g, " ").trim();
}

/** The name to show for `id`, from the stored names by id. */
export const displayNameOf = (names: ReadonlyMap<string, string>, id: string): string => {
  const name = names.get(id);
  return name == null || name === "" ? id : name;
};
