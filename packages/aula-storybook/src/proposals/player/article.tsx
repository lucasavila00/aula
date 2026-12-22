// The article of the video, and its text as Markdown, on a white surface.
import { SURFACE } from "../../../../aula-cloud-client/src/surface.ts";
import type { MockVideo } from "./data.ts";
import { PARAGRAPHS } from "./text.ts";

/** The pictures of the first paragraphs. The mock has no more of them. */
const STILLS = [
  new URL("./pictures/still-1.webp", import.meta.url).href,
  new URL("./pictures/still-2.webp", import.meta.url).href,
  new URL("./pictures/still-3.webp", import.meta.url).href,
  new URL("./pictures/still-4.webp", import.meta.url).href,
  new URL("./pictures/still-5.webp", import.meta.url).href,
];

/** The id of the heading of the chapter at `at`: the list of the chapters goes to it. */
export const sectionId = (at: number): string => `c${String(at)}`;

/** The Markdown of each chapter: the title of the video, then a heading and its paragraphs. */
const markdownOf = (video: MockVideo): readonly string[] =>
  video.chapters.map((chapter, at) =>
    at === 0
      ? `# ${chapter.title}\n\n`
      : [`## ${String(at)}. ${chapter.title}`, ...(PARAGRAPHS[at - 1] ?? []), ""].join("\n\n"),
  );

export function Article({ video, markdown }: { readonly video: MockVideo; readonly markdown: boolean }) {
  return (
    <article
      className={`px-6 py-10 wide:rounded-xl upto640:px-4 upto640:py-6 ${SURFACE} max-wide:border-0 max-wide:border-t`}
    >
      {markdown ? (
        <pre className="m-0 mx-auto max-w-[70ch] font-code text-[14px] leading-6 wrap-break-word whitespace-pre-wrap">
          {markdownOf(video).map((text, at) => (
            <span key={text} id={sectionId(at)} className="scroll-mt-6">
              {text}
            </span>
          ))}
        </pre>
      ) : (
        <div className="mx-auto max-w-[66ch] text-[17px] leading-7">
          <h1 id={sectionId(0)} className="m-0 text-[32px] leading-10 font-bold tracking-tight max-wide:sr-only">
            {video.title}
          </h1>
          {video.chapters.slice(1).map((chapter, at) => (
            <section key={chapter.title}>
              <h2
                id={sectionId(at + 1)}
                className="mt-10 mb-3 scroll-mt-6 text-[24px] leading-8 font-bold tracking-tight max-wide:first-of-type:mt-0"
              >
                {`${String(at + 1)}. ${chapter.title}`}
              </h2>
              {(PARAGRAPHS[at] ?? []).map((paragraph, p) => {
                const still = at === 0 ? STILLS[p] : undefined;
                return (
                  <div key={paragraph} className="mb-6">
                    <p className="m-0">{paragraph}</p>
                    {still != null && <img src={still} alt="" className="mt-4 block aspect-video w-full rounded-lg" />}
                  </div>
                );
              })}
            </section>
          ))}
        </div>
      )}
    </article>
  );
}
