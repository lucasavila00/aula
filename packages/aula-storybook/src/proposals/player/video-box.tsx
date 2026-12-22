// The video box, as a still picture: the mock does not change the picture, the captions, the seek bar
// or the controls. The gear opens the Info dialog in the story Flow: in the player, Info is the last
// row of its menu.
import { isMain, type MockVideo, STRINGS } from "./data.ts";

const WIDE = new URL("./pictures/video-desktop.webp", import.meta.url).href;
const NARROW = new URL("./pictures/video-phone.webp", import.meta.url).href;

export function VideoBox({ video, onInfo }: { readonly video: MockVideo; readonly onInfo: () => void }) {
  if (!isMain(video))
    return <img src={video.still} alt={video.title} className="block aspect-video w-full object-cover" />;
  return (
    <div className="relative aspect-video w-full overflow-hidden">
      <picture>
        <source media="(max-width: 599px)" srcSet={NARROW} />
        <img src={WIDE} alt={`${STRINGS.controls.player}: ${video.title}`} className="block size-full" />
      </picture>
      <button
        type="button"
        aria-label={STRINGS.controls.settings}
        onClick={onInfo}
        className="absolute top-[95.2%] left-[88%] size-10 -translate-1/2 cursor-pointer rounded-lg border-0 bg-transparent max-medium:top-[75.4%] max-medium:left-[79%]"
      />
    </div>
  );
}
