// The classes that the parts of the mock share. They are the values of the pages of aula-cloud
// (pages.tsx and surface.ts of aula-cloud-client).

/** The text and the grey background of each page. `isolate`: a dialog is over all parts of it. */
export const PAGE = "isolate min-h-dvh bg-kumo-tint font-app text-[14px] leading-5 text-kumo-default";
/** The focus ring of each control that Kumo does not draw. */
export const FOCUS =
  "[:where(&)_:focus-visible]:outline-2 [:where(&)_:focus-visible]:outline-solid [:where(&)_:focus-visible]:outline-offset-2 [:where(&)_:focus-visible]:outline-kumo-brand";
/** The column of a page of the list. */
export const COLUMN =
  "mx-auto flex max-w-[1360px] flex-col gap-6 px-10 pt-8 pb-16 upto640:gap-4 upto640:px-4 upto640:pt-5";
