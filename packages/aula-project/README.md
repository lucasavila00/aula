# aula-project

The projects of aula: repositories, playlists, the bundle of a repository and the load of a video.

Each command of `aula` loads a video from the bundle with this package. `./program` has the parts that only the command uses: the files of the disk and the load of a video from them.

The types of a video, its theme and its player settings (`src/video-types.ts`) live here: the page (a shell) and the CLI tests read them from a core package.
