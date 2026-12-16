// The embed items of fixtures/embed-clip, with its clips and sounds (copies), one short say between
// two clips and no animation (export.test.ts): a short video, which `aula export` encodes two
// times.
import { AulaVideo, say } from "@beff/aula";
import items from "./items.ts";
import { theme } from "../errors/theme.ts";

export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "embed-items",
  music: false,
  title: say`Embed items`,
  theme,
  chapters: [items],
});
