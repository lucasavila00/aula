// The sources of a paragraph (`paragraph({ sources })`): the strings that support its text. The
// method checks that each path is a file, and the article of a video (#1261) shows each source by
// its kind. Both read one rule.

/** True for a source that is a path: it has no space and no `://`, and it has a `/` or a `.`.
 * So URLs and free text are not paths. */
export function isPath(source: string): boolean {
  return !/\s/.test(source) && !source.includes("://") && /[/.]/.test(source);
}
