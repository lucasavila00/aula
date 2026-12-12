// The embed rows of examples/embed-clip, with its clips and sounds (copies), one short say between
// two clips and no animation (export.test.ts): a short video, which `aula export` encodes two
// times.
import { AulaVideo, say } from "@beff/aula";
import rows from "./rows.ts";
import { theme } from "../errors/theme.ts";

export default AulaVideo({
  base: {},
  id: "embed-rows",
  music: false,
  title: say`Embed rows`,
  theme,
  chapters: [rows],
});
