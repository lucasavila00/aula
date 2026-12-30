// The entry file of the page of the sounds of `aula speak` and of `aula music` (vite.sounds.config.ts). A person opens the
// page from the disk (`file://`): all its code is in the file, and it asks for nothing but the sounds next to it.
import { readSoundList, type SoundList, SOUNDS_ID } from "aula-contract";
import { createRoot } from "react-dom/client";

import { SoundsPage } from "./pages/sounds.tsx";

/** The data of the page, which the command writes. */
function soundList(): SoundList {
  const read = readSoundList(document.getElementById(SOUNDS_ID)?.textContent ?? "");
  if ("refused" in read) throw new Error(read.refused);
  return read.value;
}

const page = document.getElementById("page");
if (page == null) throw new Error("the page has no element #page");
createRoot(page).render(<SoundsPage list={soundList()} />);
