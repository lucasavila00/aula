// What a story does with the "…" menu of an issue, of a comment or of a narration URL.
import { screen, userEvent, within } from "storybook/test";

/** The width of a computer. The default of a story is a phone. */
export const WIDE = { viewport: { value: "desktop", isRotated: false } };

/** Opens the first menu with the name `name` in `root`. */
export async function openMenu(root: HTMLElement, name: RegExp): Promise<void> {
  const [button] = within(root).getAllByRole("button", { name });
  if (button != null) await userEvent.click(button);
}

/** Presses `item` in the first menu with the name `name` in `root`. */
export async function chooseInMenu(root: HTMLElement, name: RegExp, item: string): Promise<void> {
  await openMenu(root, name);
  // The menu is a child of the body.
  await userEvent.click(await screen.findByRole("menuitem", { name: item }));
}
