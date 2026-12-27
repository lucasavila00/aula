// The comments on a draft, with their answers, in one list. The page of the draft has it in a tab, and the page of a video
// of the draft has it below the video. The server calls such a comment, with its answers, a thread. What a person writes
// on a published video is an issue: issues.tsx.
import type { Capabilities } from "@beff/diy";
import { Badge, Button, Empty, LayerCard } from "@cloudflare/kumo";
import { ArrowBendUpLeftIcon, ArrowCounterClockwiseIcon, CheckIcon } from "@phosphor-icons/react";
import { usePage } from "@inertiajs/react";
import { useAction } from "aula-inertia/react";
import { type MouseEvent, useRef, useState } from "react";

import type { ClipboardCapability, CloudInertiaCapability } from "./capabilities.ts";
import { ClosedButton, ListHead } from "./closed-issues.tsx";
import type { BranchProps, Message, Thread, ThreadChange } from "./generated/contract.ts";
import { CommitRef } from "./git-parts.tsx";
import { BELOW, ITEM, MessageAction, MessageText } from "./message.tsx";
import { NewThreadDialog } from "./new-thread-dialog.tsx";
import { AskAgent } from "./prompt-dialog.tsx";
import { threadPrompt } from "./prompts.ts";
import { ONLY_THREADS, ReasonDialog } from "./reason-dialog.tsx";

/** What a person writes in a thread. */
type Writing = "answer" | ThreadChange;

const DIALOGS: Record<Writing, { readonly title: string; readonly label: string; readonly action: string }> = {
  answer: { title: "Answer this comment", label: "Answer", action: "Answer" },
  close: { title: "Close this comment", label: "Why do you close it?", action: "Close comment" },
  open: { title: "Open this comment again", label: "Why do you open it again?", action: "Open again" },
};

/** The dialog that writes in a thread, and the function that opens it. */
function useWriting(
  capabilities: Capabilities<CloudInertiaCapability>,
  { space, address, branch }: Pick<BranchProps, "space" | "address" | "branch">,
  /** What gets the focus when the button of the dialog is not on the page any more. */
  instead: () => HTMLElement | null | undefined,
) {
  const { url } = usePage();
  const write = useAction(capabilities, "/{space}/actions/thread/write", { space });
  const [open, setOpen] = useState(false);
  /** What the dialog is about. It stays while the dialog closes. */
  const [about, setAbout] = useState<{ readonly writing: Writing; readonly thread: Thread } | null | undefined>(null);
  const button = useRef<HTMLElement>(null);
  const writing = about?.writing ?? "answer";
  const last = about?.thread.messages.at(-1);
  return {
    ask: (next: Writing, thread: Thread, { currentTarget }: MouseEvent<HTMLElement>): void => {
      button.current = currentTarget;
      setAbout({ writing: next, thread });
      setOpen(true);
    },
    dialog: (
      <ReasonDialog
        {...DIALOGS[writing]}
        pending={write.pending}
        open={open}
        onOpenChange={setOpen}
        finalFocus={() => (button.current?.isConnected === true ? button.current : instead())}
        onSend={(text, sent) => {
          if (about == null) return;
          const does = writing === "answer" ? null : writing;
          const message = { address, branch, thread: about.thread.id, text, does, back: url };
          void write.submit(message, { ...ONLY_THREADS, ...sent });
        }}
      >
        {last != null && (
          <div className="max-h-32 overflow-y-auto">
            <MessageText text={last.text} said={last} />
          </div>
        )}
      </ReasonDialog>
    ),
  };
}

/** What the message did to its thread. An agent closes a thread with a commit, which code mode shows. */
function Did({
  capabilities,
  codeMode,
  space,
  address,
  message: { platform, commit, did },
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly codeMode: boolean;
  readonly space: string;
  readonly address: string;
  readonly message: Message;
}) {
  if (did === "open") return "opened it again";
  if (platform !== "mcp" || !codeMode) return "closed it";
  return (
    <>
      closed it with the commit{" "}
      <CommitRef capabilities={capabilities} space={space} address={address} commit={commit} />
    </>
  );
}

/** The comments on a draft: the open ones, which stop its publish. A button shows the closed ones, after the others. */
export function DraftComments({
  capabilities,
  codeMode,
  draft: { space, address, branch, threads, takesComment },
  belowVideo,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability | ClipboardCapability>;
  readonly codeMode: boolean;
  readonly draft: Pick<BranchProps, "space" | "address" | "branch" | "threads" | "takesComment">;
  /** On the page of a video of the draft: the speech balloon of the video writes a comment. */
  readonly belowVideo: boolean;
}) {
  const [starting, setStarting] = useState(false);
  const [showsClosed, setShowsClosed] = useState(false);
  const start = useRef<HTMLButtonElement>(null);
  const closedButton = useRef<HTMLButtonElement>(null);
  const { ask, dialog } = useWriting(
    capabilities,
    { space, address, branch },
    () => closedButton.current ?? start.current,
  );
  const [open, closed] = [threads.filter((thread) => thread.open), threads.filter((thread) => !thread.open)];
  const shown = [...open.toReversed(), ...(showsClosed ? closed.toReversed() : [])];
  const row = (thread: Thread) => {
    const [first, ...answers] = thread.messages;
    if (first == null) return null;
    const mark = thread.archived ? "Archived" : thread.open ? null : "Closed";
    return (
      <li key={thread.id} className={`px-4 py-3 ${ITEM}`}>
        <MessageText
          text={first.text}
          said={first}
          id={codeMode ? thread.id : null}
          mark={mark == null ? null : <Badge variant="secondary">{mark}</Badge>}
          below={
            answers.length === 0 ? null : (
              <ol className={`mt-2 mb-0 flex list-none flex-col gap-3 p-0 text-[14px] ${BELOW}`}>
                {answers.map((message, at) => (
                  <li key={at}>
                    <MessageText
                      text={message.text}
                      said={message}
                      did={
                        message.did == null ? null : (
                          <Did
                            capabilities={capabilities}
                            codeMode={codeMode}
                            space={space}
                            address={address}
                            message={message}
                          />
                        )
                      }
                    />
                  </li>
                ))}
              </ol>
            )
          }
          actions={
            !takesComment || thread.archived ? null : thread.open ? (
              <>
                <MessageAction
                  icon={ArrowBendUpLeftIcon}
                  name="Answer"
                  onClick={(event) => ask("answer", thread, event)}
                />
                <AskAgent capabilities={capabilities} prompt={threadPrompt({ address, branch }, thread)} />
                <MessageAction icon={CheckIcon} name="Close" onClick={(event) => ask("close", thread, event)} />
              </>
            ) : (
              <MessageAction
                icon={ArrowCounterClockwiseIcon}
                name="Open again"
                onClick={(event) => ask("open", thread, event)}
              />
            )
          }
        />
      </li>
    );
  };
  const how = belowVideo ? "press the speech balloon in the controls of the video" : "press New comment";
  return (
    <section aria-label="Comments" className="flex max-w-[880px] flex-col gap-4">
      <ListHead
        name="Comments"
        count={belowVideo ? open.length : null}
        closed={
          <ClosedButton
            ref={closedButton}
            count={closed.length}
            shown={showsClosed}
            onClick={() => setShowsClosed(!showsClosed)}
          />
        }
      >
        {takesComment && !belowVideo && (
          <Button ref={start} variant="secondary" onClick={() => setStarting(true)}>
            New comment
          </Button>
        )}
      </ListHead>
      {shown.length === 0 ? (
        <Empty title="No open comment" {...(takesComment ? { description: `To write one, ${how}.` } : {})} />
      ) : (
        <LayerCard render={<ul />}>{shown.map(row)}</LayerCard>
      )}
      {dialog}
      <NewThreadDialog
        capabilities={capabilities}
        space={space}
        address={address}
        branch={branch}
        open={starting}
        onOpenChange={setStarting}
      />
    </section>
  );
}
