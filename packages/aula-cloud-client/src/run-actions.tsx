// The actions of a run that waits or runs: buttons on its page, and a menu in the queue.
import type { Capabilities } from "@beff/diy";
import { Button, DropdownMenu } from "@cloudflare/kumo";
import { ArrowLineUpIcon, type Icon, StopIcon } from "@phosphor-icons/react";
import { useAction } from "aula-inertia/react";
import { fill } from "aula-ui/ui-catalog";

import type { CloudInertiaCapability } from "./capabilities.ts";
import type { RunRow } from "./generated/contract.ts";
import { MoreMenu } from "./more-menu.tsx";
import type { CloudStrings } from "./ui-catalog/index.ts";

interface ActiveRun {
  readonly run: Pick<RunRow, "org" | "run" | "place">;
  readonly strings: CloudStrings;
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
  { strings, run: { org, run, place }, back }: ActiveRun,
): readonly Action[] {
  const move = useAction(capabilities, "/{org}/actions/run/move-to-top", { org });
  const stop = useAction(capabilities, "/{org}/actions/run/stop", { org });
  const body = { run, back };
  const top = {
    name: strings.runs.moveToTop,
    Icon: ArrowLineUpIcon,
    pending: move.pending,
    act: () => move.submit(body),
  };
  return [
    ...(place != null && place > 1 ? [top] : []),
    { name: strings.runs.stop, Icon: StopIcon, pending: stop.pending, act: () => stop.submit(body) },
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
    <MoreMenu label={fill(of.strings.runs.more, { run: of.run.run })}>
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
