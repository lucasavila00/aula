// The tab Threads of the page of a draft: what the persons wrote about the draft, and the answers. A thread is
// not a comment on a published video: comments.tsx has those.
import type { Capabilities } from "@beff/diy";
import { Badge, Button, Empty, InputArea } from "@cloudflare/kumo";
import { Link, useAction } from "aula-inertia/react";
import { type FormEvent, type ReactNode, useState } from "react";

import type { CloudInertiaCapability, CloudShellCapability } from "./capabilities.ts";
import type { BranchProps, Message, Thread, ThreadChange } from "./generated/contract.ts";
import { dayTime, shortTime } from "./page-texts.ts";
import { AskAgent } from "./prompt-dialog.tsx";
import { threadPrompt } from "./prompts.ts";
import { ReasonDialog, type Sent } from "./reason-dialog.tsx";
import { CodeId, LINK } from "./videos.tsx";

type DraftOf = Pick<BranchProps, "address" | "branch">;

/** The page stays on its tab and at its place. It goes to the top when the banner there says why not. */
const STAY = {
  preserveScroll: ({ props }: { readonly props: object }) => !("refused" in props && props.refused != null),
  preserveState: true,
} as const;

/** The dialogs of a thread. */
const CHANGES = {
  close: { title: "Close this thread", label: "Why do you close it?", action: "Close thread" },
  open: { title: "Open this thread again", label: "Why do you open it again?", action: "Open again" },
} as const;

/** The person, or the agent that worked with the sign-in of the person. */
const writerOf = ({ person, platform }: Message): string => (platform === "mcp" ? `${person}'s agent` : person);

/** The commit with which an agent closed a thread. */
function WithCommit({
  capabilities,
  address,
  message: { platform, commit },
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly address: string;
  readonly message: Message;
}) {
  if (platform !== "mcp") return null;
  return (
    <>
      {" "}
      with the commit{" "}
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

/** A text box with its button. The box is empty again when the server took the text. */
function TextForm({
  label,
  action,
  pending,
  onSend,
  children,
}: {
  readonly label: string;
  readonly action: string;
  readonly pending: boolean;
  readonly onSend: (text: string, sent: Sent) => void;
  /** The buttons after the one of the form. */
  readonly children?: ReactNode | null | undefined;
}) {
  const [error, setError] = useState<string | null | undefined>(null);
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const form = event.currentTarget;
    const text = new FormData(form).get("text");
    if (typeof text !== "string" || pending) return;
    onSend(text, { onSuccess: () => form.reset(), onError: (refused) => setError(refused["text"]) });
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <InputArea
        name="text"
        label={label}
        required
        rows={2}
        readOnly={pending}
        onChange={() => setError(null)}
        className="w-full"
        {...(error == null ? {} : { error })}
      />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="secondary" loading={pending}>
          {action}
        </Button>
        {children}
      </div>
    </form>
  );
}

/** One thread: its first message, and the answers below it. */
function ThreadItem({
  capabilities,
  draft: { address, branch },
  writable,
  thread,
}: {
  readonly capabilities: Capabilities<CloudShellCapability>;
  readonly draft: DraftOf;
  /** The draft is open. */
  readonly writable: boolean;
  readonly thread: Thread;
}) {
  const { id, open, messages } = thread;
  const write = useAction(capabilities, "/actions/thread/write");
  const [asking, setAsking] = useState(false);
  /** The change of the dialog. It stays while the dialog closes. */
  const [change, setChange] = useState<ThreadChange>("close");
  const send = (does: ThreadChange | null | undefined) => (text: string, sent: Sent) =>
    void write.submit({ address, branch, thread: id, text, does }, { ...STAY, ...sent });
  const ask = (next: ThreadChange) => () => {
    setChange(next);
    setAsking(true);
  };
  const closed = open ? null : messages.findLast((message) => message.did === "close");
  return (
    <li className="flex flex-col gap-3 border-b border-kumo-hairline py-5 first:pt-0">
      <div className="flex flex-wrap items-center gap-2 wrap-anywhere">
        <CodeId>{`#${id.slice(0, 8)}`}</CodeId>
        <Badge variant={open ? "warning" : "secondary"}>{open ? "Open" : "Closed"}</Badge>
        {closed != null && (
          <span className="min-w-0 text-kumo-subtle">
            by {writerOf(closed)}
            <WithCommit capabilities={capabilities} address={address} message={closed} />
          </span>
        )}
      </div>
      <ol className="flex flex-col gap-3">
        {messages.map((message, at) => (
          <li key={at} className={`wrap-anywhere ${at === 0 ? "" : "pl-6 upto640:pl-4"}`}>
            <p className="m-0 text-kumo-subtle">
              <span className="font-medium text-kumo-default">{writerOf(message)}</span> ·{" "}
              <time dateTime={message.time} title={shortTime(message.time)}>
                {dayTime(message.time)}
              </time>
              {at > 0 && message.did === "open" && " · opened it again"}
              {message.did === "close" && (
                <>
                  {" · closed it"}
                  <WithCommit capabilities={capabilities} address={address} message={message} />
                </>
              )}
            </p>
            <p className="m-0 whitespace-pre-wrap">{message.text}</p>
          </li>
        ))}
      </ol>
      {writable && open && (
        <TextForm label="Write an answer" action="Answer" pending={write.pending} onSend={send(null)}>
          <Button variant="ghost" onClick={ask("close")}>
            Close
          </Button>
          <AskAgent
            capabilities={capabilities}
            prompt={threadPrompt({ address, branch }, thread)}
            variant="ghost"
            size="base"
          />
        </TextForm>
      )}
      {writable && !open && (
        <Button variant="ghost" className="self-start" onClick={ask("open")}>
          Open again
        </Button>
      )}
      <ReasonDialog
        {...CHANGES[change]}
        pending={write.pending}
        open={asking}
        onOpenChange={setAsking}
        onSend={send(change)}
      />
    </li>
  );
}

/** The threads of a draft, the oldest first, then the form of a new one. */
export function Threads({
  capabilities,
  draft: { address, branch, state, threads },
}: {
  readonly capabilities: Capabilities<CloudShellCapability>;
  readonly draft: DraftOf & Pick<BranchProps, "state" | "threads">;
}) {
  const start = useAction(capabilities, "/actions/thread/start");
  const writable = state === "open";
  return (
    <section aria-label="Threads" className="flex max-w-[760px] flex-col gap-6">
      {threads.length === 0 ? (
        <Empty title="No thread" description="To start one, write below." />
      ) : (
        <ul className="flex flex-col">
          {threads.map((thread) => (
            <ThreadItem
              key={thread.id}
              capabilities={capabilities}
              draft={{ address, branch }}
              writable={writable}
              thread={thread}
            />
          ))}
        </ul>
      )}
      {writable && (
        <TextForm
          label="New thread"
          action="Start thread"
          pending={start.pending}
          onSend={(text, sent) => void start.submit({ address, branch, text }, { ...STAY, ...sent })}
        />
      )}
    </section>
  );
}
