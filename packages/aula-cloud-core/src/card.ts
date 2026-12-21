// The card of the tool show in the chat (MCP Apps): the data of one card that the Worker sends
// (aula-cloud-worker) and the view renders (aula-cloud-client).

/** The data of one card (the `structuredContent` of show). */
export type Card =
  | {
      readonly kind: "commit";
      readonly base: string | null | undefined;
      readonly link: string;
      readonly title: string;
      /** The id of the repository. */
      readonly repository: string;
      /** The name of the repository: what people read. */
      readonly repositoryName: string;
      /** The drafts at the commit, when one is. */
      readonly branches: readonly string[];
      /** The warning when the build used an older aula than the app. */
      readonly behind?: string | null | undefined;
    }
  | {
      readonly kind: "main";
      readonly link: string;
      readonly title: string;
      readonly repository: string;
      readonly repositoryName: string;
    };

/** The line of a card, as text: what the model reads, and a host with no MCP Apps shows. */
export function cardLine(one: Card): string {
  if (one.kind === "main") return `${one.title} (${one.repositoryName}, published): ${one.link}`;
  const state =
    one.branches.length === 0 ? "not published" : one.branches.map((branch) => `draft ${branch}`).join(", ");
  const line = `${one.title} (${one.repositoryName} · ${state} · base ${one.base ?? "none"}): ${one.link}`;
  return one.behind == null || one.behind === "" ? line : `${line}\n${one.behind}`;
}
