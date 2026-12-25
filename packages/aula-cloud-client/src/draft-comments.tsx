// The comments of a draft, in one list: what people wrote on the draft, and the comments on the published video that
// the draft closes or whose sentence it removes. The page of the draft has it in a tab, and the page of a video of the
// draft has it below the video. The server calls a comment on a draft, with its answers, a thread. The open comments
// on a published video itself are in comments.tsx.
import type { Capabilities } from "@beff/diy";
import { Badge, Button, Empty, Text } from "@cloudflare/kumo";
import { usePage } from "@inertiajs/react";
import { Link, useAction } from "aula-inertia/react";
import { type MouseEvent, type ReactNode, useRef, useState } from "react";

import type { ClipboardCapability, CloudInertiaCapability } from "./capabilities.ts";
import { Watch } from "./changes.tsx";
import type { BranchProps, DraftComment, Message, Thread, ThreadChange } from "./generated/contract.ts";
import { ITEM, LIST, MessageAction, MessageText } from "./message.tsx";
import { NewThreadDialog } from "./new-thread-dialog.tsx";
import { closesText, plural } from "./page-texts.ts";
import { AskAgent } from "./prompt-dialog.tsx";
import { commentPrompt, threadPrompt } from "./prompts.ts";
import { ONLY_THREADS, ReasonDialog } from "./reason-dialog.tsx";
import { LINK } from "./videos.tsx";

/** What the publish of a draft does to the comments on the published video, in one line below the title of the draft.
 * It goes to the tab **Comments**. */
export function DraftCommentsLine({
  comments,
  onComments,
}: {
  readonly comments: readonly DraftComment[];
  /** Shows the tab. */
  readonly onComments: () => void;
}) {
  const closes = comments.filter((one) => one.closes).length;
  const lost = comments.length - closes;
  const parts = [
    ...(closes === 0 ? [] : [plural(closes, "comment closes when you publish.", "comments close when you publish.")]),
    ...(lost === 0 ? [] : [`The draft removes the part of ${plural(lost, "comment", "comments")}.`]),
  ];
  if (parts.length === 0) return null;
  return (
    <button
      type="button"
      className={`cursor-pointer self-start border-0 bg-transparent p-0 text-left pointer-coarse:min-h-10 ${LINK}`}
      onClick={onComments}
    >
      {parts.join(" ")}
    </button>
  );
}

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
  { address, branch }: Pick<BranchProps, "address" | "branch">,
  /** What gets the focus when the button of the dialog is not on the page any more. */
  instead: () => HTMLElement | null | undefined,
) {
  const { url } = usePage();
  const write = useAction(capabilities, "/actions/thread/write");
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

/** The box with a line at its left, below a comment: its answers, or the sentence that it is about. */
const BELOW = "border-l-2 border-kumo-hairline pl-3";

/** What a comment on the published video is about: what the draft does to it, its sentence, and what the draft says
 * in the place of the sentence. */
function OnPublished({
  capabilities,
  does,
  comment: { sentence, says },
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  /** What the draft does to the comment. */
  readonly does: string;
  readonly comment: DraftComment;
}) {
  return (
    <div className="flex flex-col gap-1">
      <p className="m-0">On the published video · {does}</p>
      <div className={`flex flex-col items-start gap-1 ${BELOW}`}>
        {says?.kind === "changed" ? (
          <dl className="m-0 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-3 gap-y-1">
            <dt>Before</dt>
            <dd className="m-0">“{sentence}”</dd>
            <dt>After</dt>
            <dd className="m-0 text-kumo-default">“{says.text}”</dd>
          </dl>
        ) : (
          <p className="m-0">“{sentence}”</p>
        )}
        {says?.kind === "gone" && <p className="m-0 text-kumo-default">The draft does not say this any more.</p>}
        {says != null && says.kind !== "gone" && <Watch capabilities={capabilities} link={says.link} />}
      </div>
    </div>
  );
}

/** A comment of the list: its text and who wrote it, what is below it, and its actions. */
interface Row {
  readonly id: string;
  readonly open: boolean;
  /** The first message of a thread, or the comment on the published video. */
  readonly said: Pick<Message, "text" | "person" | "platform" | "time">;
  readonly mark?: string | null | undefined;
  readonly below?: ReactNode | null | undefined;
  readonly actions?: ReactNode | null | undefined;
}

/** The comments of a draft: the open ones on the draft, which stop its publish, then those on the published video.
 * A button shows the closed ones, after the others. */
export function DraftComments({
  capabilities,
  codeMode,
  draft: { address, branch, state, threads, comments },
  archived,
  below,
  wayBack,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability | ClipboardCapability>;
  readonly codeMode: boolean;
  readonly draft: Pick<BranchProps, "address" | "branch" | "state" | "threads" | "comments">;
  /** The project is archived: nobody writes a comment. */
  readonly archived: boolean;
  /** The list is below a video: its speech balloon writes a comment. */
  readonly below?: "video" | null | undefined;
  /** The button that goes back from the video to a comment (`useWayBack`). */
  readonly wayBack?: ReactNode | null | undefined;
}) {
  const [showClosed, setShowClosed] = useState(false);
  const [starting, setStarting] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const start = useRef<HTMLButtonElement>(null);
  const { ask, dialog } = useWriting(capabilities, { address, branch }, () => toggle.current ?? start.current);
  const writable = state === "open" && !archived;
  const onDraft = threads.toReversed().map((thread): Row | null | undefined => {
    const [first, ...answers] = thread.messages;
    if (first == null) return null;
    return {
      id: thread.id,
      open: thread.open,
      said: first,
      mark: thread.archived ? "Archived" : thread.open ? null : "Closed",
      below:
        answers.length === 0 ? null : (
          <ol className={`mt-2 mb-0 flex list-none flex-col gap-3 p-0 text-[14px] ${BELOW}`}>
            {answers.map((message, at) => (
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
        ),
      actions:
        !writable || thread.archived ? null : thread.open ? (
          <>
            <MessageAction icon="arrow-bend-up-left" name="Answer" onClick={(event) => ask("answer", thread, event)} />
            <AskAgent capabilities={capabilities} prompt={threadPrompt({ address, branch }, thread)} />
            <MessageAction icon="check" name="Close" onClick={(event) => ask("close", thread, event)} />
          </>
        ) : (
          <MessageAction
            icon="arrow-counter-clockwise"
            name="Open again"
            onClick={(event) => ask("open", thread, event)}
          />
        ),
    };
  });
  const onPublished = comments.map((comment): Row => {
    const closed = comment.closes && state === "published";
    const does = !comment.closes
      ? "the draft removes this part"
      : closed
        ? "closed by this version"
        : closesText(archived);
    return {
      id: comment.id,
      open: !closed,
      said: comment,
      mark: closed ? "Closed" : null,
      below: <OnPublished capabilities={capabilities} does={does} comment={comment} />,
      actions: writable && !comment.closes && (
        <AskAgent capabilities={capabilities} prompt={commentPrompt({ address, branch }, comment, "gone")} />
      ),
    };
  });
  const all = [...onDraft.filter((row) => row != null), ...onPublished];
  const closed = all.filter((row) => !row.open);
  const rows = [...all.filter((row) => row.open), ...(showClosed ? closed : [])];
  const how = below === "video" ? "press the speech balloon in the controls of the video" : "press New comment";
  return (
    <section aria-label="Comments" className="flex max-w-[880px] flex-col gap-4">
      <div className="flex min-h-9 flex-wrap items-center gap-3">
        {below === "video" && (
          <Text variant="heading" as="h2">
            Comments ({String(threads.filter((thread) => thread.open).length)})
          </Text>
        )}
        {closed.length > 0 && (
          <Button ref={toggle} variant="ghost" className="-ml-3 text-accent" onClick={() => setShowClosed(!showClosed)}>
            {showClosed ? "Hide closed" : `Show ${String(closed.length)} closed`}
          </Button>
        )}
        <span className="ml-auto flex items-center gap-3">
          {writable && below !== "video" && (
            <Button ref={start} variant="secondary" onClick={() => setStarting(true)}>
              New comment
            </Button>
          )}
          {wayBack}
        </span>
      </div>
      {rows.length === 0 ? (
        <Empty title="No open comment" {...(writable ? { description: `To write one, ${how}.` } : {})} />
      ) : (
        <ul className={LIST}>
          {rows.map(({ id, said, mark, below: under, actions }) => (
            <li key={id} className={`px-4 py-3 ${ITEM}`}>
              <MessageText
                text={said.text}
                said={said}
                id={codeMode ? id : null}
                mark={mark == null ? null : <Badge variant="secondary">{mark}</Badge>}
                below={under}
                actions={actions}
              />
            </li>
          ))}
        </ul>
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
