// The dialog of a new comment on a draft: of the button on the page of the draft, where the comment is on the whole draft,
// and of the comment button on a video of the draft, where the comment is on a sentence.
import type { Capabilities } from "@beff/diy";
import { usePage } from "@inertiajs/react";
import { useAction } from "aula-inertia/react";

import type { CloudInertiaCapability, TextsCapability } from "./capabilities.ts";
import type { SentenceOf, VideoProps } from "./generated/contract.ts";
import { type Field, ONLY_COMMENTS, ReasonDialog } from "./reason-dialog.tsx";
import { SentencePicker } from "./sentence-picker.tsx";
import type { CloudStrings } from "./ui-catalog/index.ts";

/** The sentence of a new comment, on the page of its video. */
interface OnSentence extends Omit<Parameters<typeof SentencePicker>[0], "paragraphs" | "strings"> {
  readonly video: Pick<VideoProps, "localId" | "linkId" | "paragraphs">;
  /** The text box: the dialog leaves the video free. */
  readonly field: Field;
}

/** The selected sentence, for the action. */
function selected({ video: { localId, paragraphs }, at }: OnSentence): SentenceOf | null | undefined {
  const paragraph = paragraphs[at];
  return paragraph && { localId, chapter: paragraph.chapter, number: paragraph.number };
}

export function NewCommentDialog({
  capabilities,
  strings,
  draft: { org, address, branch, commit },
  on,
  open,
  onOpenChange,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability | TextsCapability>;
  readonly strings: CloudStrings;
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
      strings={strings}
      textKey={{ kind: "comment", org, address, branch, linkId: on?.video.linkId }}
      title="Comment on the draft"
      label="Comment"
      action="Save"
      pending={write.pending}
      besideVideo={on?.field}
      open={open}
      onOpenChange={onOpenChange}
      onSend={(text, sent) => {
        const place = on && selected(on);
        // The video has no such sentence: nothing is written on the whole draft instead.
        if (on != null && place == null) return;
        void write.submit({ address, branch, commit, place, text, back: url }, { ...ONLY_COMMENTS, ...sent });
      }}
    >
      {on != null && (
        <SentencePicker
          strings={strings}
          paragraphs={on.video.paragraphs}
          narrator={on.narrator}
          at={on.at}
          onAt={on.onAt}
        />
      )}
    </ReasonDialog>
  );
}
