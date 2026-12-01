// The settings page: a dialog that chooses the narrator, "WebGPU (Kokoro, in this browser)" or
// "Server" with its URL. Save keeps the choice; Reset goes back to the build's default.

import { describeNarrator, type NarratorSetting, type Settings } from "./settings.ts";

const find = <T extends Element>(root: ParentNode, selector: string, kind: new () => T): T => {
  const found = root.querySelector(selector);
  if (!(found instanceof kind)) throw new Error(`the page has no ${selector}`);
  return found;
};

/** Wires the settings dialog of `document`. `current()` gives the settings in use; `apply`
 * saves new ones, or (null) goes back to the defaults. */
export function wireSettings(
  document: Document,
  current: () => Settings,
  apply: (settings: Settings | null) => void,
): void {
  const dialog = find(document, "dialog.settings", HTMLDialogElement);
  const form = find(dialog, "form", HTMLFormElement);
  const url = find(form, 'input[name="url"]', HTMLInputElement);
  const radios = [...form.querySelectorAll('input[name="narrator"]')].filter(
    (input): input is HTMLInputElement => input instanceof HTMLInputElement,
  );
  const note = find(form, ".current", HTMLElement);
  const chosen = (): string => radios.find((radio) => radio.checked)?.value ?? "webgpu";
  const sync = (): void => {
    url.disabled = chosen() !== "server";
    url.required = chosen() === "server";
  };
  const show = (setting: NarratorSetting): void => {
    for (const radio of radios) radio.checked = radio.value === setting.kind;
    url.value = setting.kind === "server" ? setting.url : url.value;
    note.textContent = `Now: ${describeNarrator(setting)}.`;
    sync();
  };
  for (const radio of radios) radio.addEventListener("change", sync);
  // The sidebar has no button that opens the dialog (#225 removes the dialog).
  document.querySelector("button.open-settings")?.addEventListener("click", () => {
    show(current().narrator);
    dialog.showModal();
  });
  find(form, "button.reset", HTMLButtonElement).addEventListener("click", () => {
    apply(null);
    dialog.close();
  });
  dialog.addEventListener("close", () => {
    if (dialog.returnValue !== "save") return;
    const narrator: NarratorSetting =
      chosen() === "server" ? { kind: "server", url: url.value.trim() } : { kind: "webgpu" };
    apply({ ...current(), narrator });
  });
}
