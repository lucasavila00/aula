// The focus rings of the page and of the player (#1281, #2156), as Tailwind classes on a
// container. The selector has the specificity of the old base rule: any `focus-visible:` utility
// of the control itself wins.

/** A part of the page around the player: its text, and the focus ring of a control that Kumo does not
 * draw: 2 px, 2 px out, in the accent colour. */
export const PAGE_PART =
  "font-app text-[14px] leading-5 text-kumo-default [:where(&)_:focus-visible]:outline-2 [:where(&)_:focus-visible]:outline-solid [:where(&)_:focus-visible]:outline-offset-2 [:where(&)_:focus-visible]:outline-accent";
/** The focus ring of a control of the player box: 2 px, 2 px out, in the player's focus colour. */
export const PLAYER_FOCUS =
  "[:where(&)_:focus-visible]:outline-2 [:where(&)_:focus-visible]:outline-solid [:where(&)_:focus-visible]:outline-offset-2 [:where(&)_:focus-visible]:outline-focus";
