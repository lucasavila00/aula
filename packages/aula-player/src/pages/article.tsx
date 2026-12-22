// The article of a video (#1261), a route of the app (#1281): it reads the loaded video, as
// the player does (#1283) — the title and the headings from its timeline, the text of each
// paragraph from the build (`BuildState.paragraphs`), in the side state of the page. It shows
// nothing until the build has loaded the video: the loading splash stays until then, also on a
// cold link. The title of the video is its one `h1` (id `c0`, as the title card); each chapter
// is a section with its `h2` (id `c<n>`) and for each paragraph its text, then its still below
// its text (#1265), both in an element with the id `c<n>p<m>`: a link to a paragraph shows its text
// first, as a chapter has its `say` rows before its `show` rows. The ids are the anchors of the
// sections: the router scrolls to the one of the URL when the article is there at its first
// render, and this view scrolls to it when the article shows late (a cold link, #1283). The
// figure of a still keeps its 16:9 box while its picture is painted (stills.ts), so the text
// below it does not move. The notice of the video (`BuildState.theme.notice`) is in the title block
// of the side column and, as a bordered box, at the top of the article before its title, on the
// screen and in a print (a print leaves the side column out). At `#markdown` (the last tab of
// the view switch), the article shows the text of the video as Markdown in place of its
// sections: the build makes it in the browser with the engine (`BuildState.markdown`), from the
// same chapter texts. The player is hidden and paused here, and `main` has
// `data-view="article"`.

import { useLocation, useParams, useRouter } from "@tanstack/react-router";
import { useSelector } from "@tanstack/react-store";
import { shallow } from "@tanstack/store";
import { Suspense, use, useRef, useState } from "react";

import { SURFACE } from "aula-ui/surface";

import { PAGE_PART } from "../focus.ts";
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
  // A change of the files renders the still again, from the new files.
  useSelector(stills.revision, (now) => now);
  const still = use(stills.still(video, chapter, paragraph));
  // The picture has the size of the still (1280×720): its box is the figure's from its first frame.
  return still == null ? null : (
    <img src={still.src} alt={still.alt} width={1280} height={720} className="block size-full" />
  );
}

/** What the article uses. */
export type ArticleShell = "side" | "stills" | "splash";

export function Article({ shell }: { shell: Pick<Shell, ArticleShell> }) {
  const video = useParams({ strict: false }).video;
  const router = useRouter();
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
  const asMarkdown = useLocation({ select: (location) => location.hash === "markdown" });
  // The loaded video of the URL: its timeline and its paragraphs are there together, from the
  // same state of the build (`BuildState`), and the chosen video is this one.
  const ready = video != null && chosen === video && chapters.length > 0 && paragraphs.length === chapters.length;
  /** True when the article waited for its video: it scrolls to the section of the URL when the
   * video comes, as the router does when the article is there at once. */
  const [late, setLate] = useState(!ready);
  if (!ready && !late) setLate(true);
  // The view shows its content: the loading splash goes. A section of the URL that showed late
  // (a cold link) gets its scroll here: the router tried before the text was there. The hash is
  // read when the article attaches: the article does not follow it. A plain ref callback (#1554):
  // the React Compiler keeps it while `late` stays, so React calls it again only when `late`
  // changes, and it does its work one time for each article element.
  const attached = useRef<HTMLElement>(null);
  const shows = (article: HTMLElement | null | undefined): void => {
    if (article == null || attached.current === article) return;
    attached.current = article;
    shell.splash.settled();
    if (!late) return;
    const id = router.state.location.hash;
    if (id !== "") article.ownerDocument.getElementById(id)?.scrollIntoView();
  };
  if (!ready || video == null) return null;
  const title = chapters[0]?.title ?? "";
  return (
    <div
      className={`wide:col-start-1 wide:row-start-1 wide:min-w-0 wide:py-3 wide:pr-3 wide:pl-panel-left print:p-0! ${PAGE_PART}`}
    >
      <article
        ref={shows}
        className={`article pr-side-right-6 pl-side-left-6 pt-10 pb-end-12 wide:min-h-full wide:rounded-xl wide:pb-10 upto640:px-4 upto640:pt-6 print:border-0! ${SURFACE} max-wide:border-0 max-wide:border-t`}
      >
        {asMarkdown ? (
          <pre
            id="markdown"
            className="markdown m-0 mx-auto max-w-[70ch] font-code text-[14px] leading-6 wrap-break-word whitespace-pre-wrap"
          >
            {markdown}
          </pre>
        ) : (
          <div className="mx-auto max-w-[66ch] text-[17px] leading-7">
            {notice == null ? null : (
              <p className="notice mt-0 mb-6 w-full rounded-lg border border-kumo-line px-3 py-2 text-[13px] leading-5 text-kumo-subtle">
                {notice}
              </p>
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
                    <div key={p} id={`${id}p${String(p + 1)}`} className="mb-6 scroll-mt-6 print:break-inside-avoid">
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
      </article>
    </div>
  );
}
