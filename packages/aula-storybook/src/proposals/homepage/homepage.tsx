// The mock of the homepage (#2499). The first screen has the three things that a person needs: what aula
// is, a real video, and the line that starts. Then: how it works, the videos, aula-cloud and the links.
import { Icon } from "aula-ui/icon";

import { CLOUD, FIRST, LANGUAGES, LINKS, MORE, PLAYING, SAY, SHOTS } from "./data.ts";
import { COLUMN, FOCUS, LINK, PAGE, PICTURE, TITLE } from "./look.ts";
import { Message } from "./message.tsx";
import { AppPicture, PlayMark, VideoCard } from "./pictures.tsx";

export interface HomepageProps {
  /** The install line was copied. */
  readonly copied?: boolean | null | undefined;
  /** The first video plays. */
  readonly playing: boolean;
  readonly onPlay: () => void;
  readonly onCopy: (text: string) => void;
}

const NAV = "inline-flex min-h-11 items-center px-3 text-kumo-default no-underline hover:underline underline-offset-4";

function Header() {
  return (
    <header className={`${COLUMN} flex min-h-16 items-center justify-between`}>
      <a
        href="#top"
        className="-ml-1 inline-flex min-h-11 items-center gap-2 text-[20px] font-bold text-inherit no-underline"
      >
        <Icon name="aula" className="size-8" />
        aula
      </a>
      <nav aria-label="Site" className="-mr-3 flex text-[16px]">
        <a href={LINKS.videos} className={`${NAV} upto640:hidden`}>
          Videos
        </a>
        <a href={LINKS.teams} className={`${NAV} upto640:hidden`}>
          For teams
        </a>
        <a href={LINKS.docs} className={NAV}>
          Docs
        </a>
        <a href={LINKS.github} className={NAV}>
          GitHub
        </a>
      </nav>
    </header>
  );
}

/** The first video: its picture with the play button, then the player. */
function FirstVideo({ playing, onPlay }: Pick<HomepageProps, "playing" | "onPlay">) {
  const box =
    "relative block aspect-video w-full overflow-hidden rounded-xl bg-stage p-0 outline outline-kumo-line upto640:rounded-none";
  if (playing) {
    return (
      <div className={box}>
        <picture>
          <source media="(max-width: 640px)" srcSet={PLAYING.phone} />
          <img
            src={PLAYING.wide}
            alt={`The player plays “${FIRST.title}”, with captions.`}
            className="block size-full"
          />
        </picture>
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={onPlay}
      aria-label={`Play the video “${FIRST.title}”`}
      className={`${box} group cursor-pointer border-0 text-left text-white [font-family:inherit]`}
    >
      <img src={FIRST.still} alt="" width="1600" height="900" className="block size-full" />
      <span className="absolute bottom-7 left-7 flex items-center gap-5 upto640:bottom-4 upto640:left-4 upto640:gap-3">
        <span className="transition-transform group-hover:scale-105">
          <PlayMark size="large" />
        </span>
        <span className="flex flex-col">
          <span className="text-[24px] leading-8 font-bold upto640:text-[18px] upto640:leading-6">{FIRST.title}</span>
          <span className="text-[16px] leading-6 text-fg-2 upto640:text-[14px] upto640:leading-5">
            {FIRST.chapters} chapters, made with aula
          </span>
        </span>
      </span>
    </button>
  );
}

function Start({ copied, onCopy }: Pick<HomepageProps, "copied" | "onCopy">) {
  return (
    <div className="flex flex-col gap-3">
      <h2 className="m-0 text-[20px] leading-7 font-bold">To start, tell your agent:</h2>
      <Message text={SAY.install} size="line" copied={copied} onCopy={onCopy} />
      <p className="m-0 text-[15px] leading-[1.5] text-kumo-subtle">
        For example Claude Code, Codex or Cursor on your computer, or Claude in a chat.
      </p>
    </div>
  );
}

const HEADLINE = "Narrated explainer videos, made by your AI agent.";
const LEAD = "You ask for a video. You watch it, and ask for changes in plain words. You write no code.";

function FirstScreen(props: HomepageProps) {
  return (
    <section className={`${COLUMN} flex flex-col gap-8 pt-8 pb-14 upto640:gap-6 upto640:pt-4 upto640:pb-12`}>
      <h1 className="m-0 text-[46px] leading-[1.12] font-bold tracking-[-0.025em] text-balance upto640:text-[34px]">
        {HEADLINE}
      </h1>
      <div className="grid grid-cols-[minmax(0,1fr)_340px] gap-10 upto900:grid-cols-1 upto640:gap-6">
        <div className="upto640:-mx-5">
          <FirstVideo {...props} />
        </div>
        <div className="flex flex-col gap-8 upto640:gap-6">
          <p className="m-0 text-[24px] leading-[1.42] tracking-[-0.01em] upto640:text-[17px] upto640:leading-[1.5] upto640:tracking-normal">
            {LEAD}
          </p>
          <Start {...props} />
        </div>
      </div>
    </section>
  );
}

const STEP = "grid grid-cols-[minmax(0,320px)_minmax(0,1fr)] gap-x-10 gap-y-5 upto900:grid-cols-1";
const STEP_TITLE = "m-0 mb-2 text-[24px] leading-8 font-bold tracking-tight";
const SAID = "max-w-[660px] justify-self-end upto900:justify-self-stretch";

function HowItWorks({ onCopy }: Pick<HomepageProps, "onCopy">) {
  return (
    <section aria-labelledby="how" className="border-y border-kumo-line bg-kumo-base py-20 upto640:py-12">
      <div className={`${COLUMN} flex flex-col gap-16 upto640:gap-10`}>
        <h2 id="how" className={TITLE}>
          Say it in plain words
        </h2>
        <div className={STEP}>
          <div>
            <h3 className={STEP_TITLE}>Ask</h3>
            <p className="m-0">
              Say the subject, who watches and the length. The agent finds the sources, writes the script, draws the
              pictures and checks its work.
            </p>
          </div>
          <div className={SAID}>
            <Message text={SAY.ask} size="prompt" onCopy={onCopy} />
          </div>
        </div>
        <div className={STEP}>
          <div>
            <h3 className={STEP_TITLE}>Watch</h3>
            <p className="m-0">
              On your computer, the video plays in your browser. In a chat, you get a video file with captions.
            </p>
            <p className="mt-3 mb-0">The player has captions, chapters and a transcript.</p>
          </div>
          <div>
            <AppPicture
              shot={SHOTS.player}
              alt="The player: the video with captions, and beside it the list of chapters."
              className="upto640:hidden"
            />
            <AppPicture
              shot={SHOTS.playerPhone}
              alt="The player: the video with captions, and below it the first chapters."
              className="min-[641px]:hidden"
            />
          </div>
        </div>
        <div className="flex flex-col gap-5">
          <p className="m-0">The same words and pictures are also an article and slides.</p>
          <div className="grid grid-cols-[1101fr_1589fr] gap-6 upto640:hidden">
            <AppPicture
              shot={SHOTS.article}
              alt="The article: a title, the words of the chapter, and a picture below them."
            />
            <AppPicture shot={SHOTS.slides} alt="The slides: one picture, and below it one dot for each slide." />
          </div>
        </div>
        <div className={STEP}>
          <div>
            <h3 className={STEP_TITLE}>Change</h3>
            <p className="m-0">
              Say where, what is wrong and what to keep. The player shows each change when the agent saves it, and the
              video keeps its place.
            </p>
          </div>
          <div className={SAID}>
            <Message text={SAY.change} size="prompt" onCopy={onCopy} />
          </div>
        </div>
      </div>
    </section>
  );
}

function Videos() {
  return (
    <section
      id={LINKS.videos.slice(1)}
      aria-labelledby="videos-title"
      className={`${COLUMN} flex flex-col gap-10 py-20 upto640:gap-8 upto640:py-14`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-2">
        <h2 id="videos-title" className={TITLE}>
          Videos made with aula
        </h2>
        <a href={LINKS.english} className={LINK}>
          All videos in English
        </a>
      </div>
      <div className="grid grid-cols-2 gap-10 upto640:grid-cols-1 upto640:gap-5">
        {MORE.map((video) => (
          <VideoCard key={video.href} video={video} />
        ))}
      </div>
      <div className="flex flex-col gap-5 border-t border-page-fg-2/30 pt-8">
        <div>
          <h3 className="m-0 text-[20px] leading-7 font-bold">One video, three languages</h3>
          <p className="m-0 text-kumo-subtle">Name the language in your request.</p>
        </div>
        <ul className="m-0 grid list-none grid-cols-3 gap-10 p-0 upto640:grid-cols-1 upto640:gap-5">
          {LANGUAGES.map(({ name, video }) => (
            <li key={name}>
              <VideoCard video={video} language={name} />
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Teams() {
  return (
    <section
      id={LINKS.teams.slice(1)}
      aria-labelledby="teams-title"
      className="border-t border-kumo-line py-16 upto640:py-12"
    >
      <div
        className={`${COLUMN} grid grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] gap-16 upto900:grid-cols-1 upto900:gap-8`}
      >
        <div className="flex flex-col gap-4">
          <h2 id="teams-title" className="m-0 text-[24px] leading-8 font-bold tracking-tight">
            For a team: aula-cloud
          </h2>
          <p className="m-0">Your whole team makes videos with Claude and keeps them in one place.</p>
          <ul className="m-0 flex list-disc flex-col gap-2 pl-5 text-kumo-subtle">
            <li>Each video has a link to share.</li>
            <li>The team sees each change before it is published.</li>
            <li>It is free, open source and self-hosted.</li>
          </ul>
          <a href={LINKS.cloud} className={`${LINK} self-start`}>
            Read about aula-cloud
          </a>
        </div>
        <img
          src={CLOUD}
          alt="The home page of aula-cloud: the projects of a team, with their videos."
          width="1400"
          height="967"
          loading="lazy"
          className={PICTURE}
        />
      </div>
    </section>
  );
}

const FOOT =
  "inline-flex min-h-9 items-center text-inherit no-underline hover:underline underline-offset-4 upto640:min-h-11";

const FOOT_TITLE = "m-0 mb-1 text-[15px] leading-9 font-semibold text-kumo-subtle";

function Footer() {
  return (
    <footer className="border-t border-kumo-line bg-kumo-base py-12">
      <div className={`${COLUMN} grid grid-cols-[1fr_auto_auto] gap-x-24 gap-y-6 upto640:grid-cols-2 upto640:gap-x-8`}>
        <span className="inline-flex h-9 items-center gap-2 font-bold upto640:col-span-2">
          <Icon name="aula" className="size-6" />
          aula
        </span>
        <nav aria-labelledby="foot-docs" className="flex flex-col">
          <h2 id="foot-docs" className={FOOT_TITLE}>
            Docs
          </h2>
          <a href={LINKS.docs} className={FOOT}>
            Start
          </a>
          <a href={LINKS.ask} className={FOOT}>
            Ask for a video
          </a>
          <a href={LINKS.watch} className={FOOT}>
            Watch and change
          </a>
          <a href={LINKS.share} className={FOOT}>
            Share
          </a>
        </nav>
        <nav aria-labelledby="foot-project" className="flex flex-col">
          <h2 id="foot-project" className={FOOT_TITLE}>
            Project
          </h2>
          <a href={LINKS.github} className={FOOT}>
            GitHub
          </a>
          <a href={LINKS.npm} className={FOOT}>
            npm
          </a>
          <a href={LINKS.license} className={FOOT}>
            MIT license
          </a>
        </nav>
      </div>
    </footer>
  );
}

export function Homepage(props: HomepageProps) {
  return (
    <div id="top" className={`${PAGE} ${FOCUS}`}>
      <Header />
      <main>
        <FirstScreen {...props} />
        <HowItWorks onCopy={props.onCopy} />
        <Videos />
        <Teams />
      </main>
      <Footer />
    </div>
  );
}
