// The actions of a run that waits or runs: buttons on its page, and a menu in the queue.
import type { Capabilities } from "@beff/diy";
import { Button, DropdownMenu } from "@cloudflare/kumo";
import { ArrowLineUpIcon, type Icon, StopIcon } from "@phosphor-icons/react";
import { useAction } from "aula-inertia/react";

import type { CloudInertiaCapability } from "./capabilities.ts";
import type { RunRow } from "./generated/contract.ts";
import { MoreMenu } from "./more-menu.tsx";

interface ActiveRun {
  readonly run: Pick<RunRow, "org" | "run" | "place">;
  /** The page after an action. */
  readonly back: string;
}

interface Action {
  readonly name: string;
  readonly Icon: Icon;
  readonly pending: boolean;
  readonly act: () => Promise<void>;
}

/** What a person can do with the run now. The first one of the queue is at the top already. */
function useRunActions(
  capabilities: Capabilities<CloudInertiaCapability>,
  { run: { org, run, place }, back }: ActiveRun,
): readonly Action[] {
  const move = useAction(capabilities, "/{org}/actions/run/move-to-top", { org });
  const stop = useAction(capabilities, "/{org}/actions/run/stop", { org });
  const body = { run, back };
  const top = { name: "Move to top", Icon: ArrowLineUpIcon, pending: move.pending, act: () => move.submit(body) };
  return [
    ...(place != null && place > 1 ? [top] : []),
    { name: "Stop", Icon: StopIcon, pending: stop.pending, act: () => stop.submit(body) },
  ];
}

/** The buttons on the page of the run. */
export function RunButtons({
  capabilities,
  ...of
}: ActiveRun & { readonly capabilities: Capabilities<CloudInertiaCapability> }) {
  const actions = useRunActions(capabilities, of);
  return actions.map(({ name, Icon, pending, act }) => (
    <Button
      key={name}
      variant="secondary"
      size="sm"
      icon={<Icon size={14} aria-hidden="true" />}
      loading={pending}
      disabled={actions.some((action) => action.pending)}
      onClick={() => void act()}
    >
      {name}
    </Button>
  ));
}

/** The menu of the run in the queue. */
export function RunMenu({
  capabilities,
  ...of
}: ActiveRun & { readonly capabilities: Capabilities<CloudInertiaCapability> }) {
  const actions = useRunActions(capabilities, of);
  return (
    <MoreMenu label={`More about run ${String(of.run.run)}`}>
      {actions.map(({ name, Icon, pending, act }) => (
        <DropdownMenu.Item
          key={name}
          icon={<Icon size={16} aria-hidden="true" />}
          disabled={pending}
          onClick={() => void act()}
        >
          {name}
        </DropdownMenu.Item>
      ))}
    </MoreMenu>
  );
}
