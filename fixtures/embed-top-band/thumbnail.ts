// A test of the sound of `embed` in `aula export`: a WAV sound at 48 kHz with a tone at 16 kHz. The exported video must keep this tone.
import { AulaThumbnail, m } from "@beff/aula";

export default AulaThumbnail((theme) => m.Annulus({ innerRadius: 1, outerRadius: 2, color: theme.picture.accent }));
