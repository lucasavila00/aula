// A project with a music bed: the site of the web tests' offline.spec.ts (`aula build
// --copy-cdn`), which plays it with the hosts of aula blocked (#958). Some of its words have a reading in words: the
// player takes them from the script of the bundle.
import { AulaThumbnail, m } from "@beff/aula";

export default AulaThumbnail(() => m.Circle());
