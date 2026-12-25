// The top bar of the aula-cloud web app: at the left aula's mark (the list of the projects) and one
// link to the level above the page, at the right the avatar. On the page of a video of a draft it
// also has the state of the draft and the way to it. It draws only the data that it gets.
//
// The link has the type of the level and its name. Below 640 px the type is above the name, and
// the state and the button of an open draft have their own line. The avatar opens the profile menu:
// who is signed in, the Appearance (automatic, light or dark), the Code mode switch,
// for an admin the Show archived projects switch, About (about-dialog.tsx) and sign out.

import { DropdownMenu, LinkButton, Switch } from "@cloudflare/kumo";
import type { Capabilities } from "@beff/diy";
import { type MouseEvent, type ReactNode, useState, useSyncExternalStore } from "react";

import type { TopBarData, TopBarDraft, TopBarUp } from "./generated/contract.ts";
import type { AppearanceChoice } from "./appearance.ts";
import type { AppearanceCapability } from "./capabilities.ts";
import { AboutDialog } from "./about-dialog.tsx";
import { ArchivedBadge } from "./archived-badge.tsx";
import { DRAFT_STATE, DraftBadge } from "./draft-badge.tsx";
import { Icon } from "aula-ui/icon";

/** What the bar shows, and what it does on a link, a sign-out, a change of a switch or a copy. */
export interface TopBarProps {
  readonly data: TopBarData;
  /** Follows a link of the bar in the app (an Inertia visit). With no handler, a link loads the page. */
  readonly onNavigate?: ((href: string) => void) | null | undefined;
  readonly onSignOut?: (() => void) | null | undefined;
  readonly onCodeModeChange?: ((codeMode: boolean) => void) | null | undefined;
  readonly onShowArchivedChange?: ((showArchived: boolean) => void) | null | undefined;
  /** Puts the text of the About dialog on the clipboard. */
  readonly onCopy: (text: string) => Promise<void>;
  /** When true, the bar fills the window. The side padding is the margin of the player. */
  readonly full?: boolean | null | undefined;
  /** What the page adds before the avatar. */
  readonly children?: ReactNode | null | undefined;
}

const FOCUS =
  "[:where(&)_:focus-visible]:outline-2 [:where(&)_:focus-visible]:outline-solid [:where(&)_:focus-visible]:outline-offset-2 [:where(&)_:focus-visible]:outline-kumo-brand";

/** Follows a link in the app, unless a modifier key asks the browser for a new tab or window. */
function follow(event: MouseEvent, href: string, onNavigate: TopBarProps["onNavigate"]): void {
  if (onNavigate == null || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
    return;
  }
  event.preventDefault();
  onNavigate(href);
}

/** The link to the level above the page: "‹ Projects", or "‹ Project" and the name of the project. A
 * long name is cut. */
function Up({
  up,
  archived,
  onNavigate,
}: { readonly up: TopBarUp; readonly archived: boolean } & Pick<TopBarProps, "onNavigate">) {
  return (
    <a
      href={up.href}
      onClick={(event) => follow(event, up.href, onNavigate)}
      className="flex h-9 min-w-0 items-center gap-1.5 rounded-md pr-2.5 pl-1.5 text-kumo-default no-underline hover:bg-kumo-tint upto640:h-11"
    >
      <Icon name="caret-left" className="size-4 flex-none" />
      {up.project == null ? (
        <span className="font-semibold">Projects</span>
      ) : (
        <span className="flex min-w-0 items-center gap-x-1.5 upto640:flex-col upto640:items-start">
          <span className="flex-none text-kumo-subtle upto640:text-[12px] upto640:leading-4">
            {archived ? (
              <>
                <span className="upto640:hidden">Project</span>
                <span className="hidden upto640:inline">Archived project</span>
              </>
            ) : (
              "Project"
            )}
          </span>{" "}
          <span className="min-w-0 truncate font-semibold upto640:max-w-full upto640:leading-[18px]">{up.project}</span>
        </span>
      )}
    </a>
  );
}

/** What the bar of a video of an open draft has: its state, and the button that opens the draft. */
function OpenDraft({ draft, onNavigate }: { readonly draft: TopBarDraft } & Pick<TopBarProps, "onNavigate">) {
  return (
    <>
      <DraftBadge state={draft.state}>{DRAFT_STATE[draft.state].ofDraft}</DraftBadge>
      <LinkButton
        variant="primary"
        size="sm"
        className="h-8 px-3 text-[14px]"
        href={draft.href}
        onClick={(event) => follow(event, draft.href, onNavigate)}
      >
        Review and publish
      </LinkButton>
    </>
  );
}

const CHOICES: Readonly<Record<AppearanceChoice, string>> = { automatic: "Automatic", light: "Light", dark: "Dark" };

/** The choices of the mode of the app, in the profile menu. The menu stays open: the person sees the change. */
function AppearanceItems({ capabilities }: { readonly capabilities: Capabilities<AppearanceCapability> }) {
  const { subscribe, choice, choose } = capabilities.appearance;
  return (
    <DropdownMenu.Group>
      <DropdownMenu.Label>Appearance</DropdownMenu.Label>
      <DropdownMenu.RadioGroup value={useSyncExternalStore(subscribe, choice)} onValueChange={choose}>
        {Object.entries(CHOICES).map(([value, label]) => (
          <DropdownMenu.RadioItem key={value} value={value} closeOnClick={false}>
            {label}
            <DropdownMenu.RadioItemIndicator />
          </DropdownMenu.RadioItem>
        ))}
      </DropdownMenu.RadioGroup>
    </DropdownMenu.Group>
  );
}

/** A menu item that holds Kumo's Switch. The switch has no handler and no tab stop: a click on it goes up to the
 * item, and the item (click, Space or Enter) changes the mode once. On, the switch has aula's accent under its white
 * thumb, not Kumo's blue. */
function SwitchItem({
  label,
  on,
  onChange,
}: {
  readonly label: string;
  readonly on: boolean;
  readonly onChange: ((on: boolean) => void) | null | undefined;
}) {
  return (
    <DropdownMenu.Item
      aria-label={label}
      closeOnClick={false}
      className="justify-between gap-4"
      onClick={() => onChange?.(!on)}
    >
      {label}
      <Switch
        size="sm"
        checked={on}
        tabIndex={-1}
        aria-label={label}
        className="aria-checked:bg-accent-fill aria-checked:ring-accent-fill"
      />
    </DropdownMenu.Item>
  );
}

/** The avatar and its profile menu, or the link to sign in. */
function Profile({
  capabilities,
  data,
  onSignOut,
  onCodeModeChange,
  onShowArchivedChange,
  onAbout,
}: Pick<TopBarProps, "data" | "onSignOut" | "onCodeModeChange" | "onShowArchivedChange"> & {
  readonly capabilities: Capabilities<AppearanceCapability>;
  readonly onAbout: () => void;
}) {
  if (data.user == null) {
    return (
      <a
        className="inline-flex h-8 flex-none items-center rounded-md px-3 text-kumo-default no-underline hover:bg-kumo-tint"
        href={data.signIn}
      >
        Sign in
      </a>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenu.Trigger
        className="inline-flex size-7 flex-none cursor-pointer items-center justify-center rounded-full border-0 bg-accent-fill p-0 text-[12px] leading-none font-semibold text-white uppercase"
        aria-label={data.user}
      >
        {data.user.slice(0, 1)}
      </DropdownMenu.Trigger>
      {/* Portal, Positioner and Popup, not Content: the name of the menu goes on the popup. */}
      <DropdownMenu.Portal>
        <DropdownMenu.Positioner align="end" sideOffset={6}>
          <DropdownMenu.Popup aria-label="Profile" className="min-w-[220px] font-app">
            <DropdownMenu.Group>
              <DropdownMenu.Label className="wrap-anywhere text-kumo-strong">{data.user}</DropdownMenu.Label>
            </DropdownMenu.Group>
            <DropdownMenu.Separator />
            <AppearanceItems capabilities={capabilities} />
            <DropdownMenu.Separator />
            <SwitchItem label="Code mode" on={data.codeMode} onChange={onCodeModeChange} />
            {data.level === "admin" && (
              <SwitchItem label="Show archived projects" on={data.showArchived} onChange={onShowArchivedChange} />
            )}
            <DropdownMenu.Separator />
            <DropdownMenu.Item onClick={onAbout}>About</DropdownMenu.Item>
            <DropdownMenu.Item onClick={() => onSignOut?.()}>Sign out</DropdownMenu.Item>
          </DropdownMenu.Popup>
        </DropdownMenu.Positioner>
      </DropdownMenu.Portal>
    </DropdownMenu>
  );
}

export function TopBar({
  capabilities,
  data,
  onNavigate,
  onSignOut,
  onCodeModeChange,
  onShowArchivedChange,
  onCopy,
  full,
  children,
}: TopBarProps & { readonly capabilities: Capabilities<AppearanceCapability> }): ReactNode {
  const { up, draft, archived } = data;
  // Nobody publishes a draft of an archived project: the bar has only its state.
  const review = draft?.state === "open" && !archived;
  const [aboutOpen, setAboutOpen] = useState(false);
  // From 1100 px the player starts 12 px from the left, and the bar has the same space at the two sides.
  const [inner, mark] =
    full === true
      ? ["px-4 medium:px-aula-6 wide:px-aula-3", "-ml-1.5 wide:ml-0"]
      : ["mx-auto max-w-[1360px] px-10 upto640:px-4", "-ml-1.5"];
  return (
    <>
      <header
        className={`aula-top-bar w-full border-b border-kumo-line bg-kumo-base font-app text-[14px] leading-5 text-kumo-default ${FOCUS}`}
      >
        <div className={`flex h-12 w-full items-center gap-2 ${inner}`}>
          <a
            className={`${mark} inline-flex size-8 flex-none items-center justify-center rounded-md text-kumo-default hover:bg-kumo-tint`}
            href={data.home}
            aria-label="Home"
            onClick={(event) => follow(event, data.home, onNavigate)}
          >
            {/* The ink of the mark is below the centre of its box: move it up to the centre of the row. */}
            <Icon name="aula" className="size-5 -translate-y-0.5" />
          </a>
          <nav aria-label="Up" className="flex min-w-0 flex-1 items-center">
            {up != null && <Up up={up} archived={archived} onNavigate={onNavigate} />}
            {/* The page of the project has the mark beside its own name. A phone has it above the name of the project (`Up`). */}
            {archived && up?.project != null && (
              <span className="inline-flex upto640:hidden">
                <ArchivedBadge />
              </span>
            )}
          </nav>
          {draft != null && !review && (
            <a
              className="flex-none pr-2 text-kumo-link hover:underline"
              href={draft.href}
              onClick={(event) => follow(event, draft.href, onNavigate)}
            >
              {DRAFT_STATE[draft.state].ofDraft}
            </a>
          )}
          {review && (
            <div className="flex flex-none items-center gap-3 pr-1 upto640:hidden">
              <OpenDraft draft={draft} onNavigate={onNavigate} />
            </div>
          )}
          {children}
          <Profile
            capabilities={capabilities}
            data={data}
            onSignOut={onSignOut}
            onCodeModeChange={onCodeModeChange}
            onShowArchivedChange={onShowArchivedChange}
            onAbout={() => setAboutOpen(true)}
          />
        </div>
        {/* A phone has no space for the state and the button beside the name: they have their own line. */}
        {review && (
          <div className="hidden h-12 items-center justify-between gap-3 border-t border-kumo-hairline px-4 upto640:flex">
            <OpenDraft draft={draft} onNavigate={onNavigate} />
          </div>
        )}
      </header>
      <AboutDialog about={data.about} open={aboutOpen} onOpenChange={setAboutOpen} onCopy={onCopy} />
    </>
  );
}
