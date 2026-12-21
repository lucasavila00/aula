// The card of the tool show in the chat (MCP Apps): the data of one card that the Worker sends
// (aula-cloud-worker) and the view renders (aula-cloud-client).

/** The data of one card (the `structuredContent` of show). */
export type Card =
  | {
      readonly kind: "commit";
      readonly link: string;
      readonly title: string;
      /** The id of the repository. */
      readonly repository: string;
      /** The name of the repository: what people read. */
      readonly repositoryName: string;
      /** The names of the drafts at the commit, each one time: two drafts can have one name. */
      readonly drafts: readonly string[];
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

/** The ids of git at the commit of a card: the branches of its drafts, and the base of its changes. */
export type CardIds = {
  readonly branches: readonly string[];
  readonly base: string | null | undefined;
};

/** The line of a card, as text: what the model reads, and a host with no MCP Apps shows. It has the
 * ids, which the card does not show. */
export function cardLine(one: Card, { branches, base }: CardIds): string {
  if (one.kind === "main") return `${one.title} (${one.repositoryName}, published): ${one.link}`;
  const state = branches.length === 0 ? "not published" : branches.map((branch) => `draft ${branch}`).join(", ");
  const line = `${one.title} (${one.repositoryName} · ${state} · base ${base ?? "none"}): ${one.link}`;
  return one.behind == null || one.behind === "" ? line : `${line}\n${one.behind}`;
}
