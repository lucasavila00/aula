// The copies of a project on GitHub and GitLab: the section of the tab Settings, with the steps to make each one, and the line of
// the page of the project when a copy is not up to date. An organization admin makes the key here and adds it on the host.
import type { Capabilities } from "@beff/diy";
import { Button, ClipboardText, Input, LinkButton, Text } from "@cloudflare/kumo";
import { ArrowSquareOutIcon, GithubLogoIcon, GitlabLogoIcon, type Icon } from "@phosphor-icons/react";
import { usePage } from "@inertiajs/react";
import { useAction } from "aula-inertia/react";
import { fill } from "aula-ui/ui-catalog";
import { type ReactNode, useState } from "react";

import { AskDialog } from "./ask-dialog.tsx";
import type { CalendarCapability, CloudInertiaCapability } from "./capabilities.ts";
import { Filled } from "./filled.tsx";
import { type CopyHost, type ProjectCopy, type ProjectHead, textErrorsParser } from "./generated/contract.ts";
import { LocalTime } from "./local-time.tsx";
import { PageLink } from "./page-link.tsx";
import { Part } from "./part.tsx";
import { textOfRefusal } from "./refusals.ts";
import { ReloadPage } from "./reload-page.tsx";
import { StateBanner } from "./state-banner.tsx";
import { COPY_HOSTS } from "./ui-catalog/copy-hosts.ts";
import type { CloudStrings } from "./ui-catalog/index.ts";

/** The names on the pages of a host. The hosts have them in English. */
const HOSTS = {
  github: {
    name: COPY_HOSTS.github,
    Logo: GithubLogoIcon,
    example: "acme/finance",
    keys: { keys: "Deploy keys", add: "Add deploy key", write: "Allow write access" },
    push: null,
  },
  gitlab: {
    name: COPY_HOSTS.gitlab,
    Logo: GitlabLogoIcon,
    example: "acme/videos/finance",
    keys: { keys: "Deploy keys", add: "Add new key", write: "Grant write permissions to this key" },
    // GitLab protects `main` of each new project.
    push: { rules: "Branch rules", main: "main", push: "Allowed to push and merge" },
  },
} as const satisfies Record<
  CopyHost,
  {
    readonly name: string;
    readonly Logo: Icon;
    readonly example: string;
    readonly keys: Readonly<Record<string, string>>;
    readonly push: Readonly<Record<string, string>> | null;
  }
>;

type Props = {
  readonly capabilities: Capabilities<CloudInertiaCapability | CalendarCapability>;
  readonly strings: CloudStrings;
  readonly project: Pick<ProjectHead, "org" | "address">;
};

/** The change of the copies shows on the same page, at the same place. */
const STAYS = { preserveScroll: true, preserveState: true } as const;

/** `text` with each name of `names` in bold. */
function Names({ text, names }: { readonly text: string; readonly names: Readonly<Record<string, string>> }) {
  const bold = Object.entries(names).map(([part, name]) => [part, <b key={part}>{name}</b>]);
  return <Filled text={text} parts={Object.fromEntries(bold)} />;
}

/** The button **Copy to GitHub**, then the first step: the name of the repository. */
function NewCopy({ capabilities, strings, project: { org, address }, host }: Props & { readonly host: CopyHost }) {
  const { url } = usePage();
  const make = useAction(capabilities, "/{org}/actions/copy/make", { org });
  const [open, setOpen] = useState(false);
  const [repository, setRepository] = useState("");
  const [error, setError] = useState<string | null | undefined>(null);
  const { copies } = strings;
  const { name, Logo, example } = HOSTS[host];
  if (!open) {
    return (
      <div>
        <Button variant="secondary" icon={<Logo size={16} aria-hidden="true" />} onClick={() => setOpen(true)}>
          {fill(copies.copyTo, { host: name })}
        </Button>
      </div>
    );
  }
  return (
    <form
      noValidate
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (make.pending) return;
        const input = event.currentTarget.querySelector("input");
        void make.submit(
          { address, host, repository, back: url },
          {
            ...STAYS,
            onError: (refused) => {
              setError(textOfRefusal(strings, textErrorsParser.parse(refused).text));
              input?.focus();
            },
          },
        );
      }}
    >
      <Input
        name="repository"
        label={fill(copies.repository, { host: name })}
        placeholder={example}
        value={repository}
        onChange={(event) => {
          setRepository(event.target.value);
          setError(null);
        }}
        readOnly={make.pending}
        autoFocus
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        className="w-full"
        {...(error == null ? {} : { error })}
      />
      <Text variant="secondary">{fill(copies.readers, { host: name })}</Text>
      <div>
        <Button type="submit" variant="primary" disabled={repository.trim() === ""} loading={make.pending}>
          {copies.makeKey}
        </Button>
      </div>
    </form>
  );
}

function Step({
  title,
  text,
  children,
}: {
  readonly title: string;
  readonly text?: ReactNode;
  readonly children?: ReactNode;
}) {
  return (
    <li className="flex flex-col gap-2 pl-1">
      <b className="font-semibold">{title}</b>
      {text != null && <Text variant="secondary">{text}</Text>}
      {children}
    </li>
  );
}

/** The steps on the host after the key is made, until the first copy. */
function Steps({
  strings: { copies },
  copy: { host, keyPage, publicKey },
  copyNow,
}: {
  readonly strings: CloudStrings;
  readonly copy: ProjectCopy;
  readonly copyNow: ReactNode;
}) {
  const { name, keys, push } = HOSTS[host];
  return (
    <ol className="m-0 flex list-decimal flex-col gap-5 pl-5">
      <Step title={copies.addKey} text={<Names text={copies.addKeyHow[host]} names={keys} />}>
        <ClipboardText className="contain-inline-size" text={publicKey} labels={{ copyAction: copies.copyKey }} />
        <LinkButton
          variant="secondary"
          className="self-start"
          href={keyPage}
          external
          icon={<ArrowSquareOutIcon size={16} aria-hidden="true" />}
        >
          {fill(copies.openHost, { host: name })}
        </LinkButton>
      </Step>
      {push != null && <Step title={copies.letPush} text={<Names text={copies.letPushHow} names={push} />} />}
      <Step title={copies.firstCopy}>
        <div>{copyNow}</div>
      </Step>
    </ol>
  );
}

/** What the last push did. */
function CopyLine({ capabilities, strings, copy: { host, state } }: Omit<Props, "project"> & { copy: ProjectCopy }) {
  const { copies } = strings;
  if (state.kind === "new") return null;
  if (state.kind === "waits") {
    return (
      <StateBanner tone="default" building>
        {copies.waits}
      </StateBanner>
    );
  }
  const time = <LocalTime capabilities={capabilities} strings={strings} time={state.time} />;
  if (state.kind === "copied") {
    return (
      <Text variant="secondary" role="status">
        {copies.copied} · {time}
      </Text>
    );
  }
  return (
    <>
      <StateBanner tone="error">
        {fill(copies.refused, { host: HOSTS[host].name })} · {time}
      </StateBanner>
      <pre className="m-0 max-h-60 overflow-auto rounded-lg bg-kumo-tint p-3 font-mono text-[13px] leading-5 wrap-anywhere whitespace-pre-wrap">
        {state.output}
      </pre>
    </>
  );
}

/** A copy whose key is made. */
function Copy({ capabilities, strings, project: { org, address }, copy }: Props & { readonly copy: ProjectCopy }) {
  const { url } = usePage();
  const push = useAction(capabilities, "/{org}/actions/copy/now", { org });
  const remove = useAction(capabilities, "/{org}/actions/copy/remove", { org });
  const [asks, setAsks] = useState(false);
  const { copies } = strings;
  const { host, repository, page, state, hasPassed } = copy;
  const { name, Logo } = HOSTS[host];
  const body = { address, host, back: url };
  const copyNow = (
    <Button
      variant={hasPassed ? "secondary" : "primary"}
      loading={push.pending || state.kind === "waits"}
      onClick={() => void push.submit(body, STAYS)}
    >
      {copies.copyNow}
    </Button>
  );
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <Logo size={20} aria-hidden="true" className="flex-none" />
        <h3 className="m-0 min-w-0 flex-1 text-[14px] leading-5 font-medium">
          <span className="sr-only">{name} </span>
          <LinkButton variant="ghost" size="sm" href={page} external className="max-w-full">
            <span className="truncate">{repository}</span>
          </LinkButton>
        </h3>
        <Button
          variant="secondary-destructive"
          size="sm"
          aria-label={fill(copies.removeFrom, { host: name })}
          onClick={() => setAsks(true)}
        >
          {copies.remove}
        </Button>
      </div>
      <CopyLine capabilities={capabilities} strings={strings} copy={copy} />
      {!hasPassed && <Steps strings={strings} copy={copy} copyNow={copyNow} />}
      {hasPassed && state.kind === "failed" && <div>{copyNow}</div>}
      <AskDialog
        strings={strings}
        title={fill(copies.removeTitle, { host: name })}
        action={copies.remove}
        tone="destructive"
        pending={remove.pending}
        open={asks}
        onOpenChange={setAsks}
        onConfirm={() => void remove.submit(body, STAYS)}
      >
        {fill(copies.removeMeans, { host: name, repository })}
      </AskDialog>
    </div>
  );
}

/** The section Copies of the settings of a project. */
export function Copies({ copies, ...props }: Props & { readonly copies: readonly ProjectCopy[] }) {
  const hosts = ["github", "gitlab"] as const satisfies readonly CopyHost[];
  return (
    <Part title={props.strings.copies.title}>
      {copies.some(({ state }) => state.kind === "waits") && <ReloadPage every="building" only={["copies"]} />}
      <div className="flex flex-col gap-4 [&>*+*]:border-t [&>*+*]:border-kumo-line [&>*+*]:pt-4">
        {hosts.map((host) => {
          const copy = copies.find((one) => one.host === host);
          return copy == null ? (
            <NewCopy key={host} {...props} host={host} />
          ) : (
            <Copy key={host} {...props} copy={copy} />
          );
        })}
      </div>
    </Part>
  );
}

/** The line of the page of a project for each copy that is not up to date. For a person who can repair it, it is a link. */
export function FailedCopies({
  capabilities,
  strings,
  project: { org, address },
  hosts,
  canRepair,
}: Omit<Props, "capabilities"> & {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly hosts: readonly CopyHost[];
  readonly canRepair: boolean;
}) {
  return hosts.map((host) => {
    const text = fill(strings.copies.notUpToDate, { host: HOSTS[host].name });
    return (
      <StateBanner key={host} tone="alert">
        {canRepair ? (
          <PageLink capabilities={capabilities} to="/{org}/projects/{address}/settings" params={{ org, address }}>
            {text}
          </PageLink>
        ) : (
          text
        )}
      </StateBanner>
    );
  });
}
