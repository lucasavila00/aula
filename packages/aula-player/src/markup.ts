// The page's markup, the same in `aula web` and on a site (#1039): `main` with the player, the one
// island of the page that is not React (#1281). React renders the view of the URL and the side
// column beside it in `main` (src/pages/), and the settings menu, the dialog of the voices and
// the Info dialog in the player box, through a portal (src/pages/settings.tsx), from the tables
// of settings.ts. The classes of the markup are Tailwind's, from the tokens of the one stylesheet
// (#2156).
//
// The player is the banner of a picked voice that is not the voice that the video recommends
// (#1038), then the picture with the controls over it: the stage (with the loading indicator,
// which is empty when nothing loads, with the "Cancel" of the load of a voice, the "Use aula-voice"
// of a slow voice and the toast), the
// center buttons of touch, the control bar (the seek bar with its ready parts, the part that is
// being made and the label of a place, then a row of buttons with the settings button, the aula
// link (aula's mark, #1532) and full screen), the player's own context menu (whose item opens
// the Info dialog, as the Info row of the settings menu does), and the "Next" button at the end
// of a video.

import { inlineMark } from "aula-engine";
import MARK from "aula-engine/mark.svg?raw";
import { PLAYER_FOCUS } from "./focus.ts";
import type { UiStrings } from "./ui-catalog/index.ts";

/** The homepage of aula, where the aula link of the bar goes: the one URL that the viewer UI links
 * to (#1550). */
export const AULA_URL = "https://lucasavila00.github.io/aula/";
/** The classes of a button of the control bar over the picture. */
const CONTROL_BUTTON =
  "grid size-control flex-none cursor-pointer place-items-center rounded-m border-0 bg-transparent p-0 text-inherit hover:enabled:bg-menu-hover disabled:cursor-default disabled:opacity-40";
/** The classes of a button in the middle of the picture (touch). */
const CENTER_BUTTON =
  "grid size-12 flex-none cursor-pointer place-items-center rounded-full border-0 bg-caption-bg p-0 text-inherit hover:enabled:bg-menu-hover disabled:cursor-default disabled:opacity-40";
/** The classes of the "Cancel" and "Use aula-voice" buttons under the loading indicator. */
const WAIT_BUTTON =
  "wait-button cursor-pointer rounded-round border-0 bg-caption-bg px-aula-3 py-aula-1 text-[0.85rem] text-focus pointer-events-auto";
/** The classes of the loading status line and of the toast: the pill with the ring before it. */
const BUSY =
  "m-0 flex items-center gap-aula-2 rounded-round bg-caption-bg px-aula-3 py-aula-2 text-center text-[0.9rem] text-fg pointer-events-none empty:hidden before:flex-none before:size-[0.9rem] before:rounded-full before:border-2 before:border-solid before:border-t-fg before:border-r-fg before:border-b-track before:border-l-track before:content-[''] before:animate-ring motion-reduce:before:animate-none data-[wait=failed]:before:hidden";
/** The classes of the loading indicator box of the stage and of the slides frame. */
const WAITS =
  "waits absolute left-1/2 top-1/2 z-2 flex w-max max-w-[92%] -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-aula-2 pointer-events-none";
/** The classes of the `10` of the back and forward buttons. */
const ARROW_TEXT = "font-[sans-serif] text-[7px] font-semibold";

/** The markup of the player, with the strings of its repository (#1459). */
export function markup(strings: UiStrings): string {
  const controls = strings.controls;
  return `
    <main data-build="idle" data-playback="idle" class="group/main relative flex min-h-dvh flex-col [--aula-ratio:16/9] [--aula-column:min(100%_-_48px,(100dvh_-_var(--aula-space-4))*var(--aula-ratio))] medium:pt-aula-4 wide:grid wide:min-h-dvh wide:grid-cols-[minmax(0,1fr)_360px] wide:pt-0 wide:[--aula-control:40px] wide:[--aula-seek-row:16px] wide:[--aula-seek-head:12px] wide:[--aula-column:min(100%_-_24px,100dvh*var(--aula-ratio))] short:block short:pt-0 print:[&:not([data-view=video])]:block">
      <div class="player group/player relative z-5 grid grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] overflow-hidden rounded-lg bg-stage text-fg max-medium:rounded-none max-medium:portrait:sticky max-medium:portrait:top-0 medium:mx-auto medium:w-(--aula-column) wide:col-start-1 wide:row-start-1 wide:self-center short:m-0 short:h-dvh short:w-screen short:rounded-none [&:fullscreen]:m-0 [&:fullscreen]:h-screen [&:fullscreen]:w-screen [&:fullscreen]:rounded-none [&:fullscreen[data-controls=hidden]]:cursor-none ${PLAYER_FOCUS}" data-controls="shown" data-input="mouse">
        <div class="recommend col-start-1 row-start-1 flex flex-wrap items-center gap-aula-2 bg-bar px-aula-3 py-aula-2 text-[0.9rem]" role="status" hidden>
          <p class="recommend-text m-0 flex-1 max-medium:basis-full"></p>
          <button type="button" class="recommend-use cursor-pointer rounded-m border-0 bg-page-bg px-aula-3 py-aula-1 font-semibold text-page-fg hover:bg-accent-soft max-medium:min-h-control max-medium:flex-1"></button>
          <button type="button" class="recommend-keep cursor-pointer rounded-m border-0 bg-menu px-aula-3 py-aula-1 text-fg hover:bg-menu-hover max-medium:min-h-control max-medium:flex-1"></button>
        </div>
        <div class="stage relative col-start-1 row-start-2 aspect-(--aula-ratio) cursor-pointer short:aspect-auto [.player:fullscreen_&]:aspect-auto [.player:fullscreen[data-controls=hidden]_&]:cursor-none">
          <p class="hint absolute inset-0 m-0 grid place-items-center text-fg-2">${controls.hint}</p>
          <p class="caption-text absolute m-0 size-px overflow-hidden whitespace-nowrap [clip-path:inset(50%)]" aria-live="polite"></p>
          <div class="${WAITS}">
            <p class="busy ${BUSY}" role="status" aria-live="polite"></p>
            <button class="voice-cancel ${WAIT_BUTTON}" hidden>${controls.cancel}</button>
            <button type="button" class="voice-slow ${WAIT_BUTTON}" hidden></button>
            <p class="voice-toast ${BUSY}" role="alert"></p>
          </div>
        </div>
        <div class="center absolute left-1/2 top-1/2 z-4 hidden -translate-x-1/2 -translate-y-1/2 items-center gap-aula-6 [transition:opacity_150ms] group-data-[input=touch]/player:flex group-data-[loading]/player:invisible group-data-[controls=hidden]/player:pointer-events-none group-data-[controls=hidden]/player:opacity-0 motion-reduce:[transition:none]">
          <button class="back10 ${CENTER_BUTTON}" aria-label="${controls.back10}" disabled>
            <svg class="size-7 fill-current" viewBox="0 0 24 24"><path d="M12 5V2L7 6l5 4V7a6 6 0 1 1-6 6H4a8 8 0 1 0 8-8z" /><text class="${ARROW_TEXT}" x="12" y="16.5" text-anchor="middle">10</text></svg>
          </button>
          <button class="center-play ${CENTER_BUTTON} size-16" aria-label="${controls.play}" disabled>
            <svg class="icon-play size-9 fill-current" viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg>
            <svg class="icon-pause hidden size-9 fill-current group-data-[playback=playing]/main:block group-data-[playback=starting]/main:block" viewBox="0 0 24 24"><path d="M6 5h4v14H6zM14 5h4v14h-4z" /></svg>
          </button>
          <button class="forward10 ${CENTER_BUTTON}" aria-label="${controls.forward10}" disabled>
            <svg class="size-7 fill-current" viewBox="0 0 24 24"><path d="M12 5V2l5 4-5 4V7a6 6 0 1 0 6 6h2a8 8 0 1 1-8-8z" /><text class="${ARROW_TEXT}" x="12" y="16.5" text-anchor="middle">10</text></svg>
          </button>
        </div>
        <div class="controls absolute inset-x-0 bottom-0 z-6 col-start-1 row-start-2 flex flex-col bg-[linear-gradient(transparent,var(--aula-scrim)_var(--aula-space-6))] pt-aula-6 pr-[calc(var(--aula-space-3)_+_var(--aula-inset-right))] pb-aula-1 pl-[calc(var(--aula-space-3)_+_var(--aula-inset-left))] [transition:opacity_150ms] group-data-[controls=hidden]/player:pointer-events-none group-data-[controls=hidden]/player:opacity-0 max-medium:pb-0 short:pb-[calc(var(--aula-space-1)_+_var(--aula-inset-bottom))] [.player:fullscreen_&]:pb-[calc(var(--aula-space-1)_+_var(--aula-inset-bottom))] motion-reduce:[transition:none]">
          <span class="track relative flex h-(--aula-seek-row) items-center max-medium:order-1">
            <input class="seek m-0 h-full w-full cursor-pointer touch-none appearance-none bg-transparent accent-fg [&::-webkit-slider-thumb]:h-(--aula-seek-head) [&::-webkit-slider-thumb]:w-(--aula-seek-head) [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:bg-transparent [&::-moz-range-thumb]:h-(--aula-seek-head) [&::-moz-range-thumb]:w-(--aula-seek-head) [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-transparent [&::-moz-range-track]:bg-transparent" type="range" aria-label="${controls.seek}" min="0" max="0" step="any" value="0" disabled />
            <span class="bar pointer-events-none absolute inset-x-0 top-1/2 -mt-0.5 h-1 overflow-hidden rounded-round bg-track [contain:strict]" aria-hidden="true"><span class="ready absolute inset-0"></span><span class="making absolute inset-0 bg-[repeating-linear-gradient(-45deg,var(--aula-ready)_0_4px,transparent_4px_8px)] bg-[length:11.32px_100%] animate-making motion-reduce:animate-none [&:not([data-span])]:invisible [&:not([data-span])]:animate-none"></span><span class="played absolute inset-0 origin-left bg-fg [transform:scaleX(0)] will-change-transform"></span><span class="ticks absolute inset-0"></span></span>
            <span class="head pointer-events-none absolute left-0 top-1/2 mt-[calc(var(--aula-seek-head)/-2)] size-(--aula-seek-head) rounded-full bg-fg [contain:strict] will-change-transform" aria-hidden="true"></span>
            <span class="tip pointer-events-none absolute bottom-[calc(100%_+_var(--aula-space-1))] z-5 -translate-x-1/2 whitespace-nowrap rounded-(--aula-radius-s) bg-menu px-aula-2 py-0.5 text-[12px] text-fg" aria-hidden="true" hidden></span>
          </span>
          <div class="buttons flex items-center gap-aula-1">
            <button class="play ${CONTROL_BUTTON} group-data-[input=touch]/player:hidden" aria-label="${controls.play}" disabled>
              <svg class="icon-play size-6 fill-current group-data-[playback=playing]/main:hidden group-data-[playback=starting]/main:hidden" viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg>
              <svg class="icon-pause hidden size-6 fill-current group-data-[playback=playing]/main:block group-data-[playback=starting]/main:block" viewBox="0 0 24 24"><path d="M6 5h4v14H6zM14 5h4v14h-4z" /></svg>
            </button>
            <button class="mute ${CONTROL_BUTTON} group/mute max-medium:hidden" aria-label="${controls.mute}" aria-pressed="false">
              <svg class="size-6 fill-current" viewBox="0 0 24 24">
                <path d="M4 9v6h4l5 5V4L8 9z" />
                <path class="waves group-aria-pressed/mute:hidden" d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" />
                <path class="cross hidden group-aria-pressed/mute:inline" d="M16 9l5 6M21 9l-5 6" fill="none" stroke="currentColor" stroke-width="2" />
              </svg>
            </button>
            <input class="volume m-0 w-[72px] cursor-pointer accent-fg max-medium:hidden" type="range" aria-label="${controls.volume}" min="0" max="1" step="0.05" value="1" />
            <span class="time ml-aula-3 flex-none text-[13px] text-fg-2 tabular-nums">0:00 / 0:00</span>
            <button class="captions relative ml-auto ${CONTROL_BUTTON} aria-pressed:after:absolute aria-pressed:after:right-aula-3 aria-pressed:after:bottom-aula-1 aria-pressed:after:left-aula-3 aria-pressed:after:h-0.5 aria-pressed:after:rounded-round aria-pressed:after:bg-focus aria-pressed:after:content-['']" aria-label="${controls.captions}" aria-pressed="true">
              <svg class="size-6 fill-current" viewBox="0 0 24 24">
                <path d="M4 6h16v12H4z" fill="none" stroke="currentColor" stroke-width="2" />
                <path d="M7 10h4M13 10h4M7 14h10" fill="none" stroke="currentColor" stroke-width="2" />
              </svg>
            </button>
            <button class="settings-button ${CONTROL_BUTTON}" aria-label="${controls.settings}" aria-haspopup="menu" aria-expanded="false" aria-controls="settings-menu">
              <svg class="size-6 fill-current" viewBox="0 0 24 24">
                <path d="M19.4 13a7.5 7.5 0 0 0 0-2l2.1-1.6-2-3.4-2.5 1a7.4 7.4 0 0 0-1.7-1L15 3.3h-4l-.4 2.7a7.4 7.4 0 0 0-1.7 1l-2.5-1-2 3.4L6.6 11a7.5 7.5 0 0 0 0 2l-2.1 1.6 2 3.4 2.5-1a7.4 7.4 0 0 0 1.7 1l.4 2.7h4l.4-2.7a7.4 7.4 0 0 0 1.7-1l2.5 1 2-3.4zM12 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z" />
              </svg>
            </button>
            <a class="aula-link grid size-control flex-none place-items-center rounded-m text-inherit hover:bg-menu-hover max-compact:group-data-[input=mouse]/player:hidden" href="${AULA_URL}" target="_blank" rel="noopener noreferrer" aria-label="${controls.aulaLink}" title="${controls.aulaLink}">
              ${inlineMark(MARK, "aula-mark size-6 fill-current")}
            </a>
            <button class="fullscreen ${CONTROL_BUTTON}" aria-label="${controls.fullscreen}">
              <svg class="size-6 fill-current" viewBox="0 0 24 24">
                <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" fill="none" stroke="currentColor" stroke-width="2" />
              </svg>
            </button>
          </div>
        </div>
        <div class="context-menu absolute left-[clamp(var(--aula-space-2),var(--aula-context-x,0px),100%_-_168px)] top-[clamp(var(--aula-space-2),var(--aula-context-y,0px),100%_-_60px)] z-10 w-40 rounded-lg bg-menu py-aula-2 text-[14px] text-fg" role="menu" aria-label="${controls.player}" hidden>
          <button class="block min-h-control w-full cursor-pointer border-0 bg-transparent px-aula-4 text-left text-inherit hover:bg-menu-hover focus-visible:-outline-offset-2 focus-visible:bg-menu-hover" type="button" role="menuitem" aria-haspopup="dialog">${controls.info}</button>
        </div>
        <button class="next absolute bottom-[calc(var(--aula-bar-height)_+_var(--aula-space-4))] right-aula-4 z-6 col-start-1 row-start-2 cursor-pointer rounded-m border-0 bg-page-bg px-aula-4 py-aula-2 font-semibold text-page-fg hover:bg-accent-soft" hidden></button>
      </div>
    </main>
`;
}
