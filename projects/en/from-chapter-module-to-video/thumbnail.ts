import { AulaThumbnail, m } from "@beff/aula";
import { chapterFile } from "example-kit/chapter-video";
import { GREY, laptop } from "example-kit/request-video";

/** One chapter file, and the video that comes from it. It has the arrow and the laptop of From Request to Video. */
export default AulaThumbnail(() =>
  m
    .VGroup(
      chapterFile(4.4),
      m.Arrow([0, 0], [1.5, 0], { buff: 0, tipLength: 0.35, strokeWidth: 9 }).setColor(GREY),
      laptop(5.8),
    )
    .arrange(m.RIGHT, { buff: 0.45 }),
);
