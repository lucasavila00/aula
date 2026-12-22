// The text of the mock and its sources. The install line, the first prompt and each fact are from
// README.md, packages/aula-homepage/docs and packages/aula-cloud/README.md. The titles are those of
// projects/. The pictures of the videos are their
// frames. The pictures of the player are those of its new design (#2498), with a video of this site.
const picture = (name: string): string => new URL(`./pictures/${name}.webp`, import.meta.url).href;

/** The root of the website of today: the links of the mock open its pages. */
const SITE = "https://lucasavila00.github.io/aula/";
const REPOSITORY = "https://github.com/lucasavila00/aula";

export const LINKS = {
  videos: "#videos",
  teams: "#teams",
  english: `${SITE}en/`,
  docs: `${SITE}docs/`,
  ask: `${SITE}docs/ask/`,
  watch: `${SITE}docs/watch/`,
  share: `${SITE}docs/share/`,
  github: REPOSITORY,
  npm: "https://www.npmjs.com/package/@beff/aula-cli",
  license: `${REPOSITORY}/blob/main/LICENSE`,
  cloud: `${REPOSITORY}/tree/main/packages/aula-cloud#readme`,
};

/** What a person says to the agent. `install` and `ask` are word for word from the README and the docs.
 * `change` has the form of the message of the docs, about the picture of the player on this page. */
export const SAY = {
  install: "Install aula: npx -y @beff/aula-cli@latest install",
  ask: "Research the 2008 financial crisis and make a 5-minute aula video that explains it to someone with no finance background. Use the aula-video skill.",
  change:
    'At 0:51, in the chapter "A tree of shared nodes", the tree is hard to read. Keep the words. Change only the picture.',
};

export interface Video {
  readonly title: string;
  readonly chapters: number;
  readonly href: string;
  readonly still: string;
  /** The language of the title. */
  readonly lang: string;
}

/** The first video of the site. */
export const FIRST: Video = {
  title: "From Request to Video",
  chapters: 6,
  href: `${SITE}en/from-request-to-video/`,
  still: picture("poster"),
  lang: "en",
};

/** The other videos in English. */
export const MORE: readonly Video[] = [
  {
    title: "From Chapter Module to Video",
    chapters: 6,
    href: `${SITE}en/from-chapter-module-to-video/`,
    still: picture("video-chapter-module"),
    lang: "en",
  },
  {
    title: "Inside the Rust Engine",
    chapters: 8,
    href: `${SITE}en/inside-the-rust-engine/`,
    still: picture("video-rust-engine"),
    lang: "en",
  },
];

/** The first video in each language, with the name of the language. */
export const LANGUAGES: readonly { readonly name: string; readonly video: Video }[] = [
  { name: "English", video: { ...FIRST, still: picture("video-request-en") } },
  {
    name: "Português",
    video: {
      title: "Do pedido ao vídeo",
      chapters: 6,
      href: `${SITE}pt-br/from-request-to-video/`,
      still: picture("video-request-pt-br"),
      lang: "pt-BR",
    },
  },
  {
    name: "Español",
    video: {
      title: "De la petición al video",
      chapters: 6,
      href: `${SITE}es/from-request-to-video/`,
      still: picture("video-request-es"),
      lang: "es",
    },
  },
];

/** A picture of an app, in the two modes of the page. */
export interface Shot {
  readonly light: string;
  readonly dark: string;
}

const shot = (name: string): Shot => ({ light: picture(`${name}-light`), dark: picture(`${name}-dark`) });

export const SHOTS = {
  player: shot("player"),
  playerPhone: shot("player-phone"),
  article: shot("article"),
  slides: shot("slides"),
};
/** The home page of aula-cloud, which has a light mode only. */
export const CLOUD = picture("cloud");
/** The video box of the player while it plays. */
export const PLAYING = { wide: picture("playing"), phone: picture("playing-phone") };
