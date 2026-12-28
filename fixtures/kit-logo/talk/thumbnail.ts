// An example of a kit that ships its own files (#922): the kit `logo-kit` (in `fixtures/shared/logo-kit`) draws its logo on the title card and on each chapter card, and gives its font. The playlist of fixtures/kit-logo/index.ts gives this video the theme of the kit: its card, its font and its font file: run it with `aula preview out --video talk` in fixtures. The kit imports its files from its own folder, so the logo of this project (`brand/logo.svg`, with the same path) is not used.
import { AulaThumbnail, m } from "@beff/aula";

export default AulaThumbnail(() => m.Text("Logo", { fontSize: 96 }));
