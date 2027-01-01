// The article of a video (#1261), a route of the app (#1281): it reads the loaded video, as
// the player does (#1283) — the title and the headings from its timeline, the text of each
// paragraph (`VideoState.paragraphs`), in the side state of the page. It shows
// nothing until the times of the video came. The loading splash stays until the pictures in the first
// view of the page are painted (stills.ts). The title of
// the video is its one `h1` (id `c0`, as the card of the intro); each chapter
// is a section with its `h2` (id `c<n>`) and for each paragraph its text, then its still below
// its text (#1265), both in an element with the id `c<n>p<m>`: the text is
// first, as a chapter has its `say` rows before its `show` rows. A click on a chapter of the side
// column scrolls the page to its heading (side.tsx), and the URL stays the same (ADR 48). The
// figure of a still keeps its 16:9 box while its picture is painted (stills.ts), so the text
// below it does not move. The notice of the video (`VideoState.theme.notice`) is in the title block
// of the side column and at the top of the article before its title, on the
// screen and in a print (a print leaves the side column out). In the Markdown view (the last tab of
// the view switch, `UiState.article`), the article shows the text of the video as Markdown in place
// of its sections: `aula build` made it (`VideoState.markdown`), from the
// same chapter texts. After the last section comes what comes after the video
// (end-screen.tsx). The player is hidden and paused here, and `main` has
// `data-view="article"`.

import { Banner, LayerCard } from "@cloudflare/kumo";
import { useParams } from "@tanstack/react-router";
import { useSelector } from "@tanstack/react-store";
import { shallow } from "@tanstack/store";

import { PAGE_PART } from "../focus.ts";
import { ARTICLE, ARTICLE_PLACE, ARTICLE_TEXT } from "../layout.ts";
import type { Shell } from "../shell.ts";
import { stillKey } from "../stills.ts";
import { showsMarkdown } from "../ui/state.ts";
import { EndScreen, type EndScreenShell } from "./end-screen.tsx";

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
  const key = stillKey(video, chapter, paragraph);
  const still = useSelector(shell.stills().painted, (stills) => stills.get(key));
  // The picture has the size of the still (1280×720): its box is the figure's from its first frame.
  return still == null ? null : (
    <img src={still.src} alt={still.alt} width={1280} height={720} className="block size-full" />
  );
}

/** What the article uses. */
export type ArticleShell = "side" | "stills" | "splash" | "ui" | EndScreenShell;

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
  const asMarkdown = useSelector(shell.ui.state, (state) => showsMarkdown(state, video));
  const language = useSelector(shell.ui.state, (state) => state.video?.theme?.language);
  // The loaded video of the URL: its timeline and its paragraphs are there together, from the
  // same state of the video (`VideoState`), and the chosen video is this one.
  const ready = video != null && chosen === video && chapters.length > 0 && paragraphs.length === chapters.length;
  if (!ready || video == null) return null;
  // The loading splash goes when the view shows its content: the Markdown at once, and the text with the pictures of its first
  // view (stills.ts). A new callback of a later render starts again, and paints no still two times.
  const settled = (): void => {
    shell.splash.settled();
  };
  const paints = (text: HTMLElement | null | undefined): (() => void) =>
    text == null ? () => undefined : shell.stills().article(text, video, settled);
  return (
    <div className={`${ARTICLE_PLACE} ${PAGE_PART}`}>
      <LayerCard render={<article />} className={`article ${ARTICLE}`}>
        {asMarkdown ? (
          <pre
            ref={settled}
            lang={language == null ? undefined : language}
            className="markdown m-0 mx-auto max-w-[70ch] font-code text-[14px] leading-6 wrap-break-word whitespace-pre-wrap"
          >
            {markdown}
          </pre>
        ) : (
          <div key={video} ref={paints} lang={language == null ? undefined : language} className={ARTICLE_TEXT}>
            {notice == null ? null : (
              // A print has no backgrounds: there, a line shows the box.
              <Banner variant="secondary" size="sm" className="notice mb-6 print:border print:border-kumo-line">
                {notice}
              </Banner>
            )}
            {chapters.map((chapter, at) => {
              const id = `c${String(at)}`;
              return (
                <section key={id} aria-labelledby={id}>
                  {at === 0 ? (
                    <h1
                      id={id}
                      className="m-0 mb-3 scroll-mt-6 text-[32px] leading-10 font-bold tracking-tight wrap-anywhere last:mb-0 max-wide:sr-only print:not-sr-only!"
                    >
                      {chapter.title}
                    </h1>
                  ) : (
                    <h2
                      id={id}
                      className={`mt-10 mb-3 scroll-mt-6 text-[24px] leading-8 font-bold tracking-tight ${at === 1 && paragraphs[0]?.length === 0 ? "max-wide:mt-0" : ""}`}
                    >
                      {`${String(at)}. ${chapter.title}`}
                    </h2>
                  )}
                  {(paragraphs[at] ?? []).map((paragraph, p) => (
                    <div key={p} id={`${id}p${String(p + 1)}`} className="mb-6 print:break-inside-avoid">
                      <p className="m-0">{paragraph}</p>
                      <figure
                        data-chapter={at}
                        data-paragraph={p}
                        className="m-0 mt-4 aspect-video w-full overflow-hidden rounded-lg"
                      >
                        <Still shell={shell} video={video} chapter={at} paragraph={p} />
                      </figure>
                    </div>
                  ))}
                </section>
              );
            })}
          </div>
        )}
        {asMarkdown ? null : <EndScreen shell={shell} place="article" />}
      </LayerCard>
    </div>
  );
}
