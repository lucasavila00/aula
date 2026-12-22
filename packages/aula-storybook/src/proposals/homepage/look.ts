// The classes that the parts of the mock share. The colours, the corners and the focus ring are those of
// the pages of aula-cloud. The page has two colours with one meaning each: blue is what a person says to
// the agent, and the dark picture is what the person gets.

/** The text and the grey background of the page. */
export const PAGE = "min-h-dvh overflow-x-clip bg-kumo-tint font-app text-[17px] leading-[1.55] text-kumo-default";
/** The focus ring of each link and button. */
export const FOCUS =
  "[:where(&)_:focus-visible]:rounded-md [:where(&)_:focus-visible]:outline-2 [:where(&)_:focus-visible]:outline-solid [:where(&)_:focus-visible]:outline-offset-3 [:where(&)_:focus-visible]:outline-accent";
/** The column of each section. */
export const COLUMN = "mx-auto w-full max-w-[1240px] px-10 upto640:px-5";
/** The text of a link in the page. */
export const LINK = "text-accent underline decoration-accent/40 underline-offset-[0.2em] hover:decoration-accent";
/** The title of a section. */
export const TITLE = "m-0 text-[32px] leading-10 font-bold tracking-tight upto640:text-[28px] upto640:leading-9";
/** The edge of each picture of a page. */
export const PICTURE = "block h-auto w-full rounded-xl border border-page-fg-2/30";
