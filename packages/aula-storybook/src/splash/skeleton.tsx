// A loading screen of the page, as the build writes it into the page.
import { skeletonMarkup, type SkeletonName, skeletonStyle } from "../../../aula-player/src/splash/skeleton.ts";

/** The skeleton `name` in `language`. `failed`: a script of the page did not load. */
export function Skeleton({ name, language, failed }: { name: SkeletonName; language: string; failed: boolean }) {
  return (
    <>
      {/* The stylesheet of the Storybook has the classes of the layout. */}
      <style>{skeletonStyle("")}</style>
      <section
        id="splash"
        data-aula-screen={name}
        data-failed={failed ? "" : undefined}
        lang={language}
        dangerouslySetInnerHTML={{ __html: skeletonMarkup(name) }}
      />
    </>
  );
}
