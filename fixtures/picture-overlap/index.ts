import { AulaVideo, say } from "@beff/aula";

export default AulaVideo({
  id: "picture-overlap",
  linkId: "8LdyB15K-BC4IWa6z3awag",
  music: false,
  title: say`Picture Overlap`,
  storyboard: `Large SVG pictures that overlap. Together they are larger than the frame, so the player blends them on its hidden canvas in more than one turn. The files are in \`pictures/\`.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./large-pictures-that-overlap.ts")],
});
