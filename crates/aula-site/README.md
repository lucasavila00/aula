# aula-site

<!-- cargo-rdme start -->

The paths of a site of `aula site` and `aula web`: the page of each view of each video and of
each series, the Markdown file of a video, the name of the site bundle, the place of each
hosted file, and the headers of cross-origin isolation.

It is a separate crate because every path of a site is made here and only here. The CLI writes
the files at these paths and puts the paths in the site bundle; the page reads them from the
bundle and builds none. The id of a video or of a series is percent-encoded in a URL as
`encodeURIComponent` does, and stays as written in the name of a file. A hosted file (a weight
file of a voice, a stem of the music, a file of a tagger) is at `<sha256>/<file>` of its host,
so its URL never changes and a copy kept by its URL cannot be old. No drawing code.

<!-- cargo-rdme end -->
