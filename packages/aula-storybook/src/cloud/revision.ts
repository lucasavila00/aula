// The revisions of the drafts of the stories.
import type { Check, Revision } from "../../../aula-cloud-client/src/generated/contract.ts";

/** A revision in code mode. `video` is the link of its first video: it counts only when the videos are ready. */
export const revisionOf = (
  number: number,
  { subject, author, time, commit }: Pick<Revision, "subject" | "author" | "time"> & { readonly commit: string },
  check: Check | null | undefined,
  video: string,
): Revision => ({
  number,
  subject,
  author,
  time,
  check,
  video: check?.state === "passed" ? video : null,
  commit,
});
