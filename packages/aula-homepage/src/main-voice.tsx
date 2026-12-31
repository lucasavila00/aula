// The entry file of the page of the voice (`voice/` of the website). It speaks only with the public API of @beff/aula-voice.
import { loadVoice } from "@beff/aula-voice";
import { createRoot } from "react-dom/client";

import { startSpeech } from "./speech.ts";
import { VoicePage } from "./voice-page.tsx";

const page = document.getElementById("voice");
if (page == null) throw new Error("the page has no element #voice");
const root = createRoot(page);
startSpeech(loadVoice, (speech, actions) => {
  root.render(<VoicePage speech={speech} actions={actions} />);
});
