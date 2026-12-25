// The article of a video (#1261), a route of the app (#1281): it reads the loaded video, as
// the player does (#1283) — the title and the headings from its timeline, the text of each
// paragraph from the build (`BuildState.paragraphs`), in the side state of the page. It shows
// nothing until the build has loaded the video: the loading splash stays until then. The title of
// the video is its one `h1` (id `c0`, as the title card); each chapter
// is a section with its `h2` (id `c<n>`) and for each paragraph its text, then its still below
// its text (#1265), both in an element with the id `c<n>p<m>`: the text is
// first, as a chapter has its `say` rows before its `show` rows. A click on a chapter of the side
// column scrolls the page to its heading (side.tsx), and the URL stays the same (ADR 48). The
// figure of a still keeps its 16:9 box while its picture is painted (stills.ts), so the text
// below it does not move. The notice of the video (`BuildState.theme.notice`) is in the title block
// of the side column and at the top of the article before its title, on the
// screen and in a print (a print leaves the side column out). In the Markdown view (the last tab of
// the view switch, `UiState.article`), the article shows the text of the video as Markdown in place
// of its sections: the build makes it in the browser with the engine (`BuildState.markdown`), from the
// same chapter texts. The player is hidden and paused here, and `main` has
// `data-view="article"`.

import { Banner, LayerCard } from "@cloudflare/kumo";
import { useParams } from "@tanstack/react-router";
import { useSelector } from "@tanstack/react-store";
import { shallow } from "@tanstack/store";
import { Suspense, use, useRef } from "react";

import { PAGE_PART } from "../focus.ts";
import { ARTICLE, ARTICLE_PLACE, ARTICLE_TEXT } from "../layout.ts";
import type { Shell } from "../shell.ts";

/** The picture of the still of paragraph `paragraph` of chapter `chapter`, once it is painted. */
function Still({
  shell,
  video,
  chapter,
  paragraph,
}: {
  shell: Pick<Shell, "stills">;
  video: string;
  chapter: number;
  paragraph: number;
}) {
  const stills = shell.stills();
  const still = use(stills.still(video, chapter, paragraph));
  // The picture has the size of the still (1280×720): its box is the figure's from its first frame.
  return still == null ? null : (
    <img src={still.src} alt={still.alt} width={1280} height={720} className="block size-full" />
  );
}

/** What the article uses. */
export type ArticleShell = "side" | "stills" | "splash" | "ui";

export function Article({ shell }: { shell: Pick<Shell, ArticleShell> }) {
  const video = useParams({ strict: false }).video;
  const { chapters, paragraphs, markdown, chosen, notice } = useSelector(
    shell.side,
    (side) => ({
      chapters: side.chapters,
      paragraphs: side.paragraphs,
      markdown: side.markdown,
      chosen: side.chosen,
      notice: side.notice,
    }),
    { compare: shallow },
  );
  const asMarkdown = useSelector(
    shell.ui.state,
    ({ article }) => article?.video === video && article?.markdown === true,
  );
  // The loaded video of the URL: its timeline and its paragraphs are there together, from the
  // same state of the build (`BuildState`), and the chosen video is this one.
  const ready = video != null && chosen === video && chapters.length > 0 && paragraphs.length === chapters.length;
  // The view shows its content: the loading splash goes. A plain ref callback (#1554) that does its
  // work one time for each article element.
  const attached = useRef<HTMLElement>(null);
  const shows = (article: HTMLElement | null | undefined): void => {
    if (article == null || attached.current === article) return;
    attached.current = article;
    shell.splash.settled();
  };
  if (!ready || video == null) return null;
  const title = chapters[0]?.title ?? "";
  return (
    <div className={`${ARTICLE_PLACE} ${PAGE_PART}`}>
      <LayerCard render={<article />} ref={shows} className={`article ${ARTICLE}`}>
        {asMarkdown ? (
          <pre className="markdown m-0 mx-auto max-w-[70ch] font-code text-[14px] leading-6 wrap-break-word whitespace-pre-wrap">
            {markdown}
          </pre>
        ) : (
          <div className={ARTICLE_TEXT}>
            {notice == null ? null : (
              // A print has no backgrounds: there, a line shows the box.
              <Banner variant="secondary" size="sm" className="notice mb-6 print:border print:border-kumo-line">
                {notice}
              </Banner>
            )}
            <h1
              id="c0"
              className="m-0 scroll-mt-6 text-[32px] leading-10 font-bold tracking-tight wrap-anywhere max-wide:sr-only print:not-sr-only!"
            >
              {title}
            </h1>
            {chapters.slice(1).map((chapter, at) => {
              const id = `c${String(at + 1)}`;
              return (
                <section key={id} aria-labelledby={id}>
                  <h2
                    id={id}
                    className={`mb-3 scroll-mt-6 text-[24px] leading-8 font-bold tracking-tight ${at === 0 ? "mt-10 max-wide:mt-0" : "mt-10"}`}
                  >
                    {`${String(at + 1)}. ${chapter.title}`}
                  </h2>
                  {(paragraphs[at + 1] ?? []).map((paragraph, p) => (
                    <div key={p} id={`${id}p${String(p + 1)}`} className="mb-6 print:break-inside-avoid">
                      <p className="m-0">{paragraph}</p>
                      <figure className="m-0 mt-4 aspect-video w-full overflow-hidden rounded-lg">
                        <Suspense>
                          <Still shell={shell} video={video} chapter={at} paragraph={p} />
                        </Suspense>
                      </figure>
                    </div>
                  ))}
                </section>
              );
            })}
          </div>
        )}
      </LayerCard>
    </div>
  );
}
