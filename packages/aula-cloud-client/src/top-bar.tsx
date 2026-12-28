// The top bar of the aula-cloud web app, one line on each page. At the left it has aula's mark (the list of the projects)
// and the way up; at the right, the avatar. It draws only the data that it gets.
//
// The way up of a page directly below a project is one link: the type of the level above and its name. A page with a level
// between it and the project (a draft, a version, a tab of the project) has the project and that level. The page of a video
// also has the next video of its playlist, and for a draft its state and the way to publish it.
//
// When the line is short of space, the project goes away first, then the text of the state (its dot stays), and then the
// name of the nearest level is cut. On a phone, the name of a draft is not in the bar but in the line below it
// (`DraftLine` of pages.tsx), where it has space. The buttons always stay. The avatar opens the profile menu: who is signed in, the Appearance
// (automatic, light or dark), Code mode, for an admin Show archived projects, About
// (about-dialog.tsx) and sign out.

import { DropdownMenu, LinkButton } from "@cloudflare/kumo";
import type { Capabilities } from "@beff/diy";
import { CaretLeftIcon, CaretRightIcon } from "@phosphor-icons/react";
import { type ReactNode, useState, useSyncExternalStore } from "react";

import type { NextVideo, TopBarData, TopBarDraft, TopBarLevel, TopBarUp } from "./generated/contract.ts";
import type { AppearanceChoice } from "./appearance.ts";
import type { AppearanceCapability, CloudInertiaCapability } from "./capabilities.ts";
import { AboutDialog } from "./about-dialog.tsx";
import { ArchivedBadge } from "./archived-badge.tsx";
import { DRAFT_STATE, DraftBadge } from "./draft-badge.tsx";
import { follow } from "./links.ts";
import { Icon } from "aula-ui/icon";

/** What the bar shows, and what it does on a sign-out, a change of a choice or a copy. */
export interface TopBarProps {
  readonly data: TopBarData;
  readonly onSignOut?: (() => void) | null | undefined;
  readonly onCodeModeChange?: ((codeMode: boolean) => void) | null | undefined;
  readonly onShowArchivedChange?: ((showArchived: boolean) => void) | null | undefined;
  /** Puts the text of the About dialog on the clipboard. */
  readonly onCopy: (text: string) => Promise<void>;
  /** When true, the bar fills the window. The side padding is the margin of the player. */
  readonly full?: boolean | null | undefined;
  /** The video after the one of the page, in its playlist. */
  readonly next?: NextVideo | null | undefined;
  /** What the page adds before the avatar. */
  readonly children?: ReactNode | null | undefined;
}

/** The focus ring of every control of a page: 2 px, 2 px out, in the brand colour. */
export const FOCUS =
  "[:where(&)_:focus-visible]:outline-2 [:where(&)_:focus-visible]:outline-solid [:where(&)_:focus-visible]:outline-offset-2 [:where(&)_:focus-visible]:outline-kumo-brand";

/** The link to the level above the page: "‹ Your organizations", "‹ Projects", or "‹ Project" and the name of the
 * project. A long name is cut. */
function Up({
  capabilities,
  up,
  archived,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly up: TopBarUp;
  readonly archived: boolean;
}) {
  return (
    <a
      href={up.href}
      onClick={(event) => follow(capabilities, event, up.href)}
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

/** A button of the bar with a word: a phone needs the space for the way up. */
export const BAR_BUTTON = "upto640:px-2";

/** A link in the way up with two levels. A long name is cut. */
const LEVEL =
  "min-w-0 truncate rounded-md px-1.5 leading-9 text-kumo-default no-underline hover:bg-kumo-tint focus-visible:-outline-offset-2";

/** The way up with two levels: the arrow, which goes to the nearest level, then the project, and the nearest level. */
function LevelUp({
  capabilities,
  up,
  draft,
  archived,
  level: { title, href },
}: Pick<TopBarData, "draft" | "archived"> & {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly up: TopBarUp;
  readonly level: TopBarLevel;
}) {
  // The state of a draft needs space: the project goes away before it.
  const wide = draft == null ? "hidden md:block" : "hidden lg:block";
  return (
    <>
      <a
        href={href}
        aria-label={`Up to ${title}`}
        onClick={(event) => follow(capabilities, event, href)}
        className="flex h-9 w-7 flex-none items-center justify-center rounded-md text-kumo-default hover:bg-kumo-tint focus-visible:-outline-offset-2"
      >
        <CaretLeftIcon aria-hidden="true" className="size-4" />
      </a>
      <a
        href={up.href}
        onClick={(event) => follow(capabilities, event, up.href)}
        className={`${wide} shrink-[2] ${LEVEL}`}
      >
        <span className="sr-only">Project </span>
        {up.project}
      </a>
      {/* The mark of the project stays when its name has no space. */}
      {archived && (
        <span className="mx-1 inline-flex flex-none">
          <ArchivedBadge />
        </span>
      )}
      <span aria-hidden className={`${wide} flex-none text-kumo-subtle`}>
        /
      </span>
      <a
        href={href}
        onClick={(event) => follow(capabilities, event, href)}
        className={`${LEVEL} font-semibold ${draft == null ? "" : "upto640:hidden"}`}
      >
        {title}
      </a>
    </>
  );
}

/** The name of a draft in the line below the bar, on a phone: there, the bar has no space for it (`LevelUp`). A long name
 * takes more lines. */
export function DraftName({
  capabilities,
  level: { title, href },
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly level: TopBarLevel;
}) {
  return (
    <a
      href={href}
      onClick={(event) => follow(capabilities, event, href)}
      className="hidden min-w-0 rounded-md font-semibold wrap-anywhere text-kumo-default no-underline upto640:block"
    >
      {title}
    </a>
  );
}

/** What the bar has for a draft: its state, which is only a dot when the line is short, and for an open draft the button to
 * its page, where a person publishes it. Nobody publishes a draft of an archived project. */
function Draft({
  capabilities,
  draft,
  archived,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly draft: TopBarDraft;
  readonly archived: boolean;
}) {
  const text = DRAFT_STATE[draft.state].ofDraft;
  const state = (
    <span
      title={text}
      className="flex flex-none max-md:*:border-0 max-md:*:bg-transparent max-md:*:px-1 max-md:*:ring-0"
    >
      <DraftBadge state={draft.state}>
        <span className="max-md:sr-only">{text}</span>
      </DraftBadge>
    </span>
  );
  if (draft.state !== "open" || archived) return state;
  return (
    <div className="flex flex-none items-center gap-2">
      {state}
      <LinkButton
        variant="primary"
        className={BAR_BUTTON}
        href={draft.href}
        onClick={(event) => follow(capabilities, event, draft.href)}
      >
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
  onSignOut,
  onCodeModeChange,
  onShowArchivedChange,
  onCopy,
  full,
  next,
  children,
}: TopBarProps & { readonly capabilities: Capabilities<AppearanceCapability | CloudInertiaCapability> }): ReactNode {
  const { up, draft, archived } = data;
  const level = up?.level;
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
            onClick={(event) => follow(capabilities, event, data.home)}
          >
            {/* The ink of the mark is below the centre of its box: move it up to the centre of the row. */}
            <Icon name="aula" className="size-5 -translate-y-0.5" />
          </LinkButton>
          <nav aria-label="Up" className="flex min-w-0 flex-1 items-center overflow-hidden">
            {up != null && level != null ? (
              <LevelUp capabilities={capabilities} up={up} draft={draft} archived={archived} level={level} />
            ) : (
              up != null && <Up capabilities={capabilities} up={up} archived={archived} />
            )}
            {/* The page of the project has the mark beside its own name. A phone has it above the name of the project (`Up`). */}
            {archived && level == null && up?.project != null && (
              <span className="inline-flex upto640:hidden">
                <ArchivedBadge />
              </span>
            )}
          </nav>
          {draft != null && <Draft capabilities={capabilities} draft={draft} archived={archived} />}
          {next != null && (
            <LinkButton
              variant="secondary"
              className={BAR_BUTTON}
              href={next.link}
              title={next.title}
              aria-label={`Next: ${next.title}`}
              onClick={(event) => follow(capabilities, event, next.link)}
            >
              <span className="upto640:sr-only">Next</span>
              <CaretRightIcon aria-hidden="true" className="-mr-1 size-4 upto640:mr-0" />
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
