// The dialog of the button **New issue** on a published video: an issue on a paragraph of the video. The dialog
// leaves the video free. The arrows move the video too: the person sees the picture that the issue is about.
import type { Capabilities } from "@beff/diy";
import { Button } from "@cloudflare/kumo";
import { CaretLeftIcon, CaretRightIcon } from "@phosphor-icons/react";
import { usePage } from "@inertiajs/react";
import { useAction } from "aula-inertia/react";
import type { MouseEvent } from "react";

import type { CloudInertiaCapability, TextsCapability } from "./capabilities.ts";
import type { VideoProps } from "./generated/contract.ts";
import { placeOf } from "./clock.ts";
import { goTo } from "./player-messages.ts";
import { type Field, ONLY_ISSUES, ReasonDialog } from "./reason-dialog.tsx";

export function NewIssueDialog({
  capabilities,
  video: { org, address, commit, localId, linkId, paragraphs },
  narrator,
  at,
  onAt,
  field,
  open,
  onOpenChange,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability | TextsCapability>;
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
  const move = (next: number) => (event: MouseEvent) => {
    const to = paragraphs[next];
    if (to == null) return;
    onAt(next);
    goTo(event.currentTarget.ownerDocument, { chapterNumber: to.chapterNumber, number: to.number });
  };
  return (
    <ReasonDialog
      capabilities={capabilities}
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
      {paragraph != null && (
        <div role="group" aria-label="Sentence" className="flex flex-col gap-2">
          <div className="flex items-center gap-3">
            <Button
              shape="square"
              variant="secondary"
              aria-label="The sentence before"
              disabled={at === 0}
              onClick={move(at - 1)}
              icon={<CaretLeftIcon aria-hidden="true" size={16} />}
            />
            <span className="tabular-nums">{placeOf(paragraph, narrator)}</span>
            <Button
              shape="square"
              variant="secondary"
              aria-label="The next sentence"
              disabled={at === paragraphs.length - 1}
              onClick={move(at + 1)}
              icon={<CaretRightIcon aria-hidden="true" size={16} />}
            />
            <span className="min-w-0 text-kumo-subtle wrap-anywhere">
              {`${String(paragraph.chapterNumber)}. ${paragraph.title}`}
            </span>
          </div>
          <p
            aria-live="polite"
            className="m-0 max-h-22 overflow-y-auto rounded-lg bg-page-canvas px-3 py-2 wrap-anywhere"
          >
            “{paragraph.text}”
          </p>
        </div>
      )}
    </ReasonDialog>
  );
}
