// The card of the tool show in the chat (MCP Apps): the data of one card that the Worker sends
// (aula-cloud-worker) and the view renders (aula-cloud-client).

/** The data of one card (the `structuredContent` of show). */
export type Card =
  | { readonly kind: "upload"; readonly link: string; readonly video: string }
  | {
      readonly kind: "commit";
      readonly link: string;
      readonly video: string;
      readonly repository: string;
      readonly commit: string;
      /** The branches at the commit, when one is. */
      readonly branches: readonly string[];
    }
  | { readonly kind: "main"; readonly link: string; readonly video: string; readonly repository: string };

/** The line of a card, as text: what the model reads, and a host with no MCP Apps shows. */
export function cardLine(one: Card): string {
  if (one.kind === "upload") return `${one.video} (upload): ${one.link}`;
  if (one.kind === "main") return `${one.video} (${one.repository}, published): ${one.link}`;
  const at = [one.repository, ...one.branches].join(" ");
  return `${one.video} (${at} @${one.commit.slice(0, 7)}, not published): ${one.link}`;
}
