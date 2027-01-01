// The steps to connect an agent to the app, and then to ask it. The home page and the page of a
// project with no playlist show them, each with its own first prompt.
import type { Capabilities } from "@beff/diy";
import { ClipboardText, LayerDialog, LinkButton, Tabs, Text } from "@cloudflare/kumo";
import { ArrowSquareOutIcon } from "@phosphor-icons/react";
import { type ReactNode, useState } from "react";

import type { ClipboardCapability } from "./capabilities.ts";
import { CopyText } from "./copy-text.tsx";
import type { AgentSetup } from "./generated/contract.ts";
import { quoted } from "./prompts.ts";

/** The box of the steps to connect an agent. */
export const STEPS = "max-w-[720px] p-6 upto640:p-4";

function Step({
  title,
  text,
  children,
}: {
  readonly title: string;
  readonly text?: string | null | undefined;
  readonly children: ReactNode;
}) {
  return (
    <li className="flex flex-col gap-3 border-t border-kumo-interact py-6 first:border-t-0 first:pt-0 last:pb-0">
      <div className="flex flex-col gap-1">
        <Text variant="heading" as="h2">
          {title}
        </Text>
        {text != null && <Text variant="secondary">{text}</Text>}
      </div>
      {children}
    </li>
  );
}

/** One client in the step to connect: what to do, and the text to copy. */
function Client({
  name,
  text,
  children,
}: {
  readonly name: string;
  readonly text: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <Text variant="secondary">
        <b className="font-semibold text-kumo-default">{name}</b>
        <br />
        {text}
      </Text>
      {children}
    </div>
  );
}

interface AgentProps {
  /** The URL of the MCP server of the app. */
  readonly connector: string;
  /** The ways to connect an agent that the install shows, in this order. */
  readonly agentSetups: readonly AgentSetup[];
}

/** Each person adds the connector to their Claude. */
function ConnectClaude({ connector }: Pick<AgentProps, "connector">) {
  return (
    <Step title="1. Connect Claude" text="You do this one time for all projects.">
      <Client name="Claude on the web and on the desktop" text="Add a custom connector with this address.">
        <ClipboardText className="contain-inline-size" text={connector} labels={{ copyAction: "Copy the address" }} />
      </Client>
      <Client
        name="Claude Code"
        text={
          <>
            Run this command. Then type <b>/mcp</b>, select <b>aula-cloud</b>, <b>Authenticate</b>, and <b>Allow</b>.
          </>
        }
      >
        <ClipboardText
          className="contain-inline-size"
          text={`claude mcp add --transport http --scope user aula-cloud ${connector}`}
          labels={{ copyAction: "Copy the command" }}
        />
      </Client>
    </Step>
  );
}

/** The owner of the team added the connector, with the name aula-cloud (docs/cloud/install.md). Claude has no link that
 * opens one connector. */
function ConnectClaudeTeam() {
  return (
    <Step title="1. Connect Claude">
      <LinkButton
        variant="secondary"
        className="self-start"
        href="https://claude.ai/customize/connectors/yours"
        external
        icon={<ArrowSquareOutIcon size={16} aria-hidden="true" />}
      >
        Open your connectors
      </LinkButton>
      <Text variant="secondary">
        Find <b>aula-cloud</b> and press <b>Connect</b>. You do this one time.
      </Text>
      <Text variant="secondary">Sign in to Claude Code with your account of the team, not with an API key.</Text>
    </Step>
  );
}

/** The name of the tab and the step 1 of each way to connect. */
export const SETUPS: Readonly<
  Record<AgentSetup, { readonly name: string; readonly Connect: (props: Pick<AgentProps, "connector">) => ReactNode }>
> = {
  claude: { name: "Claude", Connect: ConnectClaude },
  claudeTeam: { name: "Claude Team", Connect: ConnectClaudeTeam },
};

/** Step 1 connects the agent, with a tab for each way to connect. Step 2, `ask`, is the first prompt. */
function AgentSteps({
  capabilities,
  connector,
  agentSetups,
  ask,
}: AgentProps & {
  readonly capabilities: Capabilities<ClipboardCapability>;
  readonly ask: { readonly title: string; readonly text?: string | null | undefined; readonly prompt: string };
}) {
  const [shown, setShown] = useState(agentSetups[0]);
  if (shown == null) return null;
  const { Connect } = SETUPS[shown];
  return (
    <div className="flex flex-col gap-6">
      {agentSetups.length > 1 && (
        <Tabs
          variant="segmented"
          aria-label="Your Claude"
          className="self-start"
          value={shown}
          onValueChange={(next) => setShown(agentSetups.find((setup) => setup === next))}
          tabs={agentSetups.map((setup) => ({ value: setup, label: SETUPS[setup].name }))}
        />
      )}
      <ol className="m-0 list-none p-0">
        <Connect connector={connector} />
        <Step title={`2. ${ask.title}`} text={ask.text}>
          <CopyText capabilities={capabilities} text={ask.prompt} label="Copy the prompt" />
        </Step>
      </ol>
    </div>
  );
}

/** The steps of the home page. */
export function ConnectSteps({
  capabilities,
  connector,
  agentSetups,
}: AgentProps & { readonly capabilities: Capabilities<ClipboardCapability> }) {
  return (
    <AgentSteps
      capabilities={capabilities}
      connector={connector}
      agentSetups={agentSetups}
      ask={{ title: "Ask your agent", prompt: "List my projects in aula-cloud." }}
    />
  );
}

/** The steps of the home page in a dialog, when the page shows the projects. */
export function ConnectDialog({
  capabilities,
  connector,
  agentSetups,
  open,
  onOpenChange,
}: AgentProps & {
  readonly capabilities: Capabilities<ClipboardCapability>;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  return (
    <LayerDialog open={open} onOpenChange={onOpenChange}>
      <LayerDialog.Content>
        <LayerDialog.Title>Connect your agent</LayerDialog.Title>
        <LayerDialog.Body>
          <ConnectSteps capabilities={capabilities} connector={connector} agentSetups={agentSetups} />
        </LayerDialog.Body>
      </LayerDialog.Content>
    </LayerDialog>
  );
}

/** The steps to the first video of the project `name`. */
export function FirstVideo({
  capabilities,
  connector,
  agentSetups,
  name,
}: AgentProps & { readonly capabilities: Capabilities<ClipboardCapability>; readonly name: string }) {
  return (
    <AgentSteps
      capabilities={capabilities}
      connector={connector}
      agentSetups={agentSetups}
      ask={{
        title: "Ask for a video",
        text: "Change the subject to yours. The new video goes to Drafts.",
        prompt: `Make a video about strong passwords in the project ${quoted(name)}.`,
      }}
    />
  );
}
