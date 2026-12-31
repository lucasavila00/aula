// The classes that give each part of the page its place and its size. The markup of the page (markup.ts, src/pages/) and
// the skeletons that a page shows while it loads (splash/skeleton.ts) both use them, so nothing moves when the
// video appears. The skeleton paints before the stylesheet loads: `aula-ui` builds the CSS of the classes of this file
// and of skeleton.ts into a small file of its own (its scripts/css.ts), which goes into the page.

/** `main`: the page around the player, in each layout. */
export const MAIN =
  "group/main relative flex min-h-dvh flex-col max-wide:[&:not([data-view=list])]:bg-page-bg [--aula-ratio:16/9] [--aula-column:min(100%_-_48px,(100dvh_-_var(--aula-space-4))*var(--aula-ratio))] medium:pt-aula-4 wide:grid wide:min-h-dvh wide:grid-cols-[minmax(0,1fr)_360px] wide:pt-0 wide:[--aula-control:40px] wide:[--aula-seek-row:16px] wide:[--aula-seek-head:12px] wide:[--aula-column:min(100%_-_24px,100dvh*var(--aula-ratio))] filled:block filled:pt-0 short:data-[view=article]:flex print:[&:not([data-view=video])]:block";

/** The box of the player. */
export const PLAYER =
  "group/player relative z-5 grid grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] overflow-hidden rounded-lg bg-stage text-fg max-medium:rounded-none max-medium:portrait:sticky max-medium:portrait:top-0 medium:mx-auto medium:w-(--aula-column) wide:col-start-1 wide:row-start-1 wide:self-center filled:m-0 filled:h-dvh filled:w-screen filled:rounded-none [&:fullscreen]:m-0 [&:fullscreen]:h-screen [&:fullscreen]:w-screen [&:fullscreen]:rounded-none [&:fullscreen[data-controls=hidden]]:cursor-none";

/** The picture in the box of the player. */
export const STAGE =
  "relative col-start-1 row-start-1 aspect-(--aula-ratio) cursor-pointer filled:aspect-auto [.player:fullscreen_&]:aspect-auto [.player:fullscreen[data-controls=hidden]_&]:cursor-none";

/** The control bar over the picture. */
export const CONTROLS =
  "absolute inset-x-0 bottom-0 z-6 col-start-1 row-start-1 flex flex-col bg-[linear-gradient(transparent,var(--aula-scrim)_var(--aula-space-6))] pt-aula-6 pr-[calc(var(--aula-space-3)_+_var(--aula-inset-right))] pb-aula-1 pl-[calc(var(--aula-space-3)_+_var(--aula-inset-left))] [transition:opacity_150ms] group-data-[controls=hidden]/player:pointer-events-none group-data-[controls=hidden]/player:opacity-0 max-medium:pb-0 short:pb-[calc(var(--aula-space-1)_+_var(--aula-inset-bottom))] [.player:fullscreen_&]:pb-[calc(var(--aula-space-1)_+_var(--aula-inset-bottom))] motion-reduce:[transition:none]";

/** The row of the seek bar. */
export const TRACK = "relative flex h-(--aula-seek-row) items-center max-medium:order-1";

/** The line of the seek bar. */
export const TRACK_BAR =
  "pointer-events-none absolute inset-x-0 top-1/2 -mt-0.5 h-1 overflow-hidden rounded-round bg-track [contain:strict]";

/** The row of the buttons of the control bar. */
export const BUTTONS = "flex items-center gap-aula-1";

/** The side column of a video. */
export const SIDE =
  "group/side flex shrink-0 grow flex-col wide:sticky wide:top-0 wide:col-start-2 wide:row-start-1 wide:m-0 wide:h-dvh wide:w-auto wide:py-3 wide:pr-panel-right short:static short:p-0";

/** The side column below the player: as wide as the player, and in the wide layout as its column. */
export const SIDE_OF_PLAYER = "medium:mx-auto medium:w-(--aula-column) short:mx-auto short:w-(--aula-column)";

/** The side column of an article: over the article on a narrow screen. */
export const SIDE_OF_ARTICLE = "max-wide:order-first max-wide:flex-none short:order-first short:h-auto print:hidden!";

/** The panel of the side column, a card: below the player it has no edge. */
export const SIDE_BOX =
  "flex min-h-0 flex-1 flex-col pr-inset-right pl-inset-left wide:px-0 max-wide:overflow-visible max-wide:rounded-none max-wide:shadow-none max-wide:ring-0 short:rounded-none short:px-0 short:shadow-none short:ring-0";

/** The head of the panel: the title and the view switch. */
export const SIDE_HEAD = "max-wide:-order-2 flex flex-none flex-col gap-3 px-4 pt-2 pb-4";

/** The place of the article beside the side column. */
export const ARTICLE_PLACE =
  "wide:col-start-1 wide:row-start-1 wide:min-w-0 wide:py-3 wide:pr-3 wide:pl-panel-left print:p-0!";

/** The card of the article: on a narrow screen it has only a line above it, and in a print no edge. */
export const ARTICLE =
  "overflow-visible pr-side-right-6 pl-side-left-6 pt-10 pb-end-12 wide:min-h-full wide:pb-10 upto640:px-4 upto640:pt-6 max-wide:rounded-none max-wide:border-t max-wide:border-kumo-line max-wide:shadow-none max-wide:ring-0 print:border-0! print:shadow-none! print:ring-0!";

/** The text of the article. */
export const ARTICLE_TEXT = "mx-auto max-w-[66ch] text-[17px] leading-7";

/** The place of the slides beside the side column. */
export const SLIDES_PLACE =
  "max-medium:portrait:sticky max-medium:portrait:top-0 max-medium:portrait:z-5 max-wide:bg-kumo-base medium:mx-auto medium:w-(--aula-column) wide:col-start-1 wide:row-start-1 wide:self-center";

/** The slides: the picture with its buttons below it. */
export const SLIDES = "mx-auto flex w-full flex-col gap-3 columns:max-w-[calc((100dvh_-_88px)*var(--aula-ratio,16/9))]";

/** The picture of a slide. */
export const SLIDES_FRAME = "relative aspect-video w-full touch-none overflow-hidden bg-stage medium:rounded-lg";

/** The row of the buttons of the slides. */
export const SLIDES_BUTTONS = "flex items-center gap-2 max-medium:px-4 max-medium:pb-3";

/** The column of a page of the list. */
export const LIST =
  "mx-auto box-border flex w-full max-w-[1360px] flex-col gap-6 pr-side-right-10 pl-side-left-10 pt-8 pb-16 wide:col-span-2 upto640:gap-4 upto640:px-4 upto640:pt-5";
