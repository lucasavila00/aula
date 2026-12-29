// The comments on a draft, with their answers, in one list. The page of the draft has it in a tab, and the page of a video
// of the draft has it below the video. The server calls such a comment, with its answers, a thread. What a person writes
// on a published video is an issue: issues.tsx.
import type { Capabilities } from "@beff/diy";
import { Badge, Button, DropdownMenu, LayerCard } from "@cloudflare/kumo";
import { usePage } from "@inertiajs/react";
import { useAction } from "aula-inertia/react";
import { useRef, useState } from "react";

import type { ClipboardCapability, CloudInertiaCapability, TextsCapability } from "./capabilities.ts";
import { ISSUE_VIEWS } from "./closed-issues.tsx";
import { EmptyList, ListHead } from "./list-head.tsx";
import type { BranchProps, Message, Thread, ThreadChange } from "./generated/contract.ts";
import { CommitRef } from "./git-parts.tsx";
import { BELOW, ITEM, MessageText } from "./message.tsx";
import { MoreMenu } from "./more-menu.tsx";
import { NewThreadDialog } from "./new-thread-dialog.tsx";
import { usePromptDialog } from "./prompt-dialog.tsx";
import { threadPrompt } from "./prompts.ts";
import { ONLY_THREADS, ReasonDialog } from "./reason-dialog.tsx";
import { matches } from "./search.ts";
import { usePageList } from "./use-list-search.ts";

/** The names of the list in the query: below a video of a draft, the issues have a list too. */
const COMMENTS = { q: "commentsQ", view: "commentsView" } as const;

/** What a person writes in a thread. */
type Writing = "answer" | ThreadChange;

const DIALOGS = {
  answer: { kind: "answer", title: "Answer this comment", label: "Answer", action: "Answer" },
  close: {
    kind: "closeComment",
    title: "Close this comment",
    label: "Why do you close it?",
    action: "Close comment",
  },
  open: {
    kind: "openComment",
    title: "Open this comment again",
    label: "Why do you open it again?",
    action: "Open again",
  },
} as const satisfies Record<Writing, object>;

/** The dialog that writes in a thread, and the function that opens it. */
function useWriting(
  capabilities: Capabilities<CloudInertiaCapability | TextsCapability>,
  { org, address, branch }: Pick<BranchProps, "org" | "address" | "branch">,
  /** What gets the focus when the "…" button of the thread is not on the page any more. */
  instead: () => HTMLElement | null | undefined,
) {
  const { url } = usePage();
  const write = useAction(capabilities, "/{org}/actions/thread/write", { org });
  const [open, setOpen] = useState(false);
  /** What the dialog is about. It stays while the dialog closes. */
  const [about, setAbout] = useState<{ readonly writing: Writing; readonly thread: Thread } | null | undefined>(null);
  const button = useRef<HTMLButtonElement | null | undefined>(null);
  const { kind, ...words } = DIALOGS[about?.writing ?? "answer"];
  const last = about?.thread.messages.at(-1);
  return {
    ask: (next: Writing, thread: Thread, more: HTMLButtonElement | null | undefined): void => {
      button.current = more;
      setAbout({ writing: next, thread });
      setOpen(true);
    },
    dialog: about != null && (
      <ReasonDialog
        {...words}
        capabilities={capabilities}
        textKey={{ kind, org, address, branch, thread: about.thread.id }}
        pending={write.pending}
        open={open}
        onOpenChange={setOpen}
        finalFocus={() => (button.current?.isConnected === true ? button.current : instead())}
        onSend={(text, sent) => {
          const does = about.writing === "answer" ? null : about.writing;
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
  org,
  address,
  message: { platform, commit, did },
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly codeMode: boolean;
  readonly org: string;
  readonly address: string;
  readonly message: Message;
}) {
  if (did === "open") return "opened it again";
  if (platform !== "mcp" || !codeMode) return "closed it";
  return (
    <>
      closed it with the commit <CommitRef capabilities={capabilities} org={org} address={address} commit={commit} />
    </>
  );
}

/** The "…" menu of a thread. */
function ThreadMenu({
  thread,
  onWrite,
  onAsk,
}: {
  readonly thread: Thread;
  /** Opens the dialog that writes in the thread. `more` is the "…" button. */
  readonly onWrite: (writing: Writing, thread: Thread, more: HTMLButtonElement | null | undefined) => void;
  readonly onAsk: () => void;
}) {
  const more = useRef<HTMLButtonElement>(null);
  const item = (name: string, writing: Writing) => (
    <DropdownMenu.Item onClick={() => onWrite(writing, thread, more.current)}>{name}</DropdownMenu.Item>
  );
  return (
    <MoreMenu name={`the comment of ${thread.messages[0]?.person ?? ""}`} button={more}>
      {thread.open ? (
        <>
          {item("Answer", "answer")}
          <DropdownMenu.Item onClick={onAsk}>Ask agent</DropdownMenu.Item>
          {item("Close", "close")}
        </>
      ) : (
        item("Open again", "open")
      )}
    </MoreMenu>
  );
}

/** The comments on a draft: the open ones, which stop its publish, or the closed ones. */
export function DraftComments({
  capabilities,
  codeMode,
  draft: { org, address, branch, threads, takesComment },
  belowVideo,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability | ClipboardCapability | TextsCapability>;
  readonly codeMode: boolean;
  readonly draft: Pick<BranchProps, "org" | "address" | "branch" | "threads" | "takesComment">;
  /** On the page of a video of the draft: the speech balloon of the video writes a comment. */
  readonly belowVideo: boolean;
}) {
  const [starting, setStarting] = useState(false);
  const {
    search,
    value: view,
    onChange,
  } = usePageList(capabilities, { name: "Search comments", views: ISSUE_VIEWS, names: COMMENTS });
  const start = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLElement>(null);
  const { ask, dialog } = useWriting(
    capabilities,
    { org, address, branch },
    // The comment went to the other option.
    () => list.current?.querySelector<HTMLElement>("[aria-selected=true]"),
  );
  const prompt = usePromptDialog(capabilities);
  const { words } = search;
  const found = threads
    .filter(({ messages }) =>
      matches(
        words,
        messages.flatMap(({ text, person }) => [text, person]),
      ),
    )
    .toReversed();
  const [open, closed] = [found.filter((thread) => thread.open), found.filter((thread) => !thread.open)];
  const shown = view === "open" ? open : closed;
  const row = (thread: Thread) => {
    const [first, ...answers] = thread.messages;
    if (first == null) return null;
    return (
      <li key={thread.id} className={`px-4 py-3 ${ITEM}`}>
        <MessageText
          text={first.text}
          said={first}
          words={words}
          id={codeMode ? thread.id : null}
          mark={thread.archived ? <Badge variant="secondary">Archived</Badge> : null}
          below={
            answers.length === 0 ? null : (
              <ol className={`mt-2 mb-0 flex list-none flex-col gap-3 p-0 text-[14px] ${BELOW}`}>
                {answers.map((message, at) => (
                  <li key={at}>
                    <MessageText
                      text={message.text}
                      said={message}
                      words={words}
                      did={
                        message.did == null ? null : (
                          <Did
                            capabilities={capabilities}
                            codeMode={codeMode}
                            org={org}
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
          menu={
            !takesComment || thread.archived ? null : (
              <ThreadMenu
                thread={thread}
                onWrite={ask}
                onAsk={() => prompt.ask(threadPrompt({ org, address, branch }, thread))}
              />
            )
          }
        />
      </li>
    );
  };
  const how = belowVideo ? "press the speech balloon in the controls of the video" : "press New comment";
  return (
    <section ref={list} aria-label="Comments" className="flex max-w-[880px] flex-col gap-6 upto640:gap-4">
      <ListHead
        heading={belowVideo ? "Comments" : null}
        search={search}
        choice={{
          name: "Which comments",
          value: view,
          options: [
            { id: "open", word: "Open", count: open.length },
            { id: "closed", word: "Closed", count: closed.length },
          ],
          onChange,
        }}
      >
        {takesComment && !belowVideo && (
          <Button ref={start} variant="secondary" onClick={() => setStarting(true)}>
            New comment
          </Button>
        )}
      </ListHead>
      {shown.length === 0 ? (
        <EmptyList
          search={search}
          what={`${view} comment`}
          title={`No ${view} comment`}
          description={takesComment && view === "open" ? `To write one, ${how}.` : null}
        />
      ) : (
        <LayerCard render={<ul />}>{shown.map(row)}</LayerCard>
      )}
      {prompt.dialog}
      {dialog}
      <NewThreadDialog
        capabilities={capabilities}
        org={org}
        address={address}
        branch={branch}
        open={starting}
        onOpenChange={setStarting}
      />
    </section>
  );
}
