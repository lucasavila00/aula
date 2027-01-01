// The dialog of the button **New issue** on a published video: an issue on a paragraph of the video. The dialog
// leaves the video free.
import type { Capabilities } from "@beff/diy";
import { usePage } from "@inertiajs/react";
import { useAction } from "aula-inertia/react";

import type { CloudInertiaCapability, TextsCapability } from "./capabilities.ts";
import type { VideoProps } from "./generated/contract.ts";
import { type Field, ONLY_ISSUES, ReasonDialog } from "./reason-dialog.tsx";
import { SentencePicker } from "./sentence-picker.tsx";
import type { CloudStrings } from "./ui-catalog/index.ts";

export function NewIssueDialog({
  capabilities,
  strings,
  video: { org, address, commit, localId, linkId, paragraphs },
  narrator,
  at,
  onAt,
  field,
  open,
  onOpenChange,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability | TextsCapability>;
  readonly strings: CloudStrings;
  readonly video: Pick<VideoProps, "org" | "address" | "commit" | "localId" | "linkId" | "paragraphs">;
  /** The voice of the time. Null: the page does not know the time, and shows the chapter. */
  readonly narrator: string | null | undefined;
  /** The index of the selected paragraph in `paragraphs`. */
  readonly at: number;
  readonly onAt: (at: number) => void;
  /** The text box. */
  readonly field: Field;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const { url } = usePage();
  const write = useAction(capabilities, "/{org}/actions/issue/write", { org });
  const paragraph = paragraphs[at];
  return (
    <ReasonDialog
      capabilities={capabilities}
      strings={strings}
      textKey={{ kind: "issue", org, address, linkId }}
      title="New issue"
      label="What must change?"
      action="Save"
      pending={write.pending}
      besideVideo={field}
      open={open}
      onOpenChange={onOpenChange}
      onSend={(text, sent) => {
        if (paragraph == null) return;
        const { chapter, number } = paragraph;
        const issue = { address, commit, localId, chapter, number, text, back: url };
        void write.submit(issue, { ...ONLY_ISSUES, ...sent });
      }}
    >
      <SentencePicker strings={strings} paragraphs={paragraphs} narrator={narrator} at={at} onAt={onAt} />
    </ReasonDialog>
  );
}
