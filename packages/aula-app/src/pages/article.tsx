// The article of a video (#1261), a route of the app (#1281): its loader reads
// `<video>/article.json`, so the text shows before the engine is ready. The title of the video is
// its one `h1` (id `c0`, as the title card); each chapter is a section with its `h2` (id `c<n>`)
// and a `p` for each paragraph (id `c<n>p<m>`). The ids are the anchors of the sections: the router
// scrolls to the one of the URL after the text shows. The player is hidden and paused here.

import { useLoaderData, useParams } from "@tanstack/react-router";
import { useEffect } from "react";

import type { ArticleData } from "@beff/aula-video";

import { useShell } from "./context.ts";
import { ARTICLE_ROUTE } from "./links.tsx";

export function Article() {
  const shell = useShell();
  const { video } = useParams({ from: ARTICLE_ROUTE });
  const article: ArticleData = useLoaderData({ from: ARTICLE_ROUTE });
  // The page takes the look of the video (its mode and its accent), and the splash goes: the text
  // is the content of this view.
  useEffect(() => {
    shell.article(video, article.theme);
    shell.settled();
  }, [shell, video, article]);
  return (
    <div className="static-view pr-(--aula-gutter-right) pb-[calc(var(--aula-space-6)+var(--aula-inset-bottom))] pl-(--aula-gutter-left) medium:mx-auto medium:w-(--aula-column) medium:px-0 wide:col-start-1 wide:row-start-1 wide:w-full wide:bg-page-bg wide:pt-aula-6 wide:pr-aula-6 wide:pl-[calc(var(--aula-space-6)+var(--aula-inset-left))]">
      <article className="article mx-auto max-w-[70ch] text-[1.0625rem] leading-[1.6]">
        <h1 id="c0" className="mt-aula-6 mb-0 text-[1.75rem] leading-[1.25]">
          {article.title}
        </h1>
        {article.chapters.map((chapter, at) => {
          const id = `c${String(at + 1)}`;
          return (
            <section key={id} aria-labelledby={id}>
              <h2 id={id} className="mt-aula-6 mb-aula-2 text-[1.375rem] leading-[1.3]">
                {`${String(at + 1)}. ${chapter.heading}`}
              </h2>
              {chapter.paragraphs.map((paragraph, p) => (
                <p key={p} id={`${id}p${String(p + 1)}`} className="mt-0 mb-aula-4">
                  {paragraph}
                </p>
              ))}
            </section>
          );
        })}
      </article>
    </div>
  );
}
