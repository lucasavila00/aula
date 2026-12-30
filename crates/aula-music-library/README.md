# aula-music-library

<!-- cargo-rdme start -->

The music library of aula: the tracks, their instruments, and the pinned files of the takes of each instrument. `pick`
gives the takes of a video from its seed, and `samples` reads the file of a take.

It is a separate crate because the check, the export, `aula music` and the site use the same tracks. The values that the
mix needs (the id of a track, the length of its loop, the gain and the entry of each instrument) are in the `music`
module of `aula-sound`. That crate also goes into the page, where it gets the music as samples: it must not know
the files. TypeScript has no copy of the library.

<!-- cargo-rdme end -->
