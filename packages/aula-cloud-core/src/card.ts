// The card of the tool show in the chat (MCP Apps): the data of one card that the server sends
// (crates/aula-cloud-server) and the view renders (aula-cloud-client).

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
