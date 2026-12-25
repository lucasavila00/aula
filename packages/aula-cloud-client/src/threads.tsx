// The threads of a draft: what the persons wrote about the draft, and the answers. The page of the draft has them
// in a tab, and the page of a video of the draft has them below the video. A thread is not a comment on a published
// video: comments.tsx has those.
import type { Capabilities } from "@beff/diy";
import { Badge, Button, Collapsible, Empty, Text } from "@cloudflare/kumo";
import { usePage } from "@inertiajs/react";
import { Link, useAction } from "aula-inertia/react";
import { Icon } from "aula-ui/icon";
import { type MouseEvent, type ReactNode, useRef, useState } from "react";

import type { ClipboardCapability, CloudInertiaCapability } from "./capabilities.ts";
import type { BranchProps, Message, Thread, ThreadChange } from "./generated/contract.ts";
import { NewThreadDialog } from "./new-thread-dialog.tsx";
import { Byline, ITEM, LIST, MessageAction, MessageText } from "./message.tsx";
import { actorOf } from "./page-texts.ts";
import { AskAgent } from "./prompt-dialog.tsx";
import { threadPrompt } from "./prompts.ts";
import { ONLY_THREADS, ReasonDialog } from "./reason-dialog.tsx";
import { LINK } from "./videos.tsx";

/** What a person writes in a thread. */
type Writing = "answer" | ThreadChange;

const DIALOGS: Record<Writing, { readonly title: string; readonly label: string; readonly action: string }> = {
  answer: { title: "Answer this thread", label: "Answer", action: "Answer" },
  close: { title: "Close this thread", label: "Why do you close it?", action: "Close thread" },
  open: { title: "Open this thread again", label: "Why do you open it again?", action: "Open again" },
};

/** Opens the dialog of `writing` for a thread. */
type Ask = (writing: Writing, thread: Thread, event: MouseEvent<HTMLElement>) => void;

/** What the message did to its thread. An agent closes a thread with a commit, which code mode shows. */
function Did({
  capabilities,
  codeMode,
  address,
  message: { platform, commit, did },
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly codeMode: boolean;
  readonly address: string;
  readonly message: Message;
}) {
  if (did === "open") return "opened it again";
  if (platform !== "mcp" || !codeMode) return "closed it";
  return (
    <>
      closed it with the commit{" "}
      <Link
        capabilities={capabilities}
        to="/projects/{address}/commit/{commit}"
        params={{ address, commit }}
        className={`font-mono text-[12px] ${LINK}`}
      >
        {commit.slice(0, 7)}
      </Link>
    </>
  );
}

/** The answers of a thread, below its first message. */
function Answers({
  capabilities,
  codeMode,
  address,
  thread: { messages },
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly codeMode: boolean;
  readonly address: string;
  readonly thread: Thread;
}) {
  return (
    <ol className="m-0 flex list-none flex-col gap-3 border-l-2 border-kumo-hairline p-0 pl-4 empty:hidden">
      {messages.slice(1).map((message, at) => (
        <li key={at}>
          <MessageText
            text={message.text}
            said={message}
            did={
              message.did == null ? null : (
                <Did capabilities={capabilities} codeMode={codeMode} address={address} message={message} />
              )
            }
          />
        </li>
      ))}
    </ol>
  );
}

/** A thread that is not open: the start of its first text in one line. A click shows all of the thread. */
function ClosedThread({
  capabilities,
  codeMode,
  address,
  thread,
  children,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly codeMode: boolean;
  readonly address: string;
  readonly thread: Thread;
  /** The button below the answers. */
  readonly children?: ReactNode | null | undefined;
}) {
  const [open, setOpen] = useState(false);
  const [first] = thread.messages;
  const last = thread.messages.findLast(({ did }) => did === "close");
  return (
    <Collapsible.Root open={open} onOpenChange={setOpen}>
      <Collapsible.Trigger
        className={`flex w-full gap-2 px-4 pt-3 text-left focus-visible:-outline-offset-2 ${open ? "items-start pb-1" : "items-center pb-3 hover:bg-kumo-tint"}`}
      >
        <Icon name={open ? "caret-down" : "caret-right"} className="size-4 flex-none text-kumo-subtle" />
        <span className={`min-w-0 flex-1 ${open ? "wrap-anywhere whitespace-pre-wrap" : "truncate"}`}>
          {first?.text}
        </span>
        {thread.archived ? (
          <Badge variant="secondary">Archived</Badge>
        ) : (
          !open &&
          last != null && (
            <span className="flex-none text-[13px] text-kumo-subtle upto640:hidden">by {actorOf(last)}</span>
          )
        )}
      </Collapsible.Trigger>
      <Collapsible.Panel>
        <div className="flex flex-col items-start gap-3 pr-4 pb-4 pl-10">
          {first != null && <Byline said={first} id={codeMode ? thread.id : null} />}
          <Answers capabilities={capabilities} codeMode={codeMode} address={address} thread={thread} />
          {children}
        </div>
      </Collapsible.Panel>
    </Collapsible.Root>
  );
}

/** The dialog that writes in a thread, and the function that opens it. */
function useWriting(
  capabilities: Capabilities<CloudInertiaCapability>,
  { address, branch }: Pick<BranchProps, "address" | "branch">,
) {
  const { url } = usePage();
  const write = useAction(capabilities, "/actions/thread/write");
  const [open, setOpen] = useState(false);
  /** What the dialog is about. It stays while the dialog closes. */
  const [about, setAbout] = useState<{ readonly writing: Writing; readonly thread: Thread } | null | undefined>(null);
  const button = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const writing = about?.writing ?? "answer";
  const last = about?.thread.messages.at(-1);
  const ask: Ask = (next, thread, { currentTarget }) => {
    button.current = currentTarget;
    setAbout({ writing: next, thread });
    setOpen(true);
  };
  return {
    ask,
    heading,
    dialog: (
      <ReasonDialog
        {...DIALOGS[writing]}
        pending={write.pending}
        open={open}
        onOpenChange={setOpen}
        // A thread that closes or opens again moves to the other list, and its button goes away. The heading has no
        // button in it: the dialog gives the focus to the first button in an element that Tab does not reach.
        finalFocus={() => (button.current?.isConnected === true ? button.current : heading.current)}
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

/** The threads of a draft: the open ones, the newest first, then the closed ones. */
export function Threads({
  capabilities,
  codeMode,
  draft: { address, branch, state, threads },
  archived,
  below,
  wayBack,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability | ClipboardCapability>;
  readonly codeMode: boolean;
  readonly draft: Pick<BranchProps, "address" | "branch" | "state" | "threads">;
  /** The project is archived: nobody writes in a thread. */
  readonly archived: boolean;
  /** The threads are below a video: its speech balloon starts a thread. */
  readonly below?: "video" | null | undefined;
  /** The button that goes back from the video to a comment (`useWayBack`). */
  readonly wayBack?: ReactNode | null | undefined;
}) {
  const { ask, heading, dialog } = useWriting(capabilities, { address, branch });
  const [starting, setStarting] = useState(false);
  const writable = state === "open" && !archived;
  const newest = threads.toReversed();
  const open = newest.filter((thread) => thread.open);
  const closed = newest.filter((thread) => !thread.open);
  const how = below === "video" ? "press the speech balloon in the controls of the video" : "press New thread";
  return (
    <section aria-label="Threads" className="flex max-w-[880px] flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <Text ref={heading} tabIndex={-1} variant="heading" as="h2">
          Open threads ({String(open.length)})
        </Text>
        {writable && below !== "video" && (
          <Button variant="secondary" onClick={() => setStarting(true)}>
            New thread
          </Button>
        )}
        {wayBack}
      </div>
      {open.length === 0 ? (
        <Empty title="No open thread" {...(writable ? { description: `To start one, ${how}.` } : {})} />
      ) : (
        <ul className={LIST}>
          {open.map((thread) => (
            <li key={thread.id} className={`flex flex-col gap-3 px-4 py-3 ${ITEM}`}>
              {thread.messages.slice(0, 1).map((first) => (
                <MessageText
                  key={thread.id}
                  text={first.text}
                  said={first}
                  id={codeMode ? thread.id : null}
                  actions={
                    writable && (
                      <>
                        <MessageAction
                          icon="arrow-bend-up-left"
                          name="Answer"
                          onClick={(event) => ask("answer", thread, event)}
                        />
                        <AskAgent capabilities={capabilities} prompt={threadPrompt({ address, branch }, thread)} />
                        <MessageAction icon="check" name="Close" onClick={(event) => ask("close", thread, event)} />
                      </>
                    )
                  }
                />
              ))}
              <Answers capabilities={capabilities} codeMode={codeMode} address={address} thread={thread} />
            </li>
          ))}
        </ul>
      )}
      {closed.length > 0 && (
        <>
          <Text variant="heading" as="h2">
            Closed threads ({String(closed.length)})
          </Text>
          <ul className={LIST}>
            {closed.map((thread) => (
              <li key={thread.id} className={ITEM}>
                <ClosedThread capabilities={capabilities} codeMode={codeMode} address={address} thread={thread}>
                  {writable && !thread.archived && (
                    <Button
                      variant="secondary"
                      size="sm"
                      className="pointer-coarse:h-10 pointer-coarse:px-3"
                      onClick={(event) => ask("open", thread, event)}
                    >
                      Open again
                    </Button>
                  )}
                </ClosedThread>
              </li>
            ))}
          </ul>
        </>
      )}
      {dialog}
      <NewThreadDialog
        capabilities={capabilities}
        address={address}
        branch={branch}
        open={starting}
        onOpenChange={setStarting}
      />
    </section>
  );
}
