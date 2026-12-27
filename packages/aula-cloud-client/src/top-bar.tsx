// The top bar of the aula-cloud web app, one line on each page. At the left it has aula's mark (the list of the projects)
// and the way up; at the right, the avatar. It draws only the data that it gets.
//
// The way up of a page directly below a project is one link: the type of the level above and its name. A page with a level
// between it and the project (a draft, a tab of the project, a playlist) has the project and that level. The page of a video
// also has the place of the video in its playlist, the next video, and the state of the draft with the way to it.
//
// When the line is short of space, the project goes away first, then the text of the state (its dot stays), and then the
// name of the nearest level is cut. The buttons always stay. The avatar opens the profile menu: who is signed in, the Appearance
// (automatic, light or dark), Code mode, for an admin Show archived projects, About
// (about-dialog.tsx) and sign out.

import { DropdownMenu, LinkButton } from "@cloudflare/kumo";
import type { Capabilities } from "@beff/diy";
import { CaretLeftIcon, CaretRightIcon } from "@phosphor-icons/react";
import { type MouseEvent, type ReactNode, useState, useSyncExternalStore } from "react";

import type { NextVideo, TopBarData, TopBarDraft, TopBarLevel, TopBarUp, VideoPlaylist } from "./generated/contract.ts";
import type { AppearanceChoice } from "./appearance.ts";
import type { AppearanceCapability } from "./capabilities.ts";
import { AboutDialog } from "./about-dialog.tsx";
import { ArchivedBadge } from "./archived-badge.tsx";
import { DRAFT_STATE, DraftBadge } from "./draft-badge.tsx";
import { Icon } from "aula-ui/icon";

/** What the bar shows, and what it does on a link, a sign-out, a change of a choice or a copy. */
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

/** Follows a link in the app, unless a modifier key asks the browser for a new tab or window. */
function follow(event: MouseEvent, href: string, onNavigate: TopBarProps["onNavigate"]): void {
  if (onNavigate == null || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
    return;
  }
  event.preventDefault();
  onNavigate(href);
}

/** The link to the level above the page: "‹ Your organizations", "‹ Projects", or "‹ Project" and the name of the
 * project. A long name is cut. */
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
      <CaretLeftIcon aria-hidden="true" className="size-4 flex-none" />
      {up.project == null ? (
        <span className="font-semibold">{up.href === "/" ? "Your organizations" : "Projects"}</span>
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

/** A link in the way up with two levels. A long name is cut. */
const LEVEL =
  "min-w-0 truncate rounded-md px-1.5 leading-9 text-kumo-default no-underline hover:bg-kumo-tint focus-visible:-outline-offset-2";

/** The way up with two levels: the arrow, which goes to the nearest level, then the project, and the nearest level. A
 * playlist also has the place of the video. A page for anyone has no project. */
function LevelUp({
  up,
  draft,
  archived,
  level: { title, href },
  playlist,
  onNavigate,
}: Pick<TopBarData, "up" | "draft" | "archived"> & {
  readonly level: TopBarLevel;
} & Pick<TopBarProps, "playlist" | "onNavigate">) {
  // The state of a draft needs space: the project goes away before it.
  const wide = draft == null ? "hidden md:block" : "hidden lg:block";
  return (
    <>
      <a
        href={href}
        aria-label={`Up to ${playlist == null ? "" : "the playlist "}${title}`}
        onClick={(event) => follow(event, href, onNavigate)}
        className="flex h-9 w-7 flex-none items-center justify-center rounded-md text-kumo-default hover:bg-kumo-tint focus-visible:-outline-offset-2"
      >
        <CaretLeftIcon aria-hidden="true" className="size-4" />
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
        {playlist != null && <span className="sr-only">Playlist </span>}
        {title}
      </a>
      {playlist != null && playlist.count > 1 && (
        <span className="flex-none text-kumo-subtle">
          {`· ${String(playlist.position)} of ${String(playlist.count)}`}
        </span>
      )}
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
      <LinkButton {...toDraft} variant="primary">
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
      <LinkButton variant="ghost" href={data.signIn}>
        Sign in
      </LinkButton>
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
            {data.org != null && (
              <DropdownMenu.CheckboxItem
                checked={data.codeMode}
                closeOnClick={false}
                onCheckedChange={(on) => onCodeModeChange?.(on)}
              >
                Code mode
              </DropdownMenu.CheckboxItem>
            )}
            {data.level === "admin" && (
              <DropdownMenu.CheckboxItem
                checked={data.showArchived}
                closeOnClick={false}
                onCheckedChange={(on) => onShowArchivedChange?.(on)}
              >
                Show archived projects
              </DropdownMenu.CheckboxItem>
            )}
            {data.org != null && <DropdownMenu.Separator />}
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
  const level = playlist ?? up?.level;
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
          <LinkButton
            variant="ghost"
            shape="square"
            className={mark}
            href={data.home}
            aria-label="Home"
            onClick={(event) => follow(event, data.home, onNavigate)}
          >
            {/* The ink of the mark is below the centre of its box: move it up to the centre of the row. */}
            <Icon name="aula" className="size-5 -translate-y-0.5" />
          </LinkButton>
          <nav aria-label="Up" className="flex min-w-0 flex-1 items-center overflow-hidden">
            {level != null ? (
              <LevelUp
                up={up}
                draft={draft}
                archived={archived}
                level={level}
                playlist={playlist}
                onNavigate={onNavigate}
              />
            ) : (
              up != null && <Up up={up} archived={archived} onNavigate={onNavigate} />
            )}
            {/* The page of the project has the mark beside its own name. A phone has it above the name of the project (`Up`). */}
            {archived && level == null && up?.project != null && (
              <span className="inline-flex upto640:hidden">
                <ArchivedBadge />
              </span>
            )}
          </nav>
          {draft != null && <Draft draft={draft} archived={archived} onNavigate={onNavigate} />}
          {next != null && (
            <LinkButton
              variant="secondary"
              href={next.link}
              title={next.title}
              aria-label={`Next: ${next.title}`}
              onClick={(event) => follow(event, next.link, onNavigate)}
            >
              Next
              <CaretRightIcon aria-hidden="true" className="-mr-1 size-4" />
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
