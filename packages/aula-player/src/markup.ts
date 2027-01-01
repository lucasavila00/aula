// The page's markup (#1039): `main` with the player, the one
// island of the page that is not React (#1281). React renders the view of the URL and the side
// column beside it in `main` (src/pages/), and the settings menu in the player box, through a portal
// (src/pages/settings.tsx), from the tables of settings.ts. The dialogs (src/pages/dialogs.tsx) go into
// `.dialogs`: it is in the player box, so they show in full screen. The classes of the markup are Tailwind's, from the tokens of the one stylesheet
// (#2156).
//
// The player is the picture with the controls over it: the stage (with the loading indicator,
// which is empty when nothing loads, and the toast), the
// buttons in the middle (the large play button, which takes a click at any place of the picture; after the first play,
// the buttons of touch), the control bar (the seek bar with its ready parts, the part that is
// being made and the label of a place, then a row of buttons with the write button
// (only on aula-cloud), the autoplay switch (only with a next video), the captions button, the settings button, the aula
// link (aula's mark, #1532) and full screen), the player's own context menu (whose item opens
// the Info dialog, as the Info row of the settings menu does), and the box of the dialogs.

import { iconHtml } from "aula-ui/icon-html";
import { PAGE_PART, PLAYER_FOCUS } from "./focus.ts";
import { BUTTONS, CONTROLS, MAIN, PLAYER, STAGE, TRACK, TRACK_BAR } from "./layout.ts";
import type { FullVideo } from "./frame-host.ts";
import type { UiStrings } from "./ui-catalog/index.ts";

/** The homepage of aula, where the aula link of the bar goes in a full player: the one URL that the viewer UI has
 * (#1550). */
export const AULA_URL = "https://lucasavila00.github.io/aula/";
/** The classes of a button of the control bar over the picture. */
const CONTROL_BUTTON =
  "grid size-control flex-none cursor-pointer place-items-center rounded-m border-0 bg-transparent p-0 text-inherit hover:enabled:bg-menu-hover disabled:cursor-default disabled:opacity-40";
/** The classes of a button in the middle of the picture. The large play button takes the clicks of the full picture with
 * its `::after`, whose box is the one of `.center`: a `filter` or a `transform` on the button makes it small. */
const CENTER_BUTTON =
  "grid size-12 flex-none cursor-pointer place-items-center rounded-full border-0 bg-caption-bg p-0 text-inherit hover:enabled:bg-menu-hover disabled:cursor-default disabled:opacity-40";
/** The classes of the loading status line and of the toast: the pill with the ring before it. */
const BUSY =
  "m-0 flex items-center gap-aula-2 rounded-round bg-caption-bg px-aula-3 py-aula-2 text-center text-[0.9rem] text-fg pointer-events-none empty:hidden before:flex-none before:size-[0.9rem] before:rounded-full before:border-2 before:border-solid before:border-t-fg before:border-r-fg before:border-b-track before:border-l-track before:content-[''] before:animate-ring motion-reduce:before:animate-none data-[wait=failed]:before:hidden";
/** The classes of the loading indicator box of the stage and of the slides frame. */
const WAITS =
  "waits absolute left-1/2 top-1/2 z-2 flex w-max max-w-[92%] -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-aula-2 pointer-events-none";
/** Before the first play, the dark area behind the control bar is under the large play button, not over it: in a small
 * box (the card of a chat) the two are at the same place. A click there plays, as on each part of the picture. */
const START_SCRIM =
  "group-data-[center=start]/player:bg-[linear-gradient(transparent_calc(100%_-_6.5rem),var(--aula-scrim)_calc(100%_-_5rem))]";
const START_CONTROLS =
  "group-data-[center=start]/player:pointer-events-none group-data-[center=start]/player:bg-none group-data-[center=start]/player:*:pointer-events-auto";
/** Over the end screen (pages/end-screen.tsx), the bar is black: the background of the next video can be light. With nothing
 * after the video, the end has no such screen, and the bar and the buttons in the middle stay as before the end. */
const END_CONTROLS =
  "group-data-[playback=ended]/main:group-has-[.end-screen[data-shown]]/player:bg-[linear-gradient(transparent,var(--aula-bar)_var(--aula-space-6))]";
/** While a menu is open, the backdrop under the bar gets the clicks on the bar too. Only the settings button, which closes
 * its menu, gets its own. */
const MENU_CONTROLS =
  "group-data-[menu=open]/player:pointer-events-none! group-data-[menu=open]/player:*:pointer-events-none!";
/** The classes of the aula button: a narrow bar has no place for it. */
const AULA_BUTTON =
  "max-compact:group-data-[input=mouse]/player:hidden [@media(max-width:359px)]:peer-[:not([hidden])]/write:hidden [@media(max-width:359px)]:peer-[:not([hidden])]/autoplay:hidden max-compact:[.write:not([hidden])~.autoplay:not([hidden])~&]:hidden";

/** With the write button and the autoplay switch, a narrow bar has less space between its buttons, and the narrowest one has
 * no time. */
const FULL_ROW = "max-compact:has-[.write:not([hidden])~.autoplay:not([hidden])]:gap-0";
const FULL_ROW_TIME =
  "max-compact:[&:has(~.write:not([hidden])~.autoplay:not([hidden]))]:ml-0 [@media(max-width:359px)]:[&:has(~.write:not([hidden])~.autoplay:not([hidden]))]:invisible [@media(max-width:359px)]:[&:has(~.write:not([hidden])~.autoplay:not([hidden]))]:w-0";

/** The aula button of the bar: it opens the full video of a small player, else the homepage of aula. */
function aulaButton(controls: UiStrings["controls"], fullVideo: FullVideo | null | undefined): string {
  const name = fullVideo == null ? controls.aulaLink : controls.fullVideo;
  const mark = iconHtml("aula", "aula-mark size-6 fill-current");
  if (typeof fullVideo === "function")
    return `<button class="aula-link ${CONTROL_BUTTON} ${AULA_BUTTON}" aria-label="${name}" title="${name}">${mark}</button>`;
  return `<a class="aula-link grid size-control flex-none place-items-center rounded-m text-inherit hover:bg-menu-hover ${AULA_BUTTON}" href="${fullVideo ?? AULA_URL}" target="_blank" rel="noopener noreferrer" aria-label="${name}" title="${name}">${mark}</a>`;
}

/** The markup of the player, with the strings of its project (#1459), and the page of its full video when it is small. */
export function markup(strings: UiStrings, fullVideo?: FullVideo | null | undefined): string {
  const controls = strings.controls;
  return `
    <main data-working="true" data-playback="idle" class="${MAIN}">
      <div class="player ${PLAYER} ${PLAYER_FOCUS}" data-controls="shown" data-input="mouse" data-menu="closed">
        <div class="stage ${STAGE}">
          <p class="hint absolute inset-0 m-0 grid place-items-center text-fg-2">${controls.hint}</p>
          <p class="caption-text absolute m-0 size-px overflow-hidden whitespace-nowrap [clip-path:inset(50%)]" aria-live="polite"></p>
          <div class="${WAITS}">
            <p class="busy ${BUSY}" role="status" aria-live="polite"></p>
            <p class="toast ${BUSY}" role="alert"></p>
          </div>
        </div>
        <div class="center absolute inset-0 z-4 m-auto hidden size-fit items-center justify-center gap-aula-6 [transition:opacity_150ms] group-data-[center=start]/player:flex group-data-[center=start]/player:size-full ${START_SCRIM} group-data-[center=start]/player:animate-late group-data-[center=controls]/player:group-data-[input=touch]/player:flex group-data-[loading]/player:invisible group-data-[controls=hidden]/player:pointer-events-none group-data-[controls=hidden]/player:opacity-0 group-data-[playback=ended]/main:group-has-[.end-screen[data-shown]]/player:hidden! motion-reduce:[transition:none]">
          <button class="back10 ${CENTER_BUTTON} group-data-[center=start]/player:hidden" aria-label="${controls.back10}" disabled>
            ${iconHtml("back10", "size-7 fill-current")}
          </button>
          <button class="center-play ${CENTER_BUTTON} size-16 medium:group-data-[center=start]/player:size-20 group-data-[center=start]/player:bg-accent-fill group-data-[center=start]/player:hover:enabled:bg-[color-mix(in_srgb,var(--aula-accent-fill),black_15%)] group-data-[center=start]/player:after:absolute group-data-[center=start]/player:after:inset-0 group-data-[center=start]/player:after:content-['']" aria-label="${controls.play}" disabled>
            ${iconHtml("play", "icon-play size-9 fill-current medium:group-data-[center=start]/player:size-12 group-data-[playback=playing]/main:hidden group-data-[playback=starting]/main:hidden group-data-[playback=ended]/main:hidden")}
            ${iconHtml("pause", "icon-pause hidden size-9 fill-current group-data-[playback=playing]/main:block group-data-[playback=starting]/main:block")}
            ${iconHtml("watch-again", "icon-watch-again hidden size-9 fill-current group-data-[playback=ended]/main:block")}
          </button>
          <button class="forward10 ${CENTER_BUTTON} group-data-[center=start]/player:hidden" aria-label="${controls.forward10}" disabled>
            ${iconHtml("forward10", "size-7 fill-current")}
          </button>
        </div>
        <div class="menu-backdrop invisible absolute inset-0 z-6 group-data-[menu=open]/player:visible"></div>
        <div class="controls ${CONTROLS} ${START_CONTROLS} ${END_CONTROLS} ${MENU_CONTROLS}">
          <span class="track ${TRACK}">
            <input class="seek m-0 h-full w-full cursor-pointer touch-none appearance-none bg-transparent accent-fg [&::-webkit-slider-thumb]:h-(--aula-seek-head) [&::-webkit-slider-thumb]:w-(--aula-seek-head) [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:bg-transparent [&::-moz-range-thumb]:h-(--aula-seek-head) [&::-moz-range-thumb]:w-(--aula-seek-head) [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-transparent [&::-moz-range-track]:bg-transparent" type="range" aria-label="${controls.seek}" min="0" max="0" step="any" value="0" disabled />
            <span class="bar ${TRACK_BAR}" aria-hidden="true"><span class="ready absolute inset-0"></span><span class="making absolute inset-0 bg-[repeating-linear-gradient(-45deg,var(--aula-ready)_0_4px,transparent_4px_8px)] bg-[length:11.32px_100%] animate-making motion-reduce:animate-none [&:not([data-span])]:invisible [&:not([data-span])]:animate-none"></span><span class="played absolute inset-0 origin-left bg-fg [transform:scaleX(0)] will-change-transform"></span><span class="ticks absolute inset-0"></span></span>
            <span class="head pointer-events-none absolute left-0 top-1/2 mt-[calc(var(--aula-seek-head)/-2)] size-(--aula-seek-head) rounded-full bg-fg [contain:strict] will-change-transform" aria-hidden="true"></span>
            <span class="tip pointer-events-none absolute bottom-[calc(100%_+_var(--aula-space-1))] z-5 -translate-x-1/2 whitespace-nowrap rounded-(--aula-radius-s) bg-menu px-aula-2 py-0.5 text-[12px] text-fg" aria-hidden="true" hidden></span>
          </span>
          <div class="buttons ${BUTTONS} ${FULL_ROW}">
            <button class="play ${CONTROL_BUTTON} group-data-[input=touch]/player:hidden group-data-[playback=ended]/main:group-has-[.end-screen[data-shown]]/player:grid!" aria-label="${controls.play}" disabled>
              ${iconHtml("play", "icon-play size-6 fill-current group-data-[playback=playing]/main:hidden group-data-[playback=starting]/main:hidden group-data-[playback=ended]/main:hidden")}
              ${iconHtml("pause", "icon-pause hidden size-6 fill-current group-data-[playback=playing]/main:block group-data-[playback=starting]/main:block")}
              ${iconHtml("watch-again", "icon-watch-again hidden size-6 fill-current group-data-[playback=ended]/main:block")}
            </button>
            <button class="mute ${CONTROL_BUTTON} group/mute max-medium:hidden" aria-label="${controls.mute}" aria-pressed="false">
              ${iconHtml("speaker", "size-6 fill-current group-aria-pressed/mute:hidden")}
              ${iconHtml("speaker-slash", "hidden size-6 fill-current group-aria-pressed/mute:block")}
            </button>
            <input class="volume m-0 w-[72px] cursor-pointer accent-fg max-medium:hidden" type="range" aria-label="${controls.volume}" min="0" max="1" step="0.05" value="1" />
            <span class="time mr-auto ml-aula-3 flex-none text-[13px] text-fg-2 tabular-nums ${FULL_ROW_TIME}">0:00 / 0:00</span>
            <button class="write peer/write ${CONTROL_BUTTON}" hidden>
              ${iconHtml("comment", "size-6 fill-current")}
            </button>
            <button class="autoplay peer/autoplay group/autoplay ${CONTROL_BUTTON}" role="switch" aria-checked="true" aria-label="${controls.autoplay}" data-on="${controls.autoplayOn}" data-off="${controls.autoplayOff}" hidden>
              <span class="relative block h-3.5 w-[34px] rounded-round bg-track">
                <span class="absolute top-1/2 left-0 grid size-5 -translate-y-1/2 place-items-center rounded-full bg-fg-2 text-stage [transition:translate_150ms] group-aria-checked/autoplay:translate-x-3.5 group-aria-checked/autoplay:bg-fg motion-reduce:[transition:none]">
                  ${iconHtml("play-fill", "hidden size-3 fill-current group-aria-checked/autoplay:block")}
                  ${iconHtml("pause-fill", "size-3 fill-current group-aria-checked/autoplay:hidden")}
                </span>
              </span>
            </button>
            <button class="captions relative ${CONTROL_BUTTON} aria-pressed:after:absolute aria-pressed:after:right-aula-3 aria-pressed:after:bottom-aula-1 aria-pressed:after:left-aula-3 aria-pressed:after:h-0.5 aria-pressed:after:rounded-round aria-pressed:after:bg-focus aria-pressed:after:content-['']" aria-label="${controls.captions}" aria-pressed="true">
              ${iconHtml("captions", "size-6 fill-current")}
            </button>
            <button class="settings-button ${CONTROL_BUTTON} group-data-[menu=open]/player:pointer-events-auto" aria-label="${controls.settings}" aria-haspopup="menu" aria-expanded="false" aria-controls="settings-menu">
              ${iconHtml("gear", "size-6 fill-current")}
            </button>
            ${aulaButton(controls, fullVideo)}
            <button class="fullscreen ${CONTROL_BUTTON}" aria-label="${controls.fullscreen}">
              ${iconHtml("fullscreen", "size-6 fill-current")}
            </button>
          </div>
        </div>
        <div class="context-menu absolute left-[clamp(var(--aula-space-2),var(--aula-context-x,0px),100%_-_168px)] top-[clamp(var(--aula-space-2),var(--aula-context-y,0px),100%_-_60px)] z-10 w-40 rounded-lg bg-menu py-aula-2 text-[14px] text-fg" role="menu" aria-label="${controls.player}" hidden>
          <button class="block min-h-control w-full cursor-pointer border-0 bg-transparent px-aula-4 text-left text-inherit hover:bg-menu-hover focus-visible:-outline-offset-2 focus-visible:bg-menu-hover" type="button" role="menuitem" aria-haspopup="dialog">${controls.info}</button>
        </div>
        <div class="dialogs absolute z-20 ${PAGE_PART}"></div>
      </div>
    </main>
`;
}
