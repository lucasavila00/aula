// The entry file of the page of the sounds of `aula speak` and of `aula music` (vite.sounds.config.ts). A person opens the
// page from the disk (`file://`): all its code is in the file, and it asks for nothing but the sounds next to it.
import { printErrors } from "@beff/client";
import { parseJson } from "aula-engine/errors";
import { Parsers } from "aula-engine/parsers";
import { type SoundList, SOUNDS_ID } from "aula-engine/sounds-page";
import { createRoot } from "react-dom/client";

import { SoundsPage } from "./pages/sounds.tsx";

/** The data of the page, which the command writes. */
function soundList(): SoundList {
  const json = parseJson(document.getElementById(SOUNDS_ID)?.textContent ?? "");
  if (json._tag === "Left") throw json.left;
  const parsed = Parsers.SoundList.safeParse(json.right);
  if (!parsed.success) throw new Error(`the data of the page (#${SOUNDS_ID}): ${printErrors(parsed.errors)}`);
  return parsed.data;
}

const page = document.getElementById("page");
if (page == null) throw new Error("the page has no element #page");
createRoot(page).render(<SoundsPage list={soundList()} />);
