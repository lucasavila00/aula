// The fixture of the intro of a video: its hook comes after the title, and its chapters after the hook.
import { AulaDrawing } from "@beff/aula";

import { bank } from "./assets.ts";

export default AulaDrawing((theme) => bank(theme.picture.accent));
