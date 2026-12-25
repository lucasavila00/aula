// The top bar of the aula-cloud web app, one line on each page. At the left it has aula's mark (the list of the projects)
// and the way up; at the right, the avatar. It draws only the data that it gets.
//
// The way up of most pages is one link: the type of the level above and its name. The page of a video in a playlist has
// two levels, the project and the playlist, with the place of the video. It also has the next video, and the state of the
// draft with the way to it.
//
// When the line is short of space, the project goes away first, then the text of the state (its dot stays), and then the
// name of the playlist is cut. The buttons always stay. The avatar opens the profile menu: who is signed in, the Appearance
// (automatic, light or dark), the Code mode switch, for an admin the Show archived projects switch, About
// (about-dialog.tsx) and sign out.

import { DropdownMenu, LinkButton, Switch } from "@cloudflare/kumo";
import type { Capabilities } from "@beff/diy";
import { type MouseEvent, type ReactNode, useState, useSyncExternalStore } from "react";

import type { NextVideo, TopBarData, TopBarDraft, TopBarUp, VideoPlaylist } from "./generated/contract.ts";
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
  /** The playlist of the video of the page. */
  readonly playlist?: VideoPlaylist | null | undefined;
  /** The video after the one of the page. */
  readonly next?: NextVideo | null | undefined;
  /** What the page adds before the avatar. */
  readonly children?: ReactNode | null | undefined;
}

const FOCUS =
  "[:where(&)_:focus-visible]:outline-2 [:where(&)_:focus-visible]:outline-solid [:where(&)_:focus-visible]:outline-offset-2 [:where(&)_:focus-visible]:outline-kumo-brand";

/** The size of a button of the bar. */
const BUTTON = "h-8 flex-none px-3 text-[14px]";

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

/** A link in the way up of a video: `kind` is for a screen reader. A long name is cut. */
const LEVEL =
  "min-w-0 truncate rounded-md px-1.5 leading-9 text-kumo-default no-underline hover:bg-kumo-tint focus-visible:-outline-offset-2";

/** The way up of a video in a playlist: the arrow, which goes to the playlist, then the project, and the playlist with the
 * place of the video. A page for anyone has no project. */
function VideoUp({
  up,
  draft,
  archived,
  playlist: { title, href, position, count },
  onNavigate,
}: Pick<TopBarData, "up" | "draft" | "archived"> & { readonly playlist: VideoPlaylist } & Pick<
    TopBarProps,
    "onNavigate"
  >) {
  // The state of a draft needs space: the project goes away before it.
  const wide = draft == null ? "hidden md:block" : "hidden lg:block";
  return (
    <>
      <a
        href={href}
        aria-label={`Up to the playlist ${title}`}
        onClick={(event) => follow(event, href, onNavigate)}
        className="flex h-9 w-7 flex-none items-center justify-center rounded-md text-kumo-default hover:bg-kumo-tint focus-visible:-outline-offset-2"
      >
        <Icon name="caret-left" className="size-4" />
      </a>
      {up != null && (
        <a
          href={up.href}
          onClick={(event) => follow(event, up.href, onNavigate)}
          className={`${wide} shrink-[4] ${LEVEL}`}
        >
          <span className="sr-only">Project </span>
          {up.project}
        </a>
      )}
      {/* The mark of the project stays when its name has no space. */}
      {archived && (
        <span className="mx-1 inline-flex flex-none">
          <ArchivedBadge />
        </span>
      )}
      {up != null && (
        <span aria-hidden className={`${wide} flex-none text-kumo-subtle`}>
          /
        </span>
      )}
      <a href={href} onClick={(event) => follow(event, href, onNavigate)} className={`${LEVEL} font-semibold`}>
        <span className="sr-only">Playlist </span>
        {title}
      </a>
      {count > 1 && <span className="flex-none text-kumo-subtle">{`· ${String(position)} of ${String(count)}`}</span>}
    </>
  );
}

/** What the bar has for a draft: its state, which is only a dot when the line is short, and the way to its page. That of an
 * open draft is a button, but nobody publishes a draft of an archived project. */
function Draft({
  draft,
  archived,
  onNavigate,
}: { readonly draft: TopBarDraft; readonly archived: boolean } & Pick<TopBarProps, "onNavigate">) {
  const text = DRAFT_STATE[draft.state].ofDraft;
  const toDraft = {
    href: draft.href,
    onClick: (event: MouseEvent) => follow(event, draft.href, onNavigate),
  };
  const state = (
    <span title={text} className="flex max-md:*:border-0 max-md:*:bg-transparent max-md:*:px-1 max-md:*:ring-0">
      <DraftBadge state={draft.state}>
        <span className="max-md:sr-only">{text}</span>
      </DraftBadge>
    </span>
  );
  if (draft.state !== "open" || archived) {
    return (
      <a {...toDraft} className="flex h-9 flex-none items-center rounded-md px-1.5 hover:bg-kumo-tint">
        {state}
      </a>
    );
  }
  return (
    <div className="flex flex-none items-center gap-2">
      {state}
      <LinkButton {...toDraft} variant="primary" size="sm" className={BUTTON}>
        <span>
          Review<span className="upto640:sr-only"> and publish</span>
        </span>
      </LinkButton>
    </div>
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
  playlist,
  next,
  children,
}: TopBarProps & { readonly capabilities: Capabilities<AppearanceCapability> }): ReactNode {
  const { up, draft, archived } = data;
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
          <nav aria-label="Up" className="flex min-w-0 flex-1 items-center overflow-hidden">
            {playlist != null ? (
              <VideoUp up={up} draft={draft} archived={archived} playlist={playlist} onNavigate={onNavigate} />
            ) : (
              up != null && <Up up={up} archived={archived} onNavigate={onNavigate} />
            )}
            {/* The page of the project has the mark beside its own name. A phone has it above the name of the project (`Up`). */}
            {archived && playlist == null && up?.project != null && (
              <span className="inline-flex upto640:hidden">
                <ArchivedBadge />
              </span>
            )}
          </nav>
          {draft != null && <Draft draft={draft} archived={archived} onNavigate={onNavigate} />}
          {next != null && (
            <LinkButton
              variant="secondary"
              size="sm"
              className={BUTTON}
              href={next.link}
              title={next.title}
              aria-label={`Next: ${next.title}`}
              onClick={(event) => follow(event, next.link, onNavigate)}
            >
              Next
              <Icon name="caret-right" className="-mr-1 size-4" />
            </LinkButton>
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
      </header>
      <AboutDialog about={data.about} open={aboutOpen} onOpenChange={setAboutOpen} onCopy={onCopy} />
    </>
  );
}
