// The article of a video (#1261), a route of the app (#1281): its loader reads
// `<video>/article.json`, so the text shows before the engine is ready. The title of the video is
// its one `h1` (id `c0`, as the title card); each chapter is a section with its `h2` (id `c<n>`)
// and for each paragraph its text, then its still below it (#1265), both in an element with the
// id `c<n>p<m>`: a link to a paragraph shows its text first, as a chapter has its `say` rows before
// its `show` rows. The ids are the anchors of the sections: the router scrolls to the one of the
// URL after the text shows. The figure of a still keeps its 16:9 box while its picture is painted
// (stills.ts), so the text below it does not move. The player is hidden and paused here, and
// `main` has `data-view="article"`.

import { useLoaderData, useParams } from "@tanstack/react-router";
import { useSelector } from "@tanstack/react-store";
import { Suspense, use, useEffect } from "react";

import type { ArticleData } from "@beff/aula-video";

import { useShell } from "./context.ts";
import type { ViewData } from "./router.ts";

/** The video and the data of the article route. The router renders a route after its loader
 * (router.ts). */
function shown(video: string | undefined, data: ViewData | undefined): { video: string; article: ArticleData } {
  if (video === undefined || data?.view !== "article") throw new Error("the article shows with no data");
  return { video, article: data.article };
}

/** The picture of the still of paragraph `paragraph` of chapter `chapter`, once it is painted. */
function Still({ video, chapter, paragraph }: { video: string; chapter: number; paragraph: number }) {
  const { stills } = useShell();
  const revision = useSelector(stills.revision, (now) => now);
  const still = use(stills.still(video, chapter, paragraph, revision));
  // The picture has the size of the still (1280×720): its box is the figure's from its first frame.
  return still === null ? null : (
    <img src={still.src} alt={still.alt} width={1280} height={720} className="block size-full" />
  );
}

export function Article() {
  const shell = useShell();
  const { video, article } = shown(useParams({ strict: false }).video, useLoaderData({ strict: false }));
  // The page takes the look of the video (its mode and its accent), and the splash goes: the text
  // is the content of this view.
  useEffect(() => {
    shell.article(video, article.theme);
    shell.settled();
  }, [shell, video, article]);
  return (
    <div className="pr-gutter-right pb-end-6 pl-gutter-left medium:mx-auto medium:w-(--aula-column) medium:px-0 wide:col-start-1 wide:row-start-1 wide:w-full wide:bg-page-bg wide:pt-aula-6 wide:pr-aula-6 wide:pl-wide-left">
      <article className="article mx-auto max-w-reading text-reading leading-reading">
        <h1 id="c0" className="mt-aula-6 mb-0 text-display leading-tight">
          {article.title}
        </h1>
        {article.chapters.map((chapter, at) => {
          const id = `c${String(at + 1)}`;
          return (
            <section key={id} aria-labelledby={id}>
              <h2 id={id} className="mt-aula-6 mb-aula-2 text-heading leading-title">
                {`${String(at + 1)}. ${chapter.heading}`}
              </h2>
              {chapter.paragraphs.map((paragraph, p) => (
                <div key={p} id={`${id}p${String(p + 1)}`} className="print:break-inside-avoid">
                  <p className="mt-0 mb-aula-4">{paragraph}</p>
                  <figure className="m-0 mb-aula-4 aspect-video w-full">
                    <Suspense>
                      <Still video={video} chapter={at} paragraph={p} />
                    </Suspense>
                  </figure>
                </div>
              ))}
            </section>
          );
        })}
      </article>
    </div>
  );
}
