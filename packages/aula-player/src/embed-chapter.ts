// The chapter that the page of another site chooses in its embed (docs/contracts/public-urls.md): in the query of the
// URL of the embed, and with a message to its frame.

import { type PageMessage, type Paragraph, readPageMessage } from "aula-engine/contract";

/** A chapter by its id, or else by its number. */
type Asked = Omit<Extract<PageMessage, { type: "aula-chapter" }>, "type">;

/** The start of the chapter `asked` of the video with the chapters `ids`. Null: the video does not have it. */
function placeOf(ids: readonly string[], { chapter, chapterNumber }: Asked): Paragraph | null | undefined {
  const number = chapter == null ? chapterNumber : ids.indexOf(chapter) + 1;
  if (number == null || (chapter != null && number === 0)) return null;
  // The title card is 0.
  return Number.isInteger(number) && number >= 0 && number <= ids.length ? { chapterNumber: number, number: 0 } : null;
}

/** The chapter of the query `search` of the URL of the embed. Null: the video starts at its beginning. */
export function chapterAtLoad(ids: readonly string[], search: string): Paragraph | null | undefined {
  const query = new URLSearchParams(search);
  const number = /^(?:0|[1-9]\d*)$/.exec(query.get("chapterNumber") ?? "")?.[0];
  return placeOf(ids, { chapter: query.get("chapter"), chapterNumber: number == null ? null : Number(number) });
}

/** Calls `go` with each chapter that the page around the window `page` chooses. A page of any origin can show the embed, so
 * only the window of the sender counts. */
export function onChapter(
  page: Pick<Window, "parent" | "addEventListener">,
  ids: readonly string[],
  go: (at: Paragraph) => void,
): void {
  page.addEventListener("message", (event) => {
    if (event.source !== page.parent) return;
    const message = readPageMessage(event.data);
    const at = message?.type === "aula-chapter" ? placeOf(ids, message) : null;
    if (at != null) go(at);
  });
}
