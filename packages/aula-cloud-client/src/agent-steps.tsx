// The steps to connect an agent to the app, and then to ask it. The home page and the page of a
// project with no playlist show them, each with its own first prompt.
import type { Capabilities } from "@beff/diy";
import { ClipboardText, LayerDialog, LinkButton, Tabs, Text } from "@cloudflare/kumo";
import { ArrowSquareOutIcon } from "@phosphor-icons/react";
import { fill } from "aula-ui/ui-catalog";
import { type ReactNode, useState } from "react";

import type { ClipboardCapability } from "./capabilities.ts";
import { CopyText } from "./copy-text.tsx";
import type { AgentSetup } from "./generated/contract.ts";
import { Filled } from "./filled.tsx";
import { quoted } from "./prompts.ts";
import { CLAUDE } from "./ui-catalog/claude.ts";
import type { CloudStrings } from "./ui-catalog/index.ts";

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
  readonly strings: CloudStrings;
  /** The URL of the MCP server of the app. */
  readonly connector: string;
  /** The ways to connect an agent that the install shows, in this order. */
  readonly agentSetups: readonly AgentSetup[];
}

/** Each person adds the connector to their Claude. */
function ConnectClaude({ strings: { connect, authorize }, connector }: Pick<AgentProps, "strings" | "connector">) {
  return (
    <Step title={connect.connectClaude} text={connect.once}>
      <Client name={connect.web} text={connect.addConnector}>
        <ClipboardText className="contain-inline-size" text={connector} labels={{ copyAction: connect.copyAddress }} />
      </Client>
      <Client
        name={CLAUDE.code}
        text={
          // Allow is the button of the page of aula-cloud that Claude Code opens.
          <Filled
            text={connect.runCommand}
            parts={{
              command: <b>{CLAUDE.command}</b>,
              name: <b>{CLAUDE.connector}</b>,
              authenticate: <b>{CLAUDE.authenticate}</b>,
              allow: <b>{authorize.allow}</b>,
            }}
          />
        }
      >
        <ClipboardText
          className="contain-inline-size"
          text={`claude mcp add --transport http --scope user ${CLAUDE.connector} ${connector}`}
          labels={{ copyAction: connect.copyCommand }}
        />
      </Client>
    </Step>
  );
}

/** The owner of the team added the connector, with the name aula-cloud (docs/cloud/install.md). Claude has no link that
 * opens one connector. */
function ConnectClaudeTeam({ strings: { connect } }: Pick<AgentProps, "strings">) {
  return (
    <Step title={connect.connectClaude}>
      <LinkButton
        variant="secondary"
        className="self-start"
        href="https://claude.ai/customize/connectors/yours"
        external
        icon={<ArrowSquareOutIcon size={16} aria-hidden="true" />}
      >
        {connect.openConnectors}
      </LinkButton>
      <Text variant="secondary">
        <Filled
          text={connect.findConnector}
          parts={{ name: <b>{CLAUDE.connector}</b>, connect: <b>{connect.connectButton}</b> }}
        />
      </Text>
      <Text variant="secondary">{connect.teamAccount}</Text>
    </Step>
  );
}

/** The name of the tab and the step 1 of each way to connect. */
export const SETUPS: Readonly<
  Record<
    AgentSetup,
    { readonly name: string; readonly Connect: (props: Pick<AgentProps, "strings" | "connector">) => ReactNode }
  >
> = {
  claude: { name: CLAUDE.claude, Connect: ConnectClaude },
  claudeTeam: { name: CLAUDE.team, Connect: ConnectClaudeTeam },
};

/** Step 1 connects the agent, with a tab for each way to connect. Step 2, `ask`, is the first prompt. */
function AgentSteps({
  capabilities,
  strings,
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
          aria-label={strings.connect.ways}
          className="self-start"
          value={shown}
          onValueChange={(next) => setShown(agentSetups.find((setup) => setup === next))}
          tabs={agentSetups.map((setup) => ({ value: setup, label: SETUPS[setup].name }))}
        />
      )}
      <ol className="m-0 list-none p-0">
        <Connect strings={strings} connector={connector} />
        <Step title={ask.title} text={ask.text}>
          <CopyText capabilities={capabilities} strings={strings} text={ask.prompt} />
        </Step>
      </ol>
    </div>
  );
}

/** The steps of the home page. */
export function ConnectSteps({
  capabilities,
  strings,
  connector,
  agentSetups,
}: AgentProps & { readonly capabilities: Capabilities<ClipboardCapability> }) {
  return (
    <AgentSteps
      capabilities={capabilities}
      strings={strings}
      connector={connector}
      agentSetups={agentSetups}
      ask={{ title: strings.connect.ask, prompt: strings.connect.askPrompt }}
    />
  );
}

/** The steps of the home page in a dialog, when the page shows the projects. */
export function ConnectDialog({
  capabilities,
  strings,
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
        <LayerDialog.Title>{strings.connect.title}</LayerDialog.Title>
        <LayerDialog.Body>
          <ConnectSteps capabilities={capabilities} strings={strings} connector={connector} agentSetups={agentSetups} />
        </LayerDialog.Body>
      </LayerDialog.Content>
    </LayerDialog>
  );
}

/** The steps to the first video of the project `name`. */
export function FirstVideo({
  capabilities,
  strings,
  connector,
  agentSetups,
  name,
}: AgentProps & { readonly capabilities: Capabilities<ClipboardCapability>; readonly name: string }) {
  return (
    <AgentSteps
      capabilities={capabilities}
      strings={strings}
      connector={connector}
      agentSetups={agentSetups}
      ask={{
        title: strings.connect.askForVideo,
        text: strings.connect.changeSubject,
        prompt: fill(strings.connect.videoPrompt, { project: quoted(name) }),
      }}
    />
  );
}
