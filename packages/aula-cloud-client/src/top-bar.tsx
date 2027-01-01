// The top bar of the aula-cloud web app, one line on each page. At the left it has aula's mark, which opens `/`,
// and the way up; at the right, the avatar. It draws only the data that it gets.
//
// The way up of a page directly below a project is one link: the type of the level above and its name. A page with a level
// between it and the project (a draft, a version, a tab of the project) has the project and that level. The page of a video
// also has the next video of its playlist, and for a draft its state and the way to publish it.
//
// When the line is short of space, the project goes away first, then the text of the state (its dot stays), and then the
// name of the nearest level is cut. On a phone, the name of a draft is not in the bar but in the line below it
// (`DraftLine` of pages.tsx), where it has space. The buttons always stay. The avatar opens the profile menu: who is signed in, the Settings
// of the person (person-settings.tsx), the Install Admin Panel for the install admins, About (about-dialog.tsx) and sign out.

import { levelName } from "./page-texts.ts";
import { Button, DropdownMenu, LinkButton } from "@cloudflare/kumo";
import type { Capabilities } from "@beff/diy";
import { CaretLeftIcon, CaretRightIcon } from "@phosphor-icons/react";
import { type ReactNode, useState } from "react";

import type { TopBarData, TopBarDraft, TopBarLevel, TopBarUp } from "./generated/contract.ts";
import type { ListedVideo } from "aula-contract";
import type { CloudInertiaCapability } from "./capabilities.ts";
import { AboutDialog } from "./about-dialog.tsx";
import { ArchivedBadge } from "./archived-badge.tsx";
import { DraftBadge } from "./draft-badge.tsx";
import { Face } from "./face.tsx";
import { PageButton } from "./page-button.tsx";
import { Icon } from "aula-ui/icon";
import { InertiaLink } from "aula-inertia/react";
import { fill } from "aula-ui/ui-catalog";
import { cloudStrings, type CloudStrings } from "./ui-catalog/index.ts";

/** What the bar shows, and what it does on a sign-out or a copy. */
export interface TopBarProps {
  readonly data: TopBarData;
  readonly onSignOut?: (() => void) | null | undefined;
  /** Puts the text of the About dialog on the clipboard. */
  readonly onCopy: (text: string) => Promise<void>;
  /** When true, the bar fills the window. The side padding is the margin of the player. */
  readonly full?: boolean | null | undefined;
  /** The video after the one of the page, in its playlist. */
  readonly next?: Pick<ListedVideo, "title" | "link"> | null | undefined;
  /** What the page adds before the avatar. */
  readonly children?: ReactNode | null | undefined;
}

/** The focus ring of every control of a page: 2 px, 2 px out, in the brand colour. */
export const FOCUS =
  "[:where(&)_:focus-visible]:outline-2 [:where(&)_:focus-visible]:outline-solid [:where(&)_:focus-visible]:outline-offset-2 [:where(&)_:focus-visible]:outline-kumo-brand";

/** The link to the level above the page: "‹ Projects", or "‹ Project" and the name of the project. A long name is cut. */
function Up({
  capabilities,
  strings,
  up,
  archived,
}: {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly up: TopBarUp;
  readonly archived: boolean;
}) {
  return (
    <InertiaLink
      capabilities={capabilities}
      href={up.href}
      className="flex h-9 min-w-0 items-center gap-1.5 rounded-md pr-2.5 pl-1.5 text-kumo-default no-underline hover:bg-kumo-tint upto640:h-11"
    >
      <CaretLeftIcon aria-hidden="true" className="size-4 flex-none" />
      {up.project == null ? (
        <span className="font-semibold">{strings.bar.projects}</span>
      ) : (
        <span className="flex min-w-0 items-center gap-x-1.5 upto640:flex-col upto640:items-start">
          <span className="flex-none text-kumo-subtle upto640:text-[12px] upto640:leading-4">
            {archived ? (
              <>
                <span className="upto640:hidden">{strings.bar.project}</span>
                <span className="hidden upto640:inline">{strings.bar.archivedProject}</span>
              </>
            ) : (
              strings.bar.project
            )}
          </span>{" "}
          <span title={up.project} className="min-w-0 truncate font-semibold upto640:max-w-full upto640:leading-[18px]">
            {up.project}
          </span>
        </span>
      )}
    </InertiaLink>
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
  strings,
  up,
  draft,
  archived,
  level,
}: Pick<TopBarData, "draft" | "archived"> & {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly up: TopBarUp;
  readonly level: TopBarLevel;
}) {
  // The state of a draft needs space: the project goes away before it.
  const title = levelName(strings, level);
  const wide = draft == null ? "hidden md:block" : "hidden lg:block";
  return (
    <>
      <InertiaLink
        capabilities={capabilities}
        href={level.href}
        aria-label={fill(strings.bar.upTo, { title })}
        className="flex h-9 w-7 flex-none items-center justify-center rounded-md text-kumo-default hover:bg-kumo-tint focus-visible:-outline-offset-2"
      >
        <CaretLeftIcon aria-hidden="true" className="size-4" />
      </InertiaLink>
      <InertiaLink
        capabilities={capabilities}
        href={up.href}
        {...(up.project != null && { title: up.project })}
        className={`${wide} shrink-[2] ${LEVEL}`}
      >
        <span className="sr-only">{strings.bar.project} </span>
        {up.project}
      </InertiaLink>
      {/* The mark of the project stays when its name has no space. */}
      {archived && (
        <span className="mx-1 inline-flex flex-none">
          <ArchivedBadge strings={strings} />
        </span>
      )}
      <span aria-hidden className={`${wide} flex-none text-kumo-subtle`}>
        /
      </span>
      <InertiaLink
        capabilities={capabilities}
        href={level.href}
        title={title}
        className={`${LEVEL} font-semibold ${draft == null ? "" : "upto640:hidden"}`}
      >
        {title}
      </InertiaLink>
    </>
  );
}

/** The name of a draft in the line below the bar, on a phone: there, the bar has no space for it (`LevelUp`). A long name
 * takes more lines. */
export function DraftName({
  capabilities,
  strings,
  level,
}: {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly level: TopBarLevel;
}) {
  return (
    <InertiaLink
      capabilities={capabilities}
      href={level.href}
      className="hidden min-w-0 rounded-md font-semibold wrap-anywhere text-kumo-default no-underline upto640:block"
    >
      {levelName(strings, level)}
    </InertiaLink>
  );
}

/** What the bar has for a draft: its state, which is only a dot when the line is short, and for an open draft the button to
 * its page, where a person publishes it. */
function Draft({
  capabilities,
  strings,
  draft,
  publishes,
}: {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly draft: TopBarDraft;
  /** Whether the person can publish it. */
  readonly publishes: boolean;
}) {
  const text = strings.badges.ofDraft[draft.state];
  const state = (
    <span
      title={text}
      className="flex flex-none max-md:*:border-0 max-md:*:bg-transparent max-md:*:px-1 max-md:*:ring-0"
    >
      <DraftBadge strings={strings} state={draft.state}>
        <span className="max-md:sr-only">{text}</span>
      </DraftBadge>
    </span>
  );
  if (draft.state !== "open") return state;
  return (
    <div className="flex flex-none items-center gap-2">
      {state}
      <PageButton capabilities={capabilities} variant="primary" className={BAR_BUTTON} href={draft.href}>
        <span>
          {strings.bar.review}
          {publishes && <span className="upto640:sr-only">{strings.bar.andPublish}</span>}
        </span>
      </PageButton>
    </div>
  );
}

/** The avatar and its profile menu, or the link to sign in. */
function Profile({
  capabilities,
  strings,
  data,
  onSignOut,
  onAbout,
}: Pick<TopBarProps, "data" | "onSignOut"> & {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly onAbout: () => void;
}) {
  if (data.user == null) {
    return (
      <LinkButton variant="ghost" href={data.signIn}>
        {strings.bar.signIn}
      </LinkButton>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenu.Trigger
        render={
          <Button
            variant="ghost"
            shape="circle"
            size="sm"
            aria-label={data.user}
            icon={<Face email={data.user} agent={false} size={28} />}
          />
        }
      />
      {/* Portal, Positioner and Popup, not Content: the name of the menu goes on the popup. */}
      <DropdownMenu.Portal>
        <DropdownMenu.Positioner align="end" sideOffset={6}>
          <DropdownMenu.Popup aria-label={strings.profile.menu} className="min-w-[220px] font-app">
            <DropdownMenu.Group>
              <DropdownMenu.Label className="wrap-anywhere text-kumo-strong">{data.user}</DropdownMenu.Label>
            </DropdownMenu.Group>
            <DropdownMenu.Separator />
            <DropdownMenu.LinkItem render={<InertiaLink capabilities={capabilities} to="/-/settings" />}>
              {strings.profile.settings}
            </DropdownMenu.LinkItem>
            {data.installAdmin && (
              <DropdownMenu.LinkItem render={<InertiaLink capabilities={capabilities} to="/-/install-admin-panel" />}>
                {strings.profile.installAdminPanel}
              </DropdownMenu.LinkItem>
            )}
            <DropdownMenu.Item onClick={onAbout}>{strings.profile.about}</DropdownMenu.Item>
            <DropdownMenu.Item onClick={() => onSignOut?.()}>{strings.profile.signOut}</DropdownMenu.Item>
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
  onCopy,
  full,
  next,
  children,
}: TopBarProps & { readonly capabilities: Capabilities<CloudInertiaCapability> }): ReactNode {
  const { up, draft, archived } = data;
  const level = up?.level;
  const strings = cloudStrings(data.language);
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
          <PageButton
            capabilities={capabilities}
            variant="ghost"
            shape="square"
            className={mark}
            to="/"
            aria-label={strings.bar.home}
          >
            {/* The ink of the mark is below the centre of its box: move it up to the centre of the row. */}
            <Icon name="aula" className="size-5 -translate-y-0.5" />
          </PageButton>
          <nav aria-label={strings.bar.up} className="flex min-w-0 flex-1 items-center overflow-hidden">
            {up != null && level != null ? (
              <LevelUp
                capabilities={capabilities}
                strings={strings}
                up={up}
                draft={draft}
                archived={archived}
                level={level}
              />
            ) : (
              up != null && <Up capabilities={capabilities} strings={strings} up={up} archived={archived} />
            )}
            {/* The page of the project has the mark beside its own name. A phone has it above the name of the project (`Up`). */}
            {archived && level == null && up?.project != null && (
              <span className="inline-flex upto640:hidden">
                <ArchivedBadge strings={strings} />
              </span>
            )}
          </nav>
          {draft != null && (
            <Draft
              capabilities={capabilities}
              strings={strings}
              draft={draft}
              publishes={data.rights.includes("publishDraft")}
            />
          )}
          {next != null && (
            <PageButton
              capabilities={capabilities}
              variant="secondary"
              className={BAR_BUTTON}
              href={next.link}
              title={next.title}
              aria-label={fill(strings.bar.nextVideo, { title: next.title })}
            >
              <span className="upto640:sr-only">{strings.bar.next}</span>
              <CaretRightIcon aria-hidden="true" className="-mr-1 size-4 upto640:mr-0" />
            </PageButton>
          )}
          {children}
          <Profile
            capabilities={capabilities}
            strings={strings}
            data={data}
            onSignOut={onSignOut}
            onAbout={() => setAboutOpen(true)}
          />
        </div>
      </header>
      <AboutDialog strings={strings} about={data.about} open={aboutOpen} onOpenChange={setAboutOpen} onCopy={onCopy} />
    </>
  );
}
