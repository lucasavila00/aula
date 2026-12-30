// The dialog of a new comment on a draft: of the button on the page of the draft, where the comment is on the whole draft,
// and of the comment button on a video of the draft, where the comment is on a sentence.
import type { Capabilities } from "@beff/diy";
import { usePage } from "@inertiajs/react";
import { useAction } from "aula-inertia/react";
import type { ReactNode } from "react";

import type { CloudInertiaCapability, TextsCapability } from "./capabilities.ts";
import type { VideoParagraph } from "./generated/contract.ts";
import { type Field, ONLY_COMMENTS, ReasonDialog } from "./reason-dialog.tsx";

/** The sentence of a new comment, on the page of its video. */
interface OnSentence {
  readonly localId: string;
  readonly linkId: string;
  readonly paragraph: VideoParagraph;
  /** The text box: the dialog leaves the video free. */
  readonly field: Field;
  /** The part of the dialog that shows and selects the sentence. */
  readonly picker: ReactNode;
}

export function NewCommentDialog({
  capabilities,
  draft: { org, address, branch, commit },
  on,
  open,
  onOpenChange,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability | TextsCapability>;
  readonly draft: {
    readonly org: string;
    readonly address: string;
    readonly branch: string;
    /** The commit of the revision that the page shows. */
    readonly commit: string;
  };
  /** Null: the comment is on the whole draft. */
  readonly on?: OnSentence | null | undefined;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const { url } = usePage();
  const write = useAction(capabilities, "/{org}/actions/comment/write", { org });
  return (
    <ReasonDialog
      capabilities={capabilities}
      textKey={{ kind: "comment", org, address, branch, linkId: on?.linkId }}
      title="Comment on the draft"
      label="Comment"
      action="Save"
      pending={write.pending}
      besideVideo={on?.field}
      open={open}
      onOpenChange={onOpenChange}
      onSend={(text, sent) => {
        const place = on && { localId: on.localId, chapter: on.paragraph.chapter, number: on.paragraph.number };
        void write.submit({ address, branch, commit, place, text, back: url }, { ...ONLY_COMMENTS, ...sent });
      }}
    >
      {on?.picker}
    </ReasonDialog>
  );
}
