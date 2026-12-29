// The dialog that starts a thread of a draft: of the button on the page of the draft, and of the comment button on
// its video. From a video, the message starts with a line that says where the person was. The server does not read
// that line.
import type { Capabilities } from "@beff/diy";
import { usePage } from "@inertiajs/react";
import { useAction } from "aula-inertia/react";

import type { CloudInertiaCapability, TextsCapability } from "./capabilities.ts";
import { type Field, ONLY_THREADS, ReasonDialog } from "./reason-dialog.tsx";

export function NewThreadDialog({
  capabilities,
  org,
  address,
  branch,
  linkId,
  place,
  field,
  open,
  onOpenChange,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability | TextsCapability>;
  readonly org: string;
  readonly address: string;
  readonly branch: string;
  /** The link id of the video, for the dialog of a video. */
  readonly linkId?: string | null | undefined;
  /** The line that says where in the video the person was. */
  readonly place?: string | null | undefined;
  /** The text box, for the dialog of a video: it leaves the video free. */
  readonly field?: Field | null | undefined;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const { url } = usePage();
  const start = useAction(capabilities, "/{org}/actions/thread/start", { org });
  return (
    <ReasonDialog
      capabilities={capabilities}
      textKey={{ kind: "comment", org, address, branch, linkId }}
      title="New comment"
      label="Comment"
      action="Save"
      pending={start.pending}
      besideVideo={field}
      open={open}
      onOpenChange={onOpenChange}
      onSend={(said, sent) => {
        // The server refuses an empty message.
        const text = place == null || said.trim() === "" ? said : `${place}\n${said}`;
        void start.submit({ address, branch, text, back: url }, { ...ONLY_THREADS, ...sent });
      }}
    >
      {place != null && (
        <p className="m-0 max-h-22 overflow-y-auto rounded-lg bg-page-canvas px-3 py-2 wrap-anywhere">{place}</p>
      )}
    </ReasonDialog>
  );
}
