// The dialog of the comment button on the video of a draft: it starts a thread of the draft. The text starts with
// a line that says where the person was. The server does not read that line.
import type { Capabilities } from "@beff/diy";
import { usePage } from "@inertiajs/react";
import { useAction } from "aula-inertia/react";

import type { CloudInertiaCapability } from "./capabilities.ts";
import { ONLY_COMMENTS, ReasonDialog } from "./reason-dialog.tsx";

export function NewThreadDialog({
  capabilities,
  address,
  branch,
  place,
  open,
  onOpenChange,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly address: string;
  readonly branch: string;
  /** The line that says where the person was. */
  readonly place: string;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const { url } = usePage();
  const start = useAction(capabilities, "/actions/thread/start");
  return (
    <ReasonDialog
      title="New thread"
      label="Message"
      start={`${place}\n`}
      action="Save"
      pending={start.pending}
      open={open}
      onOpenChange={onOpenChange}
      onSend={(text, sent) => void start.submit({ address, branch, text, back: url }, { ...ONLY_COMMENTS, ...sent })}
    />
  );
}
