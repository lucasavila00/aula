// The steps to connect an agent to the app, and then to ask it. The home page and the page of a new
// project show them, each with its own first prompt.
import type { Capabilities } from "@beff/diy";
import { LayerDialog } from "@cloudflare/kumo";
import type { ReactNode } from "react";

import type { ClipboardCapability } from "./capabilities.ts";
import { CopyText } from "./copy-text.tsx";
import { quoted } from "./prompts.ts";
import { SURFACE } from "aula-ui/surface";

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
    <li className="flex flex-col gap-3 border-t border-kumo-interact p-6 first:border-t-0 upto640:p-4">
      <div className="flex flex-col gap-1">
        <h2 className="m-0 text-[17px] leading-6 font-semibold">{title}</h2>
        {text != null && <p className="m-0 text-kumo-subtle">{text}</p>}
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
      <p className="m-0 text-kumo-subtle">
        <b className="font-semibold text-kumo-default">{name}</b>
        <br />
        {text}
      </p>
      {children}
    </div>
  );
}

interface AgentProps {
  /** The URL of the MCP server of the app. */
  readonly connector: string;
}

/** Step 1 connects the agent. Step 2, `ask`, is the first prompt. */
function AgentSteps({
  capabilities,
  connector,
  ask,
}: AgentProps & {
  readonly capabilities: Capabilities<ClipboardCapability>;
  readonly ask: { readonly title: string; readonly text?: string | null | undefined; readonly prompt: string };
}) {
  return (
    <ol className={`m-0 max-w-[720px] list-none rounded-xl p-0 ${SURFACE}`}>
      <Step title="1. Connect your agent" text="You do this one time for all projects.">
        <Client name="Claude on the web and on the desktop" text="Add a custom connector with this address.">
          <CopyText capabilities={capabilities} text={connector} label="Copy the address" />
        </Client>
        <Client
          name="Claude Code"
          text={
            <>
              Run this command. Then type <b>/mcp</b>, select <b>aula-cloud</b>, <b>Authenticate</b>, and <b>Allow</b>.
            </>
          }
        >
          <CopyText
            capabilities={capabilities}
            text={`claude mcp add --transport http --scope user aula-cloud ${connector}`}
            label="Copy the command"
          />
        </Client>
      </Step>
      <Step title={`2. ${ask.title}`} text={ask.text}>
        <CopyText capabilities={capabilities} text={ask.prompt} label="Copy the prompt" />
      </Step>
    </ol>
  );
}

/** The steps of the home page. */
export function ConnectSteps({
  capabilities,
  connector,
}: AgentProps & { readonly capabilities: Capabilities<ClipboardCapability> }) {
  return (
    <AgentSteps
      capabilities={capabilities}
      connector={connector}
      ask={{ title: "Ask your agent", prompt: "List my projects in aula-cloud." }}
    />
  );
}

/** The steps of the home page in a dialog, when the page shows the projects. */
export function ConnectDialog({
  capabilities,
  connector,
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
          <ConnectSteps capabilities={capabilities} connector={connector} />
        </LayerDialog.Body>
      </LayerDialog.Content>
    </LayerDialog>
  );
}

/** The steps to the first video of the new project `name`. */
export function FirstVideo({
  capabilities,
  connector,
  name,
}: AgentProps & { readonly capabilities: Capabilities<ClipboardCapability>; readonly name: string }) {
  return (
    <AgentSteps
      capabilities={capabilities}
      connector={connector}
      ask={{
        title: "Ask for a video",
        text: "Change the subject to yours. The new video goes to Drafts.",
        prompt: `Make a video about strong passwords in the project ${quoted(name)}.`,
      }}
    />
  );
}
