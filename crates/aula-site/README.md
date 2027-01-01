# aula-site

<!-- cargo-rdme start -->

## What it is

The files of the site of `aula build`: the list of all of them with where the bytes of each one come from, the text of each page,
and the path of each page. It is a static site generator with one template, and it does no I/O.

Each file and each path of a site is made here and only here. The page reads the paths from the site list and builds none.

## What it refuses

- **A fact that the `aula.json` has.** The caller gives the `aula.json`, so the title and the chapters of a video, and the
  install that has the hosted files, are not arguments. With two sources, a page could show another title than the project has.
- **The files on the disk.** It says which files of an earlier site to remove. The caller lists the folder, removes and writes.
- **A rule of the command.** Where the output folder can be, and the summary line, look right here because they are about a site.
  But only `aula build` and `aula build-cloud` have an output folder and a terminal: `aula-runtime` has them.

## What it exports

| Concept | Why it is here | The same in |
| --- | --- | --- |
| `site_files`, with `SiteSourceVideo` and `SiteFilesOptions` | All the files of a site, from the `aula.json`, the videos and the built page | The build of Hugo or of Astro |
| `SiteOutputFile`, `SiteContent` | A file of the list: its path, and its text or where its bytes come from | |
| `PageData`, `PageFile`, `SiteList` | What a page reads: the data in its HTML, and the site list (`site-<hash>.json`). The program of this crate writes the types as TypeScript | |
| `ViewName`, `VIDEO_PAGE_MARK` | The views of a video, with the folder of each one, and the mark of the pages that play a video. TypeScript reads the two | |
| `BedMix` | The mix of the music, with aula's own as `DEFAULT`. A page whose browser speaks mixes the music itself, and its viewer can change the mix. TypeScript reads the two | |
| `video_page` | The video and the view of a path. The server of aula-cloud has its pages at the same paths | The router of a web server |
| `video_markdown` | The Markdown of a video, which is next to its page | |
| `earlier_site`, `is_list_name`, `SiteRemoval` | What to remove from the output folder before a new site | |
| `content_type` | The media type of a file of a site, by its extension | The crate `mime_guess` |

The `localId` of a video and the `id` of a playlist are percent-encoded in a URL as `encodeURIComponent` does, and stay as
written in the name of a file.

## What it does not do

| Work | Who does it |
| --- | --- |
| Read and write the files, and check the output folder | `aula-runtime` |
| Check the `aula.json` | `aula-contract` reads it, and `aula-check` has the rules |
| Make the scenes, the sounds and the times of a video | `aula-runtime` |
| Build the page and the player | The package `@beff/aula-player` |
| The files of the live voice of a language, and those of the instruments | `aula-voices`, and `library` of `aula-sound` |
| The URL of a file of aula's host | `aula-cdn` |
| The pages of aula-cloud | `aula-cloud-bff` |

<!-- cargo-rdme end -->
