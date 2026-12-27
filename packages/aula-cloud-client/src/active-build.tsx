// The actions of a build that waits or runs: buttons on its page, and a menu in the queue. An MP4 file has the same menu.
import type { Capabilities } from "@beff/diy";
import { Button, DropdownMenu } from "@cloudflare/kumo";
import { ArrowClockwiseIcon, ArrowLineUpIcon, type Icon, StopIcon } from "@phosphor-icons/react";
import { useAction } from "aula-inertia/react";

import type { CloudInertiaCapability } from "./capabilities.ts";
import type { BuildRow } from "./generated/contract.ts";
import { MoreMenu } from "./more-menu.tsx";

interface ActiveBuild {
  readonly build: Pick<BuildRow, "space" | "address" | "commit" | "n" | "place">;
  /** A build of an archived project does not restart. */
  readonly archived: boolean;
  /** The page after an action. */
  readonly back: string;
  /** The page after Restart. Null: the page of the new build. */
  readonly afterRestart?: string | null | undefined;
}

/** What a person can do with work that waits or runs. */
interface Action {
  readonly name: string;
  readonly Icon: Icon;
  readonly pending: boolean;
  readonly run: () => Promise<void>;
}

export const moveToTop = (pending: boolean, run: () => Promise<void>): Action => ({
  name: "Move to top",
  Icon: ArrowLineUpIcon,
  pending,
  run,
});
export const stopWork = (pending: boolean, run: () => Promise<void>): Action => ({
  name: "Stop",
  Icon: StopIcon,
  pending,
  run,
});

/** What a person can do with the build. The first one of the queue is at the top already. */
function useBuildActions(
  capabilities: Capabilities<CloudInertiaCapability>,
  { build: { space, address, commit, n, place }, archived, back, afterRestart }: ActiveBuild,
): readonly Action[] {
  const move = useAction(capabilities, "/{space}/actions/build/move-to-top", { space });
  const restart = useAction(capabilities, "/{space}/actions/build/restart", { space });
  const stop = useAction(capabilities, "/{space}/actions/build/stop", { space });
  return [
    ...(place != null && place > 1 ? [moveToTop(move.pending, () => move.submit({ address, commit, n, back }))] : []),
    ...(archived
      ? []
      : [
          {
            name: "Restart",
            Icon: ArrowClockwiseIcon,
            pending: restart.pending,
            run: () => restart.submit({ address, commit, n, back: afterRestart }),
          },
        ]),
    stopWork(stop.pending, () => stop.submit({ address, commit, n, back })),
  ];
}

/** The buttons on the page of the build. */
export function BuildButtons({
  capabilities,
  ...build
}: ActiveBuild & { readonly capabilities: Capabilities<CloudInertiaCapability> }) {
  const actions = useBuildActions(capabilities, build);
  return actions.map(({ name, Icon, pending, run }) => (
    <Button
      key={name}
      variant="secondary"
      size="sm"
      icon={<Icon size={14} aria-hidden="true" />}
      loading={pending}
      disabled={actions.some((action) => action.pending)}
      onClick={() => void run()}
    >
      {name}
    </Button>
  ));
}

/** The menu of the build in the queue. `name` is what the build is called there. */
export function BuildMenu({
  capabilities,
  name,
  ...build
}: ActiveBuild & { readonly capabilities: Capabilities<CloudInertiaCapability>; readonly name: string }) {
  return <ActionsMenu name={name} actions={useBuildActions(capabilities, build)} />;
}

/** The menu of work that waits or runs. */
export function ActionsMenu({ name, actions }: { readonly name: string; readonly actions: readonly Action[] }) {
  return (
    <MoreMenu name={name}>
      {actions.map(({ name: action, Icon, pending, run }) => (
        <DropdownMenu.Item
          key={action}
          icon={<Icon size={16} aria-hidden="true" />}
          disabled={pending}
          onClick={() => void run()}
        >
          {action}
        </DropdownMenu.Item>
      ))}
    </MoreMenu>
  );
}
