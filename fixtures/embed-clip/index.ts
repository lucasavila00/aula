import { AulaVideo, say } from "@beff/aula";

export default AulaVideo({
  id: "embed-clip",
  linkId: "xMrBKdKDZ6_pzLI3dWbFRg",
  music: false,
  title: say`Embed Clip`,
  storyboard: `An example of \`embed\`: prepared clips that play between two say items while the narration is silent. The files are in \`clips/\` (video) and \`samples/\` (sound and pictures).`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./a-clip-between-says.ts")],
});
